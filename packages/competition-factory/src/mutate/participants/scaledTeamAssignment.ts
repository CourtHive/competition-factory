import { modifyDrawEntriesNotice, modifyEventEntriesNotice } from '@Mutate/notifications/entriesNotifications';
import { modifyParticipantsNotice } from '@Mutate/notifications/participantNotifications';
import { participantScaleItem } from '@Query/participant/participantScaleItem';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { getParticipantId } from '@Functions/global/extractors';
import { addParticipants } from './addParticipants';
import { isConvertableInteger } from '@Tools/math';
import { generateRange } from '@Tools/arrays';
import { isObject } from '@Tools/objects';

// constants and types
import { INDIVIDUAL, TEAM_PARTICIPANT } from '@Constants/participantConstants';
import { DrawDefinition, Event, Participant, Tournament } from '@Types/tournamentTypes';
import { DIRECT_ACCEPTANCE } from '@Constants/entryStatusConstants';
import { ASCENDING, DESCENDING } from '@Constants/sortingConstants';
import { COMPETITOR } from '@Constants/participantRoles';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_EVENT_TYPE,
  INVALID_PARTICIPANT_TYPE,
  INVALID_VALUES,
  MISSING_TOURNAMENT_RECORD,
  MISSING_VALUE,
  NO_CANDIDATES,
  PARTICIPANT_NOT_FOUND,
  TEAM_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import type { ScaleAttributes } from '@Types/factoryTypes';

/*
scaledParticipants are equivalent to scaledEntries
...because it should also be possible to assign INDIVIDUAL participants to teams outside of an event scope,
the parameter is generalized... as long as there is a `participantId` and a `scaleValue` is will succeed

{
  participantId: '60f3e684-b6d2-47fc-a579-d0ab8f020810',
  scaleValue: 1
}

scaleAttributes can include { accessor: 'attribute' } which will return scaleItem.scaleValue[accessor] for scaleValue
*/

type ScaledParticipant = { participantId: string; scaleValue?: number };

type ScaledTeamAssignmentArgs = {
  individualParticipantIds?: string[];
  clearExistingAssignments?: boolean;
  reverseAssignmentOrder?: boolean;
  teamParticipantIds?: string[];
  tournamentRecord: Tournament;
  scaledParticipants?: ScaledParticipant[];
  initialTeamIndex?: number;
  /** `sortOrder`: `ASCENDING` ('ASC', the default) or `DESCENDING` ('DESC', highest scale value first) */
  scaleAttributes?: ScaleAttributes & { sortOrder?: string };
  teamNameBase?: string;
  teamsCount?: number;
  eventId?: string;
  event?: Event;
};
const validTeamIds = (teamParticipantIds: unknown) =>
  Array.isArray(teamParticipantIds) && teamParticipantIds.every((id) => typeof id === 'string' && id.length > 0);

function validateScaledTeamArgs({
  teamParticipantIds,
  teamsCount,
  eventId,
  initialTeamIndex,
  scaledParticipants,
  scaleAttributes,
  individualParticipantIds,
}: Pick<
  ScaledTeamAssignmentArgs,
  'teamParticipantIds' | 'teamsCount' | 'eventId' | 'initialTeamIndex' | 'scaleAttributes' | 'individualParticipantIds'
> & { scaledParticipants: NonNullable<ScaledTeamAssignmentArgs['scaledParticipants']> }) {
  if (
    (!Array.isArray(teamParticipantIds) && !isConvertableInteger(teamsCount) && !eventId) ||
    !isConvertableInteger(initialTeamIndex) ||
    (scaledParticipants && !Array.isArray(scaledParticipants)) ||
    // each scaled participant is an object, checked before any is read
    (Array.isArray(scaledParticipants) && scaledParticipants.some((element) => !isObject(element))) ||
    (scaleAttributes && (typeof scaleAttributes !== 'object' || !Object.keys(scaleAttributes).length))
  ) {
    return { error: INVALID_VALUES };
  }
  // the order is read from the value, so a value that names neither order is refused rather than guessed at
  const sortOrder = scaleAttributes?.sortOrder;
  if (sortOrder !== undefined && sortOrder !== ASCENDING && sortOrder !== DESCENDING) {
    return {
      error: INVALID_VALUES,
      info: `sortOrder must be '${ASCENDING}' or '${DESCENDING}'`,
      context: { sortOrder },
    };
  }
  // each requested team is named by a non-empty string id; an unknown one is refused later with TEAM_NOT_FOUND
  if (teamParticipantIds !== undefined && !validTeamIds(teamParticipantIds)) {
    return { error: INVALID_VALUES, info: 'teamParticipantIds must be an array of participantIds' };
  }
  if (
    (!scaleAttributes && !scaledParticipants.length) ||
    (!scaledParticipants && !(individualParticipantIds && scaleAttributes))
  ) {
    return { error: MISSING_VALUE, info: 'Missing scaling details' };
  }
  return undefined;
}

