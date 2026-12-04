// constants and types
import type { SeedAssignment, Structure } from '@Types/tournamentTypes';

/**
 * The seed assignment a structure holds for a participant, read from the structure's own `seedAssignments`. The one
 * lookup behind both `removeSeededParticipant`, which refuses a participant it does not find (NOT_FOUND), and
 * `positionActions`, which offers REMOVE_SEED only at a seat whose participant it finds.
 */
export function findParticipantSeedAssignment({
  participantId,
  structure,
}: {
  structure?: Pick<Structure, 'seedAssignments'>;
  participantId?: string;
}): SeedAssignment | undefined {
  return structure?.seedAssignments?.find((assignment) => assignment.participantId === participantId);
}
