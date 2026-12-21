import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';
import { convergenceAt, convergenceOps } from './carriedConvergence';
import { carriedContinuation } from './carriedContinuation';
import { carriesOn, claimEdges } from './placementClaims';
import { freshByeCarry } from '../direction';
import { holdsReasons } from '../reasons';
import {
  APPLY_VALUES,
  SINGLE_EXITS,
  carriedStatus,
  indexed,
  onwardFrom,
  reentersWinner,
  relabelsWhereWinnerStands,
  scoreless,
  sideOf,
  storedLoserId,
  waitingExitArrival,
} from './planShared';

// constants and types
import { BYE, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { CarriedLanding, CarryFrame, FrameLineage } from './carriedContinuation';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';
import type {
  AbstainReason,
  ByePassage,
  CarryLevel,
  CrossingSeat,
  DirectionPlan,
  ExitReasonArgs,
  MatchUpWrite,
  OutcomeRequest,
  OutcomeView,
  PlanArgs,
  ThroughBye,
  WinnerLoserSeat,
  WithdrawnCarry,
} from '../types';

/**
 * An exit carried across the loser link (`propagateExitStatus` RULES 1 to 3) and its corrections: where it
 * lands, past which BYEs, how deep, and the writes on the landing; the relabel and withdrawal of a carry for the same
 * winner.
 */

/**
 * Follow the loser link through any BYE passage (RULE 1) to the matchUp that receives the carried exit.
 * With no opponent the exit stays pending without a winner (RULE 2). A present opponent wins (RULE 3)
 * and either stops there or needs a planned onward placement. If the loser link continues, each further
 * carry must also be plannable. Existing results, reasons and provenance need separate handling.
 */
export function carriedReason(view: OutcomeView, write: MatchUpWrite): AbstainReason | undefined {
  const { targets } = view;
  const seat = targets.loserTargetSeat;
  if (!seat?.free) return 'exit';
  const record = targets.loserMatchUpRecord;
  if (!record || record.provenance || record.reasons) return 'exit';
  // RULE 1: a BYE opposite, which the carrier passes into a clean next matchUp (`loserThroughBye`), where the exit lands,
  // or on through the BYE-held matchUps beyond it, to a clean one or the structure's last round (`loserByePassage`)
  if (seat.opponentBye) {
    if (targets.loserMatchUpStatus !== BYE || (!targets.loserThroughBye && !targets.loserByePassage)) return 'exit';
  } else if (
    targets.loserMatchUpStatus !== TO_BE_PLAYED ||
    targets.loserMatchUpHasResult ||
    targets.loserMatchUpCarriesExit
  )
    return 'exit';
  const landing = carriedLanding(view);
  // a landing that links its loser on carries the exit again: planned level by level (`continuationFor`)
  if (!landing || (landing.carriesOn && !continuationFor(view, landing, carriedStatus(write.matchUpStatus))))
    return 'exit';
  // A terminal award has no next placement. An unresolved winner edge still needs its own plan.
  if (landing.opponentHeld && !landing.onward && !terminalCarryAward(view, landing)) return 'exit';
  return undefined;
}

function terminalCarryAward(view: OutcomeView, landing: CarriedLanding): boolean {
  const match = indexed(view, landing.matchUpId);
  if (!match || match.winnerMatchUpId || match.loserMatchUpId) return false;
  if (match.matchUpStatus !== TO_BE_PLAYED || match.winningSide || !scoreless(match)) return false;
  const opponent = match.sides?.find((side) => side.sideNumber === 3 - landing.sideNumber);
  return !!opponent?.participantId && !!opponent.drawPosition && !opponent.bye;
}

/**
 * the same winner relabelled an exit its loser carries across their link (`propagateExitStatus`: a played result
 * re-entered as a WALKOVER or DEFAULTED). v1 directs nothing again (the loser already stands on the seat the link fed,
 * the winner in the next matchUp) and carries the exit to the loser where they stand, as a fresh entry does: the
 * loser's matchUp written the carried status, awarded to the side opposite, with the carry's provenance (`carriedOps`).
 * Planned on the same terms as a fresh carry, the seat held by the loser instead of free: their matchUp to be played,
 * with no result, exit, codes or provenance, nobody gone on past a BYE beside them, and a clean landing.
 */
export function relabelCarryReason(view: OutcomeView, write: MatchUpWrite): AbstainReason | undefined {
  const { targets } = view;
  const record = targets.loserMatchUpRecord;
  if (!record || record.reasons) return 'exit';
  // the carry this matchUp made there, standing alone: rewritten in place, or left as it is
  const held = targets.loserMatchUpCarryHeld;
  if (!held && !freshByeCarry(view) && (record.provenance || targets.loserMatchUpStatus !== TO_BE_PLAYED))
    return 'exit';
  const landing = carriedLanding(view);
  if (!landing || (landing.carriesOn && !continuationFor(view, landing, carriedStatus(write.matchUpStatus))))
    return 'exit';
  if (landing.opponentHeld && !landing.onward) return 'exit';
  return undefined;
}

/**
 * an exit its loser carried, relabelled a played result for the same winner. v1 takes the carry back off the
 * loser's matchUp: to be played again, no winner, its carry provenance gone and its score as it was, and its
 * `scoredTime` taken by the `reconcileScoredTimes` pass, under whose name the matchUp is announced. Planned where the
 * carry is all that matchUp holds: this matchUp's provenance alone, nobody awarded it and gone on, and no loser link out
 * of it (the carrier carried nothing further). A withdrawal the carry converged in (`loserWins`) is v1's.
 */
export function withdrawnReason(view: OutcomeView, withdrawn: WithdrawnCarry): AbstainReason | undefined {
  const { targets } = view;
  const entry = indexed(view, targets.loserMatchUpId);
  if (withdrawn.loserWins || withdrawn.matchUpStatus !== TO_BE_PLAYED || !entry) return 'exit';
  if (!targets.loserMatchUpCarriesSourceExit || entry.loserMatchUpId) return 'exit';
  const provenance = Object.values(entry.sideExitProvenance ?? {}).filter(Boolean);
  if (provenance.length !== 1) return 'exit';
  const awarded = entry.sides?.find((side) => side.sideNumber === entry.winningSide);
  if (awarded?.bye) return 'exit';
  // the awardee went on: their position comes back out of the next matchUp, planned where they stand there alone or
  // beside one other, nothing played (`releasedAward`); gone further, or somewhere else, v1's
  if (awarded?.participantId && !releasedAward(view, entry, awarded.drawPosition)) return 'exit';
  return undefined;
}

/**
 * The matchUp a participant awarded a carried exit went on into, as the withdrawal leaves it (v1's
 * `releaseAdvancedDrawPosition`): their position taken back out of a clean next matchUp of the same structure that holds
 * it (to be played, no winner, score, provenance or BYE). Undefined where they went nowhere (nothing to release), false
 * where the next matchUp is not that.
 */
function releasedAward(
  view: OutcomeView,
  entry: HydratedMatchUp,
  drawPosition?: number,
): { matchUpId: string; drawPositions: number[] } | false | undefined {
  const next = indexed(view, entry.winnerMatchUpId);
  const held = (next?.drawPositions ?? []).filter((position): position is number => !!position);
  if (!next || !drawPosition) return undefined;
  if (!held.includes(drawPosition)) return undefined;
  const clean =
    next.structureId === entry.structureId &&
    next.matchUpStatus === TO_BE_PLAYED &&
    !next.winningSide &&
    scoreless(next) &&
    !holdsReasons(next) &&
    !Object.keys(next.sideExitProvenance ?? {}).length &&
    !next.sides?.some((side) => side.bye);
  return clean
    ? { matchUpId: next.matchUpId, drawPositions: held.filter((position) => position !== drawPosition) }
    : false;
}

function withdrawnOps(view: OutcomeView): OutcomeOp[] {
  const { loserMatchUpId, loserStructureId, source } = view.targets;
  const entry = indexed(view, loserMatchUpId);
  if (!loserMatchUpId || !entry) return [];
  // the awardee's position released first: v1 announces the matchUp they came out of before the loser's (its own write
  // is the settle pass's, the call's last)
  const awarded = entry.sides?.find((side) => side.sideNumber === entry.winningSide);
  const release = awarded?.participantId ? releasedAward(view, entry, awarded.drawPosition) : undefined;
  return [
    ...(release
      ? [
          {
            op: 'setMatchUpDrawPositions' as const,
            matchUpId: release.matchUpId,
            drawPositions: release.drawPositions,
            releasedDrawPosition: awarded?.drawPosition,
          },
          { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: release.matchUpId },
        ]
      : []),
    {
      op: 'setMatchUpResult',
      matchUpId: loserMatchUpId,
      matchUpStatus: TO_BE_PLAYED,
      announcedAs: 'reconcileScoredTimes',
    },
    { op: 'setSideExitProvenance', matchUpId: loserMatchUpId },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: loserMatchUpId },
    ...(loserStructureId && loserStructureId !== source.structureId
      ? [{ op: 'stampUpdatedAt' as const, entity: 'structure' as const, id: loserStructureId }]
      : []),
  ];
}

