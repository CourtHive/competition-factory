import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';

// fixtures and constants
import ratingsParameters from '@Fixtures/ratings/ratingsParameters';
import { DOUBLES } from '@Constants/eventConstants';

const DEFAULT_RATING = 0;

/**
 * Each side's rating, as a number. An adHocRating is a number, or (on the dynamic-ratings path) the ScaleItem
 * `generateDynamicRatings` produced, whose scaleValue is read through the scale's accessor (`resolveScaleValueNumber`).
 * A pair's rating is the sum of its individuals'.
 */
export function getSideRatings({ tournamentParticipants, adHocRatings, eventType, scaleName, pairing }) {
  const defaultRating = ratingsParameters[scaleName]?.defaultInitialization ?? DEFAULT_RATING;
  const ratingOf = (participantId: string): number => {
    const rating = adHocRatings[participantId];
    const scaleValue = rating && typeof rating === 'object' && 'scaleValue' in rating ? rating.scaleValue : rating;
    return resolveScaleValueNumber(scaleValue, { scaleName }) || defaultRating;
  };
  return pairing.split('|').map((participantId) => {
    if (eventType === DOUBLES) {
      const individualParticipantIds = tournamentParticipants?.find(
        (participant) => participant.participantId === participantId,
      )?.individualParticipantIds;

      return !individualParticipantIds
        ? defaultRating * 2
        : individualParticipantIds.reduce((total: number, participantId: string) => total + ratingOf(participantId), 0);
    } else {
      return ratingOf(participantId);
    }
  });
}
