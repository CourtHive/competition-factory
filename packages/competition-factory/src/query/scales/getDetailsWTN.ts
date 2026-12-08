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
  const scaleItem = eventType
    ? participant?.ratings?.[eventType]?.find(({ scaleName }) => scaleName === WTN)
    : undefined;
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
