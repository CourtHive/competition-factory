import { publishEventRecorded, scheduleProfileRoundsRecorded, setSchedulingProfileRecorded } from './recordedWrites';
import { checkProfileKeys, ENGINE_SUPPLIED_KEYS, MODIFY_TOURNAMENT_RECORD_KEYS } from './profileKeys';
import { startRecording, stopRecording, RecordedMethod } from '@Mutate/simulation/scenarioRecorder';
import { getStageParticipantsCount } from '@Query/drawDefinition/getStageParticipantsCount';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { getStageParticipants } from '@Query/drawDefinition/getStageParticipants';
import { generateFlightDrawDefinitions } from './generateFlightDrawDefinitions';
import { eventGeneratesOwnParticipants } from './eventGeneratesOwnParticipants';
import { isEventType, VALID_EVENT_TYPES } from '@Validators/eventTypeRefusal';
import { addTournamentParticipants } from './addTournamentParticipants';
import { generateEventParticipants } from './generateEventParticipants';
import { generateEventWithFlights } from './generateEventWithFlights';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { generateEventWithDraw } from './generateEventWithDraw';
import { attachProfilePolicies } from './attachProfilePolicies';
import { generateVenues } from '@Mutate/venues/generateVenues';
import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { cloneState, restoreState } from '@Tools/cloneState';
import { withOwnTieFormats } from './withOwnTieFormats';
import { generateFlights } from './generateFlights';
import { isObject } from '@Tools/objects';

// constants and types
import type { ScheduledProfile } from '@Mutate/matchUps/schedule/pipeline/scheduleProfile';
import type { MockEventProfile, ModifyTournamentRecordArgs } from '@Types/mocksTypes';
import type { Event, ScheduleProfileDate, Tournament } from '@Types/tournamentTypes';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { generateScheduledRounds } from './generateScheduledRounds';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EXISTING_POLICY_TYPE,
  INVALID_EVENT_TYPE,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';

const COMPLETED_STATUSES = new Set<string | undefined>(completedMatchUpStatuses);

type EventPolicyArgs = {
  eventProfile: MockEventProfile;
  tournamentRecord: Tournament;
  profileIndex: number;
  event: Event;
};
type ProfileIds = { allUniqueParticipantIds: string[]; drawIds: string[] };
type ExistingEventArgs = EventPolicyArgs & ProfileIds;

/**
 * An existing event's eventProfile `policyDefinitions` replace the event's own policies of those types, but only while
 * nothing has happened under them: replacing a policy after results would lose the record of the
 * policy the results were produced under. A type the event does not hold yet is attached; the policy it inherited
 * stays recorded where it is. Attached before any new draws, so they are generated under it.
 */
function replaceEventPolicies({ tournamentRecord, eventProfile, profileIndex, event }: EventPolicyArgs) {
  const { policyDefinitions } = eventProfile;
  const option = `eventProfiles[${profileIndex}].policyDefinitions`;
  const policiesExtension = event.extensions?.find((extension) => extension?.name === APPLIED_POLICIES)?.value;
  const ownPolicies: Record<string, unknown> =
    event.appliedPolicies ?? (isObject(policiesExtension) ? policiesExtension : {});
  const given: Record<string, unknown> = isObject(policyDefinitions)
    ? (policyDefinitions as Record<string, unknown>)
    : {};
  const replaced = Object.keys(given).filter((policyType) => given[policyType] && ownPolicies[policyType]);

  if (replaced.length && eventHasResults(event)) {
    const refused = `${option}.${replaced[0]}`;
    return {
      info: `an event with results keeps its policies: ${refused}`,
      context: { option: refused },
      error: EXISTING_POLICY_TYPE,
    };
  }

  return attachProfilePolicies({ allowReplacement: true, policyDefinitions, tournamentRecord, option, event });
}

// a walkover is a result here, though isActiveMatchUp does not count it (nothing was played)
function eventHasResults(event: Event) {
  return (event.drawDefinitions ?? []).some((drawDefinition) =>
    allDrawMatchUps({ event, drawDefinition }).matchUps?.some(
      (matchUp) => !!matchUp.winningSide || COMPLETED_STATUSES.has(matchUp.matchUpStatus) || isActiveMatchUp(matchUp),
    ),
  );
}

