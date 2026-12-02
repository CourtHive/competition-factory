import type { MatchUp, PositionAssignment, Structure } from '@Types/tournamentTypes';

/**
 * What a structure holds, read without asking which kind of structure it is.
 *
 * Narrow by member presence. Existing item structures may omit their discriminator.
 */
export function matchUpsOf(structure?: Structure): MatchUp[] | undefined {
  return structure && 'matchUps' in structure ? structure.matchUps : undefined;
}

export function positionAssignmentsOf(structure?: Structure): PositionAssignment[] | undefined {
  return structure && 'positionAssignments' in structure ? structure.positionAssignments : undefined;
}

export function structuresOf(structure?: Structure): Structure[] | undefined {
  return structure && 'structures' in structure ? structure.structures : undefined;
}
