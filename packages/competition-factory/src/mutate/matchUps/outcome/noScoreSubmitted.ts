import { noScoreSubmitted } from '@Query/matchUp/isClearOutcome';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';

export { noScoreSubmitted };

type ExitWrite = { matchUpStatus?: MatchUpStatusUnion; score?: Score; removeScore?: boolean };

/** Walkovers and explicit resets discard the submission. Other exits can carry play.
 * With a stored score, leave the usual replacement and reset rules in charge. */
export function omitExitScore(stored: Score | undefined, { matchUpStatus, score, removeScore }: ExitWrite): boolean {
  if (matchUpStatus === WALKOVER || matchUpStatus === DOUBLE_WALKOVER) return !stored;
  if (matchUpStatus !== DEFAULTED && matchUpStatus !== RETIRED && matchUpStatus !== DOUBLE_DEFAULT) return false;
  if (removeScore) return !stored;
  return noScoreSubmitted(score) && noScoreSubmitted(stored);
}
