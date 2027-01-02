import { buildSideExitProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { keyWinnerFeederReceipt } from '@Helpers/drawTopology/feederReceipts';
import { blankScore, cleanByeHome, indexed, onwardFrom, pairedFeeder } from './planShared';
import { earnedWhenOpen, resolveReceiver, type Claim } from './placementClaims';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import type { MatchUpStatusUnion, SideExitProvenance } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * Where a double exit produces its exit: the next matchUp of the structure, read from the index as
 * `planProducedExit` reads the call's, and the pending exit's write there.
 */

export type RetainedRelayReservation = {
  target: Omit<ProducedTarget, 'reservation'>;
  onward: { matchUpId: string; drawPositions: number[]; provenance: SideExitProvenance };
};

export type ProducedTarget = {
  /** A reservation into the exact foreign exit retained by this unwind, certified before direction planning. */
  reservation?: RetainedRelayReservation;
  entry: HydratedMatchUp;
  /** the side the double exit feeds, and the side its produced exit is awarded to */
  fedSide: 1 | 2;
  awardedSide: 1 | 2;
  matchUpStatus: MatchUpStatusUnion;
  /** the next round is a feed round: the awarded side is the seat fed from another structure */
  feed: boolean;
};

/**
 * Where a double exit at `source` produces its exit, read from the index as `planProducedExit` reads the call's: the next
 * matchUp of the same structure, in a round of half as many matchUps (roundPosition n feeds side 1 when odd and 2 when
 * even) or a feed round of as many (it feeds side 2, beside the fed seat). A DOUBLE_DEFAULT produces a DEFAULTED, any
 * other double exit a WALKOVER.
 */
export function producedTarget(
  view: OutcomeView,
  source: HydratedMatchUp,
  sourceStatus?: MatchUpStatusUnion,
): ProducedTarget | undefined {
  const index = view.inContextDrawMatchUps ?? [];
  const entry = indexed(view, source.winnerMatchUpId);
  const { roundNumber, roundPosition, structureId } = source;
  if (!entry || !roundNumber || !roundPosition || entry.structureId !== structureId) return undefined;
  if (entry.roundNumber !== roundNumber + 1) return undefined;
  const count = (round?: number) =>
    index.filter((m) => m.structureId === structureId && m.roundNumber === round).length;
  const here = count(roundNumber);
  const there = count(entry.roundNumber);
  const feed = there === here && entry.roundPosition === roundPosition && !!entry.feedRound;
  const plain = there * 2 === here && entry.roundPosition === Math.ceil(roundPosition / 2);
  if (!feed && !plain) return undefined;
  const fedSide = feed || roundPosition % 2 === 0 ? 2 : 1;
  const matchUpStatus = sourceStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
  return { entry, fedSide, awardedSide: (3 - fedSide) as 1 | 2, matchUpStatus, feed };
}

/**
 * The produced exit lands pending, planned where its matchUp is to be played with no winner, score, BYE, exit, codes or
 * provenance, and links no loser on; and, on the side it is awarded to, nobody stands: in a feed round a fed seat whose
 * empty position goes ahead into a clean next matchUp (the reservation), otherwise no position at all, beside a feeder
 * still to be played. Anything else (an award, a convergence there) is v1's.
 */
export function producedTargetReason(
  view: OutcomeView,
  source: HydratedMatchUp,
  target: ProducedTarget,
  loserLinked?: boolean,
): boolean {
  const { entry } = target;
  if (entry.matchUpStatus !== TO_BE_PLAYED || entry.winningSide || entry.score?.scoreStringSide1) return false;
  if (holdsReasons(entry) || Object.keys(entry.sideExitProvenance ?? {}).length) return false;
  if ((entry.loserMatchUpId && !loserLinked) || entry.sides?.some((side) => side.bye)) return false;
  const awarded = entry.sides?.find((side) => side.sideNumber === target.awardedSide);
  if (awarded?.participantId) return false;
  if (target.feed)
    return !!awarded?.drawPosition && (!!target.reservation || !!onwardFrom(view, entry, awarded.drawPosition));
  if (awarded?.drawPosition) return false;
  const pairedPosition =
    (source.roundPosition ?? 0) % 2 ? (source.roundPosition ?? 0) + 1 : (source.roundPosition ?? 0) - 1;
  const paired = view.inContextDrawMatchUps?.find(
    (m) =>
      m.structureId === source.structureId &&
      m.roundNumber === source.roundNumber &&
      m.roundPosition === pairedPosition,
  );
  return paired?.matchUpStatus === TO_BE_PLAYED;
}

/** Key the receipt to the verified edge the planner is currently following. */
export function plannedWinnerReceipt(
  view: OutcomeView,
  provenance: SideExitProvenance | undefined,
  receiver: HydratedMatchUp | undefined,
  feeder: HydratedMatchUp | undefined,
  sideNumber: number,
) {
  if (!provenance) return undefined;
  return keyWinnerFeederReceipt({
    drawDefinition: view.drawDefinition,
    provenance,
    receiver,
    feeder,
    sideNumber,
    inContextMatchUps: view.inContextDrawMatchUps,
  });
}

/** the produced exit's write, as v1's `doubleExitAdvancement` makes it (#5874), and in a feed round the reservation */
export function producedTargetOps(
  view: OutcomeView,
  target: ProducedTarget,
  sourceMatchUpId: string,
  sourceStatus: MatchUpStatusUnion,
): OutcomeOp[] {
  const { entry } = target;
  const built = buildSideExitProvenance({
    sourceSideNumber: target.fedSide,
    sourceMatchUpStatus: sourceStatus,
    sourceMatchUpId,
  });
  const provenance = plannedWinnerReceipt(view, built, entry, indexed(view, sourceMatchUpId), target.fedSide);
  const awarded = entry.sides?.find((side) => side.sideNumber === target.awardedSide);
  const onward =
    target.reservation?.onward ??
    (target.feed && awarded?.drawPosition ? onwardFrom(view, entry, awarded.drawPosition) : undefined);
  return [
    {
      op: 'setMatchUpResult',
      matchUpId: entry.matchUpId,
      matchUpStatus: target.matchUpStatus,
      ...(target.reservation ? { restoresNoticeIdentity: true as const } : {}),
      ...(target.matchUpStatus === WALKOVER ? { resetsScore: true, score: blankScore() } : {}),
    },
    ...(provenance ? [{ op: 'mergeSideExitProvenance' as const, matchUpId: entry.matchUpId, provenance }] : []),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ...(onward
      ? [
          {
            op: 'setMatchUpDrawPositions' as const,
            matchUpId: onward.matchUpId,
            drawPositions: onward.drawPositions,
            announcesContext: false as const,
          },
          ...(target.reservation
            ? [
                {
                  op: 'setSideExitProvenance' as const,
                  matchUpId: onward.matchUpId,
                  provenance: target.reservation.onward.provenance,
                },
              ]
            : []),
          { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: onward.matchUpId },
        ]
      : []),
  ];
}

/** The real produced score writer and its ordinary award's forward placement. */
export function producedAwardWriteOps(
  matchUpId: string,
  matchUpStatus: MatchUpStatusUnion,
  winningSide: 1 | 2 | undefined,
  provenance: SideExitProvenance | undefined,
  onward?: { matchUpId: string; drawPositions: number[] },
): OutcomeOp[] {
  return [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(winningSide ? { winningSide } : {}),
      ...(matchUpStatus === WALKOVER ? { resetsScore: true, score: blankScore() } : {}),
    },
    ...(provenance ? [{ op: 'mergeSideExitProvenance' as const, matchUpId, provenance }] : []),
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ...(onward
      ? [
          {
            op: 'setMatchUpDrawPositions' as const,
            matchUpId: onward.matchUpId,
            drawPositions: onward.drawPositions,
            announcesContext: false as const,
          },
          { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: onward.matchUpId },
        ]
      : []),
  ];
}

