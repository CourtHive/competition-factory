import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants
import { completedMatchUpStatuses, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

type ValidUpdateArgs = {
  updateInProgressMatchUps?: boolean;
  matchUp: MatchUp;
};

export function validUpdate({ matchUp, updateInProgressMatchUps }: ValidUpdateArgs) {
  return (
    !matchUp.winningSide &&
    // a dual can be completed without a winner (a double walkover, an abandoned dual), so the status is checked too
    !(matchUp.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus)) &&
    (updateInProgressMatchUps || (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp)))
  );
}