/** A carry can remain after a non-propagating completion; its origin, not the source's status, identifies it. */
export function retainedByeCarry({ view, request, route }: ExitReasonArgs): boolean {
  return !!(
    route === APPLY_VALUES &&
    !view.isTeam &&
    !view.line &&
    !view.matchUpTieId &&
    request.flags.propagateExitStatus &&
    view.targets.loserMatchUpStatus === BYE &&
    view.targets.loserMatchUpCarriesSourceExit
  );
}

type HeldCarryAt = { entry: HydratedMatchUp; sideNumber: 1 | 2 };

/** The one carried origin on the participant's side, with no recorded result over it. */
function heldCarryAt(
  entry: HydratedMatchUp,
  participantId: string,
  sourceMatchUpId: string,
  drawPosition: number,
): HeldCarryAt | undefined {
  const sideNumber = sideOf(entry, drawPosition);
  const side = entry.sides?.find((candidate) => candidate.sideNumber === sideNumber);
  const origin = sideNumber && entry.sideExitProvenance?.[sideNumber];
  if (
    !sideNumber ||
    side?.participantId !== participantId ||
    !origin ||
    origin.sourceMatchUpId !== sourceMatchUpId ||
    !SINGLE_EXITS.has(origin.previousMatchUpStatus) ||
    (origin.matchUpStatus !== WALKOVER && origin.matchUpStatus !== DEFAULTED) ||
    Object.keys(entry.sideExitProvenance ?? {}).length !== 1 ||
    holdsReasons(entry) ||
    !scoreless(entry)
  )
    return undefined;
  const opposite = entry.sides?.find((candidate) => candidate.sideNumber === 3 - sideNumber);
  const held =
    entry.matchUpStatus === BYE
      ? opposite?.bye && !entry.winningSide
      : entry.matchUpStatus === origin.matchUpStatus &&
        // decided for the participant opposite, or pending over an empty seat
        entry.winningSide === (opposite?.participantId ? 3 - sideNumber : undefined) &&
        !opposite?.bye;
  return held ? { entry, sideNumber } : undefined;
}

