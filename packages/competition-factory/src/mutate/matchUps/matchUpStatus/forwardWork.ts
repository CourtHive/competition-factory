import type { ExitWriter } from '@Mutate/matchUps/drawPositions/progressExitStatus';
import { withdrawPendingCarrier } from '@Mutate/matchUps/drawPositions/withdrawPendingCarrier';
import type { carryExitOnward } from '@Mutate/matchUps/matchUpStatus/carryExitOnward';
import { isPropagatedExit, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { advanceDrawPosition } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { removeDirectedLoser } from '@Mutate/matchUps/drawPositions/removeDirectedLoser';
import { buildTargetIndex, type TargetIndex } from '@Query/matchUp/targetIndex';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { directWinner } from '@Mutate/matchUps/drawPositions/directWinner';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { directLoser } from '@Mutate/matchUps/drawPositions/directLoser';
import { isFedLoserEligible } from '@Query/matchUp/isFedLoserEligible';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { isExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, Event, PositionAssignment, Tournament } from '@Types/tournamentTypes';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { LOSER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';

/** the warning `setMatchUpStatus` returns when the pass stopped at its bound with something still owed */
export const FORWARD_SETTLE_EXHAUSTED = 'FORWARD_SETTLE_EXHAUSTED';

export type SettleArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  propagateExitStatus?: boolean;
  writeExit?: ExitWriter;
  event?: Event;
};

// A read can find a missing placement without loading the exit writer.
// The caller supplies the carry function only when executing the action.
type Owed = { key: string; matchUpId: string; act: (carry: typeof carryExitOnward) => ResultType | undefined };

type Reading = {
  assignmentsOf: (structureId: string) => PositionAssignment[];
  byId: Map<string, HydratedMatchUp>;
  inContextDrawMatchUps: HydratedMatchUp[];
  /** `structureId|roundNumber` of every round a LOSER link leaves */
  loserRounds: Set<string>;
  /** LUCKY_DRAW or ADAPTIVE (`isLuckyBasedDraw`) */
  luckyBased: boolean;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  /**
   * a matchUp's targets as this reading holds them, to be read and not changed: the hydrated matchUps and the draw's
   * links themselves, found through one index of the reading
   */
  targetsOf: (matchUp: HydratedMatchUp) => ReturnType<typeof positionTargets>;
  done: Set<string>;
} & Omit<SettleArgs, 'drawDefinition'>;

/**
 * THE PASS'S DETECTOR: whether the draw owes a forward answer. The pass acts on each `findOwed` finds; v2's has-work
 * predicate (`outcome/settleWork.ts`) asks this of the working view, so the two cannot drift.
 */
export function hasForwardWork(params: SettleArgs & Hydrated): boolean {
  const { drawDefinition } = params;
  if (!drawDefinition) return false;
  return !!findOwed({ ...params, drawDefinition, done: new Set() });
}

/** a map and hydration of this draw already taken (the working view's), so none is taken here */
type Hydrated = { matchUpsMap?: MatchUpsMap; inContextDrawMatchUps?: HydratedMatchUp[] };

export function findAwardedLoser(
  params: SettleArgs & { drawDefinition: DrawDefinition; done: Set<string>; matchUpIds: Set<string> },
) {
  const { matchUpIds } = params;
  const reading = readingOf(params);
  return reading.inContextDrawMatchUps
    .filter(
      (matchUp) =>
        matchUpIds.has(matchUp.matchUpId) &&
        matchUp.sides &&
        !matchUp.collectionId &&
        !defersToDirector(reading, matchUp),
    )
    .map((matchUp) => owedLoser(reading, matchUp))
    .find(Boolean);
}

function readingOf(params: SettleArgs & Hydrated & { drawDefinition: DrawDefinition; done: Set<string> }): Reading {
  const { drawDefinition } = params;
  const matchUpsMap = params.matchUpsMap ?? getMatchUpsMap({ drawDefinition });
  const inContextDrawMatchUps =
    params.inContextDrawMatchUps ?? getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps ?? [];
  const assignments = new Map<string, PositionAssignment[]>();
  let targetIndex: TargetIndex | undefined;
  return {
    ...params,
    targetsOf: (matchUp) => {
      targetIndex ??= buildTargetIndex(inContextDrawMatchUps);
      return positionTargets({
        matchUpId: matchUp.matchUpId,
        inContextMatchUp: matchUp,
        asReferences: true,
        inContextDrawMatchUps,
        drawDefinition,
        targetIndex,
      });
    },
    byId: new Map(inContextDrawMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp])),
    assignmentsOf: (structureId) => {
      if (!assignments.has(structureId))
        assignments.set(structureId, getPositionAssignments({ drawDefinition, structureId }).positionAssignments ?? []);
      return assignments.get(structureId) ?? [];
    },
    luckyBased: isLuckyBasedDraw(drawDefinition.drawType),
    loserRounds: new Set(
      (drawDefinition.links ?? [])
        .filter((link) => link.linkType === LOSER)
        .map((link) => `${link.source.structureId}|${link.source.roundNumber}`),
    ),
    inContextDrawMatchUps,
    matchUpsMap,
  };
}

