import { isCompetitorRole } from '@Helpers/participants/participantRoleOf';
import { findExtension } from '@Helpers/extensions/findExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { getAccessorValue } from '@Tools/getAccessorValue';
import { addNotice } from '@Global/state/globalState';
import { UUID } from '@Tools/UUID';

// constants and types
import { MISSING_TOURNAMENT_RECORD, NO_PARTICIPANTS_GENERATED } from '@Constants/errorConditionConstants';
import { GROUPING_ATTRIBUTE } from '@Constants/extensionConstants';
import { INDIVIDUAL, TEAM } from '@Constants/participantConstants';
import { Participant, Tournament } from '@Types/tournamentTypes';
import { ADD_PARTICIPANTS } from '@Constants/topicConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { SUCCESS } from '@Constants/resultConstants';

/**
 *
 * @param {object} tournamentRecord - passed in automatically by tournamentEngine
 * @param {string} participantAttribute - optional - participant attribute to be used to group individual participants
 * @param {string} personAttribute - optional - person attribute to be used to group individual participants
 * @param {string} accessor - optional - dot delimited string targeting nested value
 * @param {string[]} uuids - optional - array of unique identifiers for genrated team participants
 * @returns { success: true } or { error }
 */

type GenerateTeamsArgs = {
  participantAttribute?: string;
  tournamentRecord: Tournament;
  addParticipants?: boolean;
  personAttribute?: string;
  teamNames?: string[];
  accessor?: string;
  uuids?: string[];
};
export function createTeamsFromParticipantAttributes({
  addParticipants = true, // optional boolean to disable add
  participantAttribute,
  tournamentRecord,
  personAttribute,
  teamNames,
  accessor,
  uuids,
}: GenerateTeamsArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const teams: Record<string, Participant & { individualParticipantIds: string[] }> = {};
  const individualParticipants = (tournamentRecord.participants ?? []).filter(
    (participant) => participant.participantType === INDIVIDUAL && isCompetitorRole(participant),
  );

  let teamIndex = 0;

  for (const individualParticipant of individualParticipants) {
    const accessorValue =
      accessor &&
      getAccessorValue({
        element: individualParticipant,
        accessor,
      })?.value;

    const attributeValue =
      accessorValue ||
      (personAttribute &&
        individualParticipant.person?.[personAttribute as keyof NonNullable<Participant['person']>]) ||
      (participantAttribute && individualParticipant[participantAttribute as keyof Participant]);

    // TODO(B10): A numeric zero forms no team. Repeated numeric values overwrite earlier members.
    if (attributeValue) {
      if (!Object.keys(teams).includes(attributeValue)) {
        teams[attributeValue] = {
          participantName: teamNames?.[teamIndex] ?? attributeValue,
          participantId: uuids?.pop() ?? UUID(),
          individualParticipantIds: [],
          participantRole: COMPETITOR,
          participantType: TEAM,
        };

        const extension = {
          value: personAttribute ?? participantAttribute,
          name: GROUPING_ATTRIBUTE,
        };
        addExtension({ element: teams[attributeValue], extension });

        teamIndex += 1;
      }

      teams[attributeValue].individualParticipantIds.push(individualParticipant.participantId);
    }
  }

  // TODO(B10): Regenerating teams by nationality adds another team for each existing country.
  const groupingAttributes = Object.keys(teams);

  const overlappingTeamParticipantIds = (tournamentRecord.participants ?? [])
    .map((participant) => {
      if (participant.participantType !== TEAM) return undefined;
      if (!isCompetitorRole(participant)) return undefined;

      const { extension } = findExtension({
        name: GROUPING_ATTRIBUTE,
        element: participant,
      });
      const groupingAttribute = extension?.value as string;

      if (groupingAttributes.includes(groupingAttribute)) {
        return participant.participantId;
      }
      return undefined;
    })
    .filter(Boolean);

  let participantsAdded = 0;
  const newParticipants: Participant[] = [];
  Object.keys(teams).forEach((attributeValue) => {
    const participant = teams[attributeValue];
    const { participantId } = participant;
    if (!overlappingTeamParticipantIds.includes(participantId)) {
      tournamentRecord.participants ??= [];
      if (addParticipants) tournamentRecord.participants.push(participant);
      newParticipants.push(participant);
      participantsAdded++;
    }
  });

  if (addParticipants && participantsAdded) {
    addNotice({
      payload: {
        tournamentId: tournamentRecord.tournamentId,
        participants: newParticipants,
      },
      topic: ADD_PARTICIPANTS,
    });
    return { ...SUCCESS, participantsAdded };
  } else if (newParticipants.length) {
    return { ...SUCCESS, newParticipants };
  } else {
    return { error: NO_PARTICIPANTS_GENERATED };
  }
}