/** Follow the participant's already-held BYE passage to the single carried award it left. */
function heldByeCarry(view: OutcomeView, sourceMatchUpId: string, participantId: string, drawPosition: number) {
  const { loserMatchUpId, loserStructureId } = view.targets;
  const relays: HeldCarryAt[] = [];
  const visited = new Set<string>();
  let entry = indexed(view, loserMatchUpId);
  while (entry && visited.size < SETTLE_PASS_LIMITS.exitLevels) {
    if (visited.has(entry.matchUpId) || entry.structureId !== loserStructureId) return undefined;
    visited.add(entry.matchUpId);
    const at = heldCarryAt(entry, participantId, sourceMatchUpId, drawPosition);
    if (!at) return undefined;
    if (entry.matchUpStatus !== BYE) {
      const status = entry.matchUpStatus;
      if (
        !relays.length ||
        relays.some((relay) => relay.entry.sideExitProvenance?.[relay.sideNumber]?.matchUpStatus !== status)
      )
        return undefined;
      // v1 scans every carried BYE in this structure, not only the path from the direct target.
      const outside = view.inContextDrawMatchUps?.some(
        (matchUp) =>
          matchUp.structureId === loserStructureId &&
          !visited.has(matchUp.matchUpId) &&
          matchUp.sides?.some((side) => side.participantId === participantId) &&
          Object.values(matchUp.sideExitProvenance ?? {}).some((origin) => origin.sourceMatchUpId === sourceMatchUpId),
      );
      return outside ? undefined : { relays, landing: at };
    }
    relays.push(at);
    entry = indexed(view, entry.winnerMatchUpId);
  }
  return undefined;
}

/**
 * C28: a removed result whose loser carried its exit through the BYE held opposite them, the carry still pending where
 * it landed. v1's `removeDirectedParticipants` withdraws the exit the matchUp produced first (`withdrawProducedExits`):
 * each BYE the carrier passed loses its provenance, and the landing goes back to be played, its codes and scored time
 * re-derived. The winner's and the carrier's removal follow (`removeDirectedWinner`, `removeDirectedLoser`, which takes
 * the carrier back out of the held BYE passage as it does with no carry: `heldByeLoser`). The passage certified as C25
 * certifies it (`heldByeCarry`); not a landing linking its loser on, nor one whose award somebody has arrived to take.
 */
export function heldByeCarryWithdrawal(
  view: OutcomeView,
  sourceMatchUpId?: string,
  { reproduced }: { reproduced?: boolean } = {},
): OutcomeOp[] | undefined {
  const { targets } = view;
  const participantId = storedLoserId(view);
  const drawPosition = targets.loserTargetDrawPosition;
  if (!sourceMatchUpId || !participantId || !drawPosition || targets.loserLink?.linkCondition) return undefined;
  if (targets.loserTargetSeat?.participantId !== participantId || !targets.loserTargetSeat.opponentBye)
    return undefined;
  if (!targets.loserMatchUpId || targets.loserMatchUpId === targets.winnerMatchUpId) return undefined;
  const held = heldByeCarry(view, sourceMatchUpId, participantId, drawPosition);
  if (!held || held.landing.entry.loserMatchUpId) return undefined;
  const { relays, landing } = held;
  // the award to the side opposite the carrier (`heldCarryAt`), nobody there yet: an unfed final side has no number
  const awarded = landing.entry.sides?.find((side) => side.sideNumber !== landing.sideNumber);
  if (awarded?.participantId || awarded?.bye) return undefined;
  return [
    // each relay's provenance cleared (`applyWithdrawnExits`)
    ...relays.flatMap(({ entry }): OutcomeOp[] => [
      { op: 'setSideExitProvenance', matchUpId: entry.matchUpId, announcedAs: 'withdrawProducedExits' },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ]),
    {
      op: 'setMatchUpResult',
      matchUpId: landing.entry.matchUpId,
      withdrawsCarry: true,
      matchUpStatus: TO_BE_PLAYED,
      announcedAs: reproduced ? 'withdrawProducedExits' : 'reconcileScoredTimes',
    },
    { op: 'setSideExitProvenance', matchUpId: landing.entry.matchUpId },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: landing.entry.matchUpId },
    ...(targets.loserStructureId && targets.loserStructureId !== targets.source.structureId
      ? [{ op: 'stampUpdatedAt' as const, entity: 'structure' as const, id: targets.loserStructureId }]
      : []),
  ];
}

