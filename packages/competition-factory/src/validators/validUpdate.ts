import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants
import { completedMatchUpStatuses, IN_PROGRESS } from '@Constants/matchUpStatusConstants';

export function validUpdate({ matchUp, updateInProgressMatchUps }) {
  return (
    !matchUp.winningSide &&
    // a dual can be completed without a winner (a double walkover, an abandoned dual), so the status is checked too
    !completedMatchUpStatuses.includes(matchUp.matchUpStatus) &&
    (updateInProgressMatchUps || (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp)))
  );
}
