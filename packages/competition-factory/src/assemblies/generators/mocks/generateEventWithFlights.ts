import { addEventEntriesRecorded, addEventRecorded, publishEventRecorded } from './recordedWrites';
import { getStageParticipantsCount } from '@Query/drawDefinition/getStageParticipantsCount';
import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { getStageParticipants } from '@Query/drawDefinition/getStageParticipants';
import { generateFlightDrawDefinitions } from './generateFlightDrawDefinitions';
import { eventGeneratesOwnParticipants } from './eventGeneratesOwnParticipants';
import { generateEventParticipants } from './generateEventParticipants';
import tieFormatDefaults from '@Helpers/tieFormats/tieFormatDefaults';
import { resolveCompletionOptions } from './resolveCompletionOptions';
import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { addEventTimeItem } from '@Mutate/timeItems/addTimeItem';
import { attachProfilePolicies } from './attachProfilePolicies';
import { getParticipantId } from '@Functions/global/extractors';
import { isValidExtension } from '@Validators/isValidExtension';
import { withMockCollectionIds } from './mockCollectionIds';
import { coercedGender } from '@Helpers/coercedGender';
import { generateFlights } from './generateFlights';
import { profileEventValues, profileTieFormat } from './profileEventValues';
import { UUID } from '@Tools/UUID';

// constants
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { MAIN } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { OTHER } from '@Constants/genderConstants';

// types
import type { MockCompletionOptions, MockEventProfile, MockParticipantsProfile } from '@Types/mocksTypes';
import type { BallTypeUnion, Event, Tournament } from '@Types/tournamentTypes';
import type { GenerateEventWithDrawArgs } from './generateEventWithDraw';
import { BallTypeEnum } from '@Types/tournamentTypes';

type GenerateEventWithFlightsArgs = MockCompletionOptions & {
  deferredOutcomes?: GenerateEventWithDrawArgs['deferredOutcomes'];
  participantsProfile?: MockParticipantsProfile;
  ratingsParameters?: Record<string, unknown>;
  useExistingParticipants?: boolean;
  allUniqueParticipantIds: string[];
  autoEntryPositions?: boolean;
  hydrateCollections?: boolean;
  eventProfile: MockEventProfile;
  tournamentRecord: Tournament;
  random?: () => number;
  /** the position of the eventProfile in the call, which names it in a refusal; the eventIndex when absent */
  profileIndex?: number;
  eventIndex?: number;
  startDate?: string;
  publish?: boolean;
  isMock?: boolean;
  uuids?: string[];
};

type BuildEventObjectArgs = Pick<
  MockEventProfile,
  | 'policyDefinitions'
  | 'eventExtensions'
  | 'surfaceCategory'
  | 'processCodes'
  | 'discipline'
  | 'eventLevel'
  | 'timeItems'
  | 'tieFormat'
  | 'ballType'
  | 'category'
  | 'gender'
> & {
  eventType: NonNullable<MockEventProfile['eventType']>;
  categoryName?: string;
  eventProfile: MockEventProfile;
  profileIndex?: number;
  eventName: string;
  eventId: string;
};

const BALL_TYPES: string[] = Object.values(BallTypeEnum);
const isBallType = (ballType: string): ballType is BallTypeUnion => BALL_TYPES.includes(ballType);

// a gender outside the gender vocabulary (MALE, FEMALE, MIXED, ANY) is refused; OTHER is a sex, not a gender
const isUnrecognisedGender = (gender?: string) => !!gender && coercedGender(gender) === OTHER;