/** C25: relabel or withdraw the existing carry, keeping each BYE and its positions intact. */
export function heldByeCarryCorrectionOps(args: ExitReasonArgs): OutcomeOp[] | undefined {
  const { view, request, write, direction } = args;
  const { targets, existing } = view;
  const participantId = direction?.loser?.participantId;
  const drawPosition = targets.loserTargetDrawPosition;
  if (
    !retainedByeCarry(args) ||
    !request.matchUpId ||
    !write?.winningSide ||
    write.winningSide !== existing.winningSide ||
    !direction?.loser?.arrives ||
    !participantId ||
    !drawPosition ||
    targets.loserTargetSeat?.participantId !== participantId ||
    !targets.loserTargetSeat.opponentBye ||
    targets.loserMatchUpId === targets.winnerMatchUpId
  )
    return undefined;
  const held = heldByeCarry(view, request.matchUpId, participantId, drawPosition);
  if (!held) return undefined;
  const { relays, landing } = held;
  const entered = request.matchUpStatus;
  // v1 relabels only WALKOVER <-> DEFAULTED. A propagating retirement keeps even a DEFAULTED carry.
  if ((entered === RETIRED && request.flags.propagateRetirementAsExit) || entered === landing.entry.matchUpStatus)
    return [];
  // A carry across another loser link, or an award played on from, needs its complete onward program.
  if (landing.entry.loserMatchUpId) return undefined;
  const awarded = landing.entry.sides?.find((side) => side.sideNumber === landing.entry.winningSide);
  const release = awarded?.participantId ? releasedAward(view, landing.entry, awarded.drawPosition) : undefined;
  if (release === false) return undefined;
  const relabel = entered === WALKOVER || entered === DEFAULTED;
  const keys = new Map<string, string>();
  if (relabel) {
    for (const { entry, sideNumber } of [...relays, landing]) {
      const key = view.retainedReceiptKey?.(entry, sideNumber);
      if (!key) return undefined;
      keys.set(entry.matchUpId, key);
    }
  }
  // Each held landing has exactly one verified receipt. A relabel changes its statuses while keeping its feeder.
  const relabelledReceipt = ({ entry, sideNumber }: HeldCarryAt) => {
    const key = keys.get(entry.matchUpId);
    const receipt = entry.sideExitProvenance?.[sideNumber];
    if (key && receipt && (entered === WALKOVER || entered === DEFAULTED)) {
      return { [key]: { ...receipt, previousMatchUpStatus: entered, matchUpStatus: entered } };
    }
    return undefined;
  };
  const relayOps = relays.flatMap((relay): OutcomeOp[] => {
    const { entry } = relay;
    const provenance = relabelledReceipt(relay);
    return [
      ...(provenance
        ? [
            {
              op: 'mergeSideExitProvenance' as const,
              matchUpId: entry.matchUpId,
              provenance,
              announcedAs: 'progressExitStatus' as const,
            },
          ]
        : [
            {
              op: 'setSideExitProvenance' as const,
              matchUpId: entry.matchUpId,
              announcedAs: 'relabelLoserExit' as const,
            },
          ]),
      { op: 'stampUpdatedAt', entity: 'matchUp', id: entry.matchUpId },
    ];
  });
  const provenance = relabelledReceipt(landing);
  const releaseOps: OutcomeOp[] =
    release && !relabel
      ? [
          {
            op: 'setMatchUpDrawPositions',
            matchUpId: release.matchUpId,
            drawPositions: release.drawPositions,
            releasedDrawPosition: awarded?.drawPosition,
          },
          { op: 'stampUpdatedAt', entity: 'matchUp', id: release.matchUpId },
        ]
      : [];
  return [
    ...releaseOps,
    ...relayOps,
    {
      op: 'setMatchUpResult',
      matchUpId: landing.entry.matchUpId,
      withdrawsCarry: true,
      matchUpStatus: relabel ? entered : TO_BE_PLAYED,
      ...(relabel
        ? {
            // a relabel keeps a pending carry pending: a winner only where the seat opposite is held
            ...(opposedAt(landing) ? { winningSide: (3 - landing.sideNumber) as 1 | 2 } : {}),
            ...(entered === WALKOVER ? { resetsScore: true, score: blankScore() } : {}),
          }
        : { announcedAs: 'reconcileScoredTimes' as const }),
    },
    { op: 'setSideExitProvenance', matchUpId: landing.entry.matchUpId, provenance },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: landing.entry.matchUpId },
    ...(release && relabel && awarded?.drawPosition
      ? [
          {
            op: 'setMatchUpDrawPositions' as const,
            matchUpId: release.matchUpId,
            drawPositions: [...release.drawPositions, awarded.drawPosition].sort((a, b) => a - b),
          },
          { op: 'stampUpdatedAt' as const, entity: 'matchUp' as const, id: release.matchUpId },
        ]
      : []),
    ...(targets.loserStructureId && targets.loserStructureId !== targets.source.structureId
      ? [{ op: 'stampUpdatedAt' as const, entity: 'structure' as const, id: targets.loserStructureId }]
      : []),
  ];
}

/**
 * Where the carried exit lands, as the index holds it: the loser's matchUp, or, past a BYE (RULE 1), the matchUp the
 * carrier goes on into (`findAdvancementMatchUp`: the one holding their position), which must hold no codes or
 * provenance of its own. Then the side the carrier is on, whether that matchUp links its loser on, and, where a
 * participant stands opposite (RULE 3), the next matchUp they go on into. v1's nested write directs that winner
 * (`directParticipants` → `directWinner`), so it is planned only into a matchUp of the same structure that is
 * `TO_BE_PLAYED` with no result, BYE or provenance, and a seat to take: there the arrival records no provenance (it is
 * outside the exit cascade) and nothing more follows.
 */
function carriedLanding(view: OutcomeView): CarriedLanding | undefined {
  const { loserMatchUpId, loserTargetDrawPosition, loserTargetSeat, loserThroughBye, loserByePassage } = view.targets;
  if (!loserTargetSeat?.opponentBye) return landingAt(view, loserMatchUpId, loserTargetDrawPosition);
  return passedLanding(view, loserMatchUpId, loserTargetDrawPosition, loserThroughBye, loserByePassage);
}

/**
 * RULE 1: the carrier on `drawPosition` opposite a BYE in `byeMatchUpId` passes it, and any BYE-held matchUps past it
 * (`ByePassage`), each recording the carry beside its BYE, into the clean matchUp beyond, where the exit lands; or, the
 * passage ending in the structure's last round, the carry stops there
 */
function passedLanding(
  view: OutcomeView,
  byeMatchUpId: string | undefined,
  drawPosition: number | undefined,
  through?: ThroughBye,
  passage?: ByePassage,
): CarriedLanding | undefined {
  const relays: { matchUpId: string; sideNumber: 1 | 2 }[] = [];
  // the carrier's position stands in each BYE matchUp passed (`byePassage` read it there)
  for (const matchUpId of [byeMatchUpId, ...(passage?.byes ?? [])]) {
    const sideNumber = sideOf(indexed(view, matchUpId), drawPosition);
    if (matchUpId && sideNumber) relays.push({ matchUpId, sideNumber });
  }
  const beyond = through ?? passage?.through;
  const last = relays[relays.length - 1];
  if (!beyond)
    return passage
      ? { ...last, carriesOn: false, opponentHeld: false, relays, ends: true, passes: relays.length }
      : undefined;
  const landing = landingAt(view, beyond.matchUpId, drawPosition, { beyondBye: true });
  return landing ? { ...landing, relays, beyond, passes: relays.length + 1 } : undefined;
}

