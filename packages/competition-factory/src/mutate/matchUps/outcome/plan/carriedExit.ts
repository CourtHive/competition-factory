import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { blankScore } from '@Mutate/matchUps/outcome/plan/planShared';
import { winnerPlayedOn } from '../../drawPositions/relabelLoserExit';
import { convergenceAt, convergenceOps } from './carriedConvergence';
import { claimEdges, holdsPosition } from './placementClaims';
import { carriedContinuation } from './carriedContinuation';
import { ensuredArrival, seatedLineUp } from './teamPlan';
import { freshByeCarry } from '../direction';
import { holdsReasons } from '../reasons';
import {
  APPLY_VALUES,
  SINGLE_EXITS,
  carriedStatus,
  indexed,
  onwardFrom,
  producedLoserArrival,
  reentersWinner,
  relabelsWhereWinnerStands,
  scoreless,
  sideOf,
  storedLoserId,
  submittedExitReason,
  waitingExitArrival,
} from './planShared';

// constants and types
import type { CarriedLanding, CarryFrame, FrameLineage } from './carriedContinuation';
import type { DrawDefinition, MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type {
  AbstainReason,
  ByePassage,
  CarryLevel,
  DirectionPlan,
  ExitReasonArgs,
  MatchUpWrite,
  OutcomeRequest,
  OutcomeView,
  PlanArgs,
  ThroughBye,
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

function withdrawnOps(view: OutcomeView, loserMatchUpId = view.targets.loserMatchUpId): OutcomeOp[] {
  const { loserStructureId, source } = view.targets;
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
export function retainedByeCarry(args: ExitReasonArgs): boolean {
  return args.route === APPLY_VALUES && carriesThroughBye(args);
}

function carriesThroughBye({ view, request }: ExitReasonArgs) {
  return !!(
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
  relabelling = false,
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
    // Only the carried side can keep a reason when its award changes label.
    (holdsReasons(entry) &&
      (!relabelling ||
        entry.matchUpStatus === BYE ||
        entry.matchUpStatusCode ||
        entry.sideStatusCodes?.[3 - sideNumber])) ||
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

// The lines now decide the same winner as the dual's exit. Only the
// single receipt on the losing team's seat can be taken back. An award
// already played on from stands as a result of its own.
export function talliedWithdrawal(view: OutcomeView, sourceId: string): OutcomeOp[] | undefined {
  const { loserMatchUpId, loserTargetDrawPosition } = view.targets;
  const entry = indexed(view, loserMatchUpId);
  const loser = storedLoserId(view);
  if (!entry || entry.loserMatchUpId || !loser || !loserTargetDrawPosition || entry.matchUpStatus === BYE) return;
  if (!heldCarryAt(entry, loser, sourceId, loserTargetDrawPosition)) return;
  const next = indexed(view, entry.winnerMatchUpId);
  const awarded = entry.sides?.find((side) => side.sideNumber === entry.winningSide);
  if (awarded?.drawPosition && next?.drawPositions?.includes(awarded.drawPosition)) {
    if (next.matchUpStatus !== TO_BE_PLAYED || next.winningSide || !scoreless(next)) return [];
    if (!releasedAward(view, entry, awarded.drawPosition)) return;
  }
  return withdrawnOps(view);
}

/** Follow the participant's already-held BYE passage to the single carried award it left. */
function heldByeCarry(
  view: OutcomeView,
  sourceMatchUpId: string,
  participantId: string,
  drawPosition: number,
  relabelling = false,
) {
  const { loserMatchUpId, loserStructureId } = view.targets;
  const relays: HeldCarryAt[] = [];
  const visited = new Set<string>();
  let entry = indexed(view, loserMatchUpId);
  while (entry && visited.size < SETTLE_PASS_LIMITS.exitLevels) {
    if (visited.has(entry.matchUpId) || entry.structureId !== loserStructureId) return undefined;
    visited.add(entry.matchUpId);
    const at = heldCarryAt(entry, participantId, sourceMatchUpId, drawPosition, relabelling);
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

/** Relabel or withdraw the carry where it stands, keeping the occupied positions along its path. */
export function heldCarryCorrectionOps(args: ExitReasonArgs): OutcomeOp[] | undefined {
  if (args.route === APPLY_VALUES) {
    const held = correctHeldCarry(args) ?? carriedPastAward(args);
    if (held) return held;
  }
  return isolatedByeReceipt(args);
}

// An older record can carry a loser past a walkover they already won.
// Withdraw at the feeder receipt one round on. The earlier award and
// its own loser link still belong to the opposite feeder.
function carriedPastAward({ view, request, write }: ExitReasonArgs) {
  const { targets, existing } = view;
  if (
    !request.matchUpId ||
    !request.flags.propagateExitStatus ||
    write?.matchUpStatus !== COMPLETED ||
    (existing.matchUpStatus !== WALKOVER && existing.matchUpStatus !== DEFAULTED) ||
    view.isTeam ||
    view.line ||
    write.winningSide !== existing.winningSide ||
    targets.loserMatchUpCarriesSourceExit
  )
    return;
  const seat = indexed(view, targets.loserMatchUpId);
  const player = storedLoserId(view);
  const pos = targets.loserTargetDrawPosition;
  if (
    !seat?.winningSide ||
    !player ||
    !pos ||
    seat.matchUpStatus !== WALKOVER ||
    seat.sides?.find((s) => s.sideNumber === seat.winningSide)?.participantId !== player ||
    seat.sideExitProvenance?.[3 - seat.winningSide]?.matchUpStatus !== WALKOVER ||
    targets.loserTargetSeat?.participantId !== player ||
    !holdsPosition(seat, player, pos)
  )
    return;
  const onward = indexed(view, seat.winnerMatchUpId);
  if (
    !onward?.winningSide ||
    onward.structureId !== seat.structureId ||
    onward.loserMatchUpId ||
    onward.matchUpStatus !== existing.matchUpStatus
  )
    return;
  const receipt = heldCarryAt(onward, player, request.matchUpId, pos);
  if (!receipt || !view.retainedReceiptKey?.(onward, receipt.sideNumber)) return;
  const award = onward.sides?.find((s) => s.sideNumber === onward.winningSide);
  if (!award?.participantId || !releasedAward(view, onward, award.drawPosition)) return;
  return withdrawnOps(view, onward.matchUpId);
}

// A direct receipt can survive on the BYE alone. Repair it without
// re-entering the player or changing the independent result beyond it.
function isolatedByeReceipt(args: ExitReasonArgs): OutcomeOp[] | undefined {
  const { view, request, route } = args;
  if (!carriesThroughBye(args) || (route !== APPLY_VALUES && route !== 'swap') || !request.matchUpId) return;
  const { targets, inContextDrawMatchUps } = view;
  const loser = storedLoserId(view);
  const pos = targets.loserTargetDrawPosition;
  const seat = indexed(view, targets.loserMatchUpId);
  if (
    !seat?.structureId ||
    !loser ||
    !pos ||
    !inContextDrawMatchUps ||
    targets.loserTargetSeat?.participantId !== loser ||
    !targets.loserTargetSeat.opponentBye
  )
    return;
  const held = heldCarryAt(seat, loser, request.matchUpId, pos);
  if (!held) return;
  const key = view.retainedReceiptKey?.(seat, held.sideNumber);
  const origin = seat.sideExitProvenance?.[held.sideNumber];
  if (!origin || !key || origin.previousMatchUpStatus !== origin.matchUpStatus) return;
  const landing = indexed(view, seat.winnerMatchUpId);
  const status = request.matchUpStatus;
  const remove =
    status === RETIRED && !request.flags.propagateRetirementAsExit && view.existing.matchUpStatus === COMPLETED;
  if (!remove && ((status !== WALKOVER && status !== DEFAULTED) || status === origin.matchUpStatus)) return;
  const others = inContextDrawMatchUps.filter(
    (m) => m.matchUpId !== seat.matchUpId && exitCarriedFrom({ matchUp: m, sourceMatchUpId: request.matchUpId }),
  );
  if (remove) {
    if (
      route !== APPLY_VALUES ||
      others.length ||
      !landing ||
      landing.sideExitProvenance ||
      landing.matchUpStatus !== WALKOVER ||
      !landing.winningSide ||
      landing.structureId !== seat.structureId ||
      !holdsPosition(landing, loser, pos)
    )
      return;
  } else if (landing) {
    // No other relay may still need to be corrected.
    if (
      others.length !== 1 ||
      others[0].matchUpId !== landing.matchUpId ||
      landing.matchUpStatus !== DOUBLE_WALKOVER ||
      !holdsPosition(landing, loser, pos)
    )
      return;
    const side = sideOf(landing, pos);
    const next = side && landing.sideExitProvenance?.[side];
    if (!next || next.sourceMatchUpId !== request.matchUpId || next.previousMatchUpStatus !== next.matchUpStatus)
      return;
    // A recorded result past the convergence fixes that award, even
    // when the intervening BYE now carries a different exit.
    if (
      next.matchUpStatus !== status &&
      (route !== 'swap' ||
        next.matchUpStatus !== origin.matchUpStatus ||
        !args.drawDefinition ||
        !winnerPlayedOn(landing, inContextDrawMatchUps, args.drawDefinition).playedOn)
    )
      return;
  } else if (seat.winnerMatchUpId || seat.loserMatchUpId || others.length) return;
  const provenance = remove
    ? undefined
    : { [key]: { ...origin, matchUpStatus: status, previousMatchUpStatus: status } };
  return [
    { op: 'setSideExitProvenance', matchUpId: seat.matchUpId, provenance, announcedAs: 'relabelLoserExit' },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: seat.matchUpId },
    { op: 'stampUpdatedAt', entity: 'structure', id: seat.structureId },
  ];
}

export function correctHeldCarry(args: ExitReasonArgs, relabelling = false): OutcomeOp[] | undefined {
  const { view, request, write, direction } = args;
  const { targets, existing } = view;
  const participantId = direction?.loser?.participantId;
  const drawPosition = targets.loserTargetDrawPosition;
  if (
    !carriesThroughBye(args) ||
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
  const held = heldByeCarry(view, request.matchUpId, participantId, drawPosition, relabelling);
  if (!held) return undefined;
  const { relays, landing } = held;
  const entered = request.matchUpStatus;
  // v1 relabels only WALKOVER <-> DEFAULTED. A propagating retirement keeps even a DEFAULTED carry.
  if ((entered === RETIRED && request.flags.propagateRetirementAsExit) || entered === landing.entry.matchUpStatus)
    return [];
  // A carry across another loser link, or an award played on from, needs its complete onward program.
  if (landing.entry.loserMatchUpId) return undefined;
  const awarded = landing.entry.sides?.find((side) => side.sideNumber === landing.entry.winningSide);
  const relabel = entered === WALKOVER || entered === DEFAULTED;
  // An award with a receipt of its own needs the onward label refreshed too.
  const downstream = indexed(view, landing.entry.winnerMatchUpId);
  const onward = Object.values(downstream?.sideExitProvenance ?? {}).some(
    (r) => r.sourceMatchUpId === landing.entry.matchUpId,
  );
  const release =
    (!relabel || onward) && awarded?.participantId
      ? releasedAward(view, landing.entry, awarded.drawPosition)
      : undefined;
  if (release === false) return undefined;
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
            { ...landing.converged, directLoserSeat: directSeat, reason: source.reason },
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
      const lineage = { sourceMatchUpId: level.fromMatchUpId, previousMatchUpStatus: status, reason: origin.reason };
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

// The loser of a standing award crosses the receiver's link. Its
// receipt names that receiver. The source dual's own loser is now
// the winner here, so neither its identity nor its lineup travels on.
export function awardedLoserOps(
  view: OutcomeView,
  drawDefinition: DrawDefinition,
  loser?: DirectionPlan['loser'],
): OutcomeOp[] | undefined {
  if (!view.isTeam || !view.targets.carryLevels?.levels.length) return [];
  const award = producedLoserArrival(view, loser);
  if (!award || !award.entry.loserMatchUpId) return [];
  const participantId = award.entry.sides?.find((side) => side.sideNumber === 3 - award.side)?.participantId;
  const chain = view.targets.carryLevels;
  if (!participantId || chain.bounded) return undefined;
  let index = 0;
  const next = (sourceMatchUpId: string): CarryFrame | undefined => {
    const level = chain.levels[index++];
    if (!level?.directLoserSeat || level.fromMatchUpId !== sourceMatchUpId) return;
    const { matchUpId, structureId, drawPosition } = level;
    const landing = levelLanding(view, level, award.matchUpStatus);
    const match = indexed(view, matchUpId);
    if (
      !landing ||
      !match ||
      landing.matchUpId !== matchUpId ||
      landing.converged ||
      (landing.opponentHeld && match.winnerMatchUpId && !landing.onward) ||
      match.sides?.filter((side) => side.drawPosition).length !== 2
    )
      return;
    if (!landing.ends) landing.ensuredSides = ensuredArrival(drawDefinition, match, drawPosition, participantId);
    return {
      kind: 'carry',
      landing,
      directLoserSeat: level.directLoserSeat,
      lineage: { sourceMatchUpId, previousMatchUpStatus: award.matchUpStatus },
      assignment: { structureId, drawPosition, participantId },
      lineUpOps: seatedLineUp(drawDefinition, match, drawPosition, participantId),
    };
  };
  const first = next(award.entry.matchUpId);
  if (!first) return undefined;
  const carried = carriedContinuation(view, award.matchUpStatus, first, (frame) => next(frame.landing.matchUpId));
  return carried?.landing;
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
        reason: submittedExitReason(request, write),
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
  const correctedBye = heldCarryCorrectionOps(args);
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
