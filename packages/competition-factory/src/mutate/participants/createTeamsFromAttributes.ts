import { isCompetitorRole } from '@Helpers/participants/participantRoleOf';
import { findExtension } from '@Helpers/extensions/findExtension';
import { addExtension } from '@Mutate/extensions/addExtension';
import { getAccessorValue } from '@Tools/getAccessorValue';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { addNotice } from '@Global/state/globalState';
import { takeUUID } from '@Tools/UUID';

// constants and types
import {
  INSUFFICIENT_UUIDS,
  MISSING_TOURNAMENT_RECORD,
  NO_PARTICIPANTS_GENERATED,
} from '@Constants/errorConditionConstants';
import { GROUPING_ATTRIBUTE, GROUPING_VALUE } from '@Constants/extensionConstants';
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
  // individual with that value who is not yet a member joins the existing team. On regeneration an individual belongs
  // only to the team for its current value: one whose value changed (or was removed) leaves the team it was on.
  const groupingName = personAttribute ?? participantAttribute ?? accessor;
  const individualsById = new Map(
    individualParticipants.map((participant) => [participant.participantId, participant]),
  );
  const groupedTeams = (tournamentRecord.participants ?? []).filter((participant) => {
    if (participant.participantType !== TEAM || !isCompetitorRole(participant) || !groupingName) return false;
    return findExtension({ name: GROUPING_ATTRIBUTE, element: participant }).extension?.value === groupingName;
  });
  const teamValues = new Map<Participant, string>();
  const existingTeams = new Map<string, Participant>();
  for (const team of groupedTeams) {
    const memberValues = (team.individualParticipantIds ?? []).map((memberId) => {
      const member = individualsById.get(memberId);
      return member && groupingValueOf(member);
    });
    // the members say which value a team stands for; a team none of whose members does (all left, or their values
    // changed) is still found by the value stored when it was generated, so regeneration forms no second team for it
    const storedValue = findExtension({ name: GROUPING_VALUE, element: team }).extension?.value;
    const value = teamValueOf(team, memberValues) ?? (typeof storedValue === 'string' ? storedValue : undefined);
    if (value === undefined) continue;
    teamValues.set(team, value);
    if (!existingTeams.has(value)) existingTeams.set(value, team);
  }

  const uuidPool = uuids ? [...uuids] : undefined; // the caller's list is not consumed
  const joiningMembers = new Map<Participant, string[]>();
  const leavingMembers = new Map<Participant, Set<string>>();
  let groupedCount = 0;
  let teamIndex = 0;

  for (const individualParticipant of individualParticipants) {
    const { participantId } = individualParticipant;
    const attributeValue = groupingValueOf(individualParticipant);
    for (const team of groupedTeams) {
      if (teamValues.get(team) === attributeValue || !team.individualParticipantIds?.includes(participantId)) continue;
      const leaving = leavingMembers.get(team) ?? new Set<string>();
      leaving.add(participantId);
      leavingMembers.set(team, leaving);
    }
    if (attributeValue === undefined) continue;
    groupedCount += 1;

    const existingTeam = existingTeams.get(attributeValue);
    if (existingTeam) {
      const placed = groupedTeams.some(
        (team) => teamValues.get(team) === attributeValue && team.individualParticipantIds?.includes(participantId),
      );
      if (!placed) {
        const joining = joiningMembers.get(existingTeam) ?? [];
        joining.push(participantId);
        joiningMembers.set(existingTeam, joining);
      }
      continue;
    }

    let team = teams.get(attributeValue);
    if (!team) {
      team = groupedTeam({ uuidPool, participantName: teamNames?.[teamIndex], groupingName, attributeValue });
      teams.set(attributeValue, team);
      teamIndex += 1;
    }

    team.individualParticipantIds.push(participantId);
  }

  // a supplied pool is strict (see takeUUID): a team it could not name means the pool ran short; nothing is written yet
  if ([...teams.values()].some((team) => !team.participantId)) return { error: INSUFFICIENT_UUIDS };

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

  for (const [existingTeam, memberIds] of leavingMembers) {
    existingTeam.individualParticipantIds = (existingTeam.individualParticipantIds ?? []).filter(
      (memberId) => !memberIds.has(memberId),
    );
  }
  for (const [existingTeam, memberIds] of joiningMembers) {
    existingTeam.individualParticipantIds = [...(existingTeam.individualParticipantIds ?? []), ...memberIds];
  }
  const modifiedTeams = groupedTeams.filter((team) => leavingMembers.has(team) || joiningMembers.has(team));
  modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: modifiedTeams });

  // regenerating teams that already cover every value is a no-op, not a refusal
  return { ...SUCCESS, participantsAdded: newParticipants.length };
}

/**
 * The grouping value a generated team stands for, read from its members' current values (the value itself is not
 * stored on the team): its name when that is one of them (a team is named by its value unless given a name), else the
 * value most of its members hold, the first met on a tie. A team none of whose members has a value stands for none.
 */
function teamValueOf(team: Participant, memberValues: (string | undefined)[]): string | undefined {
  const counts = new Map<string, number>();
  for (const value of memberValues) if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
  if (team.participantName !== undefined && counts.has(team.participantName)) return team.participantName;
  let teamValue: string | undefined;
  for (const [value, count] of counts) if (teamValue === undefined || count > counts.get(teamValue)!) teamValue = value;
  return teamValue;
}

/**
 * A new team for a grouping value, named by `participantName` or else by the value. Its id is drawn from the caller's
 * pool (strict when supplied, see takeUUID): a pool that has run dry leaves the id unset, which the caller refuses.
 */
function groupedTeam({
  participantName,
  attributeValue,
  groupingName,
  uuidPool,
}: {
  participantName?: string;
  attributeValue: string;
  groupingName?: string;
  uuidPool?: string[];
}): Participant & { individualParticipantIds: string[] } {
  // the key order of the team and its extensions is the order a stored record has always had
  const team: Participant & { individualParticipantIds: string[] } = {
    participantName: participantName ?? attributeValue,
    participantId: takeUUID({ uuids: uuidPool }).uuid as string,
    individualParticipantIds: [],
    participantRole: COMPETITOR,
    participantType: TEAM,
  };
  addExtension({ element: team, extension: { value: groupingName, name: GROUPING_ATTRIBUTE } });
  addExtension({ element: team, extension: { name: GROUPING_VALUE, value: attributeValue } });
  return team;
}
