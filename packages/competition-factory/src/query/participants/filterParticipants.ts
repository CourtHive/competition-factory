import { getAllPositionedParticipantIds } from '@Query/drawDefinition/positionsGetter';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { participantRoleOf } from '@Helpers/participants/participantRoleOf';
import { latestPresenceState } from '@Acquire/presenceAttestations';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { getParticipantId } from '@Functions/global/extractors';
import { getAccessorValue } from '@Tools/getAccessorValue';
import { coercedGender } from '@Helpers/coercedGender';
import { unique } from '@Tools/arrays';

// constants and types
import { ParticipantFilters } from '@Types/factoryTypes';
import type { Event, Participant, Tournament } from '@Types/tournamentTypes';
import { HydratedParticipant } from '@Types/hydrated';
import { SINGLES } from '@Constants/eventConstants';

type FilterParticipantsArgs = {
  participantFilters: ParticipantFilters;
  participants: (Participant | HydratedParticipant)[];
  tournamentRecord: Tournament;
};

export function filterParticipants({
  participantFilters = {},
  tournamentRecord,
  participants = [],
}: FilterParticipantsArgs): HydratedParticipant[] {
  if (!Object.keys(participantFilters).length) {
    return participants as HydratedParticipant[];
  }

  const {
    accessorValues,
    drawEntryStatuses, // {string[]} participantIds that are in draw.entries or flightProfile.flights[].drawEntries with entryStatuses
    positionedParticipants, // boolean - participantIds that are included in any structure.positionAssignments
    eventEntryStatuses, // {string[]} participantIds that are in entry.entries with entryStatuses
    participantRoles,
    participantRoleResponsibilities,
    participantTypes,
    participantIds,
    signInStatus,
    enableOrFiltering,
    eventIds,
    genders,
  } = participantFilters;

  const tournamentEvents =
    (isValidFilterArray(eventIds) && tournamentRecord?.events?.filter((event) => eventIds?.includes(event.eventId))) ||
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy stored events value falls back to an empty list
    tournamentRecord?.events ||
    [];

  const drawEnteredParticipantIds = drawEntryStatuses && getDrawEntries({ drawEntryStatuses, tournamentEvents });

  const eventEnteredParticipantIds = eventEntryStatuses && getEventEntries({ eventEntryStatuses, tournamentEvents });

  const positionedParticipantIds =
    positionedParticipants !== undefined &&
    [true, false].includes(positionedParticipants) &&
    tournamentEvents.reduce((participantIds: (string | undefined)[], event: Event) => {
      return participantIds.concat(
        ...(event.drawDefinitions ?? [])
          .map((drawDefinition) => getAllPositionedParticipantIds({ drawDefinition }).allPositionedParticipantIds)
          .filter(Boolean),
      );
    }, []);

  // A grouping participant stores only its individualParticipantIds; an accessor that reads through
  // `individualParticipants` is given the individuals, resolved among the participants filtered (which may be
  // hydrated) and then the record's own.
  let participantsById: Map<string, Participant | HydratedParticipant> | undefined;
  const individualParticipantsOf = (participant: Participant | HydratedParticipant) => {
    participantsById ??= new Map(
      [...(tournamentRecord?.participants ?? []), ...participants].map((p) => [p.participantId, p]),
    );
    return (participant.individualParticipantIds ?? [])
      .map((individualParticipantId) => participantsById?.get(individualParticipantId))
      .filter(Boolean);
  };
  const readsIndividuals = (accessor: unknown) =>
    typeof accessor === 'string' && accessor.split('.')[0] === 'individualParticipants';

  const participantHasAccessorValues = (
    participant: Participant & Pick<HydratedParticipant, 'individualParticipants'>,
  ) => {
    return accessorValues?.reduce((hasValues, keyValue) => {
      const { accessor, value } = keyValue;
      const element =
        readsIndividuals(accessor) && !participant.individualParticipants && participant.individualParticipantIds
          ? { ...participant, individualParticipants: individualParticipantsOf(participant) }
          : participant;
      const { values } = getAccessorValue({
        element,
        accessor,
      });
      return hasValues && values?.includes(value);
    }, true);
  };

  // Membership sets — built once so the per-participant checks below are O(1)
  // rather than O(n). The original arrays are kept for the `!array` presence
  // guards (an absent filter differs from an empty set).
  // coerce to canonical so the filter matches records that store either the
  // extended form or a TODS short code (e.g. externally-built records with sex 'M')
  const genderSet = genders && new Set(genders.map((gender) => coercedGender(gender)));
  const participantTypeSet = participantTypes && new Set(participantTypes);
  const participantRoleSet = participantRoles && new Set(participantRoles);
  const participantIdSet = participantIds && new Set(participantIds);
  const drawEnteredSet = drawEnteredParticipantIds && new Set(drawEnteredParticipantIds);
  const eventEnteredSet = eventEnteredParticipantIds && new Set(eventEnteredParticipantIds);
  // TODO(B10): A truthy, non-boolean positionedParticipants filter throws when checking membership.
  const positionedSet = positionedParticipantIds && new Set(positionedParticipantIds);

  participants = participants?.filter((participant) => {
    // Folds `participant.presence` when promoted, legacy SIGN_IN_STATUS timeItems when not.
    const participantSignInStatus = latestPresenceState(participant);
    const { participantRoleResponsibilities: responsibilities, participantType, participantId, person } = participant;
    // An absent role reads as COMPETITOR, so a role-less player still answers a COMPETITOR filter.
    const participantRole = participantRoleOf(participant);

    const hasGender =
      Array.isArray(genders) && genders?.length && person?.sex && genderSet?.has(coercedGender(person.sex));

    if (enableOrFiltering) {
      return (
        (genders && hasGender) ||
        (positionedParticipants && (positionedSet as Set<string | undefined>).has(participantId)) ||
        (positionedParticipants === false && !(positionedSet as Set<string | undefined>).has(participantId)) ||
        drawEnteredSet?.has(participantId) ||
        eventEnteredSet?.has(participantId) ||
        participantIdSet?.has(participantId) ||
        (signInStatus && participantSignInStatus === signInStatus) ||
        (participantTypes &&
          participantType &&
          isValidFilterArray(participantTypes) &&
          participantTypeSet?.has(participantType)) ||
        (participantRoles && isValidFilterArray(participantRoles) && participantRoleSet?.has(participantRole)) ||
        (participantRoleResponsibilities &&
          isValidFilterArray(responsibilities) &&
          isValidFilterArray(participantRoleResponsibilities) &&
          participantRoleResponsibilities.find((roleResponsbility) => responsibilities?.includes(roleResponsbility))) ||
        (accessorValues?.length && isValidFilterArray(accessorValues) && participantHasAccessorValues(participant))
      );
    } else {
      return (
        (!genders || hasGender) &&
        (positionedParticipants === undefined ||
          (positionedParticipants && (positionedSet as Set<string | undefined>).has(participantId)) ||
          (positionedParticipants === false && !(positionedSet as Set<string | undefined>).has(participantId))) &&
        (!drawEnteredParticipantIds || drawEnteredSet?.has(participantId)) &&
        (!eventEnteredParticipantIds || eventEnteredSet?.has(participantId)) &&
        (!participantIds || participantIdSet?.has(participantId)) &&
        (!signInStatus || participantSignInStatus === signInStatus) &&
        (!participantTypes ||
          (participantType && isValidFilterArray(participantTypes) && participantTypeSet?.has(participantType))) &&
        (!participantRoles || (isValidFilterArray(participantRoles) && participantRoleSet?.has(participantRole))) &&
        (!participantRoleResponsibilities ||
          (isValidFilterArray(responsibilities) &&
            isValidFilterArray(participantRoleResponsibilities) &&
            participantRoleResponsibilities.find((roleResponsbility) =>
              responsibilities?.includes(roleResponsbility),
            ))) &&
        (!accessorValues?.length || (isValidFilterArray(accessorValues) && participantHasAccessorValues(participant)))
      );
    }
  });

  if (tournamentEvents.length && eventIds) {
    const participantIds = new Set(
      tournamentEvents
        .filter((event: Event) => eventIds.includes(event.eventId))
        .flatMap((event: Event) => {
          const enteredParticipantIds: (string | undefined)[] = (event.entries ?? []).map(
            (entry) => entry.participantId,
          );
          if (isMatchUpEventType(SINGLES)(event.eventType)) return enteredParticipantIds;
          const individualParticipantIds = (tournamentRecord?.participants ?? [])
            .filter((participant) => enteredParticipantIds.includes(participant.participantId))
            .flatMap((participant) => participant.individualParticipantIds);
          return enteredParticipantIds.concat(...individualParticipantIds);
        }),
    );
    participants = participants?.filter((participant) => participantIds.has(participant.participantId));
  }

  return participants as HydratedParticipant[];
}

