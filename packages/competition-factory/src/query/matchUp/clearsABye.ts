import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants and types
import type { MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

/**
 * A CLEAR OF A BYE: a request with no winner, no score with value and no status but `TO_BE_PLAYED`, made of a matchUp
 * stored as a `BYE`. A BYE has no result to clear, so the call leaves it the BYE it is: a `TO_BE_PLAYED` matchUp with
 * a BYE side never occurs. Until then the clear was accepted and wrote `TO_BE_PLAYED`
 * against nobody (census sched-w1 9000080, 9000502, 9000576, 9000593). v1 (`setMatchUpState`) and v2 (`chooseRoute`,
 * the `noop` route) both ask this, so the two cannot drift.
 *
 * A LINE OF A BYE DUAL is the same clear: the dual is the BYE, and its lines hold no result of their own to clear (a
 * line is stored `TO_BE_PLAYED` and read in context as the dual's BYE). Asked of the line alone, the clear was accepted
 * and rewrote the dual and every line `TO_BE_PLAYED` beside the BYE, so a line's caller passes its dual's status.
 */
export function clearsABye({
  dualMatchUpStatus,
  storedMatchUpStatus,
  matchUpStatus,
  winningSide,
  score,
}: {
  /** a line's call: the status its dual holds */
  dualMatchUpStatus?: MatchUpStatusUnion;
  storedMatchUpStatus?: MatchUpStatusUnion;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  score?: Score;
}): boolean {
  return (
    (storedMatchUpStatus === BYE || dualMatchUpStatus === BYE) &&
    !winningSide &&
    !checkScoreHasValue({ score }) &&
    (!matchUpStatus || matchUpStatus === TO_BE_PLAYED)
  );
}