// The carry's landing (`landingAt`, `passedLanding`, `levelLanding`) and the held exit's landing (`heldLoser`,
// `heldLanding`, `heldAward`, `heldBeyond` in `byeChain.ts`) read the same geometry through `indexed`, `sideOf` and
// `onwardFrom`, and the sharing ends there.
// They mirror two v1 paths with different rules: the carry reads the carrier's side off the hydrated matchUp and
// awards an empty side (`progressExitStatus` RULE 2); the held exit reads `feedRound ? 1 : side`, leaves an empty
// side pending and asks the other feeder (`carryExitOnward`). The carry admits a BYE relay on its shape alone
// (`byePassage`); the held exit refuses one holding a winner, score, codes or provenance. A landing that links its
// loser on is required to go deeper by the carry and refused by `heldAward`, and the held join derives its side from
// positions an earlier op places. Do not fold these into one reader: a shared body needs a family argument.
/** a carried exit's landing at a matchUp, the carrier on `drawPosition`: their side, who is opposite, and what follows */
function landingAt(
  view: OutcomeView,
  matchUpId: string | undefined,
  drawPosition: number | undefined,
  { beyondBye }: { beyondBye?: boolean } = {},
): CarriedLanding | undefined {
  const entry = indexed(view, matchUpId);
  const sideNumber = sideOf(entry, drawPosition);
  if (!entry || !sideNumber) return undefined;
  if (beyondBye && (holdsReasons(entry) || Object.keys(entry.sideExitProvenance ?? {}).length)) return undefined;
  const opponent = entry.sides?.find((side) => side.sideNumber === 3 - sideNumber);
  const landing: CarriedLanding = {
    opponentHeld: !!opponent?.participantId || !!opponent?.bye,
    carriesOn: !!entry.loserMatchUpId,
    matchUpId: entry.matchUpId,
    passes: 1,
    sideNumber,
  };
  if (!opponent?.participantId || opponent.bye || !opponent.drawPosition) return landing;
  const standing = view.targets.loserMatchUpCarryHeld && entry.matchUpId === view.targets.loserMatchUpId;
  const receiver = carryReceiver(view, entry);
  if (!receiver) return undefined;
  if (!receiver.winnerMatchUpId) return landing;
  // An omitted winner ID can hide an advance that already happened. Replacing a BYE or a
  // carried award leaves the beneficiary there. Placing them again can undo an independent result.
  if (!entry.winnerMatchUpId) {
    const next = indexed(view, receiver.winnerMatchUpId);
    if (
      next &&
      next.structureId === entry.structureId &&
      next.drawPositions?.filter((position) => position === opponent.drawPosition).length === 1 &&
      next.sides?.some(
        (side) => side.drawPosition === opponent.drawPosition && side.participantId === opponent.participantId,
      )
    )
      return landing;
  }
  const onward = onwardFrom(view, receiver, opponent.drawPosition, { standing });
  return onward ? { ...landing, onward } : undefined;
}

/**
 * Saved draws can omit just this winner ID. Read the receiver's round from the existing view.
 * Only a genuine last round has no onward edge. A conflicting ID, a hole in the bracket or a winner
 * sent across another link needs the recorded call. Never repair the stored match while planning.
 */
function carryReceiver(view: OutcomeView, entry: HydratedMatchUp): HydratedMatchUp | undefined {
  const { drawDefinition, inContextDrawMatchUps } = view;
  const { structureId, roundNumber, roundPosition, winnerMatchUpId } = entry;
  if (!drawDefinition || !inContextDrawMatchUps || !roundNumber || !roundPosition) return undefined;
  const edges = claimEdges({ drawDefinition, inContextDrawMatchUps }, entry);
  if (!edges.targetMatchUps || edges.targetLinks.winnerTargetLink) return undefined;
  const next = edges.targetMatchUps.winnerMatchUp;
  if (winnerMatchUpId && winnerMatchUpId !== next?.matchUpId) return undefined;
  if (!next) {
    const later = inContextDrawMatchUps.some(
      (m) => m.structureId === structureId && !m.matchUpTieId && (m.roundNumber ?? 0) > roundNumber,
    );
    return later ? undefined : entry;
  }
  if (
    !next.matchUpId ||
    inContextDrawMatchUps.some(
      (m) =>
        m !== next &&
        m.structureId === structureId &&
        !m.matchUpTieId &&
        m.roundNumber === next.roundNumber &&
        m.roundPosition === next.roundPosition,
    )
  )
    return undefined;
  return winnerMatchUpId ? entry : { ...entry, winnerMatchUpId: next.matchUpId };
}

/** Resolve each loser-link level against the same view. A fresh resolver is used for every
 * admission check and emission; its index is never shared between those calls. */
function continuationFor(
  view: OutcomeView,
  first: CarriedLanding,
  status: MatchUpStatusUnion,
  origin: Partial<FrameLineage> = {},
  participantId?: string,
  directLoserSeat?: CarryFrame['directLoserSeat'],
) {
  const chain = view.targets.carryLevels;
  if (first.carriesOn && (!chain || chain.bounded || chain.levels[0]?.fromMatchUpId !== first.matchUpId))
    return undefined;
  const terminal = (
    landing: CarriedLanding,
    source: Partial<FrameLineage>,
    directSeat?: CarryFrame['directLoserSeat'],
  ) =>
    landing.converged
      ? {
          convergence: convergenceOps(
            view,
            { ...landing.converged, directLoserSeat: directSeat },
            status,
            source.sourceMatchUpId,
            source.previousMatchUpStatus,
          ),
        }
      : {};
  let index = 0;
  return carriedContinuation(
    view,
    status,
    { kind: 'carry', landing: first, lineage: origin, directLoserSeat, ...terminal(first, origin, directLoserSeat) },
    () => {
      const level = chain?.levels[index++];
      const landing = level && levelLanding(view, level, status);
      if (!level || !landing || (landing.opponentHeld && !landing.onward)) return undefined;
      const lineage = { sourceMatchUpId: level.fromMatchUpId, previousMatchUpStatus: status };
      return {
        kind: 'carry',
        landing,
        lineage,
        directLoserSeat: level.directLoserSeat,
        ...terminal(landing, lineage, level.directLoserSeat),
        ...(participantId
          ? { assignment: { structureId: level.structureId, drawPosition: level.drawPosition, participantId } }
          : {}),
      };
    },
    SETTLE_PASS_LIMITS.exitLevels,
  );
}

