import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import { pairingIds } from './generateCandidate';

// fixtures and constants
import ratingsParameters from '@Fixtures/ratings/ratingsParameters';
import { DOUBLES } from '@Constants/eventConstants';
import { DYNAMIC } from '@Constants/scaleConstants';

import type { Participant, EventTypeUnion } from '@Types/tournamentTypes';
import type { DrawMaticRatings } from './generateDrawMaticRound';

const DEFAULT_RATING = 0;
const DYNAMIC_SUFFIX = `.${DYNAMIC}`;

// a ScaleItem names its own scale; a dynamic one (`UTR.DYNAMIC`) is read through its rating type's accessor
function ratingTypeOf(scaleItemName: unknown, scaleName?: string): string | undefined {
  if (typeof scaleItemName !== 'string') return scaleName;
  return scaleItemName.endsWith(DYNAMIC_SUFFIX) ? scaleItemName.slice(0, -DYNAMIC_SUFFIX.length) : scaleItemName;
}

/**
 * Each side's rating, as a number. An adHocRating is a number, or (on the dynamic-ratings path) the ScaleItem
 * `generateDynamicRatings` produced, whose scaleValue is read through its own scale's accessor (`resolveScaleValueNumber`).
 * A pair's rating is the sum of its individuals'.
 */
export function getSideRatings({
  tournamentParticipants,
  adHocRatings,
  eventType,
  scaleName,
  pairing,
}: {
  tournamentParticipants?: Pick<Participant, 'participantId' | 'individualParticipantIds'>[];
  adHocRatings: DrawMaticRatings;
  eventType?: EventTypeUnion;
  scaleName?: string;
  pairing: string;
}) {
  const defaultRating =
    ratingsParameters[scaleName as keyof typeof ratingsParameters]?.defaultInitialization ?? DEFAULT_RATING;
  const ratingOf = (participantId: string): number => {
    const rating = adHocRatings[participantId];
    const isScaleItem = !!rating && typeof rating === 'object' && 'scaleValue' in rating;
    const scaleValue = isScaleItem ? rating.scaleValue : rating;
    const ratingType = isScaleItem ? ratingTypeOf(rating.scaleName, scaleName) : scaleName;
    // a rating of 0 is a rating; only an unrated entrant takes the scale's default
    return resolveScaleValueNumber(scaleValue, { scaleName: ratingType }) ?? defaultRating;
  };
  return pairingIds(pairing).map((participantId) => {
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
