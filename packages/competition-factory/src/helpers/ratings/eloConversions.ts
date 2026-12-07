import { convertRange } from '@Tools/math';

// constants and fixtures
import ratingsParameters, { type RatingScaleProfiles } from '@Fixtures/ratings/ratingsParameters';
import { ELO } from '@Constants/ratingConstants';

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

  // convertRange holds the result at the floor of the ELO scale's declared range, so no conversion goes negative
  return convertRange({
    value: invertedScale ? sourceRatingRange![0] - sourceRating : sourceRating,
    sourceRange: sourceRatingRange,
    targetRange: eloRatingRange,
  });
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
  const maxTargetRatingRange = Math.max(...targetRatingRange!);
  const eloRatingRange = ratingsParameters[ELO]?.range;

  const result = convertRange({
    targetRange: targetRatingRange,
    sourceRange: eloRatingRange,
    value: sourceRating,
  });
  const convertedRating = Number.parseFloat(result?.toFixed(decimalPlaces)) || 0;
  return invertedScale ? maxTargetRatingRange - convertedRating : convertedRating;
}
