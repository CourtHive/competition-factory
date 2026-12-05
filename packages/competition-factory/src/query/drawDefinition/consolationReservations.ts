import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getMappedStructureMatchUps } from '@Query/matchUps/getMatchUpsMap';
import { firstRoundFeedersWon } from '@Query/matchUp/firstRoundFeedersWon';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { findStructure } from '@Acquire/findStructure';
import { isAnyExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, MatchUp, PositionAssignment } from '@Types/tournamentTypes';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { MatchUpsMap } from '@Types/factoryTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

/**
 * One fed consolation seat whose `FIRST_MATCHUP` reservation disagrees with the draw.
 *
 * `expected: 'BYE'` — the reservation is owed (both first-round feeders of `matchUpId` hold a scored win) and the seat
 * holds no BYE. `expected: 'OPEN'` — the seat holds a propagated BYE (`byeFromPropagation`) that is no longer owed.
 */
export type ReservationSeat = {
  /** `targetStructureId|targetDrawPosition`, the key the settle pass and its prechecks read */
  key: string;
  expected: 'BYE' | 'OPEN';
  /** the structure the `FIRST_MATCHUP` link feeds from, and its undecided matchUp whose loser feeds the seat */
  structureId: string;
  matchUpId: string;
  /** the consolation structure, seat and matchUp the loser is fed into */
  targetStructureId: string;
  targetDrawPosition: number;
  targetMatchUpId?: string;
};

/**
 * THE `FIRST_MATCHUP` RESERVATION RULE, READ-ONLY: every fed consolation seat whose reservation the settle pass
 * (`reconcileConsolationReservations`) would place or withdraw, each decided as the pass decides it. A matchUp with two
 * drawPositions and no result owes a reservation when both its first-round feeders hold a scored win and its loser's
 * seat holds no BYE (`propagateConsolationBye`), and has a stale one when they do not and the seat holds a propagated
 * BYE; a matchUp a correction left with one drawPosition has a stale one when its feeders, asked by `winnerMatchUpId`, do
 * not both hold a scored win (`withdrawStaleReservation`).
 *
 * Shared by the pass's detector (`findReservationWork`), the v1 settle precheck, v2's has-work predicate and the
 * integrity scan (`getDrawInconsistencies`), so the repair and the report cannot disagree about which seat is wrong.
 */
export function findReservationSeats({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
}): ReservationSeat[] {
  const seats: ReservationSeat[] = [];
  const links = (drawDefinition.links ?? []).filter((link) => link.linkCondition === FIRST_MATCHUP);
  for (const link of links) {
    const { structureId, roundNumber } = link.source ?? {};
    const structure = findStructure({ drawDefinition, structureId })?.structure;
    if (!structure || !structureId) continue;
    const positionAssignments = getPositionAssignments({ structure }).positionAssignments ?? [];
    const structureMatchUps = getMappedStructureMatchUps({ matchUpsMap, structureId });
    const open = structureMatchUps.filter(
      (matchUp: MatchUp) =>
        matchUp.roundNumber === roundNumber &&
        !matchUp.collectionId &&
        !matchUp.winningSide &&
        matchUp.matchUpStatus !== BYE &&
        !isAnyExit(matchUp.matchUpStatus),
    );
    for (const matchUp of open) {
      const seat = seatWork({
        matchUp,
        structureMatchUps,
        positionAssignments,
        inContextDrawMatchUps,
        drawDefinition,
        structureId,
      });
      if (seat) seats.push(seat);
    }
  }
  return seats;
}

/** THE PASS'S DETECTOR: the seats `findReservationSeats` finds, as `structureId|drawPosition` */
export function findReservationWork(params: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
}): string[] {
  return findReservationSeats(params).map((seat) => seat.key);
}

/** the seat one open matchUp's reservation would be placed in or withdrawn from, as the pass decides it; else undefined */
function seatWork({
  inContextDrawMatchUps,
  positionAssignments,
  structureMatchUps,
  drawDefinition,
  structureId,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  positionAssignments: PositionAssignment[];
  drawDefinition: DrawDefinition;
  structureMatchUps: MatchUp[];
  structureId: string;
  matchUp: MatchUp;
}): ReservationSeat | undefined {
  const targetData = positionTargets({ matchUpId: matchUp.matchUpId, inContextDrawMatchUps, drawDefinition });
  const { loserMatchUp, loserTargetDrawPosition } = targetData?.targetMatchUps ?? {};
  const { loserTargetLink } = targetData?.targetLinks ?? {};
  if (!loserMatchUp || loserTargetDrawPosition === undefined) return undefined;
  const seat = (
    getPositionAssignments({ drawDefinition, structureId: loserMatchUp.structureId }).positionAssignments ?? []
  ).find((assignment) => assignment.drawPosition === loserTargetDrawPosition);
  const reserved = !!seat?.bye && !!seat.byeFromPropagation;
  const found = (expected: ReservationSeat['expected']): ReservationSeat => ({
    key: `${loserMatchUp.structureId}|${loserTargetDrawPosition}`,
    targetStructureId: loserMatchUp.structureId,
    targetDrawPosition: loserTargetDrawPosition,
    targetMatchUpId: loserMatchUp.matchUpId,
    matchUpId: matchUp.matchUpId,
    structureId,
    expected,
  });
  const positions = (matchUp.drawPositions ?? []).filter(Boolean);
  if (positions.length === 2) {
    const isByeMatchUp = positionAssignments.some(
      (assignment) => assignment.bye && matchUp.drawPositions?.includes(assignment.drawPosition),
    );
    if (isByeMatchUp || loserTargetLink?.linkCondition !== FIRST_MATCHUP) return undefined;
    const won = firstRoundFeedersWon({ matchUps: structureMatchUps, drawPositions: positions });
    if (won && !seat?.bye) return found('BYE');
    return !won && reserved ? found('OPEN') : undefined;
  }
  if (!reserved) return undefined;
  const feederPositions = structureMatchUps
    .filter((feeder) => feeder.winnerMatchUpId === matchUp.matchUpId)
    .flatMap((feeder) => feeder.drawPositions ?? [])
    .filter(Boolean);
  if (feederPositions.length < 2) return undefined;
  return firstRoundFeedersWon({ matchUps: structureMatchUps, drawPositions: feederPositions })
    ? undefined
    : found('OPEN');
}
