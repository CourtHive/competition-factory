import { topLevelStructureId } from '@Mutate/notifications/drawNotifications';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import type { AbstainReason, DirectionPlan, MatchUpWrite, OutcomeRequest, OutcomeView, Route } from '../types';
import type { DrawDefinition, MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';
import {
  ABANDONED,
  AWAITING_RESULT,
  BYE,
  CANCELLED,
  COMPLETED,
  DEFAULTED,
  INCOMPLETE,
  IN_PROGRESS,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * Vocabulary the plan modules share: the route and status sets, the index readers (`indexed`, `sideOf`, `positionsOf`,
 * `onwardFrom`, `producedTarget`'s neighbours), the blank-score and clean-matchUp predicates, and the two ops every
 * family writes (`seatBye`, `structureStamps`). No shape logic lives here.
 */

export const REMOVE_DIRECTED: Route = 'remove-directed';
export const LINE_SCORE: Route = 'line-score';
export const DOUBLE_EXIT: Route = 'double-exit';
export const CLEAR_SCORE: Route = 'clear-score';
export const APPLY_VALUES: Route = 'apply-values';
export const RESULT_TO_DOUBLE_EXIT: Route = 'completed-to-double-exit';

/** Only the requested result and its propagation flags are present. */
export const bareResultRequest = (request: OutcomeRequest): boolean =>
  request.score === undefined &&
  request.matchUpFormat === undefined &&
  !request.statusReasons?.input.submitted &&
  !request.statusReasons?.input.clear &&
  request.carries?.notes === undefined &&
  request.carries?.schedule === undefined;

/**
 * A correction can read the group's standings before the new tally is written. A standalone structure
 * cannot feed a playoff. Keep the existing path for missing groups.
 */
export const feedsOnStandings = (view: OutcomeView): boolean =>
  !!view.draw.winRatio && !(view.draw.standsAlone || view.group);

// Only an optional, unnamed side can send an open position along a link.
export function openSource(view: OutcomeView) {
  return (
    !view.participants.requireForScoring && (!view.targets.sideParticipantIds[1] || !view.targets.sideParticipantIds[2])
  );
}

// afterNobodySentOn reopens the view. The stored match still says
// whether this is a correction before selection or a first entry.
export function unplacedDoubleExit(source?: HydratedMatchUp) {
  return !!source && !source.drawPositions && isDoubleExit(source.matchUpStatus);
}

// On an open path, "wait" keeps the call-off and records the receipt,
// "keep" allows an award through, and "release" checks for a vacancy.
export function calledOffArrival({
  carry,
  sameWinner,
  leaves,
  occupied,
}: {
  carry?: 'loser' | 'winner';
  sameWinner: boolean;
  leaves: boolean;
  occupied: boolean;
}) {
  // A team can briefly leave and retake its own seat in the same plan.
  if (carry === 'loser') return sameWinner || !leaves ? 'wait' : 'release';
  if (carry === 'winner') return sameWinner ? 'keep' : 'release';
  return occupied && !leaves ? 'wait' : 'release';
}

export function submittedExitReason(request: OutcomeRequest, { winningSide }: MatchUpWrite): string | undefined {
  return winningSide ? request.statusReasons?.input.submitted?.sideStatusCodes?.[3 - winningSide] : undefined;
}

export const LOCAL_ROUTES = new Set<Route>(['clear', CLEAR_SCORE, REMOVE_DIRECTED, 'only-score']);
/** the statuses written where the matchUp stands, sending nobody on: COMPLETED only where the write has no winner */
export const LOCAL_STATUSES = new Set<string | undefined>([
  IN_PROGRESS,
  SUSPENDED,
  AWAITING_RESULT,
  INCOMPLETE,
  ABANDONED,
  CANCELLED,
  COMPLETED,
  TO_BE_PLAYED,
]);
/**
 * a drawn result entered where nobody had won, in a structure that advances no winner (`noWinnerNeeded`): routed
 * `apply-values`, it is written where the matchUp stands and sends nobody on
 */
export const entersDrawnResult = (view: OutcomeView, route?: Route, write?: MatchUpWrite): boolean =>
  (route === APPLY_VALUES || route === 'team-round-robin') &&
  write?.matchUpStatus === COMPLETED &&
  !write.winningSide &&
  !view.existing.winningSide &&
  !isDoubleExit(view.existing.matchUpStatus);
export const SINGLE_EXITS = new Set<string | undefined>([WALKOVER, DEFAULTED, RETIRED]);
export const DIRECTED_STATUSES = new Set<string | undefined>([COMPLETED, ...SINGLE_EXITS]);

/**
 * a double exit asked for again (the `noop` route: the status it already holds, no winner). v1 treats it as
 * satisfied, not repeated (`attemptToSetMatchUpStatus`, `alreadyInRequestedDoubleExit`): it writes, stamps and announces
 * nothing, whatever score the call carries, and returns success. Planned as that: no ops.
 */
export function satisfiedDoubleExit(view: OutcomeView, request: OutcomeRequest, route?: Route): boolean {
  const { existing } = view;
  return (
    route === 'noop' &&
    isDoubleExit(existing.matchUpStatus) &&
    request.matchUpStatus === existing.matchUpStatus &&
    !existing.winningSide &&
    !request.winningSide
  );
}

/** the loser of a stored result: who holds the side the winner did not */
export function storedLoserId(view: OutcomeView): string | undefined {
  const winningSide = view.existing.winningSide;
  return winningSide ? view.targets.sideParticipantIds[(3 - winningSide) as 1 | 2] : undefined;
}

/** the drawPosition the call's matchUp holds on a side (`sideDrawPositions`, keyed by side, not an array) */
export const sideDrawPosition = (view: OutcomeView, side: 1 | 2): number | undefined =>
  view.targets.sideDrawPositions[side];

/** the winning side's drawPosition already stands in the winner's target: what a stored winner directed */
export function heldInTarget(view: OutcomeView, winningSide: 1 | 2): boolean {
  const position = sideDrawPosition(view, winningSide);
  return !!position && !!view.targets.winner?.drawPositions.includes(position);
}

/**
 * Both sides of a correction are directed results: the write names a winner with a played or single-exit status, over
 * a stored one. The frame every correction detector opens with, for corrections and unwinds alike.
 */
export const directedBothSides = (
  view: OutcomeView,
  write?: MatchUpWrite,
): write is MatchUpWrite & { winningSide: number } =>
  !!write?.winningSide &&
  DIRECTED_STATUSES.has(write.matchUpStatus) &&
  DIRECTED_STATUSES.has(view.existing.matchUpStatus);

/** the match takes another status than the call names */
export function exitWriteIsV1s(request: OutcomeRequest, write: MatchUpWrite): boolean {
  return !!request.matchUpStatus && request.matchUpStatus !== write.matchUpStatus;
}

/** the direction names a decider, a produced exit or a convergence: more than a winner and a loser to place. */
export const directsElsewhere = (direction?: DirectionPlan): boolean =>
  !!direction?.decider || !!direction?.produced || !!direction?.converged;

/**
 * The winner's target as a clean next matchUp of the same structure holding the winning side's position: the reason it
 * is not, or undefined. Shared by the removal and the re-entered winner; each caller reads the missing target
 * its own way first.
 */
export function cleanWinnerTarget(
  view: OutcomeView,
  target: NonNullable<OutcomeView['targets']['winner']>,
  side: 1 | 2,
): AbstainReason | undefined {
  const { targets } = view;
  if (target.structureId !== targets.source.structureId) return 'link';
  if (target.hasBye || target.carriesExit || target.carriedStatuses.length || target.holdsResult) return 'cascade';
  if (target.matchUpStatus !== TO_BE_PLAYED) return 'route';
  if (!heldInTarget(view, side)) return 'route';
  return undefined;
}

export const hasRetainedRelay = (ops: OutcomeOp[]) =>
  ops.some((op) => op.op === 'setMatchUpResult' && !!op.retainedExitPlanned);

export const sideOf = (matchUp: HydratedMatchUp | undefined, drawPosition?: number) => {
  const sideNumber = matchUp?.sides?.find((side) => side.drawPosition === drawPosition)?.sideNumber;
  return sideNumber === 1 || sideNumber === 2 ? sideNumber : undefined;
};

export const indexed = (view: OutcomeView, matchUpId?: string) =>
  view.inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

/**
 * The stored winner's drawPosition stands in a LATER round than the next matchUp, which is not decided (no winner, no
 * exit, no BYE): an advance the factory never makes, held by converted records (record soak 2026-11-18, D6 and D7). v1's
 * removal takes the position out of every later round of the structure and resets a result it finds there
 * (`removeDirectedParticipants`); the planned removal takes back the next matchUp alone. So a call that takes the
 * winner away, or changes it, is v1's whole there (`abstainReason`: `winner`).
 */
export function winnerStandsPastUndecided(view: OutcomeView): boolean {
  const { existing, targets } = view;
  const { 1: first, 2: second } = targets.sideDrawPositions;
  const bySide = new Map([
    [1, first],
    [2, second],
  ]);
  const position = bySide.get(existing.winningSide ?? 0);
  const next = indexed(view, targets.winnerMatchUpId);
  if (!position || !next || next.structureId !== targets.source.structureId) return false;
  if (next.matchUpStatus === BYE || next.winningSide || isAnyExit(next.matchUpStatus)) return false;
  return !!view.inContextDrawMatchUps?.some(
    (matchUp) =>
      !matchUp.collectionId &&
      matchUp.structureId === next.structureId &&
      (matchUp.roundNumber ?? 0) > (next.roundNumber ?? 0) &&
      !!matchUp.drawPositions?.includes(position),
  );
}

/**
 * Where a participant awarded an exit goes on to, as v1's nested direction sends them (`directWinner`): their position
 * joins the next matchUp of the structure. Only a clean arrival: that matchUp is to be played with no winner, score,
 * provenance or BYE, and has a seat they do not already hold. Undefined otherwise.
 */
export function onwardFrom(
  view: OutcomeView,
  entry: HydratedMatchUp,
  drawPosition: number,
  { standing, heldNext }: { standing?: boolean; heldNext?: { matchUpId: string; drawPositions: number[] } } = {},
): { matchUpId: string; drawPositions: number[] } | undefined {
  const next = indexed(view, entry.winnerMatchUpId);
  // the next matchUp as an earlier write of this call leaves it (another BYE's chain sent a position there)
  const positions = heldNext && heldNext.matchUpId === next?.matchUpId ? heldNext.drawPositions : next?.drawPositions;
  const held = (positions ?? []).filter((position): position is number => !!position);
  // a held carry rewritten in place: the awardee already stands onward, and v1 re-announces them there
  const already = !!standing && held.includes(drawPosition) && held.length <= 2;
  const clean =
    !!next &&
    next.structureId === entry.structureId &&
    next.matchUpStatus === TO_BE_PLAYED &&
    !next.winningSide &&
    !next.score?.scoreStringSide1 &&
    !Object.keys(next.sideExitProvenance ?? {}).length &&
    !next.sides?.some((side) => side.bye) &&
    (already || (held.length < 2 && !held.includes(drawPosition)));
  if (!next || !clean) return undefined;
  return { matchUpId: next.matchUpId, drawPositions: already ? held : [...held, drawPosition].sort((a, b) => a - b) };
}

/** where an awarded position goes on: the next matchUp, the exit it is awarded there, and the matchUp beyond */
export type Onward = {
  matchUpId: string;
  drawPositions: number[];
  award?: { matchUpStatus: typeof WALKOVER | typeof DEFAULTED; side: 1 | 2 };
  beyond?: { matchUpId: string; drawPositions: number[] };
};

/**
 * Where the awarded participant goes on into a matchUp holding a BYE: their position joins it and goes on at once into
 * the matchUp beyond, as v1's assignment advances a position placed beside a BYE. Only a BYE nobody stands beside, with
 * no loser link, and an empty matchUp beyond that is to be played in the same structure.
 */
export function onwardThroughBye(view: OutcomeView, entry: HydratedMatchUp, drawPosition: number): Onward | undefined {
  const next = indexed(view, entry.winnerMatchUpId);
  if (!next || next.structureId !== entry.structureId || next.matchUpStatus !== BYE || next.loserMatchUpId)
    return undefined;
  const held = positionsOf(next);
  if (held.length !== 1 || held.includes(drawPosition) || next.winningSide) return undefined;
  if (Object.keys(next.sideExitProvenance ?? {}).length || next.sides?.some((side) => side.participantId))
    return undefined;
  const beyond = indexed(view, next.winnerMatchUpId);
  if (!beyond || beyond.structureId !== next.structureId || beyond.matchUpStatus !== TO_BE_PLAYED) return undefined;
  if (beyond.winningSide || beyond.score?.scoreStringSide1 || positionsOf(beyond).length) return undefined;
  if (Object.keys(beyond.sideExitProvenance ?? {}).length || beyond.sides?.some((side) => side.bye)) return undefined;
  return {
    matchUpId: next.matchUpId,
    drawPositions: [...held, drawPosition].sort((a, b) => a - b),
    beyond: { matchUpId: beyond.matchUpId, drawPositions: [drawPosition] },
  };
}

/**
 * Where the awarded participant goes on into a matchUp holding another double exit's pending exit beside a position
 * nobody stands on: they are awarded that exit too, as v1's nested assignment awards it, and go on again. Only a clean
 * arrival beyond (or the structure's last round). A position meeting a second double exit supplies no loser.
 */
export function onwardAward(
  view: OutcomeView,
  entry: HydratedMatchUp,
  drawPosition: number,
  earned = false,
): Onward | undefined {
  const next = indexed(view, entry.winnerMatchUpId);
  if (!next || next.structureId !== entry.structureId) return undefined;
  if (next.matchUpStatus !== WALKOVER && next.matchUpStatus !== DEFAULTED) return undefined;
  if (next.winningSide || !scoreless(next) || holdsReasons(next)) return undefined;
  if (next.sides?.some((side) => side.bye || side.participantId)) return undefined;
  const held = positionsOf(next);
  if (held.length > 1 || held.includes(drawPosition)) return undefined;
  const provenance = next.sideExitProvenance ?? {};
  const keys = Object.keys(provenance);
  const origin = provenance[Number(keys[0]) as 1 | 2];
  if (keys.length !== 1 || origin?.matchUpStatus !== next.matchUpStatus) return undefined;
  if (!isDoubleExit(origin.previousMatchUpStatus)) return undefined;
  if (next.loserMatchUpId) {
    if (!earned || held.length) return;
    const peer = pairedFeeder(view, entry);
    if (!peer || peer.winnerMatchUpId !== next.matchUpId || !sentByFeeder(peer, origin.sourceMatchUpId)) return;
  }
  const onward: Onward = {
    matchUpId: next.matchUpId,
    drawPositions: [...held, drawPosition].sort((a, b) => a - b),
    award: { matchUpStatus: next.matchUpStatus, side: (3 - Number(keys[0])) as 1 | 2 },
  };
  if (!next.winnerMatchUpId) return onward;
  const beyond = onwardFrom(view, next, drawPosition);
  return beyond ? { ...onward, beyond } : undefined;
}

/** The matchUp holds the arrival's position and one other, which nobody stands on */
export const standingOpposite = (entry: HydratedMatchUp, drawPosition: number): boolean => {
  const positions = positionsOf(entry);
  const others = positions.filter((position) => position !== drawPosition);
  if (others.length !== 1 || positions.length !== 2) return false;
  return !entry.sides?.find((side) => side.drawPosition === others[0])?.participantId;
};

/**
 * A loser fed across a link onto the seat opposite a participant whose exit was recorded before anybody stood beside
 * them (`waitingExitArrival`, on the loser's link): v1's `assignDrawPosition` awards the waiting exit to the arrival
 * and sends their position on. Only the one participant standing there, exactly one provenance entry that is not a
 * double exit's, no result, score, code on the arriving side or BYE, and a clean onward arrival (or the last round).
 * A further loser link needs the losing team's full continuation.
 */
function waitingLoserArrival(view: OutcomeView, entry: HydratedMatchUp, drawPosition: number) {
  if (entry.loserMatchUpId && (!view.isTeam || view.targets.carryLevels?.levels[0]?.fromMatchUpId !== entry.matchUpId))
    return undefined;
  if (entry.matchUpStatus !== WALKOVER && entry.matchUpStatus !== DEFAULTED) return undefined;
  if (entry.sides?.some((side) => side.bye)) return undefined;
  const positions = positionsOf(entry);
  const others = positions.filter((position) => position !== drawPosition);
  if (others.length !== 1) return undefined;
  const opposite = entry.sides?.find((candidate) => candidate.drawPosition === others[0]);
  const side = positions.includes(drawPosition)
    ? sideOf(entry, drawPosition)
    : opposite?.sideNumber && ((3 - opposite.sideNumber) as 1 | 2);
  if (!side || !opposite?.participantId || opposite.sideNumber !== 3 - side) return undefined;
  // The final keeps the waiting exit's reason. A further link still
  // needs the full projection to take that reason on with the loser.
  const otherReason =
    view.isTeam || entry.winnerMatchUpId || entry.loserMatchUpId
      ? holdsReasons(entry)
      : entry.matchUpStatusCode || entry.sideStatusCodes?.[side];
  if (entry.winningSide || !scoreless(entry) || otherReason) return undefined;
  const origins = Object.values(entry.sideExitProvenance ?? {});
  if (origins.length !== 1 || origins[0]?.matchUpStatus !== entry.matchUpStatus) return undefined;
  if (isDoubleExit(origins[0].previousMatchUpStatus)) return undefined;
  if (view.isTeam && !entry.sideExitProvenance?.[opposite.sideNumber]) return undefined;
  const standing = positions.includes(drawPosition) ? positions : [others[0], drawPosition].sort((a, b) => a - b);
  const award = {
    entry,
    matchUpStatus: entry.matchUpStatus as typeof WALKOVER,
    side: side as 1 | 2,
    drawPosition,
    standing,
  };
  if (!entry.winnerMatchUpId) return award;
  // While the exiting team travels down its own link, the winner
  // may also take the pending award of an independent double exit.
  const onward =
    onwardFrom(view, entry, drawPosition) ??
    (entry.loserMatchUpId && view.isTeam ? onwardAward(view, entry, drawPosition) : undefined);
  return onward ? { ...award, onward } : undefined;
}

/**
 * C29: a loser fed across a link onto the seat a double exit's produced exit stands pending beside (C19's award, on the
 * loser's link). v1's `assignDrawPosition` awards the held exit to the arrival (`applyPositionToMatchUp`) and the
 * position goes on (`advanceIntoWinnerMatchUp`). Only the free seat with nobody opposite, exactly one double-exit
 * provenance on the other side, no result, score, codes or BYE, and a clean onward matchUp (or the last round).
 */
export function producedLoserArrival(
  view: OutcomeView,
  loser?: DirectionPlan['loser'],
):
  | {
      entry: HydratedMatchUp;
      matchUpStatus: typeof WALKOVER;
      side: 1 | 2;
      drawPosition: number;
      standing?: number[];
      onward?: Onward;
    }
  | undefined {
  const { targets, existing } = view;
  const { loserMatchUpId, loserTargetDrawPosition: drawPosition, loserTargetSeat: seat } = targets;
  if (!loser?.arrives || loser.exit || loser.converged || loser.carriedPast || loser.bye || loser.withdrawn)
    return undefined;
  if (isDoubleExit(existing.matchUpStatus) || targets.loserLink?.linkCondition) return undefined;
  const entry = indexed(view, loserMatchUpId);
  if (!entry || !drawPosition || !seat?.free || seat.opponentBye) return undefined;
  // A TEAM award requires the waiting participant and their receipt.
  // A vacant seat left by a double exit cannot supply either.
  if (seat.opponentHeld) return waitingLoserArrival(view, entry, drawPosition);
  if (view.isTeam) return undefined;
  if (entry.matchUpStatus !== WALKOVER && entry.matchUpStatus !== DEFAULTED) return undefined;
  if (entry.winningSide || !scoreless(entry) || holdsReasons(entry)) return undefined;
  if (entry.sides?.some((side) => side.bye)) return undefined;
  const positions = positionsOf(entry);
  // a first round of the fed structure holds both its positions from the start: the other, fed by the double exit, is
  // nobody's, and stays
  const standing = standingOpposite(entry, drawPosition) ? positions : undefined;
  if (!standing && positions.some((position) => position !== drawPosition)) return undefined;
  const side = sideOf(entry, drawPosition);
  const provenance = entry.sideExitProvenance ?? {};
  const origin = side ? provenance[(3 - side) as 1 | 2] : undefined;
  if (!side || Object.keys(provenance).length !== 1 || origin?.matchUpStatus !== entry.matchUpStatus) return undefined;
  if (!isDoubleExit(origin.previousMatchUpStatus)) return undefined;
  const award = {
    entry,
    matchUpStatus: entry.matchUpStatus as typeof WALKOVER,
    side: side as 1 | 2,
    drawPosition,
    ...(standing ? { standing } : {}),
  };
  if (!entry.winnerMatchUpId) return award;
  const onward =
    onwardFrom(view, entry, drawPosition, { standing: true }) ??
    onwardThroughBye(view, entry, drawPosition) ??
    onwardAward(view, entry, drawPosition);
  return onward ? { ...award, onward } : undefined;
}

/**
 * A winner's next matchUp that was generated with no status at all (a lucky draw's later rounds, an adaptive draw's):
 * it holds no result, no BYE and no exit, and it is written to be played as the winner arrives.
 */
export function unstatusedTarget(target: NonNullable<OutcomeView['targets']['winner']>): boolean {
  return target.matchUpStatus === undefined && !target.holdsResult && !target.hasBye && !target.carriesExit;
}

// Filling the waiting team's other seat changes neither its played
// lines nor the director's decision to call the match off.
export const teamWaits = (matchUp?: HydratedMatchUp): boolean =>
  !!matchUp?.tieMatchUps &&
  !matchUp.winningSide &&
  (matchUp.matchUpStatus === IN_PROGRESS ||
    matchUp.matchUpStatus === CANCELLED ||
    matchUp.matchUpStatus === ABANDONED) &&
  !matchUp.sides?.some((side) => side.bye) &&
  matchUp.sides?.filter((side) => side.participantId).length === 1;

export const calledOffTeamWaits = (matchUp?: HydratedMatchUp) =>
  (matchUp?.matchUpStatus === CANCELLED || matchUp?.matchUpStatus === ABANDONED) && teamWaits(matchUp);

/** the waiting exit is the feeder's own, or one the feeder's BYE sent on, which records the same source */
const sentByFeeder = (feeder: HydratedMatchUp, sourceMatchUpId?: string): boolean =>
  !!sourceMatchUpId &&
  (feeder.matchUpId === sourceMatchUpId ||
    (feeder.matchUpStatus === BYE &&
      Object.values(feeder.sideExitProvenance ?? {}).some((entry) => entry?.sourceMatchUpId === sourceMatchUpId)));

// The winning position passes its BYE and takes the exit sent through the other one.
function throughReservedBye(view: OutcomeView, entry: HydratedMatchUp, drawPosition: number, side: 1 | 2) {
  if (!openSource(view) || view.targets.sideParticipantIds[side]) return;
  if (entry.structureId !== view.targets.source.structureId || !cleanByeHome(entry)) return;
  const held = positionsOf(entry);
  if (held.length !== 1 || held.includes(drawPosition)) return;
  const onward = onwardAward(view, entry, drawPosition);
  if (!onward?.award || onward.beyond) return;
  const final = indexed(view, onward.matchUpId);
  const peer = pairedFeeder(view, entry);
  if (!final || positionsOf(final).length || peer?.matchUpStatus !== BYE || peer.winnerMatchUpId !== final.matchUpId)
    return;
  const opposite = onward.award.side === 1 ? 2 : 1;
  if (!sentByFeeder(peer, final.sideExitProvenance?.[opposite]?.sourceMatchUpId)) return;
  return { entry, drawPosition, onward, throughBye: final, side: onward.award.side };
}

/**
 * C19: a winner arriving opposite a double exit's single produced exit, still pending. v1 awards the held exit to
 * the arrival, records their origin and sends them on. Only the empty arrival seat, exactly the paired feeder's
 * double-exit provenance, no result, score, codes or BYE, and a clean onward arrival (or the last round).
 */
export function pendingProducedArrival(view: OutcomeView, write: MatchUpWrite, chains = true) {
  // An unwind or a result already written on a rebuilt view has its own award program.
  if (view.existing.winningSide || isDoubleExit(view.existing.matchUpStatus)) return undefined;
  const { targets } = view;
  const entry = indexed(view, targets.winnerMatchUpId);
  const paired = pairedFeeder(view);
  const sourcePosition = targets.source.roundPosition;
  const source = view.inContextDrawMatchUps?.find(
    (matchUp) =>
      matchUp.structureId === targets.source.structureId &&
      matchUp.roundNumber === targets.source.roundNumber &&
      matchUp.roundPosition === sourcePosition,
  );
  const { winningSide } = write;
  if (winningSide !== 1 && winningSide !== 2) return;
  const drawPosition = source?.sides?.find((side) => side.sideNumber === winningSide)?.drawPosition;
  if (chains && entry?.matchUpStatus === BYE && drawPosition) {
    return throughReservedBye(view, entry, drawPosition, winningSide);
  }
  if (!entry || !drawPosition || !paired || !source || !sourcePosition || !paired.roundPosition) return undefined;
  if (entry.structureId !== targets.source.structureId || paired.winnerMatchUpId !== entry.matchUpId) return undefined;
  if (entry.matchUpStatus !== WALKOVER && entry.matchUpStatus !== DEFAULTED) return undefined;
  if (entry.winningSide || !scoreless(entry) || holdsReasons(entry)) return undefined;
  if (entry.sides?.some((side) => side.bye) || positionsOf(entry).length) return undefined;
  const side: 1 | 2 = sourcePosition < paired.roundPosition ? 1 : 2;
  const provenance = entry.sideExitProvenance ?? {};
  const origin = provenance[(3 - side) as 1 | 2];
  if (
    Object.keys(provenance).length !== 1 ||
    origin?.matchUpStatus !== entry.matchUpStatus ||
    !isDoubleExit(origin.previousMatchUpStatus) ||
    !sentByFeeder(paired, origin.sourceMatchUpId)
  )
    return undefined;
  if (!entry.winnerMatchUpId)
    return { entry, matchUpStatus: entry.matchUpStatus, drawPosition, side, sourceMatchUpId: source.matchUpId };
  // a second award on the way is planned by the callers that plan the waiting exit (`chains`)
  const earned = openSource(view) && !targets.sideParticipantIds[winningSide];
  const onward: Onward | undefined =
    onwardFrom(view, entry, drawPosition) ?? (chains ? onwardAward(view, entry, drawPosition, earned) : undefined);
  return onward
    ? {
        entry,
        matchUpStatus: entry.matchUpStatus,
        drawPosition,
        side,
        sourceMatchUpId: source.matchUpId,
        onward,
        earned,
      }
    : undefined;
}

/**
 * An exit entered before the second player arrives. A receipt identifies the player who exited, so their opponent
 * takes the award and advances. Without a receipt or a winner the status alone grants no award. The two players
 * meet here and neither advances.
 */
export function waitingExitArrival(view: OutcomeView, write: MatchUpWrite) {
  if (view.isTeam || view.existing.winningSide || isDoubleExit(view.existing.matchUpStatus)) return undefined;
  const { targets } = view;
  const entry = indexed(view, targets.winnerMatchUpId);
  const paired = pairedFeeder(view);
  const sourcePosition = targets.source.roundPosition;
  const drawPosition = write.winningSide ? sideDrawPosition(view, write.winningSide as 1 | 2) : undefined;
  if (!entry || !drawPosition || !paired?.roundPosition || !sourcePosition) return undefined;
  if (entry.structureId !== targets.source.structureId || paired.winnerMatchUpId !== entry.matchUpId) return undefined;
  if (entry.matchUpStatus !== WALKOVER && entry.matchUpStatus !== DEFAULTED) return undefined;
  if (entry.winningSide || !scoreless(entry) || holdsReasons(entry)) return undefined;
  if (entry.sides?.some((side) => side.bye)) return undefined;
  const positions = positionsOf(entry);
  const side: 1 | 2 = sourcePosition < paired.roundPosition ? 1 : 2;
  const opposite = entry.sides?.find((candidate) => candidate.sideNumber === 3 - side);
  if (positions.length !== 1 || positions[0] === drawPosition) return undefined;
  if (opposite?.drawPosition !== positions[0] || !opposite.participantId) return undefined;
  const origins = Object.values(entry.sideExitProvenance ?? {});
  const award = {
    entry,
    matchUpStatus: entry.matchUpStatus,
    side,
    drawPositions: [positions[0], drawPosition].sort((a, b) => a - b),
  };
  if (!origins.length && view.draw.standsAlone && paired.winningSide && !entry.loserMatchUpId) {
    // The index may omit an unresolved receipt. Check the stored match before reopening it.
    const stored = matchUpsOf(view.drawDefinition?.structures?.[0])?.find((m) => m.matchUpId === entry.matchUpId);
    const winner = paired.sides?.find((candidate) => candidate.sideNumber === paired.winningSide);
    const feeder = pairedFeeder(view, paired);
    if (!stored || stored.sideExitProvenance || winner?.drawPosition !== positions[0]) return undefined;
    if (!feeder || feeder.winnerMatchUpId !== entry.matchUpId || !write.matchUpStatus) return undefined;
    // Remember how the winner arrived. The receipt carries no exit into the reopened match.
    const key = feederReceiptKey('winner', feeder.structureId, feeder.matchUpId);
    const placementOrigin = {
      [key]: { sourceMatchUpId: feeder.matchUpId, previousMatchUpStatus: write.matchUpStatus },
    };
    return { ...award, side: undefined, loser: undefined, onward: undefined, placementOrigin };
  }
  if (origins.length !== 1 || origins[0]?.matchUpStatus !== entry.matchUpStatus) return undefined;
  if (isDoubleExit(origins[0].previousMatchUpStatus)) return undefined;
  // the exit's loser crosses the matchUp's loser link as the award is made
  const loser = entry.loserMatchUpId ? waitingLoser(view, opposite.participantId) : undefined;
  if (entry.loserMatchUpId && !loser) return undefined;
  if (!entry.winnerMatchUpId) return { ...award, loser, onward: undefined };
  const onward = onwardFrom(view, entry, drawPosition);
  return onward ? { ...award, loser, onward } : undefined;
}

/**
 * The awarded exit's loser crosses the matchUp's loser link: placed on a free seat of a matchUp to be played, and
 * nothing else written. The earlier writer reserved the seat with a BYE first and took it back out, stamping and
 * announcing matchUps it left unchanged; that is not reproduced. No link condition, no BYE opposite to go on through
 * and no seed to write; a lucky draw, whose pre-feed rounds send no loser on, stays v1's.
 */
function waitingLoser(view: OutcomeView, participantId: string) {
  const seat = view.targets.waitingLoserSeat;
  const landing = indexed(view, seat?.matchUpId);
  if (view.draw.luckyBased || !seat?.seat?.free || seat.seat.opponentBye) return undefined;
  if (seat.linkCondition || seat.foreignProducedSeat || !landing) return undefined;
  if (seat.hasResult || seat.matchUpStatus !== TO_BE_PLAYED) return undefined;
  if (view.targets.seededParticipantIds?.includes(participantId)) return undefined;
  return { structureId: seat.structureId, matchUpId: seat.matchUpId, drawPosition: seat.drawPosition, participantId };
}

// After a double exit sent nobody on, an unnamed winner still earns
// the local position. Its arrival can change which player won there.
export function openWinnerTarget(view: OutcomeView, request: OutcomeRequest) {
  const { targets } = view;
  const side = request.winningSide;
  if (
    view.line ||
    !openSource(view) ||
    targets.winnerLink ||
    (side !== 1 && side !== 2) ||
    targets.sideParticipantIds[side] ||
    !isDoubleExit(indexed(view, request.matchUpId)?.matchUpStatus)
  )
    return;
  const position = sideDrawPosition(view, side);
  const match = indexed(view, targets.winnerMatchUpId);
  if (
    position &&
    match &&
    match.structureId === targets.source.structureId &&
    !match.sides?.some((s) => s.bye || s.qualifier) &&
    !Object.keys(match.sideExitProvenance ?? {}).length &&
    positionsOf(match).length < 2 &&
    !positionsOf(match).includes(position)
  )
    return match;
  return undefined;
}

/** The winner's arrival resolves a produced or recorded exit in their next match. */
export const awardedArrival = (view: OutcomeView, write: MatchUpWrite): boolean =>
  !!pendingProducedArrival(view, write) || !!waitingExitArrival(view, write);

/** beside another position, the side a position takes: the numerically lower is side 1 */
export const lowerFirst = (positions: number[], drawPosition: number): 1 | 2 =>
  drawPosition === Math.min(...positions) ? 1 : 2;

/** the matchUp beside this one in its round, which feeds the other side of the same next matchUp */
export function pairedFeeder(
  view: OutcomeView,
  source: Partial<Pick<HydratedMatchUp, 'structureId' | 'roundNumber' | 'roundPosition'>> = view.targets.source,
): HydratedMatchUp | undefined {
  const { structureId, roundNumber, roundPosition } = source;
  if (!roundPosition) return undefined;
  const paired = roundPosition % 2 ? roundPosition + 1 : roundPosition - 1;
  return view.inContextDrawMatchUps?.find(
    (matchUp) =>
      matchUp.structureId === structureId && matchUp.roundNumber === roundNumber && matchUp.roundPosition === paired,
  );
}

/** the exit a loser carries across the link (`progressExitStatus`): a WALKOVER or DEFAULTED as itself, else a WALKOVER */
export const carriedStatus = (status?: string): MatchUpStatusUnion => (status === DEFAULTED ? DEFAULTED : WALKOVER);

/** the first reason this call is not a local write or first direction, or undefined when it is */
/** A blank score of its own: no two matchUps share one. */
export const blankScore = (): Score => ({ scoreStringSide1: '', scoreStringSide2: '' });
export const scoreless = (matchUp: HydratedMatchUp) =>
  !matchUp.score?.scoreStringSide1 && !matchUp.score?.scoreStringSide2 && !matchUp.score?.sets?.length;
export const unplaced = (matchUp: HydratedMatchUp) => !(matchUp.drawPositions ?? []).some(Boolean);
/**
 * a loser's home that is a BYE holding nothing else of a result: no winner, score, codes, side provenance or loser
 * link. The seven conjuncts `unwoundKeptOutOps` and `standingReservationSeat` share; each keeps its own seat and
 * structure walls
 */
export const cleanByeHome = (home: HydratedMatchUp | undefined): home is HydratedMatchUp =>
  !!home &&
  home.matchUpStatus === BYE &&
  !home.winningSide &&
  scoreless(home) &&
  !holdsReasons(home) &&
  !Object.keys(home.sideExitProvenance ?? {}).length &&
  !home.loserMatchUpId;
/**
 * a settle write v1's `reconcileScoredTimes` pass makes, announced after everything else: the one predicate the plan
 * modules share for it
 */
export const isSettleWrite = (op: OutcomeOp): op is Extract<OutcomeOp, { op: 'setMatchUpResult' }> =>
  op.op === 'setMatchUpResult' && op.announcedAs === 'reconcileScoredTimes';
export const undecided = (matchUp: HydratedMatchUp, loserLinked?: boolean) =>
  !matchUp.winningSide &&
  scoreless(matchUp) &&
  unplaced(matchUp) &&
  !holdsReasons(matchUp) &&
  (loserLinked || !matchUp.loserMatchUpId) &&
  !matchUp.sides?.some((side) => side.bye);

/**
 * v1's `removeDirectedBye` at a seat the unwind visits. Where the double exit placed a BYE (its own loser seat, and the
 * seat its produced exit left unfillable), the BYE is withdrawn, its matchUp is to be played again, and a position the
 * BYE sent on is taken back out of the next matchUp; planned where that BYE went no further (its matchUp links no loser
 * on, and the next matchUp is to be played with no result or provenance, and keeps a position). A seat further on holds nothing yet, and the
 * visit only announces its structure. Undefined for anything else.
 */
export const seatKey = ({ structureId, drawPosition }: { structureId?: string; drawPosition?: number }) =>
  `${structureId}:${drawPosition}`;

// The downstream walk treats a lone player beside an exit as a possible carry.
// With two positions, a winner and no receipt, the result was entered here.
export function enteredLoserExit(view: OutcomeView) {
  if (view.participants.requireForScoring || !view.existing.winningSide) return;
  const target = indexed(view, view.targets.loserMatchUpId);
  if (
    !target?.winningSide ||
    !isExit(target.matchUpStatus) ||
    Object.keys(target.sideExitProvenance ?? {}).length ||
    positionsOf(target).length !== 2 ||
    target.sides?.filter((side) => side.participantId).length !== 1
  )
    return;
  if (target.sides.some((side) => side.drawPosition && !side.participantId && !side.bye && !side.qualifier))
    return target.matchUpId;
  return undefined;
}

export const positionsOf = (matchUp: HydratedMatchUp | undefined) =>
  (matchUp?.drawPositions ?? []).filter((position): position is number => !!position);

/**
 * A matchUp an unwind writes back to be played, holding nothing of a result: to be played (or a BYE whose BYE this unwind
 * withdraws), no score, codes or provenance. Its positions stand: structural, or sent on by what the unwind takes back.
 */
export function unwoundClean(matchUp: HydratedMatchUp, withdrawn: Set<string>): boolean {
  const standing = matchUp.sides?.some(
    (side) =>
      !!side.bye && !withdrawn.has(seatKey({ structureId: matchUp.structureId, drawPosition: side.drawPosition })),
  );
  const toBePlayed = matchUp.matchUpStatus === TO_BE_PLAYED || (matchUp.matchUpStatus === BYE && !standing);
  return (
    toBePlayed && scoreless(matchUp) && !holdsReasons(matchUp) && !Object.keys(matchUp.sideExitProvenance ?? {}).length
  );
}

/** the stored winner entered again on the winner's route */
export function reentersWinner(view: OutcomeView, route: Route | undefined, write?: MatchUpWrite): boolean {
  return route === 'winner' && !view.line && !!write?.winningSide && write.winningSide === view.existing.winningSide;
}

/** a stored winner replaced by the other side on the winner's route */
export function changesWinner(view: OutcomeView, route: Route | undefined, write?: MatchUpWrite): boolean {
  return (
    route === 'winner' &&
    !view.line &&
    !!write?.winningSide &&
    !!view.existing.winningSide &&
    write.winningSide !== view.existing.winningSide
  );
}

/** a relabel where the winner already stands (the `apply-values` route, the same winner) */
export function relabelsWhereWinnerStands(view: OutcomeView, route: Route | undefined, write?: MatchUpWrite): boolean {
  return route === APPLY_VALUES && !!write?.winningSide && write.winningSide === view.existing.winningSide;
}

/** a cleared result taking back a winner it stored */
export function removesDirection(view: OutcomeView, route: Route | undefined, write: MatchUpWrite): boolean {
  // a line directs nothing: its targets are its dual's
  return route === REMOVE_DIRECTED && !view.line && !!view.existing.winningSide && !write.winningSide;
}

/** a seat filled with a propagated BYE and its matchUp a BYE (`assignDrawPositionBye`), the matchUp stamped */
export function seatBye(seat: { structureId: string; drawPosition: number; matchUpId: string }): OutcomeOp[] {
  return [
    {
      op: 'assignBye',
      structureId: seat.structureId,
      drawPosition: seat.drawPosition,
      byeFromPropagation: true,
      announcesAssignments: false,
    },
    { op: 'setMatchUpBye', matchUpId: seat.matchUpId },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: seat.matchUpId },
    { op: 'announcePositionAssignments', structureId: seat.structureId },
  ];
}

/**
 * each structure other than the call's whose assignments the ops change and announce, stamped once (F2 (i)): v1 stamps a
 * structure as it announces in it, so a BYE the round-1 loser cascade takes back quietly stamps nothing by itself (its
 * walk stamps the structures it announces matchUps in, `unwindWalk`, `cascadedSeatOps`)
 */
export function structureStamps(ops: OutcomeOp[], structureId: string, placementDraw?: DrawDefinition): OutcomeOp[] {
  const touched = new Set<string>();
  for (const op of ops) {
    // A directed placement can return a winner to their existing assignment in another structure.
    // Its match notice stamps the top-level owner even when no assignment there changes.
    if (placementDraw && op.op === 'setMatchUpDrawPositions') {
      const owner = topLevelStructureId(placementDraw, op.matchUpId);
      if (owner && owner !== structureId) touched.add(owner);
    } else if (
      (op.op === 'assignPosition' ||
        op.op === 'assignBye' ||
        op.op === 'announcePositionAssignments' ||
        (op.op === 'withdrawBye' && op.announcesAssignments !== false)) &&
      op.structureId !== structureId
    )
      touched.add(op.structureId);
  }
  return [...touched].map((id) => ({ op: 'stampUpdatedAt', entity: 'structure', id }));
}

/** C20: a first plain loser arrival through same-structure BYEs, ending cleanly or in the last round. */
export function plainByeArrival(view: OutcomeView, loser?: DirectionPlan['loser']) {
  const { targets, existing } = view;
  const passage = targets.loserByeTraversal;
  const drawPosition = targets.loserTargetDrawPosition;
  if (
    existing.winningSide ||
    isDoubleExit(existing.matchUpStatus) ||
    !loser?.arrives ||
    loser.exit ||
    loser.converged ||
    loser.carriedPast ||
    loser.bye ||
    loser.withdrawn ||
    !targets.loserTargetSeat?.free ||
    !targets.loserTargetSeat.opponentBye ||
    targets.loserThroughBye ||
    !passage ||
    !drawPosition
  )
    return undefined;
  const home = indexed(view, targets.loserMatchUpId);
  const chain = [home, ...passage.byes.map((id) => indexed(view, id))];
  for (const [index, entry] of chain.entries()) {
    const side = sideOf(entry, drawPosition);
    if (
      !entry ||
      !side ||
      entry.structureId !== targets.loserStructureId ||
      entry.matchUpStatus !== BYE ||
      entry.winningSide ||
      !scoreless(entry) ||
      holdsReasons(entry) ||
      Object.keys(entry.sideExitProvenance ?? {}).length ||
      entry.sides?.find((s) => s.sideNumber === side)?.participantId ||
      !entry.sides?.some((s) => s.sideNumber !== side && s.bye) ||
      (index && chain[index - 1]?.winnerMatchUpId !== entry.matchUpId)
    )
      return undefined;
  }
  const last = chain[chain.length - 1];
  if (!last) return undefined;
  if (passage.through) {
    const next = indexed(view, passage.through.matchUpId);
    if (!next || last.winnerMatchUpId !== next.matchUpId || next.structureId !== last.structureId) return undefined;
  } else if (last.winnerMatchUpId) return undefined;
  return { byes: passage.byes, through: passage.through };
}

/** C21: the old loser still holds an unconditional seat opposite a structural BYE. */
export function heldByeLoser(view: OutcomeView) {
  const { targets } = view;
  const drawPosition = targets.loserTargetDrawPosition;
  const participantId = storedLoserId(view);
  const record = targets.loserMatchUpRecord;
  if (
    !participantId ||
    !drawPosition ||
    targets.loserLink?.linkCondition ||
    targets.loserTargetSeat?.participantId !== participantId ||
    !targets.loserTargetSeat.opponentBye ||
    targets.loserMatchUpHasResult ||
    targets.loserMatchUpCarriesExit ||
    !record ||
    record.provenance ||
    record.reasons
  )
    return undefined;
  const passage = targets.loserThroughBye
    ? { byes: [] as string[], through: targets.loserThroughBye }
    : targets.loserByeTraversal;
  if (!passage) return undefined;
  const entry = indexed(view, targets.loserMatchUpId);
  const chain = [entry, ...passage.byes.map((id) => indexed(view, id))];
  for (const [index, matchUp] of chain.entries()) {
    const side = sideOf(matchUp, drawPosition);
    if (
      !matchUp ||
      !side ||
      matchUp.structureId !== targets.loserStructureId ||
      matchUp.matchUpStatus !== BYE ||
      matchUp.winningSide ||
      !scoreless(matchUp) ||
      holdsReasons(matchUp) ||
      Object.keys(matchUp.sideExitProvenance ?? {}).length ||
      matchUp.sides?.find((s) => s.sideNumber === side)?.participantId !== participantId ||
      !matchUp.sides?.some((s) => s.sideNumber !== side && s.bye) ||
      (index && chain[index - 1]?.winnerMatchUpId !== matchUp.matchUpId)
    )
      return undefined;
  }
  const last = chain[chain.length - 1];
  if (!entry || !last) return undefined;
  if (passage.through) {
    const next = indexed(view, passage.through.matchUpId);
    if (!next || last.winnerMatchUpId !== next.matchUpId || next.structureId !== last.structureId) return undefined;
  } else if (last.winnerMatchUpId) return undefined;
  return { ...passage, entry, drawPosition };
}

/** A plain loser arriving for the first time, or replacing the old loser on a correction (C20/C21). */
export function loserByeArrival(
  view: OutcomeView,
  loser: DirectionPlan['loser'] | undefined,
  route?: Route,
  write?: MatchUpWrite,
) {
  if (!loser?.arrives || loser.exit || loser.converged || loser.carriedPast || loser.bye || loser.withdrawn)
    return undefined;
  return plainByeArrival(view, loser) ?? (changesWinner(view, route, write) ? heldByeLoser(view) : undefined);
}

/** C22: a fresh single exit awards an unreached side; there is no winner participant to direct yet. */
export function unreachedWinner(view: OutcomeView, write: MatchUpWrite, direction?: DirectionPlan): boolean {
  const { existing, targets } = view;
  const side = write.winningSide;
  if (!direction || direction.winner || (side !== 1 && side !== 2)) return false;
  return (
    (write.matchUpStatus === WALKOVER || write.matchUpStatus === DEFAULTED) &&
    existing.matchUpStatus === TO_BE_PLAYED &&
    !existing.winningSide &&
    !existing.scoreHasValue &&
    !existing.carriedExit &&
    !existing.hasSideExitProvenance &&
    !holdsReasons(existing) &&
    !targets.sideParticipantIds[side] &&
    !!targets.sideParticipantIds[side === 1 ? 2 : 1]
  );
}

/**
 * BATCH 1 (A1): a winner crossing a winner link (DOUBLE_ELIMINATION's backdraw into the Main final) joins the matchUp
 * across it on the position they already hold in that structure (`winnerLinkPosition`). Owned where the matchUp is to
 * be played with no BYE, result or carried exit: v1's placement then writes its drawPositions and nothing more.
 */
export function linkedWinnerPosition(view: OutcomeView, write: MatchUpWrite): number | undefined {
  const target = view.targets.winner;
  const position = view.targets.winnerLinkPositions?.[write.winningSide as 1 | 2];
  if (!target || !position) return undefined;
  if (target.hasBye || target.holdsResult) return undefined;
  // A called-off dual with one team can receive the other team's
  // existing position across a link just as it can within a structure.
  if (target.matchUpStatus !== TO_BE_PLAYED && !calledOffTeamWaits(indexed(view, view.targets.winnerMatchUpId)))
    return undefined;
  if (target.carriesExit || target.carriedStatuses.length) return undefined;
  return position;
}

/**
 * BATCH 1 (A2): a final sending its winner and its loser to one Decider across its links (DOUBLE_ELIMINATION's Main
 * final). Owned on a first entry where the Decider is to be played and empty: the winner is assigned the seat v1 picks
 * (`winnerLinkSeat`), the loser the other, and the Decider is settled as the plan says (`planDecider`).
 */
export function deciderSeats(view: OutcomeView, write: MatchUpWrite, direction?: DirectionPlan) {
  const { targets, existing } = view;
  const target = targets.winner;
  const seat = targets.winnerLinkSeats?.[write.winningSide as 1 | 2];
  const loser = direction?.loser;
  if (!direction?.decider || direction.produced || direction.converged) return undefined;
  if (!direction.winner || !loser?.arrives || !target || !seat) return undefined;
  if (existing.winningSide || isDoubleExit(existing.matchUpStatus)) return undefined;
  if (target.matchUpStatus !== TO_BE_PLAYED || target.hasBye || target.holdsResult) return undefined;
  if (target.carriesExit || target.carriedStatuses.length) return undefined;
  if (loser.exit || loser.converged || loser.carriedPast || loser.withdrawn) return undefined;
  // both seats free: the winner is placed first, and the loser, their linked seat taken, takes the other (`placeLoser`)
  const [other, ...rest] = target.drawPositions.filter((position) => position !== seat.drawPosition);
  if (!other || rest.length || seat.unfilled !== 2) return undefined;
  if (targets.loserStructureId !== seat.structureId) return undefined;
  return { winner: seat, loserDrawPosition: other, decider: direction.decider };
}

/** the call writes a single exit that v1 would carry across a loser link (`directLoser`'s `validExitToPropagate`) */
export function propagatesSingleExit({ matchUpStatus, flags }: OutcomeRequest): boolean {
  if (!flags.propagateExitStatus) return false;
  return (
    matchUpStatus === WALKOVER ||
    matchUpStatus === DEFAULTED ||
    (matchUpStatus === RETIRED && flags.propagateRetirementAsExit)
  );
}
