import { isCompetitorRole } from '@Helpers/participants/participantRoleOf';
import { findExtension } from '@Helpers/extensions/findExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { getAccessorValue } from '@Tools/getAccessorValue';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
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

  // The grouping (the attribute, or else the accessor) is stored on each generated team, so a team generated earlier
  // by the same grouping is found again by the value its members share: that value forms no second team, and an
  // individual with that value who is not yet a member joins the existing team.
  const groupingName = personAttribute ?? participantAttribute ?? accessor;
  const individualsById = new Map(
    individualParticipants.map((participant) => [participant.participantId, participant]),
  );
  const existingTeams = new Map<string, Participant>();
  for (const participant of tournamentRecord.participants ?? []) {
    if (participant.participantType !== TEAM || !isCompetitorRole(participant) || !groupingName) continue;
    const { extension } = findExtension({ name: GROUPING_ATTRIBUTE, element: participant });
    if (extension?.value !== groupingName) continue;
    for (const memberId of participant.individualParticipantIds ?? []) {
      const member = individualsById.get(memberId);
      const memberValue = member && groupingValueOf(member);
      if (memberValue !== undefined && !existingTeams.has(memberValue)) existingTeams.set(memberValue, participant);
    }
  }

  const uuidPool = [...(uuids ?? [])]; // the caller's list is not consumed
  const joiningMembers = new Map<Participant, string[]>();
  let groupedCount = 0;
  let teamIndex = 0;

  for (const individualParticipant of individualParticipants) {
    const attributeValue = groupingValueOf(individualParticipant);
    if (attributeValue === undefined) continue;
    groupedCount += 1;

    const existingTeam = existingTeams.get(attributeValue);
    if (existingTeam) {
      if (!existingTeam.individualParticipantIds?.includes(individualParticipant.participantId)) {
        const joining = joiningMembers.get(existingTeam) ?? [];
        joining.push(individualParticipant.participantId);
        joiningMembers.set(existingTeam, joining);
      }
      continue;
    }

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

  // nothing could be grouped: no participant has a value for the grouping
  if (!groupedCount) return { error: NO_PARTICIPANTS_GENERATED };

  const newParticipants: Participant[] = [...teams.values()];
  if (!addParticipants) return { ...SUCCESS, newParticipants };

  if (newParticipants.length) {
    tournamentRecord.participants ??= [];
    tournamentRecord.participants.push(...newParticipants);
    addNotice({
      payload: {
        tournamentId: tournamentRecord.tournamentId,
        participants: newParticipants,
      },
      topic: ADD_PARTICIPANTS,
    });
  }

  for (const [existingTeam, memberIds] of joiningMembers) {
    existingTeam.individualParticipantIds = [...(existingTeam.individualParticipantIds ?? []), ...memberIds];
  }
  modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: [...joiningMembers.keys()] });

  // regenerating teams that already cover every value is a no-op, not a refusal
  return { ...SUCCESS, participantsAdded: newParticipants.length };
}
