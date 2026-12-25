import { noScoreSubmitted } from '@Query/matchUp/isClearOutcome';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';

export { noScoreSubmitted };

/** A propagated result can change an award or reset a match, but its empty
 * score is not a score submitted on the receiver. Real scores keep the normal
 * replacement rules, including when a director submitted a score on this match. */
export function omitDerivedScore(stored: Score | undefined, score: Score | undefined): boolean {
  return !stored && noScoreSubmitted(score);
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
