import { matchUpsOf, positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';

// constants and types
import type { PositionAssignment, Structure } from '@Types/tournamentTypes';

/**
 * The stored assignment of one of a structure's seats, added when the seat has none.
 *
 * A seat is the structure's own when it holds an assignment for it or one of its matchUps lists it
 * (`isStructureDrawPosition`). A record can store a structure with fewer assignments than its matchUps list, an empty
 * array included. A placement on such a seat adds the assignment to the structure (or the container's group) whose
 * matchUps list it, as a BYE placed there does. A drawPosition the structure does not have gets nothing.
 */
export function structureSeat(structure: Structure, drawPosition: number): PositionAssignment | undefined {
  const members = [structure, ...(structuresOf(structure) ?? [])];
  for (const member of members) {
    const found = positionAssignmentsOf(member)?.find((assignment) => assignment.drawPosition === drawPosition);
    if (found) return found;
  }
  const owner = members.find(
    (member) =>
      !structuresOf(member)?.length && matchUpsOf(member)?.some((m) => m.drawPositions?.includes(drawPosition)),
  );
  if (!owner) return undefined;
  const seat: PositionAssignment = { drawPosition };
  const stored = owner as Structure & { positionAssignments?: PositionAssignment[] };
  stored.positionAssignments ??= [];
  stored.positionAssignments.push(seat);
  return seat;
}
