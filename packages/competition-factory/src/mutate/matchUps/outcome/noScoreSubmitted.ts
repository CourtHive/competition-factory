import type { Score } from '@Types/tournamentTypes';

/** A submitted score can be empty even after the engine has derived its two strings.
 * A live point of zero is still a point. This says nothing about a score already stored. */
export function noScoreSubmitted(score?: Score): boolean {
  return (
    !score?.sets?.length &&
    (score?.side1PointScore === undefined || score.side1PointScore === '') &&
    (score?.side2PointScore === undefined || score.side2PointScore === '') &&
    !score?.scoreStringSide1 &&
    !score?.scoreStringSide2
  );
}