function isValidFilterArray(filter: readonly unknown[] | undefined) {
  return filter && Array.isArray(filter) && filter.length;
}

function getDrawEntries({
  drawEntryStatuses,
  tournamentEvents,
}: {
  drawEntryStatuses: (string | undefined)[];
  tournamentEvents: Event[];
}) {
  const statusFilter = ({ entryStatus }: { entryStatus?: string }) =>
    Array.isArray(drawEntryStatuses) ? drawEntryStatuses.includes(entryStatus) : true;

  return unique(
    tournamentEvents.reduce((entries: string[], event) => {
      const { flightProfile } = getFlightProfile({ event });
      const flightEntries =
        flightProfile?.flights?.flatMap(({ drawEntries }) =>
          Array.isArray(drawEntries) ? drawEntries.filter(statusFilter).map(getParticipantId) : [],
        ) ?? [];

      const drawEnteredParticipantIds =
        event.drawDefinitions?.map(({ entries }) =>
          entries ? entries.filter(statusFilter).map(getParticipantId) : [],
        ) ?? [];

      return entries.concat(...flightEntries, ...drawEnteredParticipantIds);
    }, []),
  );
}

function getEventEntries({
  eventEntryStatuses,
  tournamentEvents,
}: {
  eventEntryStatuses: (string | undefined)[];
  tournamentEvents: Event[];
}) {
  return unique(
    tournamentEvents.reduce<string[]>((entries, event) => {
      const eventEntries = (event.entries ?? [])
        .filter(({ entryStatus }) =>
          Array.isArray(eventEntryStatuses) ? eventEntryStatuses.includes(entryStatus) : true,
        )
        .map(getParticipantId);

      return entries.concat(...eventEntries);
    }, []),
  );
}
