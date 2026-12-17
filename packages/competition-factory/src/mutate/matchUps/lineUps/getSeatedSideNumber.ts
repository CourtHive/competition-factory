import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getDrawPositionSideNumber } from '@Query/matchUps/getDrawPositionSides';

// types
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';

/**
 * The side a participant holds in a matchUp, read off the positions as they now stand, or `undefined` where the
 * participant is not seated there. A line-up carried on with a team is written to this side: two positions sort
 * ascending, so past a round that feeds new positions in, the side is not told by where the team came from.
 */
export function getSeatedSideNumber({
  drawDefinition,
  participantId,
  structureId,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  participantId?: string;
  structureId?: string;
  matchUp: MatchUp;
}): number | undefined {
  if (!participantId || !structureId) return undefined;
  const held: (number | undefined)[] = matchUp.drawPositions ?? [];
  const { positionAssignments } = structureAssignedDrawPositions({ drawDefinition, structureId });
  const drawPosition = positionAssignments?.find(
    (assignment) => assignment.participantId === participantId && held.includes(assignment.drawPosition),
  )?.drawPosition;
  // stored `sides` can name the position a side held before: withheld, so that the positions answer
  return getDrawPositionSideNumber({
    matchUp: { ...matchUp, sides: undefined },
    drawDefinition,
    drawPosition,
    structureId,
  });
}