function processExistingEvent({
  allUniqueParticipantIds,
  tournamentRecord,
  eventProfile,
  profileIndex,
  drawIds,
  event,
}: ExistingEventArgs) {
  const { gender, category, eventType } = event;
  const { drawProfiles, publish } = eventProfile;

  // a draw's participants are chosen, and entered, by the event's type: without one there is no one to enter, and the
  // draw was generated empty and reported as a success
  const knownEventType = isEventType(eventType) ? eventType : undefined;
  if (drawProfiles && !knownEventType) {
    return {
      info: `eventProfiles[${profileIndex}]: drawProfiles need an event with an eventType`,
      context: { eventType, validEventTypes: [...VALID_EVENT_TYPES] },
      error: INVALID_EVENT_TYPE,
    };
  }

  const policyRefusal = replaceEventPolicies({ event, eventProfile, tournamentRecord, profileIndex });
  if (policyRefusal) return policyRefusal;

  if (drawProfiles && knownEventType) {
    const eventParticipantType =
      (isMatchUpEventType(SINGLES)(knownEventType) && INDIVIDUAL) ||
      (isMatchUpEventType(DOUBLES)(knownEventType) && PAIR) ||
      knownEventType;
    const uniqueParticipants = eventGeneratesOwnParticipants(eventProfile);
    const { stageParticipantsCount, uniqueParticipantsCount, uniqueParticipantStages } = getStageParticipantsCount({
      uniqueParticipants,
      drawProfiles,
      category,
      gender,
    });

    const eventParticipants = uniqueParticipantStages
      ? generateEventParticipants({
          event: { eventType, category, gender },
          uniqueParticipantsCount,
          participantsProfile: eventProfile.participantsProfile,
          ratingsParameters: eventProfile.ratingsParameters,
          // the event's position in the record, which keeps prefixed participant IDs distinct between events
          eventIndex: tournamentRecord.events?.indexOf(event),
          tournamentRecord,
          eventProfile,
          uuids: eventProfile.uuids,
        })
      : {};
    if (eventParticipants?.error) return eventParticipants;
    const { uniqueDrawParticipants = [], uniqueParticipantIds = [] } = eventParticipants ?? {};

    allUniqueParticipantIds.push(...uniqueParticipantIds);

    const { stageParticipants } = getStageParticipants({
      targetParticipants: tournamentRecord.participants ?? [],
      allUniqueParticipantIds,
      stageParticipantsCount,
      eventParticipantType,
      gender,
    });

    let result: any = generateFlights({
      uniqueParticipants,
      uniqueDrawParticipants,
      autoEntryPositions: eventProfile.autoEntryPositions,
      stageParticipants,
      tournamentRecord,
      drawProfiles,
      category,
      gender,
      event,
    });
    if (result.error) return result;

    result = generateFlightDrawDefinitions({
      matchUpStatusProfile: eventProfile.matchUpStatusProfile,
      completeAllMatchUps: eventProfile.completeAllMatchUps,
      randomWinningSide: eventProfile.randomWinningSide,
      tournamentRecord,
      drawProfiles,
      isMock: eventProfile.isMock,
      event,
    });
    if (result.error) return result;

    drawIds.push(...result.drawIds);
  }

  if (publish) {
    publishEventRecorded({ tournamentRecord, event });
  }

  return SUCCESS;
}

function findEventByProfile(events: Tournament['events'], eventProfile: EventPolicyArgs['eventProfile']) {
  return events?.find(
    (event, index) =>
      (eventProfile.eventIndex !== undefined && index === eventProfile.eventIndex) ||
      (eventProfile.eventName && event.eventName === eventProfile.eventName) ||
      (eventProfile.eventId && event.eventId === eventProfile.eventId),
  );
}

/**
 * The call's options an existing event falls back to when its eventProfile does not set them. The profile's
 * own setting wins; `{ ...eventProfile, ...params }` let every top-level key replace it, an undefined one
 * included, and handed the event the call's top-level `drawProfiles` in place of its own.
 */
const EVENT_FALLBACK_KEYS = [
  'autoEntryPositions',
  'completeAllMatchUps',
  'isMock',
  'matchUpStatusProfile',
  'participantsProfile',
  'randomWinningSide',
  'ratingsParameters',
  'uuids',
] as const;

function withFallbacks(eventProfile: MockEventProfile, params: ModifyTournamentRecordArgs): MockEventProfile {
  const resolved = { ...eventProfile };
  for (const key of EVENT_FALLBACK_KEYS) {
    if (resolved[key] == null) Object.assign(resolved, { [key]: params[key] });
  }
  return resolved;
}