/** where the exit lands at one further level of the walk, as the first level's landing is read; undefined where v1's */
function levelLanding(view: OutcomeView, level: CarryLevel, carried: MatchUpStatusUnion): CarriedLanding | undefined {
  if (level.linkCondition || !level.seat?.free) return undefined;
  const { matchUpId, drawPosition, record } = level;
  // RULE 1 at this level: a BYE opposite, which the carrier passes into a clean matchUp beyond, where the exit lands, or
  // on through the BYE-held matchUps past it (`passage`)
  if (level.seat.opponentBye) {
    if (level.matchUpStatus !== BYE || (!level.through && !level.passage)) return undefined;
    if (!record || record.provenance || record.reasons) return undefined;
    return passedLanding(view, matchUpId, drawPosition, level.through, level.passage);
  }
  // RULE 4 at this level: a carried exit standing there was awarded to the carrier's seat; the two converge
  const converged = convergenceAt(view, matchUpId, drawPosition, carried, level.walk);
  if (converged) {
    if (!record || record.reasons) return undefined;
    return { ...converged, carriesOn: false, opponentHeld: false, passes: 1, converged };
  }
  if (level.matchUpStatus !== TO_BE_PLAYED || level.hasResult || level.carriesExit) return undefined;
  if (!record || record.provenance || record.reasons) return undefined;
  return landingAt(view, matchUpId, drawPosition);
}

/** Immediate propagation: the first origin is the source's newly written status;
 * subsequent levels carry the exit from the landing the participant just lost. */
function carriedOps(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  loser?: DirectionPlan['loser'],
): { relay: OutcomeOp[]; landing: OutcomeOp[] } {
  const first = carriedLanding(view);
  if (!first || !loser?.exit) return { relay: [], landing: [] };
  return (
    continuationFor(
      view,
      first,
      loser.exit,
      {
        sourceMatchUpId: request.matchUpId,
        previousMatchUpStatus: write.matchUpStatus as MatchUpStatusUnion,
      },
      loser.participantId,
      view.targets.directLoserSeat,
    ) ?? { relay: [], landing: [] }
  );
}

/**
 * Under `propagateExitStatus`, an awarded waiting exit's loser carries the exit across their link (`waitingLoser`):
 * written where they land, a matchUp nobody else stands in and which sends no loser on. Undefined where the carry
 * would reach further.
 */
export function crossingCarryOps(
  view: OutcomeView,
  write: MatchUpWrite,
  crossing: OutcomeOp[],
  propagates?: boolean,
): OutcomeOp[] | undefined {
  const award = crossing.length && propagates ? waitingExitArrival(view, write) : undefined;
  if (!award?.loser) return [];
  const first = landingAt(view, award.loser.matchUpId, award.loser.drawPosition);
  const direct = view.targets.waitingLoserSeat?.direct;
  if (!first || first.carriesOn || first.opponentHeld || !direct) return undefined;
  const origin = { sourceMatchUpId: award.entry.matchUpId, previousMatchUpStatus: award.matchUpStatus };
  const carried = continuationFor(view, first, award.matchUpStatus, origin, undefined, direct);
  if (!carried || carried.relay.length) return undefined;
  // v1's settle pass writes the carry after the call's own results are announced in context
  return carried.landing.map((op): OutcomeOp =>
    op.op === 'setMatchUpResult' ? { ...op, settlesAfterAwards: true } : op,
  );
}

/**
 * The carried exit's ops: the loser's own arrival carrying it, or, the same winner relabelled an exit, the loser
 * where they already stand (`relabelCarryReason`), whom the direction does not place again
 */
export function carriedFor(
  view: OutcomeView,
  args: PlanArgs,
  loser?: DirectionPlan['loser'],
): { relay: OutcomeOp[]; landing: OutcomeOp[] } {
  const write = args.write as MatchUpWrite;
  const correctedBye = heldByeCarryCorrectionOps(args);
  if (correctedBye) return { relay: [], landing: correctedBye };
  if (loser?.arrives) return carriedOps(view, args.request, write, loser);
  const relabelled =
    reentersWinner(view, args.route, write) ||
    relabelsWhereWinnerStands(view, args.route, write) ||
    args.route === 'swap'
      ? args.direction?.loser
      : undefined;
  if (relabelled?.withdrawn) return { relay: [], landing: withdrawnOps(view) };
  if (!relabelled?.exit) return { relay: [], landing: [] };
  // the same exit entered again leaves the carry as it is: v1 writes the matchUp alone
  if (view.targets.loserMatchUpCarryHeld && view.targets.loserMatchUpStatus === relabelled.exit)
    return { relay: [], landing: [] };
  const carried = carriedOps(view, args.request, write, relabelled);
  // relabelLoserExit withdraws the existing carry before carrying the replacement label again.
  const firstResult = carried.landing.find((op) => op.op === 'setMatchUpResult');
  const landing = carried.landing.map((op): OutcomeOp =>
    op === firstResult && op.op === 'setMatchUpResult' && view.targets.loserMatchUpCarryHeld
      ? { ...op, withdrawsCarry: true }
      : op,
  );
  // nobody is placed, so no op names the loser's structure (`structureStamps`): v1's notice for the matchUp the carry
  // writes stamps it (`modifyMatchUpNotice`)
  const structureId = view.targets.loserStructureId;
  const stamp: OutcomeOp[] =
    structureId && structureId !== view.targets.source.structureId
      ? [{ op: 'stampUpdatedAt', entity: 'structure', id: structureId }]
      : [];
  return { relay: carried.relay, landing: [...landing, ...stamp] };
}

/** the seat opposite the carry holds somebody */
function opposedAt({ entry, sideNumber }: HeldCarryAt): boolean {
  const opposite = entry.sides?.find((side) => side.sideNumber === 3 - sideNumber);
  return !!(opposite?.participantId || opposite?.qualifier);
}

