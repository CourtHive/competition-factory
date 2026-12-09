import { getConvertedRating } from '@Query/participant/getConvertedRating';
import { resolveScaleValueNumber } from '@Query/scales/resolveScaleValue';
import ratingsParameters from '@Fixtures/ratings/ratingsParameters';
import { fixedDecimals } from '@Tools/math';

// constants and types
import type { HydratedParticipant } from '@Types/hydrated';
import type { Score, Side } from '@Types/tournamentTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { ELO } from '@Constants/ratingConstants';

/**
 * A side's SINGLES rating on the ELO scale. `getConvertedRating` returns a rating already held on ELO as it is, with
 * no `convertedRating`, so that value is read from the rating itself.
 */
function eloRating(ratings: HydratedParticipant['ratings']): number | undefined {
  const result = getConvertedRating({ ratings, targetRatingType: ELO });
  const rating =
    'convertedRating' in result
      ? result.convertedRating
      : result.scaleName === ELO && resolveScaleValueNumber(result.scaleValue, { scaleName: ELO });
  return typeof rating === 'number' && Number.isFinite(rating) ? rating : undefined;
}

export function calculatePressureRatings({
  participantResults,
  sides,
  score,
}: {
  /** the ledger entries the pressure scores and rating variations are recorded on */
  participantResults: Record<string, { pressureScores: number[]; ratingVariation: number[] }>;
  /** in context a side's participant carries its ratings; a stored side's participant has none, and gives no pressure */
  sides?: (Pick<Side, 'sideNumber' | 'participantId'> & {
    participant?: Partial<Pick<HydratedParticipant, 'participantId' | 'ratings'>>;
  })[];
  score?: Score;
}) {
  // calculate gamesWon times opponent rating
  const side1 = sides?.find(({ sideNumber }) => sideNumber === 1);
  const side2 = sides?.find(({ sideNumber }) => sideNumber === 2);
  const side1ratings = side1?.participant?.ratings;
  const side2ratings = side2?.participant?.ratings;
  // a side's results are recorded on its participant's ledger entry: a side without one has nowhere to record them
  const side1Results = side1?.participantId ? participantResults[side1.participantId] : undefined;
  const side2Results = side2?.participantId ? participantResults[side2.participantId] : undefined;
  if (side1ratings?.[SINGLES] && side2ratings?.[SINGLES] && side1Results && side2Results) {
    const side1ConvertedRating = eloRating(side1ratings);
    const side2ConvertedRating = eloRating(side2ratings);
    // a rating that cannot be read on the ELO scale gives no pressure and no variation, rather than NaN
    if (side1ConvertedRating === undefined || side2ConvertedRating === undefined) return;

    const { side1pressure, side2pressure } = getSideValues({ side1ConvertedRating, side2ConvertedRating, score });
    side1pressure && side1Results.pressureScores.push(side1pressure);
    side2pressure && side2Results.pressureScores.push(side2pressure);
    const highRange = Math.max(...ratingsParameters[ELO].range);
    const side1Variation = fixedDecimals((side2ConvertedRating - side1ConvertedRating) / highRange);
    const side2Variation = fixedDecimals((side1ConvertedRating - side2ConvertedRating) / highRange);
    side1Results.ratingVariation.push(side1Variation);
    side2Results.ratingVariation.push(side2Variation);
  }
}

export function getSideValues({
  side1ConvertedRating,
  side2ConvertedRating,
  score,
}: {
  side1ConvertedRating: number;
  side2ConvertedRating: number;
  score?: Score;
}) {
  const highRating = Math.max(side1ConvertedRating, side2ConvertedRating);
  const lowRating = Math.min(side1ConvertedRating, side2ConvertedRating);
  const ratingsDifference = Math.abs(side1ConvertedRating - side2ConvertedRating);
  const eloRatingRange = ratingsParameters[ELO].range;
  const rangeMax = Math.max(...eloRatingRange);
  const bumpBump = (rangeMax - highRating) * 0; // for future use - possible to have policy driven curve modification
  const discount = (highRating + bumpBump) / rangeMax;
  const lowSideBump = discount * ratingsDifference;
  const gamesWonSide1 = score?.sets?.reduce((total, set) => total + (set?.side1Score ?? 0), 0);
  const gamesWonSide2 = score?.sets?.reduce((total, set) => total + (set.side2Score ?? 0), 0);
  const lowSide = side1ConvertedRating > side2ConvertedRating ? 2 : 1;
  const side1value = (gamesWonSide1 || 0) * (lowRating + (lowSide === 1 ? lowSideBump : 0));
  const side2value = (gamesWonSide2 || 0) * (lowRating + (lowSide === 2 ? lowSideBump : 0));
  const combinedValues = side1value + side2value;
  const side1pressure = combinedValues ? fixedDecimals(side1value / combinedValues) : 0;
  const side2pressure = combinedValues ? fixedDecimals(side2value / combinedValues) : 0;

  return { side1pressure, side2pressure };
}
