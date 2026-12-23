import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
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

type ExitWrite = { matchUpStatus?: MatchUpStatusUnion; score?: Score; removeScore?: boolean };

/** Walkovers and explicit resets discard the submission. Other exits can carry play.
 * With a stored score, leave the usual replacement and reset rules in charge. */
export function omitExitScore(stored: Score | undefined, { matchUpStatus, score, removeScore }: ExitWrite): boolean {
  if (matchUpStatus === WALKOVER || matchUpStatus === DOUBLE_WALKOVER) return !stored;
  if (matchUpStatus !== DEFAULTED && matchUpStatus !== RETIRED && matchUpStatus !== DOUBLE_DEFAULT) return false;
  if (removeScore) return !stored;
  return noScoreSubmitted(score) && noScoreSubmitted(stored);
}