/** the awarded exit carried on with its loser: where it was itself carried here, whatever this call's flag says */
function forwardCarryOps(
  view: OutcomeView,
  entry: HydratedMatchUp,
  seat: CrossingSeat,
  propagates?: boolean,
): OutcomeOp[] | undefined {
  const origins = Object.values(entry.sideExitProvenance ?? {});
  const carried = origins.length === 1 && origins[0]?.sourceMatchUpId !== entry.matchUpId;
  if (!propagates && !carried) return [];
  const status = entry.matchUpStatus as MatchUpStatusUnion;
  const first = seat.seat?.opponentBye
    ? passedLanding(view, seat.matchUpId, seat.drawPosition, seat.through, seat.passage)
    : landingAt(view, seat.matchUpId, seat.drawPosition);
  if (!first || first.opponentHeld) return undefined;
  const origin = { sourceMatchUpId: entry.matchUpId, previousMatchUpStatus: status };
  const continued = continuationFor(view, { ...first, carriesOn: false }, status, origin, undefined, seat.direct);
  if (!continued) return undefined;
  // v1's settle pass writes the carry after the call's own results are announced in context
  return [...continued.relay, ...continued.landing].map((op): OutcomeOp =>
    op.op === 'setMatchUpResult' ? { ...op, settlesAfterAwards: true } : op,
  );
}

/** the last matchUp of the structure a position already stands in, advanced there while its seat was empty */
function furthestHolding(view: OutcomeView, structureId: string, drawPosition: number): HydratedMatchUp | undefined {
  return view.inContextDrawMatchUps
    ?.filter((matchUp) => matchUp.structureId === structureId && matchUp.drawPositions?.includes(drawPosition))
    .reduce<HydratedMatchUp | undefined>(
      (last, matchUp) => ((matchUp.roundNumber ?? 0) > (last?.roundNumber ?? 0) ? matchUp : last),
      undefined,
    );
}

/**
 * v1 places a BYE on a seat and takes it back out. The BYE writes the furthest matchUp the position stands in
 * (`furthestHolding`), and a score left there goes. Nothing else of the two writes is left.
 */
function reservedFurthestOps(view: OutcomeView, structureId: string, drawPosition: number): OutcomeOp[] {
  const furthest = furthestHolding(view, structureId, drawPosition);
  if (!furthest) return [];
  const { matchUpId } = furthest;
  return [
    { op: 'setMatchUpBye', matchUpId },
    ...(furthest.matchUpStatus === BYE ? [] : [{ op: 'clearMatchUpBye', matchUpId, drawPosition } as OutcomeOp]),
  ];
}

/** what v1 writes as the award is made, and what its forward settle writes after */
type Crossing = { reserve: OutcomeOp[]; settle: OutcomeOp[] };

/**
 * The awarded exit's loser sent across to a free seat opposite a BYE: they take the seat and go on through the BYE (RULE
 * 1), the carry recorded beside each BYE passed and landing, pending, in the matchUp beyond.
 */
function passedCrossingOps(
  view: OutcomeView,
  entry: HydratedMatchUp,
  seat: CrossingSeat,
  participantId: string,
  propagates?: boolean,
): Crossing | undefined {
  if (seat.matchUpStatus !== BYE) return undefined;
  const beyond = seat.through ?? seat.passage?.through;
  if (!beyond && !seat.passage) return undefined;
  const carry = forwardCarryOps(view, entry, seat, propagates);
  if (!carry) return undefined;
  const { structureId, drawPosition } = seat;
  const settle: OutcomeOp[] = [
    { op: 'assignPosition', structureId, drawPosition, participantId },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: seat.matchUpId },
    ...reservedFurthestOps(view, structureId, drawPosition),
    ...(beyond
      ? [
          {
            op: 'setMatchUpDrawPositions',
            matchUpId: beyond.matchUpId,
            drawPositions: beyond.drawPositions,
          } as OutcomeOp,
          { op: 'stampUpdatedAt', entity: 'matchUp', id: beyond.matchUpId } as OutcomeOp,
        ]
      : []),
    ...carry,
  ];
  return { reserve: [], settle };
}

/** the seat past the crossing is free: opposite a BYE that stands, or with nobody opposite in a matchUp linking nothing on */
function furtherSeatFree(view: OutcomeView, further?: WinnerLoserSeat): boolean {
  const matchUp = indexed(view, further?.matchUpId);
  if (!further?.seat?.free || !matchUp || further.linkCondition || further.hasResult) return false;
  const { opponentBye, opponentHeld } = further.seat;
  if (further.matchUpStatus !== (opponentBye ? BYE : TO_BE_PLAYED) || (opponentHeld && !opponentBye)) return false;
  if (!opponentBye) return !matchUp.loserMatchUpId && !matchUp.winnerMatchUpId;
  const furthest = furthestHolding(view, further.structureId, further.drawPosition);
  return furthest?.matchUpStatus === BYE || furthest?.matchUpStatus === TO_BE_PLAYED;
}

/**
 * An exit waiting in the structure the call's loser is fed to is awarded to them as they arrive, and v1's forward
 * settle then sends the exit's own loser across the next link (`settleForwardConsequences`, `owedLoser`). v1 first
 * reserves that seat with a BYE as the award is made, which advances the position opposite and reaches the seat the
 * landing's own loser link feeds; the settle pass takes each back out, places the loser, and carries the exit on where
 * it was itself carried. Planned onto a free seat opposite a BYE (`passedCrossingOps`), or of a matchUp to be played with
 * nobody opposite, nothing standing beyond it and a further seat free (`furtherSeatFree`). The arrival may be awarded the
 * exit waiting in the next matchUp too, whose loser crosses in the same way. Empty where the plan awards no such exit;
 * undefined where it does and a crossing is not this shape.
 */
