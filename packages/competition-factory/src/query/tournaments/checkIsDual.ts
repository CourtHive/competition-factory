import type { Participant } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/participantConstants';

export function checkIsDual(tournamentRecord) {
  const teamParticipants = tournamentRecord.participants?.filter(
    ({ participantType }: Participant) => participantType === TEAM,
  );
  const twoTeams = teamParticipants?.length === 2;
  const event = tournamentRecord.events?.length === 1 && tournamentRecord.events[0];
  const drawDefinition = event?.drawDefinitions?.length === 1 && event.drawDefinitions[0];
  const structure = drawDefinition?.structures?.length === 1 && drawDefinition.structures[0];
  // TODO(B10): Two unassigned draw positions count as a dual even when neither team occupies one.
  const twoDrawPositions = structure?.positionAssignments?.length === 2;

  return !!(event.tieFormat && twoTeams && twoDrawPositions);
}