/** A produced exit supplies one side. The other feeder decides whether the
 * receiver waits, awards, relays through a BYE or produces a double exit. */
export function resolveProduced(entry: HydratedMatchUp, fedSide: 1 | 2, previous: MatchUpStatusUnion, peer: Claim) {
  const claim: Claim = { kind: 'exit', status: previous === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER };
  const stored = { matchUpStatus: entry.matchUpStatus, winningSide: entry.winningSide };
  return fedSide === 1 ? resolveReceiver(claim, peer, stored, {}) : resolveReceiver(peer, claim, stored, {});
}

function relayPeer(entry: HydratedMatchUp, side: 1 | 2): Claim | undefined {
  const { matchUpStatus: status, sideExitProvenance: receipts } = entry;
  if (entry.loserMatchUpId || entry.winningSide) return undefined;
  if (status === BYE) return { kind: 'bye' };
  const occupied = entry.sides?.find((s) => s.sideNumber === side);
  if (occupied?.drawPosition || occupied?.participantId || entry.score?.scoreStringSide1) return undefined;
  if (status === WALKOVER || status === DEFAULTED) {
    const mark = receipts?.[3 - side];
    if (holdsReasons(entry) || entry.drawPositions?.some(Boolean) || !isDoubleExit(mark?.previousMatchUpStatus))
      return undefined;
    return { kind: 'exit', status };
  }
  if (status !== TO_BE_PLAYED || Object.keys(receipts ?? {}).length) return undefined;
  const opponent = entry.sides?.find((s) => s.sideNumber !== side && s.participantId);
  return opponent?.participantId ? { kind: 'entrant', participantId: opponent.participantId } : { kind: 'open' };
}

