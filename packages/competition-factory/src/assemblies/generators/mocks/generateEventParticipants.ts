import { isMatchUpEventType } from '@Helpers/matchUpEventTypes/isMatchUpEventType';
import { getParticipantId } from '@Functions/global/extractors';
import { generateParticipants } from './generateParticipants';
import { rebuildPairsAsMixed } from './rebuildPairsAsMixed';
import { addParticipantsRecorded, storedParticipants } from './recordedWrites';
import { coercedGender } from '@Helpers/coercedGender';
import { isGendered } from '@Validators/isGendered';

// constants and types
import type { MockEventProfile, MockParticipantsProfile } from '@Types/mocksTypes';
import { MAIN, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { Participant, Tournament } from '@Types/tournamentTypes';
import { INDIVIDUAL, PAIR } from '@Constants/participantConstants';
import { MALE, FEMALE, MIXED } from '@Constants/genderConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { ResultType } from '@Types/factoryTypes';
import type { HydratedParticipant } from '@Types/hydrated';

type GenerateEventParticipantsArgs = {
  // an existing event's attributes, or a new event's as its profile gives them
  event: Pick<MockEventProfile, 'eventType' | 'category' | 'gender'>;
  participantsProfile?: MockParticipantsProfile;
  uniqueParticipantsCount: Record<string, number>;
  ratingsParameters?: Record<string, unknown>;
  eventProfile: MockEventProfile;
  tournamentRecord: Tournament;
  eventIndex?: number;
  uuids?: string[];
};

export function generateEventParticipants(params: GenerateEventParticipantsArgs): ResultType & {
  uniqueDrawParticipants?: HydratedParticipant[];
  uniqueParticipantIds?: string[];
} {
  const { uniqueParticipantsCount, ratingsParameters, tournamentRecord, eventProfile, eventIndex, event, uuids } =
    params;

  const { category, gender, eventType } = event;
  // the eventProfile's own participantsProfile is merged over the call's (top-level) one: the event wins
  const participantsProfile = { ...params.participantsProfile, ...eventProfile.participantsProfile };

  const eventParticipantType =
    (isMatchUpEventType(SINGLES)(eventType) && INDIVIDUAL) ||
    (isMatchUpEventType(DOUBLES)(eventType) && PAIR) ||
    eventType;

  const mainParticipantsCount = uniqueParticipantsCount[MAIN] || 0;
  const qualifyingParticipantsCount = uniqueParticipantsCount[QUALIFYING] || 0;

  const participantsCount = eventProfile.drawProfiles?.length
    ? mainParticipantsCount + qualifyingParticipantsCount
    : (eventProfile.participantsProfile?.participantsCount ?? 0);

  // a gendered event's entries must match its gender, so it wins over a participantsProfile sex
  const sex = isGendered(gender) ? gender : participantsProfile.sex;

  // MIXED DOUBLES: ensure the person pool has balanced MALE/FEMALE counts so
  // `rebuildPairsAsMixed` (called after generation) can assemble M+F pairs.
  // Without this the auto-generated PAIRs are random-sex and fail
  // `checkValidEntries` → ERR_INVALID_ENTRIES. See generateEventWithDraw.ts
  // for the sibling fix on the drawProfiles path.
  const isMixedDoubles = eventParticipantType === PAIR && coercedGender(gender) === MIXED;
  const gendersCount = isMixedDoubles ? { [MALE]: participantsCount, [FEMALE]: participantsCount } : undefined;

  // the event index keeps prefixed IDs distinct between events; a caller that has none gets the bare prefix
  const eventSegment = eventIndex == null ? '' : `${eventIndex}-`;
  const idPrefix = participantsProfile.idPrefix ? `E-${eventSegment}${participantsProfile.idPrefix}` : undefined;
  const generated = generateParticipants({
    ...participantsProfile,
    // the most specific setting wins: the eventProfile's, then its participantsProfile's, then the call's
    scaledParticipantsCount: eventProfile.scaledParticipantsCount ?? participantsProfile.scaledParticipantsCount,
    rankingRange: eventProfile.rankingRange ?? participantsProfile.rankingRange,
    // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
    uuids: eventProfile.uuids || participantsProfile.uuids || uuids,
    consideredDate: tournamentRecord?.startDate,
    consideredEndDate: tournamentRecord?.endDate,
    participantType: eventParticipantType,
    participantsCount,
    ratingsParameters,
    gendersCount,
    category,
    idPrefix,
    sex,
  });
  if (generated.error) return generated;
  const uniqueFlightParticipants = generated.participants;

  const participants = uniqueFlightParticipants as Participant[];
  if (isMixedDoubles) {
    rebuildPairsAsMixed(participants);
  }
  const result = addParticipantsRecorded({
    tournamentRecord,
    participants,
  });
  if (result.error) return result;

  // the participants as stored (addParticipants stores normalized copies), as later generation reads and writes them
  const storedFlightParticipants = storedParticipants(tournamentRecord, uniqueFlightParticipants ?? []);
  const uniqueDrawParticipants = storedFlightParticipants.filter(
    ({ participantType }) => participantType === eventParticipantType,
  );
  const uniqueParticipantIds = uniqueFlightParticipants?.map(getParticipantId);

  return { uniqueDrawParticipants, uniqueParticipantIds };
}
