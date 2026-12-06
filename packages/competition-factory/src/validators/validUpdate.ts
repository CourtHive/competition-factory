import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';

// constants
import { completedMatchUpStatuses, IN_PROGRESS } from '@Constants/matchUpStatusConstants';

export function validUpdate({ matchUp, updateInProgressMatchUps }) {
  return (
    !matchUp.winningSide &&
    // TODO(B10): A completed match with no winning side passes this check because the statuses are nested in an array.
    ![completedMatchUpStatuses].includes(matchUp.matchUpStatus) &&
    (updateInProgressMatchUps || (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp)))
  );
}