function handleExistingEvent({
  allUniqueParticipantIds,
  tournamentRecord,
  profileIndex,
  eventProfile,
  drawIds,
  params,
  event,
}: ExistingEventArgs & { params: ModifyTournamentRecordArgs }) {
  const result = processExistingEvent({
    profileIndex,
    event,
    eventProfile: withFallbacks(eventProfile, params),
    tournamentRecord,
    allUniqueParticipantIds,
    drawIds,
  });
  return result;
}

type ProfileChanges = ProfileIds & {
  tournamentRecord: Tournament;
  eventIds: string[];
  params: ModifyTournamentRecordArgs;
};

function handleNewEvent({
  eventProfile,
  tournamentRecord,
  allUniqueParticipantIds,
  eventIds,
  drawIds,
  params,
  eventIndex,
  profileIndex,
}: ProfileChanges & Pick<EventPolicyArgs, 'eventProfile' | 'profileIndex'> & { eventIndex: number }) {
  const result: any = generateEventWithFlights({
    startDate: tournamentRecord.startDate,
    allUniqueParticipantIds,
    matchUpStatusProfile: params.matchUpStatusProfile,
    participantsProfile: params.participantsProfile,
    completeAllMatchUps: params.completeAllMatchUps,
    autoEntryPositions: params.autoEntryPositions,
    randomWinningSide: params.randomWinningSide,
    ratingsParameters: eventProfile.ratingsParameters,
    tournamentRecord,
    eventProfile,
    profileIndex,
    eventIndex,
    uuids: params.uuids,
  });
  if (result.error) return result;

  const { eventId, drawIds: generatedDrawIds, uniqueParticipantIds } = result;

  if (generatedDrawIds) drawIds.push(...generatedDrawIds);
  eventIds.push(eventId);

  if (uniqueParticipantIds?.length) allUniqueParticipantIds.push(...uniqueParticipantIds);

  return { eventIndexIncrement: 1 };
}

function processEventProfiles({
  eventProfiles,
  tournamentRecord,
  allUniqueParticipantIds,
  eventIds,
  drawIds,
  params,
}: ProfileChanges & { eventProfiles: NonNullable<ModifyTournamentRecordArgs['eventProfiles']> }) {
  let eventIndex = tournamentRecord.events?.length || 0;

  for (const [profileIndex, eventProfile] of eventProfiles.entries()) {
    const event = findEventByProfile(tournamentRecord.events, eventProfile);

    if (event) {
      const result = handleExistingEvent({
        profileIndex,
        event,
        eventProfile,
        tournamentRecord,
        allUniqueParticipantIds,
        drawIds,
        params,
      });
      if (result?.error) return result;
    } else {
      const result = handleNewEvent({
        eventProfile,
        tournamentRecord,
        allUniqueParticipantIds,
        eventIds,
        drawIds,
        params,
        eventIndex,
        profileIndex,
      });
      if (result?.error) return result;
      eventIndex += result?.eventIndexIncrement || 1;
    }
  }

  return SUCCESS;
}

function processDrawProfiles({
  drawProfiles,
  tournamentRecord,
  allUniqueParticipantIds,
  eventIds,
  drawIds,
  params,
}: ProfileChanges & { drawProfiles: NonNullable<ModifyTournamentRecordArgs['drawProfiles']> }) {
  let drawIndex = (tournamentRecord.events ?? [])
    .flatMap((event) => event.drawDefinitions?.map(() => 1) ?? [])
    .reduce((a, b) => a + b, 0);

  for (const drawProfile of drawProfiles) {
    const result = generateEventWithDraw({
      startDate: tournamentRecord.startDate,
      allUniqueParticipantIds,
      matchUpStatusProfile: params.matchUpStatusProfile,
      participantsProfile: params.participantsProfile,
      completeAllMatchUps: params.completeAllMatchUps,
      autoEntryPositions: params.autoEntryPositions,
      hydrateCollections: params.hydrateCollections,
      randomWinningSide: params.randomWinningSide,
      ratingsParameters: params.ratingsParameters,
      tournamentRecord,
      // the event is added (public addEvent) before its entries and draw, as a client would
      addToRecord: true,
      drawProfile,
      drawIndex,
      uuids: params.uuids,
    });
    if (result.error) return result;

    const { drawId, eventId, uniqueParticipantIds } = result;

    if (drawId) drawIds.push(drawId);
    eventIds.push(eventId);

    if (uniqueParticipantIds?.length) allUniqueParticipantIds.push(...uniqueParticipantIds);

    drawIndex += 1;
  }

  return SUCCESS;
}