function resolveTeamParticipantIds({
  eventId,
  event,
  teamParticipantIds,
}: Pick<ScaledTeamAssignmentArgs, 'teamParticipantIds' | 'eventId' | 'event'>) {
  if (eventId && !teamParticipantIds) {
    if (event?.eventType !== TEAM_EVENT) return { error: INVALID_EVENT_TYPE };
    return {
      teamParticipantIds: event?.entries
        ?.filter(({ entryStatus }) => entryStatus === DIRECT_ACCEPTANCE)
        .map(getParticipantId),
    };
  }
  return { teamParticipantIds };
}

function collectRelevantTeams({
  tournamentRecord,
  orderedTeamParticipantIds,
}: {
  tournamentRecord: Tournament;
  orderedTeamParticipantIds: string[];
}) {
  // teams are taken in the requested order (after initialTeamIndex), which decides who receives each entrant
  const recordTeams = new Map<string, Participant>();
  for (const participant of tournamentRecord.participants ?? []) {
    if (!orderedTeamParticipantIds.includes(participant.participantId)) continue;
    if (participant.participantType !== TEAM_PARTICIPANT) return { error: INVALID_PARTICIPANT_TYPE, participant };
    recordTeams.set(participant.participantId, participant);
  }
  // a requested team that is not in the record is refused, not skipped
  const missingIndex = orderedTeamParticipantIds.findIndex((teamParticipantId) => !recordTeams.has(teamParticipantId));
  if (missingIndex >= 0) return { error: TEAM_NOT_FOUND, teamParticipantId: orderedTeamParticipantIds[missingIndex] };
  const relevantTeams = [...new Set(orderedTeamParticipantIds)].map(
    (teamParticipantId) => recordTeams.get(teamParticipantId) as Participant,
  );
  return { relevantTeams };
}

function ensureTeamsCount({
  teamsCount,
  relevantTeams,
  teamNameBase,
  tournamentRecord,
}: Pick<ScaledTeamAssignmentArgs, 'teamNameBase' | 'teamsCount' | 'tournamentRecord'> & {
  relevantTeams: Participant[];
}) {
  if (teamsCount && relevantTeams.length < teamsCount) {
    const addCount = teamsCount - relevantTeams.length;
    const nameBase = teamNameBase ?? 'Team';
    const teamParticipants = generateRange(0, addCount).map((i) => ({
      participantName: `${nameBase} ${i + 1}`,
      participantType: TEAM_PARTICIPANT,
      participantRole: COMPETITOR,
    })) as Participant[];

    const { participants = [] } = addParticipants({
      participants: teamParticipants,
      returnParticipants: true,
      tournamentRecord,
    });
    const addedParticipantIds = new Set(participants.map(getParticipantId));
    const addedParticipants =
      tournamentRecord.participants?.filter(({ participantId }) => addedParticipantIds.has(participantId)) ?? [];
    relevantTeams.push(...addedParticipants);
  }
}

function buildScaledParticipants({
  tournamentRecord,
  participantIdsToAssign,
  scaleAttributes,
}: {
  tournamentRecord: Tournament;
  participantIdsToAssign: string[];
  scaleAttributes?: ScaledTeamAssignmentArgs['scaleAttributes'];
}) {
  const scaledParticipants: ScaledParticipant[] = [];
  for (const participant of tournamentRecord.participants ?? []) {
    const { participantId, participantType } = participant;
    if (!participantIdsToAssign.includes(participantId)) continue;
    if (participantType !== INDIVIDUAL) return { error: INVALID_PARTICIPANT_TYPE, participant };

    // the scale item's value is already read through scaleAttributes.accessor
    const scaleValue = participantScaleItem({
      scaleAttributes: scaleAttributes as ScaleAttributes, // required when no scaledParticipants are given
      participant,
    })?.scaleItem?.scaleValue;

    scaledParticipants.push({ participantId, scaleValue: numericScaleValue(scaleValue) });
  }

  if (!scaledParticipants.length) return { error: PARTICIPANT_NOT_FOUND };
  // a requested participant who is not in the tournament is refused, not skipped
  const found = new Set(scaledParticipants.map(getParticipantId));
  const missing = participantIdsToAssign.find((participantId) => !found.has(participantId));
  if (missing !== undefined) return { error: PARTICIPANT_NOT_FOUND, participantId: missing };
  return { scaledParticipants };
}