// The position passed a BYE before the double exit came through the
// other one. Trace its win into that BYE to exclude an empty reservation.
export function earnedByePeer(view: OutcomeView, feeder: HydratedMatchUp, entry: HydratedMatchUp) {
  // The open position arrives from the other feeder. The caller's
  // own two sides may both have names when it relabels the double exit.
  if (entry.winnerMatchUpId || entry.loserMatchUpId || entry.matchUpStatus !== TO_BE_PLAYED) return;
  if (feeder.structureId !== entry.structureId || feeder.winnerMatchUpId !== entry.matchUpId) return;
  if (entry.drawPositions?.filter(Boolean).length !== 1) return;
  const side = entry.sides?.find((s) => s.drawPosition);
  if (!side?.drawPosition || side.participantId || side.bye || side.qualifier) return;
  const bye = pairedFeeder(view, feeder);
  if (!cleanByeHome(bye) || bye.winnerMatchUpId !== entry.matchUpId || !bye.drawPositions?.includes(side.drawPosition))
    return;
  return earnedWhenOpen(view, bye, side.drawPosition) ? { bye, position: side.drawPosition } : undefined;
}

function advanceAward(view: OutcomeView, entry: HydratedMatchUp, winner: 1 | 2, ops: OutcomeOp[]) {
  const position = entry.sides?.find((s) => s.sideNumber === winner)?.drawPosition;
  const next = position && onwardFrom(view, entry, position);
  if (!next) return false;
  ops.push(
    { op: 'setMatchUpDrawPositions', ...next, advancesThroughBye: true, announcesContext: false },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
  );
  return true;
}

// The standing writer contracts for a relay distinguish a direct landing,
// a passage beyond another BYE, and a newly produced double exit.
function relayAttributes(depth: number, through: boolean, status: MatchUpStatusUnion) {
  const doubled = isDoubleExit(status);
  const reset = doubled ? status === DOUBLE_WALKOVER : through || status === WALKOVER;
  return {
    ...(reset && { resetsScore: true as const, score: blankScore() }),
    ...(through &&
      depth > 1 &&
      status !== BYE &&
      !doubled && { initializesScore: true as const, inContextBare: true as const }),
    ...((depth === 1 || (depth && status === BYE)) && { announcesContext: false as const }),
  };
}

function producedRelayPeer({ entry, fedSide }: ProducedTarget, depth: number) {
  const peer = relayPeer(entry, fedSide);
  if (!peer || (!depth && peer.kind !== 'bye')) return undefined;
  if (depth && peer.kind === 'bye' && entry.sides?.some((s) => s.participantId)) return undefined;
  return peer;
}

/** Through a BYE the donor stays the same. After a convergence the receiver
 * becomes a new donor. In either case the key names the immediate feeder. */
export function relayProducedExit(view: OutcomeView, source: HydratedMatchUp, status: MatchUpStatusUnion) {
  const ops: OutcomeOp[] = [];
  let donor = source;
  let feeder = source;
  let origin = status;
  let depth = 0;
  while (feeder.winnerMatchUpId) {
    const target = producedTarget(view, feeder, origin);
    if (!target || (depth && target.feed)) return undefined;
    const { entry, fedSide, awardedSide } = target;
    const { matchUpId } = entry;
    const peer = producedRelayPeer(target, depth);
    if (!peer) return undefined;
    const earned = depth === 1 && peer.kind === 'open' ? earnedByePeer(view, feeder, entry) : undefined;
    const result = resolveProduced(entry, fedSide, origin, earned ? { kind: 'position' } : peer);
    if (!result) return undefined;
    const paired = !depth && !target.feed ? pairedFeeder(view, source) : earned?.bye;
    const built = buildSideExitProvenance({
      sourceMatchUpStatus: origin,
      sourceMatchUpId: donor.matchUpId,
      sourceSideNumber: fedSide,
      pairedMatchUpStatus: paired?.matchUpStatus,
      pairedMatchUpId: paired?.matchUpId,
    });
    const own = plannedWinnerReceipt(view, built, entry, feeder, fedSide);
    const provenance = plannedWinnerReceipt(view, own, entry, paired, awardedSide);
    const { status: matchUpStatus, winner } = result;
    const doubled = isDoubleExit(matchUpStatus);
    ops.push({
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      ...(winner && { winningSide: winner }),
      ...((!depth || doubled) && { removesWinningSide: true }),
      ...relayAttributes(depth, donor === source && depth > 0, matchUpStatus),
    });
    if (provenance) ops.push({ op: 'mergeSideExitProvenance', matchUpId, provenance });
    ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
    if (winner && !earned && (depth !== 1 || !advanceAward(view, entry, winner, ops))) return undefined;
    if (result.onward?.kind !== 'exit') break;
    if (doubled) {
      donor = entry;
      origin = matchUpStatus;
    }
    feeder = entry;
    depth++;
  }
  return ops;
}
