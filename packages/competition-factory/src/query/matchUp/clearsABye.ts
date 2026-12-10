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

type ByeReadable = { matchUpStatus?: MatchUpStatusUnion; sides?: unknown[] };

/** a matchUp, as hydrated, that is a BYE: stored as one, or holding a side that is one (a line takes its dual's BYE) */
export function holdsABye(matchUp?: ByeReadable): boolean {
  const isBye = (side: unknown) => !!side && typeof side === 'object' && (side as { bye?: boolean }).bye === true;
  return matchUp?.matchUpStatus === BYE || !!matchUp?.sides?.some(isBye);
}

/** a call that writes a result: a winner, a score with value, or a status other than `TO_BE_PLAYED` and `BYE` */
export function writesAResult({
  matchUpStatus,
  winningSide,
  score,
}: {
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  score?: Score;
}): boolean {
  return (
    !!winningSide ||
    !!checkScoreHasValue({ score }) ||
    (!!matchUpStatus && matchUpStatus !== TO_BE_PLAYED && matchUpStatus !== BYE)
  );
}

/**
 * A RESULT OPPOSITE A BYE: a call writing a result (`writesAResult`) on a matchUp that is a BYE, or on a line of a TEAM
 * dual that is one (`holdsABye`). A matchUp with a BYE in one position is a BYE: it carries no `winningSide`, no score
 * and no result status, and whoever holds the other position advances through it without playing. A TEAM dual opposite
 * a BYE is a BYE in the same way, so none of its lines carries a result either. Such a call is refused before anything
 * is written, under any scoring policy, by both pipelines (§ 2 row 6). A clear is no result (`clearsABye`).
 */
export function resultOppositeABye({
  inContextMatchUp,
  dualMatchUp,
  matchUpStatus,
  winningSide,
  score,
}: {
  inContextMatchUp?: ByeReadable;
  /** a line's call: its dual, as hydrated */
  dualMatchUp?: ByeReadable;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  score?: Score;
}): boolean {
  return (
    (holdsABye(inContextMatchUp) || holdsABye(dualMatchUp)) && writesAResult({ matchUpStatus, winningSide, score })
  );
}

/** the refusal's detail, the same from both pipelines (`resultOppositeABye`) */
export function resultOppositeAByeDetail({
  matchUpStatus,
  winningSide,
}: {
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
}) {
  return {
    info: 'a matchUp opposite a BYE is a BYE: it takes no result, and neither do the lines of a TEAM dual that is one',
    context: { matchUpStatus, winningSide },
  };
}
