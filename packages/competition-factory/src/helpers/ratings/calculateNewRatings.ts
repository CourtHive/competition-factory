import { ExpectationRule, LOGISTIC_400, ratingUpdate } from './ratingUpdate';
import ratingsParameters from '@Fixtures/ratings/ratingsParameters';
import { marginMultiplier } from './ratingsPolicyRules';
import { reflectInRange } from './eloConversions';
import { convertRange } from '@Tools/math';

// constants
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import { ELO } from '@Constants/ratingConstants';

// types
import type { RatingsMarginRule } from '@Types/ratingsPolicyTypes';

/**
export function getRatingDelta({ ratings = ratingsParameters, ratingType, rating, delta }) {
  const ratingParameters = ratings?.[ratingType];
  const decimalPlaces = ratingParameters.decimalsCount || 0;
  let newRating = (parseFloat(rating) + parseFloat(delta)).toFixed(decimalPlaces);
  if (parseFloat(newRating) < 0) newRating = rating;
  return newRating;
}
 */

type CalculateNewRatings = {
  /** the winner's actual result, 1 unless the policy grades the win (e.g. by sets played) */
  winnerActual?: number;
  /** the loser's, 1 − winnerActual unless the policy scores it apart (FIFA's shootout loser, 0.5) */
  loserActual?: number;
  /** a margin rule and what it reads; the K multiplier is computed from the ratings in Elo space */
  margin?: { rule?: RatingsMarginRule; marginOfVictory?: number; winnerGameShare?: number; draw?: boolean };
  /** a side whose result fell short of its expectation keeps its rating (FIFA's knock-out loss protection) */
  protectLosses?: boolean;
  /** a winner who would lose points gains this instead and the loser loses it (FIVB's 0.01) */
  winnerMinimumGain?: number;
  expectation?: ExpectationRule;
  ratingRange?: number[];
  winnerRating: number;
  loserRating: number;
  ratingType: string;
  winnerKFactor?: number;
  loserKFactor?: number;
  ratings?: any;
};

// the default policy's K (POLICY_RATINGS_DEFAULT: Huang 2014's flat-K run)
const DEFAULT_K = 25;

export function calculateNewRatings(params: CalculateNewRatings) {
  let { winnerRating, loserRating } = params;
  const {
    expectation = LOGISTIC_400,
    ratings = ratingsParameters,
    winnerKFactor = DEFAULT_K,
    loserKFactor = winnerKFactor,
    winnerActual = 1,
    loserActual = 1 - winnerActual,
    winnerMinimumGain,
    protectLosses,
    margin,
    ratingType = ELO,
  } = params ?? {};
  const ratingParameters = ratings?.[ratingType];
  if (!ratingParameters) return { error: MISSING_VALUE };

  const ratingRange = ratingParameters.range || params.ratingRange;
  // zero is a rating; only an absent rating starts from the scale's default
  winnerRating = winnerRating ?? ratingParameters.defaultInitialization;
  loserRating = loserRating ?? ratingParameters.defaultInitialization;

  const invertedScale = ratingRange[0] > ratingRange[1];

  const decimalPlaces = ratingParameters.decimalsCount || 0;
  const consideredRange = invertedScale ? ratingRange.slice().reverse() : ratingRange;

  const inRange = (range: number[], value: number) =>
    (Number.parseFloat as (input: number | string) => number)(value) >= Math.min(...range) &&
    (Number.parseFloat as (input: number | string) => number)(value) <= Math.max(...range);
  if (!inRange(ratingRange, winnerRating) || !inRange(ratingRange, loserRating)) {
    if (!inRange(ratingRange, winnerRating)) winnerRating = ratingParameters.defaultInitialization;
    if (!inRange(ratingRange, loserRating)) loserRating = ratingParameters.defaultInitialization;
  }

  // a native scale (World Rugby, FIVB) is rated in its own points; any other is converted into ELO and back
  const eloRange = ratingParameters.native ? consideredRange : ratingsParameters[ELO].range;

  // convert inbound ratings from ratingType into ELO
  const convertedWinnerRating = convertRange({
    targetRange: eloRange,
    sourceRange: consideredRange,
    value: invertedScale ? reflectInRange(winnerRating, ratingRange) : winnerRating,
  });
  const convertedLoserRating = convertRange({
    targetRange: eloRange,
    sourceRange: consideredRange,
    value: invertedScale ? reflectInRange(loserRating, ratingRange) : loserRating,
  });

  const kMultiplier = marginMultiplier({ ...margin, winnerEloDiff: convertedWinnerRating - convertedLoserRating });
  const { deltas } = ratingUpdate({
    ratings: [convertedWinnerRating, convertedLoserRating],
    k: [winnerKFactor * kMultiplier, loserKFactor * kMultiplier],
    actual: [winnerActual, loserActual],
    expectation,
  });
  let [winnerDelta, loserDelta] = protectLosses ? deltas.map((delta) => Math.max(0, delta)) : deltas;
  if (winnerMinimumGain !== undefined && winnerDelta < winnerMinimumGain) {
    winnerDelta = winnerMinimumGain;
    loserDelta = -winnerMinimumGain;
  }

  const winnerUpdatedConvertedRating = convertedWinnerRating + winnerDelta;
  const loserUpdatedConvertedRating = convertedLoserRating + loserDelta;

  // convert calculated new ratings from ELO into ratingType
  const convertedUpdatedWinnerRating = convertRange({
    sourceRange: eloRange,
    value: winnerUpdatedConvertedRating,
    targetRange: consideredRange,
  });
  const convertedUpdatedLoserRating = convertRange({
    sourceRange: eloRange,
    value: loserUpdatedConvertedRating,
    targetRange: consideredRange,
  });

  // an inverted scale is reflected about its midpoint both ways, so its ends map to the ends of the ELO scale
  const updatedWinnerRating = invertedScale
    ? reflectInRange(convertedUpdatedWinnerRating, ratingRange)
    : convertedUpdatedWinnerRating;
  let newWinnerRating = Number.parseFloat(updatedWinnerRating.toFixed(decimalPlaces));
  const updatedLoserRating = invertedScale
    ? reflectInRange(convertedUpdatedLoserRating, ratingRange)
    : convertedUpdatedLoserRating;
  let newLoserRating = Number.parseFloat(updatedLoserRating.toFixed(decimalPlaces));

  // a rating that would leave the scale's range is not written: below its floor (0 on ELO) or beyond either end
  if (
    newWinnerRating < 0 ||
    newLoserRating < 0 ||
    !inRange(ratingRange, newWinnerRating) ||
    !inRange(ratingRange, newLoserRating)
  ) {
    newWinnerRating = winnerRating;
    newLoserRating = loserRating;
  }

  return { newWinnerRating, newLoserRating };
}