function applySchedulingProfile({
  schedulingProfile,
  autoSchedule,
  periodLength,
  tournamentRecord,
}: Pick<
  ModifyTournamentRecordArgs,
  'schedulingProfile' | 'autoSchedule' | 'periodLength' | 'tournamentRecord'
>): ResultType & {
  scheduledRounds?: unknown[];
  schedulerResult?: object;
} {
  let scheduledRounds: any = [];
  let schedulerResult = {};

  if (schedulingProfile?.length) {
    const tournamentRecords = {
      [tournamentRecord.tournamentId]: tournamentRecord,
    };
    const result = setSchedulingProfileRecorded({
      // validated by setSchedulingProfile, which refuses a profile that is not one
      schedulingProfile: schedulingProfile as ScheduleProfileDate[],
      tournamentRecords,
    });
    if (result.error) return result;

    if (autoSchedule) {
      const { tournamentId } = tournamentRecord;
      const tournamentRecords = { [tournamentId]: tournamentRecord };

      schedulerResult = scheduleProfileRoundsRecorded({
        tournamentRecords,
        periodLength,
      });
    }
  }

  return { scheduledRounds, schedulerResult };
}

/**
 * All or nothing by default: a refusal (or a throw) leaves the record exactly as it was passed, in the
 * caller's own objects, and the caller's `uuids` pool is consumed only when the call succeeds.
 *
 * Before (assessment M10, 2026-10-17): a valid draw followed by an unrecognized draw type returned
 * ERR_UNRECOGNIZED_DRAW_TYPE with 4 participants and an event already written, and the error said
 * nothing about them; a corrected retry then stacked onto the half-built record.
 *
 * `keepPartial: true` keeps what was written before the refusal and reports it as `retained` (the ids
 * the record gained, read from the record itself), for a caller who would rather inspect or keep a
 * partial build than start again.
 */
/** Typed as succeeding, like `generateTournamentRecord`: a refusal still returns `{ error }` at runtime. */
export type ModifyTournamentRecordResult = ResultType & {
  totalParticipantsCount: number;
  methods?: RecordedMethod[];
  scheduledRounds?: ReturnType<typeof generateScheduledRounds>['scheduledRounds'];
  schedulerResult?: ScheduledProfile;
  retained?: boolean;
  eventIds: string[];
  venueIds: string[];
  drawIds: string[];
};

export function modifyTournamentRecord(params: ModifyTournamentRecordArgs): ModifyTournamentRecordResult {
  // the generators write to the tieFormats they work from; the caller's stay as given
  const owned = withOwnTieFormats(params);
  if (!owned?.recordMethods) return modifyRecord(owned);

  // the engine calls that make these modifications to the record as it was passed, with no `newTournamentRecord`:
  // replayed onto that record they make the same modifications (see scenarioRecorder)
  startRecording();
  try {
    const result = modifyRecord(owned);
    const methods = stopRecording();
    // a refusal wrote nothing (all or nothing), so there is nothing to replay; `keepPartial` kept what was written
    return result?.error && !result.retained ? result : { ...result, methods };
  } finally {
    // a throw or a refusal must not leave a recording open for the next, unrelated generation
    stopRecording();
  }
}