export function findOwed(
  params: SettleArgs & Hydrated & { drawDefinition: DrawDefinition; done: Set<string> },
): Owed | undefined {
  const reading = readingOf(params);
  for (const matchUp of reading.inContextDrawMatchUps) {
    if (matchUp.collectionId || !matchUp.sides) continue;
    if (reading.luckyBased || matchUp.matchUpType === TEAM) {
      // a lucky-based draw advances its own winners (`luckyDrawAdvancement`), and a dual's advancement carries its
      // team's lineUp: only their losers are asked here
      const owed = defersToDirector(reading, matchUp) ? undefined : owedLoser(reading, matchUp);
      if (owed) return owed;
      continue;
    }
    const owed =
      owedWinnerAdvance(reading, matchUp) ??
      owedReservation(reading, matchUp) ??
      owedLoser(reading, matchUp) ??
      owedCarrierReturn(reading, matchUp);
    if (owed) return owed;
  }
  return undefined;
}

/**
 * A lucky-based draw's pre-feed round (an odd number of matchUps) defers its advancement to the director, who picks the
 * lucky loser (`directParticipants`' `shouldAdvance`), so nothing is owed from it.
 */
function defersToDirector(reading: Reading, matchUp: HydratedMatchUp): boolean {
  if (!reading.luckyBased || !matchUp.roundNumber) return false;
  const roundMatchUpsCount = reading.inContextDrawMatchUps.filter(
    (other) => other.structureId === matchUp.structureId && other.roundNumber === matchUp.roundNumber,
  ).length;
  return roundMatchUpsCount % 2 !== 0;
}

const positionsOf = (matchUp?: HydratedMatchUp): number[] =>
  (matchUp?.sides ?? [])
    .map((side) => side?.drawPosition)
    .filter((drawPosition): drawPosition is number => !!drawPosition);

/** the next matchUp in the same structure, when it has a seat this matchUp has not already sent someone into */
function openNextMatchUp(reading: Reading, matchUp: HydratedMatchUp): HydratedMatchUp | undefined {
  const next = matchUp.winnerMatchUpId ? reading.byId.get(matchUp.winnerMatchUpId) : undefined;
  if (next?.structureId !== matchUp.structureId) return undefined;
  const held = positionsOf(next);
  if (held.length >= 2) return undefined;
  const own = positionsOf(matchUp);
  return held.some((drawPosition) => own.includes(drawPosition)) ? undefined : next;
}

/** the exit recorded at `sideNumber` came straight down its origin's winner or loser link, not relayed past a BYE */
function arrivedDirectly(reading: Reading, matchUp: HydratedMatchUp, sideNumber?: number): boolean {
  const entry = sideNumber ? matchUp.sideExitProvenance?.[sideNumber] : undefined;
  const origin = entry?.sourceMatchUpId ? reading.byId.get(entry.sourceMatchUpId) : undefined;
  return !!origin && (origin.winnerMatchUpId === matchUp.matchUpId || origin.loserMatchUpId === matchUp.matchUpId);
}

/** the position entered the structure in this matchUp's round: no earlier round of the structure holds it */
function isStructuralSeat(reading: Reading, matchUp: HydratedMatchUp, drawPosition: number): boolean {
  return !reading.inContextDrawMatchUps.some(
    (other) =>
      other.structureId === matchUp.structureId &&
      (other.roundNumber ?? 0) < (matchUp.roundNumber ?? 0) &&
      positionsOf(other).includes(drawPosition),
  );
}

function advanceSeat(reading: Reading, matchUp: HydratedMatchUp, drawPosition: number) {
  return () =>
    advanceDrawPosition({
      inContextDrawMatchUps: reading.inContextDrawMatchUps,
      tournamentRecord: reading.tournamentRecord,
      drawDefinition: reading.drawDefinition,
      drawPositionToAdvance: drawPosition,
      matchUpsMap: reading.matchUpsMap,
      matchUpId: matchUp.matchUpId,
      event: reading.event,
    });
}