/** every entrant must be an INDIVIDUAL participant of the tournament, named once */
function validateScaledParticipants({
  scaledParticipants,
  tournamentRecord,
}: {
  scaledParticipants: ScaledParticipant[];
  tournamentRecord: Tournament;
}) {
  const recordParticipants = new Map((tournamentRecord.participants ?? []).map((p) => [p.participantId, p]));
  const seen = new Set<string>();
  for (const scaledParticipant of scaledParticipants) {
    const participantId = scaledParticipant?.participantId;
    if (!participantId || typeof participantId !== 'string' || seen.has(participantId))
      return { error: INVALID_VALUES, scaledParticipant };
    seen.add(participantId);
    const participant = recordParticipants.get(participantId);
    if (!participant) return { error: PARTICIPANT_NOT_FOUND, scaledParticipant };
    if (participant.participantType !== INDIVIDUAL) return { error: INVALID_PARTICIPANT_TYPE, participant };
  }
  return undefined;
}

// a rating is any finite number, zero included; anything else is unrated and is placed last in either order
function numericScaleValue(scaleValue: unknown): number | undefined {
  if (scaleValue == null || scaleValue === '' || typeof scaleValue === 'boolean') return undefined;
  const value = Number(scaleValue);
  return Number.isFinite(value) ? value : undefined;
}

function sortScaledParticipants(scaledParticipants: ScaledParticipant[], descending: boolean) {
  return [...scaledParticipants].sort((a, b) => {
    const aValue = numericScaleValue(a.scaleValue);
    const bValue = numericScaleValue(b.scaleValue);
    if (aValue === undefined || bValue === undefined)
      return (aValue === undefined ? 1 : 0) - (bValue === undefined ? 1 : 0);
    return descending ? bValue - aValue : aValue - bValue;
  });
}

function distributeParticipantsToTeams({
  scaledParticipants,
  relevantTeams,
}: {
  scaledParticipants: ScaledParticipant[];
  relevantTeams: Participant[];
}) {
  let index = 0;
  while (index < scaledParticipants.length) {
    for (const relevantTeam of relevantTeams) {
      if (index + 1 > scaledParticipants.length) break;
      const scaledParticipant = scaledParticipants[index];
      // a stored team may omit its list: it is a team with no members yet
      relevantTeam.individualParticipantIds ??= [];
      relevantTeam.individualParticipantIds.push(scaledParticipant.participantId);
      index++;
    }
    relevantTeams.reverse();
  }
}

function removeAssignedFromEvents({
  tournamentRecord,
  relevantTeams,
}: {
  tournamentRecord: Tournament;
  relevantTeams: Participant[];
}) {
  const tournamentId = tournamentRecord.tournamentId;
  const relevantTeamParticipantIds = new Set(relevantTeams.map(getParticipantId));
  for (const event of tournamentRecord.events ?? []) {
    if (event.eventType !== TEAM_EVENT) continue;
    const eventEntriesCount = (event.entries ?? []).length;
    const drawEntriesCounts = new Map<DrawDefinition, number>(
      (event.drawDefinitions ?? []).map((drawDefinition) => [drawDefinition, (drawDefinition.entries ?? []).length]),
    );
    const relevantTeamEntries = (event.entries ?? []).filter((entry) =>
      relevantTeamParticipantIds.has(entry.participantId),
    );
    for (const relevantEntry of relevantTeamEntries) {
      const relevantTeam = relevantTeams.find(
        (teamParticipant) => teamParticipant.participantId === relevantEntry.participantId,
      );
      const individualParticipantIds = relevantTeam?.individualParticipantIds ?? [];
      event.entries = (event.entries ?? []).filter((entry) => !individualParticipantIds.includes(entry.participantId));
      (event.drawDefinitions ?? []).forEach((drawDefinition) => {
        drawDefinition.entries = (drawDefinition.entries ?? []).filter(
          (entry) => !individualParticipantIds.includes(entry.participantId),
        );
      });
      const { flightProfile } = getFlightProfile({ event });
      (flightProfile?.flights ?? []).forEach((flight) => {
        flight.drawEntries = (flight.drawEntries ?? []).filter(
          (entry) => !individualParticipantIds.includes(entry.participantId),
        );
      });
    }
    for (const [drawDefinition, count] of drawEntriesCounts) {
      if ((drawDefinition.entries ?? []).length !== count)
        modifyDrawEntriesNotice({ drawDefinition, tournamentId, eventId: event.eventId });
    }
    if ((event.entries ?? []).length !== eventEntriesCount) modifyEventEntriesNotice({ event, tournamentId });
  }
}