function modifyRecord(params: ModifyTournamentRecordArgs) {
  if (!params?.tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  // checked before anything is written: an option the generators do not read is refused, not ignored
  const unknownOption = checkProfileKeys(params, MODIFY_TOURNAMENT_RECORD_KEYS, ENGINE_SUPPLIED_KEYS);
  if (unknownOption) return unknownOption;
  const keepPartial = params.keepPartial === true;
  const before = recordIds(params.tournamentRecord);
  const snapshot = keepPartial ? undefined : cloneState(params.tournamentRecord);
  const uuids = !keepPartial && Array.isArray(params.uuids) ? [...params.uuids] : params.uuids;

  let result;
  try {
    result = applyModifications({ ...params, uuids });
  } catch (err) {
    if (snapshot) restoreState(snapshot);
    throw err;
  }

  if (result?.error) {
    if (snapshot) {
      restoreState(snapshot);
      return result;
    }
    return { ...result, retained: retainedSince(before, params.tournamentRecord) };
  }

  // the pool was drawn from a copy: commit what the successful call consumed
  if (uuids !== params.uuids && Array.isArray(params.uuids))
    params.uuids.splice(0, params.uuids.length, ...(uuids as string[]));
  return result;
}

type RecordIds = { participantIds: string[]; eventIds: string[]; drawIds: string[]; venueIds: string[] };

function recordIds(tournamentRecord: Tournament): RecordIds {
  const events = tournamentRecord.events ?? [];
  return {
    participantIds: (tournamentRecord.participants ?? []).map(({ participantId }) => participantId),
    drawIds: events.flatMap((event) => (event.drawDefinitions ?? []).map(({ drawId }) => drawId)),
    venueIds: (tournamentRecord.venues ?? []).map(({ venueId }) => venueId),
    eventIds: events.map(({ eventId }) => eventId),
  };
}

function retainedSince(before: RecordIds, tournamentRecord: Tournament): RecordIds {
  const after = recordIds(tournamentRecord);
  const added = (key: keyof RecordIds) => after[key].filter((id) => !before[key].includes(id));
  return {
    participantIds: added('participantIds'),
    eventIds: added('eventIds'),
    drawIds: added('drawIds'),
    venueIds: added('venueIds'),
  };
}

function applyModifications(params: ModifyTournamentRecordArgs) {
  const { schedulingProfile, tournamentRecord, autoSchedule, periodLength, venueProfiles, drawProfiles, uuids } =
    params;

  // the caller's profiles are configuration, not scratch space: the gender and idPrefix adjustments
  // below are made on copies, so passing the same profile twice asks for the same thing twice
  const participantsProfile = { ...params.participantsProfile };
  const eventProfiles = params.eventProfiles?.map((eventProfile: MockEventProfile) => ({ ...eventProfile }));

  const allUniqueParticipantIds: string[] = [];
  const eventIds: string[] = [];
  const drawIds: string[] = [];

  eventProfiles?.forEach((eventProfile: MockEventProfile) => {
    const event = findEventByProfile(tournamentRecord.events, eventProfile);

    if (event?.gender) {
      eventProfile.gender = event.gender;
    }
  });

  const participantsCount = tournamentRecord.participants?.length || undefined;
  if (participantsCount && participantsProfile?.idPrefix) {
    participantsProfile.idPrefix = `${participantsProfile.idPrefix}-${participantsCount}`;
  }

  const result = addTournamentParticipants({
    startDate: tournamentRecord.startDate,
    participantsProfile,
    tournamentRecord,
    eventProfiles,
    drawProfiles,
    uuids,
  });
  if (!result.success) return result;

  // what the nested generators read as `params`: the adjusted copies, never the caller's objects
  const generationParams = {
    ...params,
    participantsProfile: params.participantsProfile ? participantsProfile : undefined,
    eventProfiles,
  };

  if (eventProfiles) {
    const eventResult = processEventProfiles({
      eventProfiles,
      tournamentRecord,
      allUniqueParticipantIds,
      eventIds,
      drawIds,
      params: generationParams,
    });
    if (eventResult.error) return eventResult;
  }

  if (drawProfiles) {
    const drawResult = processDrawProfiles({
      drawProfiles,
      tournamentRecord,
      allUniqueParticipantIds,
      eventIds,
      drawIds,
      params: generationParams,
    });
    if ((drawResult as ResultType).error) return drawResult;
  }

  const venueIds = venueProfiles?.length ? generateVenues({ tournamentRecord, venueProfiles }) : [];
  if (!Array.isArray(venueIds)) return venueIds;

  const schedulingResult = applySchedulingProfile({
    tournamentRecord,
    schedulingProfile,
    autoSchedule,
    periodLength,
  });
  if (schedulingResult.error) return schedulingResult;

  const { scheduledRounds, schedulerResult } = schedulingResult;

  // a record that has never held a participant may have no participants array
  const totalParticipantsCount = tournamentRecord.participants?.length ?? 0;

  return {
    totalParticipantsCount,
    scheduledRounds,
    schedulerResult,
    ...SUCCESS,
    eventIds,
    venueIds,
    drawIds,
  };
}
