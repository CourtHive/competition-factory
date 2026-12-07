import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { compareTieFormats } from '@Query/hierarchical/tieFormats/compareTieFormats';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';

// constants and types
import type { DrawDefinition, MatchUp, Structure, TieFormat } from '@Types/tournamentTypes';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { INVALID_MATCHUP } from '@Constants/errorConditionConstants';
import { ResultType } from '@Types/factoryTypes';
import { TEAM } from '@Constants/matchUpTypes';

export function getTargetTeamMatchUps({
  updateInProgressMatchUps,
  inheritedTieFormat,
  drawDefinition,
  structureId,
  structure,
  matchUpId,
  matchUp,
}: {
  updateInProgressMatchUps?: boolean;
  /** the format the edit replaces: a matchUp holding an equivalent copy of it still inherits the edit */
  inheritedTieFormat?: TieFormat;
  drawDefinition?: DrawDefinition;
  structureId?: string;
  structure?: Structure;
  matchUpId?: string;
  matchUp?: MatchUp;
}): ResultType & { targetMatchUps?: MatchUp[]; skippedMatchUpIds?: string[] } {
  let matchUps: MatchUp[] = [];
  const explicitMatchUp = !!(matchUpId && matchUp);
  // only a TEAM matchUp carries a tieFormat: an explicit line matchUp is refused, not edited
  if (matchUpId && matchUp) {
    if (matchUp.matchUpType !== TEAM && !Array.isArray(matchUp.tieMatchUps)) {
      return decorateResult({ result: { error: INVALID_MATCHUP }, stack: 'getTargetTeamMatchUps' });
    }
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

  // A matchUp's own tieFormat is the most specific: an edit made higher in the hierarchy leaves it alone,
  // and the matchUps passed over are reported. A copy of the replaced format (pinned when scoring began)
  // is not a format of its own. An explicitly targeted matchUp is the edit's own subject.
  const skippedMatchUpIds: string[] = [];
  if (!explicitMatchUp) {
    matchUps = matchUps.filter((matchUp) => {
      const ownFormat = carriesOwnTieFormat(matchUp, inheritedTieFormat);
      if (ownFormat) skippedMatchUpIds.push(matchUp.matchUpId);
      return !ownFormat;
    });
  }

  // completed matchUps, and unless asked for those in progress, are not modified
  const targetMatchUps = matchUps.filter(
    (matchUp) =>
      !matchUp.winningSide &&
      matchUp.matchUpStatus !== COMPLETED &&
      (updateInProgressMatchUps || (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp))),
  );

  return { targetMatchUps, skippedMatchUpIds };
}

function carriesOwnTieFormat(matchUp: MatchUp, inheritedTieFormat?: TieFormat): boolean {
  if (!matchUp.tieFormat && !matchUp.tieFormatId) return false;
  if (!inheritedTieFormat) return true;
  if (!matchUp.tieFormat) return matchUp.tieFormatId !== inheritedTieFormat.tieFormatId;
  return (
    compareTieFormats({ ancestor: inheritedTieFormat, descendant: matchUp.tieFormat }).different ||
    JSON.stringify(matchUp.tieFormat.winCriteria) !== JSON.stringify(inheritedTieFormat.winCriteria)
  );
}