export function generateEventWithFlights(params: GenerateEventWithFlightsArgs) {
  const {
    allUniqueParticipantIds,
    useExistingParticipants,
    matchUpStatusProfile,
    participantsProfile,
    completeAllMatchUps,
    autoEntryPositions,
    hydrateCollections,
    randomWinningSide,
    ratingsParameters,
    tournamentRecord,
    eventProfile,
    profileIndex,
    eventIndex,
    publish,
    random,
    isMock,
    uuids,
  } = params;
  let gender = eventProfile.gender;
  let eventName = eventProfile.eventName;

  const {
    eventType = SINGLES,
    policyDefinitions,
    drawProfiles = [],
    eventExtensions,
    surfaceCategory,
    processCodes,
    discipline,
    eventLevel,
    timeItems,
    ballType,
    category,
  } = eventProfile;

  // a tieFormat, tieFormatName or tieFormatId on a profile that is not TEAM, or on one of its drawProfiles, is refused
  // before anything is generated
  for (const profile of [eventProfile, ...drawProfiles]) {
    const tieFormatRefusal = nonTeamTieFormatRefusal(profile, eventType);
    if (tieFormatRefusal) return tieFormatRefusal;
    if (isUnrecognisedGender(profile.gender)) return { error: INVALID_VALUES, context: { gender: profile.gender } };
  }

  const eventId = eventProfile.eventId || UUID(undefined, random);
  // the default TEAM format is built for the event's category and gender, each refused as addEvent refuses it
  const resolvedTieFormat = eventTieFormat({
    eventProfile,
    eventType,
    category,
    gender,
    eventId,
    hydrateCollections,
    isMock,
  });
  if (resolvedTieFormat.error) return resolvedTieFormat;
  const { tieFormat } = resolvedTieFormat;

  const targetParticipants = tournamentRecord.participants;

  for (const drawProfile of drawProfiles) {
    if (!gender && drawProfile.gender) gender = drawProfile?.gender;
  }

  // an eventProfile's participantsProfile with more than a participantsCount: the event generates its own participants
  const uniqueParticipants = eventGeneratesOwnParticipants(eventProfile);
  const { stageParticipantsCount, uniqueParticipantsCount, uniqueParticipantStages } = getStageParticipantsCount({
    uniqueParticipants,
    drawProfiles,
    category,
    gender,
    useExistingParticipants,
  });

  const eventParticipantType =
    (isMatchUpEventType(SINGLES)(eventType) && INDIVIDUAL) ||
    (isMatchUpEventType(DOUBLES)(eventType) && PAIR) ||
    eventType;

  const eventParticipants = uniqueParticipantStages
    ? generateEventParticipants({
        event: { eventType, category, gender },
        uniqueParticipantsCount,
        participantsProfile,
        ratingsParameters,
        tournamentRecord,
        eventProfile,
        eventIndex,
        uuids,
      })
    : {};
  // a refusal was destructured away here, and the event was generated without its participants
  if (eventParticipants?.error) return eventParticipants;
  const { uniqueDrawParticipants = [], uniqueParticipantIds = [] } = eventParticipants ?? {};

  const categoryName = category?.categoryName || category?.ageCategoryCode || category?.ratingType;
  eventName = eventName || categoryName || 'Generated Event';

  const built: any = buildEventObject({
    profileIndex: profileIndex ?? eventIndex,
    eventProfile,
    surfaceCategory,
    processCodes,
    discipline,
    eventLevel,
    eventExtensions,
    policyDefinitions,
    timeItems,
    eventName,
    eventType,
    tieFormat,
    ballType,
    category,
    eventId,
    gender,
    categoryName,
  });
  if (built.error) return built;
  const newEvent = built.event;

  let drawIds;
  // added before its entries and draws, as a client would: public addEvent, no bypass
  const eventResult: any = addEventRecorded({
    suppressNotifications: false,
    tournamentRecord,
    event: newEvent,
  });
  if (eventResult.error) return eventResult;
  const event = eventResult?.event;

  // Generate Flights ---------------------------------------------------------
  const { stageParticipants } = getStageParticipants({
    // the participants this event generated for itself are not drawn from the pool as well
    allUniqueParticipantIds: [...allUniqueParticipantIds, ...uniqueParticipantIds],
    stageParticipantsCount,
    eventParticipantType,
    targetParticipants,
    gender,
  });

  if (drawProfiles?.length) {
    const flightResult = generateFlights({
      uniqueParticipants,
      uniqueDrawParticipants,
      useExistingParticipants,
      autoEntryPositions,
      stageParticipants,
      tournamentRecord,
      drawProfiles,
      category,
      gender,
      event,
    });
    if (flightResult.error) return flightResult;

    // the eventProfile's own completion options take precedence over the top-level ones for its draws
    const completion = resolveCompletionOptions(eventProfile, {
      matchUpStatusProfile,
      completeAllMatchUps,
      randomWinningSide,
    });
    const drawDefinitionResult = generateFlightDrawDefinitions({
      deferredOutcomes: params.deferredOutcomes,
      matchUpStatusProfile: completion.matchUpStatusProfile,
      completeAllMatchUps: completion.completeAllMatchUps,
      randomWinningSide: completion.randomWinningSide,
      tournamentRecord,
      drawProfiles,
      random,
      isMock,
      event,
    });
    if (drawDefinitionResult.error) return drawDefinitionResult;
    drawIds = drawDefinitionResult.drawIds;
  } else if (eventProfile?.participantsProfile?.participantsCount) {
    const eventParticipantIds = uniqueDrawParticipants.map(getParticipantId);

    if (eventParticipantIds.length) {
      const result = addEventEntriesRecorded({
        participantIds: eventParticipantIds,
        autoEntryPositions,
        tournamentRecord,
        entryStage: MAIN,
        event,
      });
      if (result.error) return result;
    }
  }

  if (publish) {
    publishEventRecorded({ tournamentRecord, event });
  }

  // When pulling from a preset pool, report the participants this event consumed
  // so subsequent events (via `allUniqueParticipantIds`) don't re-select them.
  // Synthesized participants are already tracked through `uniqueParticipantIds`.
  const consumedExistingIds = useExistingParticipants
    ? [...(stageParticipants.MAIN ?? []), ...(stageParticipants.QUALIFYING ?? [])].map((p) => p.participantId)
    : [];

  return {
    drawIds,
    eventId,
    uniqueParticipantIds: [...new Set([...uniqueParticipantIds, ...consumedExistingIds])],
  };
}

