import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';

// constants
import { RETIRED } from '@Constants/matchUpStatusConstants';

// types
import type { MatchUpStatusUnion, PositionAssignment, DrawDefinition, MatchUp } from '@Types/tournamentTypes';

/**
 * Whether `sideNumber` of `matchUp` holds somebody: a participant, or a qualifier placeholder reserved for one.
 *
 * A winner is set only where a seat is held: every single exit waits, with no winningSide, until somebody holds the seat
 * opposite it, so this one question replaces the produced/carried/loser-link distinctions the award to an empty seat
 * needed.
 */
export function seatHeld({
  positionAssignments,
  drawDefinition,
  structureId,
  sideNumber,
  matchUp,
}: {
  positionAssignments?: PositionAssignment[];
  drawDefinition: DrawDefinition;
  sideNumber: number;
  structureId: string;
  matchUp: MatchUp;
}): boolean {
  const drawPosition = getSideDrawPosition({
    matchUp: { ...matchUp, sides: undefined },
    drawDefinition,
    structureId,
    sideNumber,
  });
  if (!drawPosition) return false;
  const assignments =
    positionAssignments ??
    positionAssignmentsOf(drawDefinition.structures?.find((structure) => structure.structureId === structureId));
  const assignment = assignments?.find((candidate) => candidate.drawPosition === drawPosition);
  return !!(assignment?.participantId || assignment?.qualifier);
}

/** the seated predicate `deriveExitStateFromProvenance` takes, for a stored matchUp of `structureId` */
export function seatedIn(args: {
  positionAssignments?: PositionAssignment[];
  drawDefinition: DrawDefinition;
  structureId: string;
  matchUp: MatchUp;
}) {
  return (sideNumber: number) => seatHeld({ ...args, sideNumber });
}

/** an exit's award stands only where its winning seat holds somebody */
export function awardStands({
  rederived,
  positionAssignments,
  targetMatchUp,
  drawDefinition,
  structureId,
}: {
  rederived: { matchUpStatus: MatchUpStatusUnion; winningSide?: number };
  positionAssignments: PositionAssignment[];
  drawDefinition: DrawDefinition;
  targetMatchUp: MatchUp;
  structureId: string;
  retained?: unknown;
}): boolean {
  const { winningSide, matchUpStatus } = rederived;
  // a retirement is a played result between two participants, never an exit to an empty side: a seat it names that
  // empties for a moment (a linked loser replaced) keeps it
  if (!winningSide || matchUpStatus === RETIRED) return true;
  return seatHeld({
    positionAssignments,
    drawDefinition,
    structureId,
    sideNumber: winningSide,
    matchUp: targetMatchUp,
  });
}