export function forwardCrossingOps(
  view: OutcomeView,
  ops: OutcomeOp[],
  ownMatchUpId?: string,
  propagates?: boolean,
): Crossing | undefined {
  const awards = ops.flatMap((op) =>
    op.op === 'setMatchUpDrawPositions' && op.awardedSide && op.matchUpId !== ownMatchUpId
      ? [{ entry: indexed(view, op.matchUpId), awardedSide: op.awardedSide }]
      : [],
  );
  const { loserMatchUpId, linkedWaitingLoserSeat, linkedOnwardLoserSeat } = view.targets;
  const first = awards[0]?.entry;
  if (!first?.loserMatchUpId || first.matchUpId !== loserMatchUpId) return { reserve: [], settle: [] };
  const crossing: Crossing = { reserve: [], settle: [] };
  const reached = new Set<string>();
  for (const { entry, awardedSide } of awards) {
    // an award whose matchUp links no loser sends nobody on
    if (entry && !entry.loserMatchUpId) continue;
    const onward = entry?.matchUpId === first.winnerMatchUpId ? linkedOnwardLoserSeat : undefined;
    const one =
      entry &&
      awardCrossing(
        view,
        entry,
        awardedSide,
        entry === first ? linkedWaitingLoserSeat : onward,
        carriesOn(entry, propagates),
      );
    if (!one) return undefined;
    const matchUpIds = [...one.reserve, ...one.settle].flatMap((op) => ('matchUpId' in op && op.matchUpId) || []);
    // two losers sent into one matchUp meet there: v1's
    if (matchUpIds.some((matchUpId) => reached.has(matchUpId))) return undefined;
    matchUpIds.forEach((matchUpId) => reached.add(matchUpId));
    crossing.reserve.push(...one.reserve);
    crossing.settle.push(...one.settle);
  }
  return crossing;
}

/** one award's loser sent across its matchUp's loser link */
function awardCrossing(
  view: OutcomeView,
  entry: HydratedMatchUp,
  awardedSide: number,
  seat?: CrossingSeat,
  propagates?: boolean,
): Crossing | undefined {
  if (view.draw.luckyBased || view.isTeam || !seat?.direct) return undefined;
  const status = entry.matchUpStatus;
  const loser = entry.sides?.find((side) => side.sideNumber === 3 - awardedSide);
  if ((status !== WALKOVER && status !== DEFAULTED) || !loser?.participantId || loser.bye) return undefined;
  if (seat.linkCondition || seat.foreignProducedSeat || seat.hasResult || !seat.seat?.free) return undefined;
  if (view.targets.seededParticipantIds?.includes(loser.participantId)) return undefined;
  return seat.seat.opponentBye
    ? passedCrossingOps(view, entry, seat, loser.participantId, propagates)
    : reservedCrossingOps(view, entry, seat, loser.participantId, propagates);
}

/** the crossing onto a seat with nobody opposite: v1's BYE placed there first, then taken back out for the loser */
function reservedCrossingOps(
  view: OutcomeView,
  entry: HydratedMatchUp,
  seat: CrossingSeat,
  participantId: string,
  propagates?: boolean,
): Crossing | undefined {
  const landing = indexed(view, seat.matchUpId);
  if (!landing || seat.seat?.opponentHeld || seat.matchUpStatus !== TO_BE_PLAYED) return undefined;
  const { structureId, matchUpId, drawPosition } = seat;
  const others = (landing.drawPositions ?? []).filter((position) => position && position !== drawPosition);
  const beyond = indexed(view, landing.winnerMatchUpId);
  const standingBeyond = (beyond?.drawPositions ?? []).filter(Boolean) as number[];
  if (others.length > 1 || standingBeyond.length > 1 || beyond?.winningSide) return undefined;
  const further = seat.beyond;
  if (landing.loserMatchUpId && !furtherSeatFree(view, further)) return undefined;
  const carry = forwardCarryOps(view, entry, seat, propagates);
  if (!carry) return undefined;
  const stamp = (id: string): OutcomeOp => ({ op: 'stampUpdatedAt', entity: 'matchUp', id });
  const advanced = beyond && others.length === 1 ? { matchUpId: beyond.matchUpId, drawPosition: others[0] } : undefined;
  const reached = landing.loserMatchUpId && further ? further : undefined;
  // a BYE already opposite the further seat: its matchUp is a BYE before, during and after
  const keepsBye = !!reached?.seat?.opponentBye;
  // the BYEs are placed as the award is made, before the arrival's own assignment is announced
  const reserve: OutcomeOp[] = [
    { op: 'assignBye', structureId, drawPosition, byeFromPropagation: true },
    { op: 'setMatchUpBye', matchUpId },
    stamp(matchUpId),
    ...(advanced
      ? [
          {
            op: 'setMatchUpDrawPositions',
            matchUpId: advanced.matchUpId,
            drawPositions: [...standingBeyond, advanced.drawPosition].sort((one, other) => one - other),
            advancesThroughBye: true,
          } as OutcomeOp,
          stamp(advanced.matchUpId),
        ]
      : []),
    ...(reached
      ? [
          {
            op: 'assignBye',
            structureId: reached.structureId,
            drawPosition: reached.drawPosition,
            byeFromPropagation: true,
          } as OutcomeOp,
          ...(keepsBye
            ? reservedFurthestOps(view, reached.structureId, reached.drawPosition)
            : [{ op: 'setMatchUpBye', matchUpId: reached.matchUpId } as OutcomeOp]),
          stamp(reached.matchUpId),
        ]
      : []),
  ];
  const settle: OutcomeOp[] = [
    { op: 'withdrawBye', structureId, drawPosition },
    { op: 'clearMatchUpBye', matchUpId, drawPosition },
    stamp(matchUpId),
    ...(advanced
      ? [
          {
            op: 'setMatchUpDrawPositions',
            matchUpId: advanced.matchUpId,
            drawPositions: standingBeyond,
            // beside a standing position v1's removal names the BYE it follows; alone, the release
            ...(standingBeyond.length
              ? { withdrawnByePosition: drawPosition }
              : { releasedDrawPosition: advanced.drawPosition }),
          } as OutcomeOp,
          stamp(advanced.matchUpId),
        ]
      : []),
    ...(reached
      ? [
          {
            op: 'withdrawBye',
            structureId: reached.structureId,
            drawPosition: reached.drawPosition,
            announcesAssignments: false,
          } as OutcomeOp,
          ...(keepsBye
            ? []
            : [
                {
                  op: 'clearMatchUpBye',
                  matchUpId: reached.matchUpId,
                  drawPosition: reached.drawPosition,
                } as OutcomeOp,
              ]),
          stamp(reached.matchUpId),
        ]
      : []),
    { op: 'assignPosition', structureId, drawPosition, participantId },
    ...carry,
  ];
  return { reserve, settle };
}