export function scaledTeamAssignment({
  clearExistingAssignments = true,
  individualParticipantIds,
  reverseAssignmentOrder,
  initialTeamIndex = 0,
  scaledParticipants = [],
  teamParticipantIds,
  tournamentRecord,
  scaleAttributes,
  teamNameBase,
  teamsCount,
  eventId,
  event,
}: ScaledTeamAssignmentArgs) {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const validationError = validateScaledTeamArgs({
    teamParticipantIds,
    teamsCount,
    eventId,
    initialTeamIndex,
    scaledParticipants,
    scaleAttributes,
    individualParticipantIds,
  });
  if (validationError) return validationError;

  const resolved = resolveTeamParticipantIds({ eventId, event, teamParticipantIds });
  if (resolved.error) return resolved;
  // a copy: the caller's list is not reordered
  const requestedTeamIds = [...(resolved.teamParticipantIds ?? [])];

  if (!requestedTeamIds.length && !teamsCount) {
    return {
      info: 'Missing teamParticipantIds or teamsCount',
      error: MISSING_VALUE,
    };
  }

  if (reverseAssignmentOrder) {
    requestedTeamIds.reverse();
    initialTeamIndex += 1;
  }
  if (initialTeamIndex > requestedTeamIds.length - 1) initialTeamIndex = 0;

  const orderedTeamParticipantIds = requestedTeamIds
    .slice(initialTeamIndex)
    .concat(...requestedTeamIds.slice(0, initialTeamIndex));

  const collected = collectRelevantTeams({ tournamentRecord, orderedTeamParticipantIds });
  if (collected.error) return collected;
  const { relevantTeams } = collected;

  if (!relevantTeams.length && !teamsCount) return { error: TEAM_NOT_FOUND };

  // Everything is validated before the first write: teams are added, rosters cleared and entrants assigned only
  // once the whole request is known to succeed.
  let participantIdsToAssign = individualParticipantIds ?? scaledParticipants.map(({ participantId }) => participantId);
  let candidates = [...scaledParticipants];
  if (!clearExistingAssignments) {
    const preAssignedParticipantIds = new Set<string>(
      relevantTeams.flatMap((relevantTeam) => relevantTeam.individualParticipantIds ?? []),
    );

    if (individualParticipantIds?.length) {
      participantIdsToAssign = participantIdsToAssign.filter(
        (participantId) => !preAssignedParticipantIds.has(participantId),
      );
    } else {
      candidates = candidates.filter(({ participantId }) => !preAssignedParticipantIds.has(participantId));
    }
  }

  if (!individualParticipantIds?.length && !candidates.length) {
    return { error: NO_CANDIDATES, info: 'Nothing to be done' };
  }

  if (!candidates.length) {
    const built = buildScaledParticipants({ tournamentRecord, participantIdsToAssign, scaleAttributes });
    if (built.error) return built;
    candidates = built.scaledParticipants ?? [];
  }

  const invalidEntrant = validateScaledParticipants({ scaledParticipants: candidates, tournamentRecord });
  if (invalidEntrant) return invalidEntrant;

  const sortedParticipants = sortScaledParticipants(candidates, scaleAttributes?.sortOrder === DESCENDING);

  ensureTeamsCount({ teamsCount, relevantTeams, teamNameBase, tournamentRecord });
  // reached only when no team could be added, so nothing has been written
  if (!relevantTeams.length) return { error: TEAM_NOT_FOUND };

  if (clearExistingAssignments) {
    for (const relevantTeam of relevantTeams) {
      relevantTeam.individualParticipantIds = [];
    }
  }

  distributeParticipantsToTeams({ scaledParticipants: sortedParticipants, relevantTeams });

  removeAssignedFromEvents({ tournamentRecord, relevantTeams });

  modifyParticipantsNotice({ tournamentId: tournamentRecord.tournamentId, participants: relevantTeams });

  return { ...SUCCESS, scaledParticipants: sortedParticipants };
}