/** question 1: a decided matchUp's winner stands in its next matchUp */
function owedWinnerAdvance(reading: Reading, matchUp: HydratedMatchUp): Owed | undefined {
  if (!matchUp.winningSide) return undefined;
  const next = openNextMatchUp(reading, matchUp);
  if (!next) return undefined;
  const winner = matchUp.sides?.find((side) => side.sideNumber === matchUp.winningSide);
  const drawPosition = winner?.drawPosition;
  const key = `winner:${matchUp.matchUpId}:${drawPosition}`;
  if (!drawPosition || reading.done.has(key)) return undefined;
  const seat = reading
    .assignmentsOf(matchUp.structureId)
    .find((assignment) => assignment.drawPosition === drawPosition);
  if (seat?.bye) return undefined;

  if (winner.participantId) {
    return { key, matchUpId: matchUp.matchUpId, act: () => directStandingWinner(reading, matchUp, drawPosition) };
  }

  const loser = matchUp.sides?.find((side) => side.sideNumber !== matchUp.winningSide);
  const emptySeatAdvances =
    isExit(matchUp.matchUpStatus) &&
    !seat?.participantId &&
    !loser?.participantId &&
    !loser?.bye &&
    arrivedDirectly(reading, matchUp, loser?.sideNumber) &&
    isStructuralSeat(reading, matchUp, drawPosition);
  return emptySeatAdvances
    ? { key, matchUpId: matchUp.matchUpId, act: advanceSeat(reading, matchUp, drawPosition) }
    : undefined;
}

function directStandingWinner(reading: Reading, matchUp: HydratedMatchUp, drawPosition: number) {
  const { inContextDrawMatchUps, drawDefinition } = reading;
  const targets = positionTargets({ matchUpId: matchUp.matchUpId, inContextDrawMatchUps, drawDefinition });
  if (targets.error) return targets;
  return directWinner({
    winnerMatchUpDrawPositionIndex: targets.targetMatchUps?.winnerMatchUpDrawPositionIndex,
    winnerTargetLink: targets.targetLinks?.winnerTargetLink,
    // `owedWinnerAdvance` found the open next matchUp of this structure: the winner target these targets name
    winnerMatchUp: targets.targetMatchUps.winnerMatchUp!,
    tournamentRecord: reading.tournamentRecord,
    sourceMatchUpStatus: matchUp.matchUpStatus,
    matchUpsMap: reading.matchUpsMap,
    sourceMatchUpId: matchUp.matchUpId,
    winningDrawPosition: drawPosition,
    projectedWinningSide: undefined,
    dualMatchUp: undefined,
    inContextDrawMatchUps,
    event: reading.event,
    drawDefinition,
  });
}

/** question 3: a pending exit beside one lone empty seat has advanced it, when its exit came straight from its origin */
function owedReservation(reading: Reading, matchUp: HydratedMatchUp): Owed | undefined {
  if (matchUp.winningSide || !isExit(matchUp.matchUpStatus)) return undefined;
  const held = positionsOf(matchUp);
  if (held.length !== 1 || !openNextMatchUp(reading, matchUp)) return undefined;
  const [drawPosition] = held;
  const key = `reservation:${matchUp.matchUpId}:${drawPosition}`;
  if (reading.done.has(key)) return undefined;
  const seat = reading
    .assignmentsOf(matchUp.structureId)
    .find((assignment) => assignment.drawPosition === drawPosition);
  if (seat?.participantId || seat?.bye) return undefined;
  const direct = [1, 2].some(
    (sideNumber) =>
      matchUp.sideExitProvenance?.[sideNumber]?.matchUpStatus && arrivedDirectly(reading, matchUp, sideNumber),
  );
  return direct ? { key, matchUpId: matchUp.matchUpId, act: advanceSeat(reading, matchUp, drawPosition) } : undefined;
}

