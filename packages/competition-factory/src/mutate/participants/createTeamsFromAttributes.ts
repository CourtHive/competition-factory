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

  // in the order the values are first met (an object would put integer-like keys first)
  const teams = new Map<string, Participant & { individualParticipantIds: string[] }>();
  const individualParticipants = (tournamentRecord.participants ?? []).filter(
    (participant) => participant.participantType === INDIVIDUAL && isCompetitorRole(participant),
  );

  // the value a participant is grouped by, as a key: 0 is a value; only a missing or empty value forms no team
  const groupingValueOf = (individualParticipant: Participant): string | undefined => {
    const accessorValue = accessor ? getAccessorValue({ element: individualParticipant, accessor })?.value : undefined;
    const personValue = personAttribute
      ? individualParticipant.person?.[personAttribute as keyof NonNullable<Participant['person']>]
      : undefined;
    const participantValue = participantAttribute
      ? individualParticipant[participantAttribute as keyof Participant]
      : undefined;
    const value = [accessorValue, personValue, participantValue].find(
      (candidate) => candidate != null && candidate !== '',
    );
    return value === undefined ? undefined : String(value);
  };

  // a team already generated for the same attribute is found by the value its members share; that value forms no
  // second team when the teams are generated again
  const groupingName = personAttribute ?? participantAttribute;
  const individualsById = new Map(
    individualParticipants.map((participant) => [participant.participantId, participant]),
  );
  const existingGroupingValues = new Set<string>();
  for (const participant of tournamentRecord.participants ?? []) {
    if (participant.participantType !== TEAM || !isCompetitorRole(participant) || !groupingName) continue;
    const { extension } = findExtension({ name: GROUPING_ATTRIBUTE, element: participant });
    if (extension?.value !== groupingName) continue;
    for (const memberId of participant.individualParticipantIds ?? []) {
      const member = individualsById.get(memberId);
      const memberValue = member && groupingValueOf(member);
      if (memberValue !== undefined) existingGroupingValues.add(memberValue);
    }
  }

  const uuidPool = [...(uuids ?? [])]; // the caller's list is not consumed
  let teamIndex = 0;

  for (const individualParticipant of individualParticipants) {
    const attributeValue = groupingValueOf(individualParticipant);
    if (attributeValue === undefined || existingGroupingValues.has(attributeValue)) continue;

    let team = teams.get(attributeValue);
    if (!team) {
      team = {
        participantName: teamNames?.[teamIndex] ?? attributeValue,
        participantId: uuidPool.pop() ?? UUID(),
        individualParticipantIds: [],
        participantRole: COMPETITOR,
        participantType: TEAM,
      };

      const extension = {
        value: groupingName,
        name: GROUPING_ATTRIBUTE,
      };
      addExtension({ element: team, extension });
      teams.set(attributeValue, team);

      teamIndex += 1;
    }

    team.individualParticipantIds.push(individualParticipant.participantId);
  }

  let participantsAdded = 0;
  const newParticipants: Participant[] = [...teams.values()];
  if (addParticipants) {
    for (const participant of newParticipants) {
      tournamentRecord.participants ??= [];
      tournamentRecord.participants.push(participant);
      participantsAdded++;
    }
  }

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
