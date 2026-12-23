import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';

/** Check submitted and stored scores separately. Derived empty strings carry no play.
 * A live point of zero is still a point. */
export function noScoreSubmitted(score?: Score): boolean {
  return (
    !score?.sets?.length &&
    (score?.side1PointScore === undefined || score.side1PointScore === '') &&
    (score?.side2PointScore === undefined || score.side2PointScore === '') &&
    !score?.scoreStringSide1 &&
    !score?.scoreStringSide2
  );
}

type SubmittedResult = { matchUpStatus?: MatchUpStatusUnion; score?: Score; winningSide?: number };

/** Omission, empty sets and empty score strings request the same clear.
 * When checking a dual's dependencies, a line cannot clear its dual. */
export function isClearOutcome({ matchUpStatus, score, winningSide }: SubmittedResult, matchUpTieId?: string): boolean {
  return !matchUpTieId && matchUpStatus === TO_BE_PLAYED && !winningSide && noScoreSubmitted(score);
}
