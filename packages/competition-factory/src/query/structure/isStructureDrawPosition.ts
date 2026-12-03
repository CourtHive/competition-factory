import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';

// constants and types
import type { Structure } from '@Types/tournamentTypes';

/**
 * Whether `drawPosition` is one of the structure's own seats: one it holds a position assignment for, or one a matchUp
 * of the structure (or of a container's groups) lists. A seat with no assignment yet is still a seat when a matchUp
 * lists it (a lucky draw's), and a BYE placed there adds its assignment. A drawPosition that is neither is not in the
 * structure, so a placement there is refused rather than adding an assignment for a seat the structure does not have.
 */
export function isStructureDrawPosition({ structure, drawPosition }: { structure: Structure; drawPosition: number }) {
  const { positionAssignments } = getPositionAssignments({ structure });
  if (positionAssignments?.some((assignment) => assignment.drawPosition === drawPosition)) return true;
  const matchUps = [structure, ...(structuresOf(structure) ?? [])].flatMap((item) => matchUpsOf(item) ?? []);
  return matchUps.some((matchUp) => matchUp.drawPositions?.includes(drawPosition));
}
