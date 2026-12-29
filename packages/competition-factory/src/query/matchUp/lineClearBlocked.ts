import { resolveTieScoreSource } from '@Query/hierarchical/tieFormats/resolveTieScoreSource';
import { projectTeamOutcome } from './tieMatchUpScore/projectTeamOutcome';
import { teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { TieScoreSourceEnum } from '@Types/tournamentTypes';
import { declaredWinnerPlayedOn, lineTakesPlayedOnDualWinner } from './lineTakesPlayedOnDualWinner';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { getProjectedDualWinningSide } from './getProjectedDualWinningSide';
import { dualKeepsOwnDecision } from './dualKeepsOwnDecision';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';
import type { PositionTargetsResult } from './positionTargets';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUpsMap } from '@Types/factoryTypes';

/** A line has no links of its own. When a later result depends on the
 * dual, ask the same tally as a write before offering to clear the line. */
export function lineClearBlocked({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  targetData,
  structure,
  matchUp,
  event,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  targetData?: PositionTargetsResult;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
}): boolean {
  const dualMatchUp = targetData?.matchUp;
  if (!dualMatchUp) return false;
  if (holdsTeamResult({ matchUp: dualMatchUp, drawDefinition, structure, event })) return false;
  if (isDoubleExit(dualMatchUp.matchUpStatus)) return true;
  const autoCalcDisabled = !!(dualMatchUp.disableAutoCalc ?? dualMatchUp._disableAutoCalc);
  if (!dualMatchUp.winningSide || autoCalcDisabled) return false;
  const tieFormat = resolveTieFormat({ matchUp: dualMatchUp, drawDefinition, structure, event })?.tieFormat;
  const context = { drawDefinition, dualMatchUp, matchUpsMap, tieFormat, structure, event };
  const { projectedWinningSide } = getProjectedDualWinningSide({ ...context, matchUp, matchUpStatus: TO_BE_PLAYED });
  if (projectedWinningSide === dualMatchUp.winningSide) return false;
  const { lineDecided } = dualKeepsOwnDecision({ ...context, projectedWinningSide });
  return lineTakesPlayedOnDualWinner({
    declaredWinnerPlayedOn:
      !lineDecided &&
      declaredWinnerPlayedOn(
        dualMatchUp.winningSide,
        projectedWinningSide,
        true,
        targetData,
        drawDefinition,
        inContextDrawMatchUps,
      ),
    dualWinningSide: dualMatchUp.winningSide,
    projectedWinningSide,
    activeDownstream: true,
    lineDecided,
    isLine: true,
  });
}

type TeamContext<T extends MatchUp = HydratedMatchUp> = {
  matchUp: T;
  drawDefinition: DrawDefinition;
  structure?: Structure;
  event?: Event;
  matchUpsMap?: MatchUpsMap;
};

// The team result and the actions offered for it use the same scoring source.
export function winnerFromLines(context: TeamContext<MatchUp & { _disableAutoCalc?: boolean }>) {
  const { matchUp } = context;
  return (
    !(matchUp.disableAutoCalc ?? matchUp._disableAutoCalc) &&
    resolveTieScoreSource(context) !== TieScoreSourceEnum.REPORTED
  );
}

function holdsTeamResult(context: TeamContext) {
  return teamDecisionStands(context.matchUp.matchUpStatus) && winnerFromLines(context);
}

// Both a clear and its action use the tally that will stand after the team decision goes.
export function tallyAfterTeamClear(context: TeamContext) {
  if (!context.matchUp.tieMatchUps || !holdsTeamResult(context)) return;
  const tally = projectTeamOutcome(context, {});
  return tally.score && !tally.missingTeams ? tally : undefined;
}
