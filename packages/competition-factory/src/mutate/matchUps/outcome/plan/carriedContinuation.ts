import { buildCarriedExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { keyDirectLoserReceipt } from '@Query/matchUps/exitReceiptSides';
import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';
import { plannedWinnerReceipt } from './producedTarget';
import { indexed } from './planShared';

// constants and types
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { WALKOVER } from '@Constants/matchUpStatusConstants';
import type { Convergence } from './carriedConvergence';
import type { OutcomeView, ThroughBye } from '../types';
import type { OutcomeOp } from '../ops';

export type CarriedLanding = {
  matchUpId: string;
  sideNumber: 1 | 2;
  carriesOn: boolean;
  opponentHeld: boolean;
  onward?: { matchUpId: string; drawPositions: number[] };
  relays?: { matchUpId: string; sideNumber: 1 | 2 | undefined }[];
  beyond?: ThroughBye;
  ends?: boolean;
  /** Immediate propagation counts each BYE passed and each landing written. */
  passes: number;
  converged?: Convergence;
  ensuredSides?: unknown[];
};

/** The origin a continuation's provenance names. */
export type FrameLineage = { sourceMatchUpId: string; previousMatchUpStatus: MatchUpStatusUnion; reason?: string };

/** The loser target a seat frame serves, read once by its adapter. `at` only where the link names a whole seat. */
export type SeatTarget = {
  linked: boolean;
  at?: { structureId: string; drawPosition: number; matchUpId: string };
  linkCondition?: string;
  fed: boolean;
  opponentBye: boolean;
};

/** A double exit's loser seats, served by one dispatch over the existing builders. Stored reads come from the
 * cursor (`prefix` projected); hydrated reads come from the entry view (`snapshotAt` 0). `cascadeStatus` is the
 * status the caller passes; derived statuses read it, never the request. */
export type SeatFrame = {
  kind: 'seat';
  phase: 'source';
  originMatchUpId: string;
  cascadeStatus: MatchUpStatusUnion;
  lineage: FrameLineage;
  snapshotAt: 0;
  prefix: OutcomeOp[];
  /** the produced write the seats precede, folded before deferred replay */
  following: OutcomeOp[];
  propagatesBye: boolean;
  seat: SeatTarget;
};

export type CarryFrame = {
  kind: 'carry';
  landing: CarriedLanding;
  /** The direct loser placement the caller has resolved, before any BYE is relayed. */
  directLoserSeat?: { matchUpId: string; sideNumber: 1 | 2; key: string };
  /** Optional: a frame with no origin builds provenance with none. */
  lineage?: Partial<FrameLineage>;
  assignment?: Omit<Extract<OutcomeOp, { op: 'assignPosition' }>, 'op'>;
  lineUpOps?: OutcomeOp[];
  /** Existing convergence writer's terminal program, resolved with this frame's lineage. */
  convergence?: OutcomeOp[];
};

/** One frame type for every continuation; not an executor, never persisted, never a deduplication key. */
export type ContinuationFrame = SeatFrame | CarryFrame;

/** One carried origin, through BYE relays, an award or convergence, and onward loser links.
 * The first relay remains separate: immediate callers place the carrier beyond its BYEs before
 * landing; deferred callers already placed it and append the whole continuation after that prefix.
 * Produced exits have different result writes and notice contracts and do not enter this writer. */
export function carriedContinuation(
  view: OutcomeView,
  status: MatchUpStatusUnion,
  first: CarryFrame,
  next?: (frame: CarryFrame) => CarryFrame | undefined,
  maxPasses?: number,
): { relay: OutcomeOp[]; landing: OutcomeOp[] } | undefined {
  const relay: OutcomeOp[] = [];
  const landing: OutcomeOp[] = [];
  let frame: CarryFrame | undefined = first;
  let passes = 0;
  while (frame) {
    const at = frame.landing;
    passes += at.passes;
    if (maxPasses !== undefined && passes > maxPasses) return undefined;
    if (frame.assignment) {
      landing.push({ op: 'assignPosition', ...frame.assignment, announcesAssignments: false });
      if (frame.lineUpOps) landing.push(...frame.lineUpOps);
    }
    let previousRelayId: string | undefined;
    const relays: OutcomeOp[] = [];
    for (const { matchUpId, sideNumber } of at.relays ?? []) {
      relays.push(
        ...carryProvenance(view, status, frame, matchUpId, sideNumber, previousRelayId, 'progressExitStatus'),
        { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      );
      previousRelayId = matchUpId;
    }
    if (!frame.assignment) (frame === first ? relay : landing).push(...relays);
    if (frame !== first && at.beyond) landing.push(...carryPlacement(at.beyond, true));
    if (frame.assignment)
      landing.push({ op: 'announcePositionAssignments', structureId: frame.assignment.structureId }, ...relays);
    landing.push(...carryLanding(view, status, frame, previousRelayId));
    // a pending landing decides nothing, so its carrier is sent on only when an arrival resolves it
    if (!at.carriesOn || (!at.opponentHeld && !frame.convergence && !at.ends)) return { relay, landing };
    frame = next?.(frame);
  }
  return undefined;
}

function carryPlacement(at: { matchUpId: string; drawPositions: number[] }, preservesWinningSide?: true): OutcomeOp[] {
  return [
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: at.matchUpId,
      drawPositions: at.drawPositions,
      ...(preservesWinningSide ? { preservesWinningSide } : {}),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: at.matchUpId },
  ];
}

function carryProvenance(
  view: OutcomeView,
  status: MatchUpStatusUnion,
  frame: CarryFrame,
  matchUpId: string,
  exitingSideNumber?: number,
  previousRelayId?: string,
  announcedAs?: 'progressExitStatus',
): OutcomeOp[] {
  const provenance = buildCarriedExitProvenance({
    previousMatchUpStatus: frame.lineage?.previousMatchUpStatus,
    sourceMatchUpId: frame.lineage?.sourceMatchUpId,
    matchUpStatus: status,
    exitingSideNumber,
  });
  const recorded =
    previousRelayId && exitingSideNumber
      ? plannedWinnerReceipt(
          view,
          provenance,
          indexed(view, matchUpId),
          indexed(view, previousRelayId),
          exitingSideNumber,
        )
      : keyDirectLoserReceipt(provenance, frame.directLoserSeat, matchUpId, exitingSideNumber);
  // Immediate readers certify the side. Deferred replay historically emits this op even
  // for an invalid certificate; preserving its field is different from silently omitting it.
  return [{ op: 'mergeSideExitProvenance', matchUpId, provenance: recorded!, ...(announcedAs ? { announcedAs } : {}) }];
}

function carryLanding(
  view: OutcomeView,
  status: MatchUpStatusUnion,
  frame: CarryFrame,
  previousRelayId?: string,
): OutcomeOp[] {
  const { landing: at } = frame;
  if (frame.convergence) return frame.convergence;
  if (at.ends) return [];
  // A relay past a BYE only records the receipt. On landing the side number may have changed.
  const code = frame.lineage?.reason;
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: at.matchUpId,
      matchUpStatus: status,
      ...(code ? { carriedReason: { sideNumber: at.sideNumber, code } } : {}),
      // awarded only to a participant standing opposite; otherwise it waits for the arrival
      ...(at.opponentHeld ? { winningSide: (3 - at.sideNumber) as 1 | 2 } : {}),
      ...(status === WALKOVER ? { resetsScore: true, score: blankScore() } : {}),
      ...('ensuredSides' in at ? { ensuredSides: at.ensuredSides } : {}),
    },
    ...carryProvenance(view, status, frame, at.matchUpId, at.sideNumber, previousRelayId),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: at.matchUpId },
    ...(at.onward ? carryPlacement(at.onward) : []),
  ];
}
