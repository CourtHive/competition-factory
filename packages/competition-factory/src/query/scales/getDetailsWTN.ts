import { isObject } from '@Tools/objects';

// constants and types
import type { EventTypeUnion } from '@Types/tournamentTypes';
import type { HydratedParticipant } from '@Types/hydrated';
import { WTN } from '@Constants/ratingConstants';

export function getDetailsWTN({
  participant,
  eventType,
}: {
  participant?: HydratedParticipant;
  eventType?: EventTypeUnion;
}) {
  const personId = participant?.person?.personId;
  const personOtherId = participant?.person?.personOtherIds?.[0];
  const tennisId = participant?.person?.tennisId;
  // ratings are keyed by event type; without one the key "undefined" is read, as an absent key always was
  const ratings: Record<string, NonNullable<HydratedParticipant['ratings']>[EventTypeUnion]> | undefined =
    participant?.ratings;
  const scaleItem = ratings?.[String(eventType)]?.find(({ scaleName }) => scaleName === WTN);
  // a WTN scale value is an object holding the rating and its confidence: anything else holds neither
  const personWTN = scaleItem?.scaleValue;
  const { wtnRating, confidence } = isObject(personWTN) ? personWTN : {};
  return {
    timeStamp: scaleItem?.scaleDate,
    personOtherId,
    confidence,
    wtnRating,
    personId,
    tennisId,
  };
}
