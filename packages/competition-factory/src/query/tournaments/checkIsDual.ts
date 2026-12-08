import type { Participant, PositionAssignment } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/participantConstants';

export function checkIsDual(tournamentRecord) {
  const teamParticipants = tournamentRecord.participants?.filter(
    ({ participantType }: Participant) => participantType === TEAM,
  );
  const twoTeams = teamParticipants?.length === 2;
  const event = tournamentRecord.events?.length === 1 && tournamentRecord.events[0];
  const drawDefinition = event?.drawDefinitions?.length === 1 && event.drawDefinitions[0];
  const structure = drawDefinition?.structures?.length === 1 && drawDefinition.structures[0];
  // a dual is two draw positions held by the two teams: empty positions are not a dual yet
  const teamIds = new Set(teamParticipants?.map(({ participantId }: Participant) => participantId));
  const positionAssignments: PositionAssignment[] | undefined = structure?.positionAssignments;
  const placedTeamIds = new Set(
    positionAssignments
      ?.map(({ participantId }) => participantId)
      .filter((id): id is string => !!id && teamIds.has(id)),
  );
  const twoDrawPositions = positionAssignments?.length === 2 && placedTeamIds.size === 2;

  return !!(event?.tieFormat && twoTeams && twoDrawPositions);
}
