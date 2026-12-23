import type { Score } from '@Types/tournamentTypes';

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
