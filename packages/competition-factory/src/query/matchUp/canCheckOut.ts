import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants and types
import { activeMatchUpStatuses, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

/** The match-level restriction only. The write also validates the individual and their presence. */
export function canCheckOut({ matchUpStatus, score }: Pick<MatchUp, 'matchUpStatus' | 'score'>): boolean {
  return !(
    (matchUpStatus && activeMatchUpStatuses.includes(matchUpStatus)) ||
    (matchUpStatus && completedMatchUpStatuses.includes(matchUpStatus)) ||
    checkScoreHasValue({ score })
  );
}
