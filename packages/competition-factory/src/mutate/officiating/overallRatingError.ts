import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';

/**
 * An evaluation's `overallRating` must be present and a non-negative number. One check for every path that writes
 * the rating (addEvaluation, modifyEvaluation), so an edit cannot store what creation refuses.
 */
export function overallRatingError(
  overallRating: unknown,
): { error: ErrorType; context: { message: string } } | undefined {
  if (overallRating === undefined || overallRating === null)
    return { error: INVALID_VALUES, context: { message: 'Missing overallRating' } };
  if (typeof overallRating !== 'number' || !Number.isFinite(overallRating) || overallRating < 0)
    return { error: INVALID_VALUES, context: { message: 'overallRating must be a non-negative number' } };
  return undefined;
}
