import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';

// constants and types
import type { DrawDefinition, MatchUp, Structure } from '@Types/tournamentTypes';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { TEAM } from '@Constants/matchUpTypes';

export function getTargetTeamMatchUps({
  updateInProgressMatchUps,
  drawDefinition,
  structureId,
  structure,
  matchUpId,
  matchUp,
}: {
  updateInProgressMatchUps?: boolean;
  drawDefinition?: DrawDefinition;
  structureId?: string;
  structure?: Structure;
  matchUpId?: string;
  matchUp?: MatchUp;
}) {
  let matchUps: MatchUp[] = [];
  // TODO(B10): An explicit singles match is included in the team-format edit targets.
  if (matchUpId && matchUp) {
    matchUps = [matchUp];
  } else if (structureId && structure) {
    matchUps =
      getAllStructureMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        structure,
      })?.matchUps ?? [];
  } else if (drawDefinition) {
    matchUps =
      allDrawMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        drawDefinition,
      })?.matchUps ?? [];
  }

  // all team matchUps in scope which are completed or which have a tieFormat should not be modified
  // TODO(B10): A match with its own tie format is still selected to receive the parent edit.
  const targetMatchUps = matchUps.filter(
    (matchUp) =>
      !matchUp.winningSide &&
      matchUp.matchUpStatus !== COMPLETED &&
      (updateInProgressMatchUps || (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp))),
  );

  return { targetMatchUps };
}
