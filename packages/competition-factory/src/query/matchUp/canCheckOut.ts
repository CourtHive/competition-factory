import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { matchUpStartTime } from '@Query/matchUp/startTime';
import { matchUpEndTime } from '@Query/matchUp/endTime';

// constants and types
import { activeMatchUpStatuses, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { MatchUp, TimeItem } from '@Types/tournamentTypes';

type CheckOutSource = Pick<MatchUp, 'matchUpStatus' | 'score'> & {
  schedule?: { calledAt?: unknown; startTime?: unknown; endTime?: unknown };
  timeItems?: TimeItem[];
};

/**
 * The match-level restriction only. The write also validates the individual and their presence.
 *
 * A check-out is allowed until the match has begun, and any one signal says it has: a call to court, a recorded
 * start or end of play, a score, or an active or completed status. A planned time or court is not a signal.
 */
export function canCheckOut(matchUp: CheckOutSource): boolean {
  const { matchUpStatus, score } = matchUp;
  const begun =
    (!!matchUpStatus && activeMatchUpStatuses.includes(matchUpStatus)) ||
    (!!matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) ||
    checkScoreHasValue({ score }) ||
    !!matchUp.schedule?.calledAt ||
    !!matchUpStartTime({ matchUp }).startTime ||
    !!matchUpEndTime({ matchUp }).endTime;
  return !begun;
}
