// constants and types
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * WHETHER ANY LINE OF A DUAL HOLDS A RESULT: a winner, a completed status, or a first set with a point in it. A dual
 * whose lines hold none has nothing to tally, and holds no score: its tally reads 0-0 whenever no point is won, and a
 * 0-0 stored on a dual to be played reads as an undecided matchUp carrying a score.
 *
 * Read by the line's tally (`updateTieMatchUpScore`) and by the dual's own auto-calc projection (`projectTeamOutcome`),
 * so a dual left with no result clears its score the same way whichever call leaves it so.
 */
export function linesHoldResult(tieMatchUps?: Pick<MatchUp, 'score' | 'winningSide' | 'matchUpStatus'>[]): boolean {
  return !!tieMatchUps?.some(
    ({ score, winningSide, matchUpStatus }) =>
      !!(score?.sets?.length && (score.sets[0].side1Score || score.sets[0].side2Score)) ||
      !!(matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) ||
      !!winningSide,
  );
}