/** question 2: a decided matchUp's losing participant stands in the structure its loser link targets */
function owedLoser(reading: Reading, matchUp: HydratedMatchUp): Owed | undefined {
  if (!matchUp.winningSide || !reading.loserRounds.has(`${matchUp.structureId}|${matchUp.roundNumber}`))
    return undefined;
  const loser = matchUp.sides?.find((side) => side.sideNumber !== matchUp.winningSide);
  const loserParticipantId = loser?.participantId;
  if (!loserParticipantId || loser.bye || !loser.drawPosition) return undefined;
  const key = `loser:${matchUp.matchUpId}:${loserParticipantId}`;
  if (reading.done.has(key)) return undefined;

  const { inContextDrawMatchUps, drawDefinition } = reading;
  const read = reading.targetsOf(matchUp);
  if (!read.targetMatchUps?.loserMatchUp || !read.targetLinks?.loserTargetLink) return undefined;
  const { loserMatchUp } = read.targetMatchUps;
  const { loserTargetLink } = read.targetLinks;
  const targetAssignments = reading.assignmentsOf(loserTargetLink.target.structureId);
  if (targetAssignments.some((assignment) => assignment.participantId === loserParticipantId)) return undefined;

  const sourceMatchUps = inContextDrawMatchUps.filter((other) => other.structureId === matchUp.structureId);
  if (!isFedLoserEligible({ sourceMatchUps, loserDrawPosition: loser.drawPosition, loserTargetLink })) return undefined;
  // a seat the loser can take, as `directLoser` reads availability: nobody there, or a BYE the cascade placed
  const targetPositions = positionsOf(loserMatchUp);
  const seatAvailable = targetAssignments.some(
    (assignment) =>
      targetPositions.includes(assignment.drawPosition) &&
      !assignment.participantId &&
      !assignment.qualifier &&
      (!assignment.bye || assignment.byeFromPropagation),
  );
  if (!seatAvailable) return undefined;

  // a carried exit that waited pending for this arrival goes on whatever this call's flag says
  const propagateExitStatus =
    reading.propagateExitStatus || (isPropagatedExit({ matchUp }) && !isRecordedHere(matchUp));
  const act = (carry: typeof carryExitOnward) => {
    // the writer is handed its own copies of the targets, as it always was
    const targets = positionTargets({ matchUpId: matchUp.matchUpId, inContextDrawMatchUps, drawDefinition });
    const directed = directLoser({
      loserMatchUpDrawPositionIndex: targets.targetMatchUps?.loserMatchUpDrawPositionIndex,
      propagateExitStatus,
      tournamentRecord: reading.tournamentRecord,
      sourceMatchUpStatus: matchUp.matchUpStatus,
      sourceWinningSide: matchUp.winningSide,
      winningSide: matchUp.winningSide,
      matchUpsMap: reading.matchUpsMap,
      sourceMatchUpId: matchUp.matchUpId,
      loserDrawPosition: loser.drawPosition,
      projectedWinningSide: undefined,
      dualMatchUp: undefined,
      inContextDrawMatchUps,
      loserTargetLink: targets.targetLinks?.loserTargetLink ?? loserTargetLink,
      loserMatchUp: targets.targetMatchUps?.loserMatchUp ?? loserMatchUp,
      event: reading.event,
      drawDefinition,
    });
    if (directed.error || !directed.context?.progressExitStatus) return directed;
    return carry({
      context: {
        loserMatchUp: reading.matchUpsMap.drawMatchUps.find((stored) => stored.matchUpId === loserMatchUp.matchUpId),
        sourceMatchUpStatus: matchUp.matchUpStatus,
        sourceWinningSide: matchUp.winningSide,
        matchUpsMap: reading.matchUpsMap,
        sourceMatchUpId: matchUp.matchUpId,
        loserParticipantId,
      },
      propagateExitStatus,
      writeExit: reading.writeExit,
      tournamentRecord: reading.tournamentRecord,
      drawDefinition,
      event: reading.event,
    });
  };
  return { key, matchUpId: matchUp.matchUpId, act };
}

/** question 4: a pending single exit's carrier does not stand in the structure its loser link targets */
function owedCarrierReturn(reading: Reading, matchUp: HydratedMatchUp): Owed | undefined {
  if (matchUp.winningSide || !isExit(matchUp.matchUpStatus)) return undefined;
  if (!reading.loserRounds.has(`${matchUp.structureId}|${matchUp.roundNumber}`)) return undefined;
  const carriers = (matchUp.sides ?? []).filter((side) => side?.participantId);
  if (carriers.length !== 1) return undefined;
  const carrierId = carriers[0].participantId;
  const key = `carrier:${matchUp.matchUpId}:${carrierId}`;
  if (reading.done.has(key)) return undefined;

  const { drawDefinition } = reading;
  const targets = reading.targetsOf(matchUp);
  const loserTargetLink = targets.targetLinks?.loserTargetLink;
  if (!targets.targetMatchUps?.loserMatchUp || !loserTargetLink) return undefined;
  const targetAssignments = reading.assignmentsOf(loserTargetLink.target.structureId);
  if (!targetAssignments.some((assignment) => assignment.participantId === carrierId)) return undefined;

  const stored = reading.matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
  if (!stored) return undefined;
  const act = () => {
    withdrawPendingCarrier({
      removeLoser: removeDirectedLoser,
      tournamentRecord: reading.tournamentRecord,
      matchUpsMap: reading.matchUpsMap,
      event: reading.event,
      matchUp: stored,
      drawDefinition,
    });
    return undefined;
  };
  return { key, matchUpId: matchUp.matchUpId, act };
}