/**
 * The profile's tieFormat (its collectionIds minted for a mock), or the default TEAM format built for the event's
 * category and gender, each refused as addEvent refuses it. A profile tieFormat is validated where the event is built.
 */
function eventTieFormat({
  hydrateCollections,
  eventProfile,
  eventType,
  category,
  eventId,
  gender,
  isMock,
}: Pick<MockEventProfile, 'category' | 'gender'> & {
  eventProfile: MockEventProfile;
  hydrateCollections?: boolean;
  eventType: string;
  isMock?: boolean;
  eventId: string;
}): { tieFormat?: MockEventProfile['tieFormat'] } & Omit<ReturnType<typeof profileTieFormat>, 'tieFormat'> {
  // a falsy profile tieFormat falls through, as before
  if (eventProfile.tieFormat) return { tieFormat: withMockCollectionIds(eventProfile.tieFormat, { eventId, isMock }) };
  if (eventType !== TEAM) return {};
  const { values, ...refusal } = profileEventValues({ category, gender });
  if (refusal.error) return refusal;
  return { tieFormat: tieFormatDefaults({ event: { eventId, ...values }, hydrateCollections, isMock }) };
}

function buildEventObject({
  profileIndex,
  eventProfile,
  surfaceCategory,
  processCodes,
  discipline,
  eventLevel,
  eventExtensions,
  policyDefinitions,
  timeItems,
  eventName,
  eventType,
  tieFormat,
  ballType,
  category,
  eventId,
  gender,
  categoryName,
}: BuildEventObjectArgs) {
  let { eventAttributes } = eventProfile;
  if (typeof eventAttributes !== 'object') eventAttributes = {};

  // an event's ball type is kept on its category; a profile's ballType is refused when it is not a ball type or when
  // the profile's category names a different one
  let profileCategory = category;
  if (ballType) {
    const conflicting = !!category?.ballType && category.ballType !== ballType;
    if (!isBallType(ballType) || conflicting)
      return { error: INVALID_VALUES, context: { ballType, categoryBallType: category?.ballType } };
    profileCategory = { ...category, ballType };
  }

  // each value is refused as addEvent refuses it, and otherwise narrowed to the Event's types
  const { values, ...refusal } = profileEventValues({
    category: profileCategory,
    surfaceCategory,
    eventLevel,
    eventType,
    gender,
  });
  if (refusal.error) return refusal;
  const checkedTieFormat = profileTieFormat(tieFormat);
  if (checkedTieFormat.error) return checkedTieFormat;

  // the profile's eventAttributes first, as they always were: the profile's own values are written over them. A value
  // the profile does not give is left out, so it neither sits on the event as undefined nor erases an attribute's value
  const profileValues = {
    ...values,
    tieFormat: checkedTieFormat.tieFormat,
    processCodes,
    discipline,
    eventName,
    eventId,
  };
  const givenValues = Object.fromEntries(Object.entries(profileValues).filter(([, value]) => value !== undefined));
  const newEvent: Event = { eventId };
  Object.assign(newEvent, eventAttributes, givenValues);

  if (eventExtensions?.length && Array.isArray(eventExtensions)) {
    const extensions = eventExtensions.filter((extension) => isValidExtension({ extension }));
    if (extensions?.length) Object.assign(newEvent, { extensions });
  }

  if (Array.isArray(timeItems)) {
    timeItems.forEach((timeItem) => addEventTimeItem({ event: newEvent, timeItem }));
  }

  const option = `eventProfiles[${profileIndex}].policyDefinitions`;
  const policyRefusal = attachProfilePolicies({ policyDefinitions, event: newEvent, option });
  if (policyRefusal) return policyRefusal;

  if (newEvent.category) newEvent.category.categoryName = categoryName;

  return { event: newEvent };
}
