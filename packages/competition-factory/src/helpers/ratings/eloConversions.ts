import { convertRange } from '@Tools/math';

// constants and fixtures
import ratingsParameters, { type RatingScaleProfiles } from '@Fixtures/ratings/ratingsParameters';
import { ELO } from '@Constants/ratingConstants';

/** the value held to the scale's range: a rating never leaves its scale */
export function withinRange(value: number, range: number[]) {
  return Math.min(Math.max(value, Math.min(...range)), Math.max(...range));
}

/**
 * An inverted scale (WTN's [40, 1]: lower is better) is reflected about its midpoint, so each end maps to the other:
 * min + max - rating, never the first bound minus the rating, which shifted the whole scale by one end.
 */
export function reflectInRange(value: number, range: number[]) {
  return Math.min(...range) + Math.max(...range) - value;
}

export function getRatingConvertedToELO({
  sourceRatingType,
  sourceRating,
}: {
  sourceRatingType: string;
  sourceRating: number;
}) {
  const sourceRatingRange = (ratingsParameters as RatingScaleProfiles)[sourceRatingType]?.range;
  const invertedScale = (sourceRatingRange?.[0] as number) > (sourceRatingRange?.[1] as number);
  const eloRatingRange = ratingsParameters[ELO].range;

  const converted = convertRange({
    value: invertedScale ? reflectInRange(sourceRating, sourceRatingRange!) : sourceRating,
    sourceRange: sourceRatingRange,
    targetRange: eloRatingRange,
  });
  // held to the ELO scale at both ends: a rating outside its own scale converts to the nearer end
  return withinRange(converted, eloRatingRange);
}

export function getRatingConvertedFromELO({
  targetRatingType,
  sourceRating,
}: {
  targetRatingType: string;
  sourceRating: number;
}) {
  const decimalPlaces = (ratingsParameters as RatingScaleProfiles)[targetRatingType]?.decimalsCount || 0;
  const targetRatingRange = (ratingsParameters as RatingScaleProfiles)[targetRatingType]?.range;
  const invertedScale = (targetRatingRange?.[0] as number) > (targetRatingRange?.[1] as number);
  const eloRatingRange = ratingsParameters[ELO]?.range;

  const result = convertRange({
    targetRange: targetRatingRange,
    sourceRange: eloRatingRange,
    value: withinRange(sourceRating, eloRatingRange),
  });
  const convertedRating = Number.parseFloat(result?.toFixed(decimalPlaces)) || 0;
  return invertedScale ? reflectInRange(convertedRating, targetRatingRange!) : convertedRating;
}
