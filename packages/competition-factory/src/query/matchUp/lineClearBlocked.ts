import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { DISABLE_AUTO_CALC } from '@Constants/extensionConstants';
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
import type { MatchUpsMap, MatchUpOutcome } from '@Types/factoryTypes';

/** A line has no links of its own. When a later result depends on the
 * dual, ask the same tally as a write before offering to clear or change a line. */
export function lineResultBlocked({
  outcome = { matchUpStatus: TO_BE_PLAYED },
  inContextDrawMatchUps,
  scoringDownstream,
  drawDefinition,
  matchUpsMap,
  targetData,
  structure,
  matchUp,
  event,
}: {
  inContextDrawMatchUps?: HydratedMatchUp[];
  targetData?: PositionTargetsResult;
  scoringDownstream?: boolean;
  outcome?: MatchUpOutcome;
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
  if (manualScoring(dualMatchUp)) return false;
  const replacingLine = scoringDownstream && (matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus));
  if (!dualMatchUp.winningSide && !replacingLine) return false;
  const tieFormat = resolveTieFormat({ matchUp: dualMatchUp, drawDefinition, structure, event })?.tieFormat;
  const context = { drawDefinition, dualMatchUp, matchUpsMap, tieFormat, structure, event };
  const { projectedWinningSide } = getProjectedDualWinningSide({ ...context, matchUp, ...outcome });
  if (projectedWinningSide === dualMatchUp.winningSide) return false;
  // Entry also checks a decided line that projects a different team winner
  // (refuseDispatch, rows 13 and 14). A clear uses only the entered results.
  if (replacingLine && projectedWinningSide) return true;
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

function manualScoring(matchUp: MatchUp & { _disableAutoCalc?: boolean }) {
  return (
    firstClassOrExtension({ element: matchUp, attribute: 'disableAutoCalc', name: DISABLE_AUTO_CALC }) ??
    matchUp._disableAutoCalc
  );
}

// Removing a line under a manual winner checks its players. With automatic
// scoring entry checks them whenever the projected winner changes.
export function calledOffLineNeedsPlayers(
  { drawDefinition, matchUpsMap, structure, matchUp, event }: TeamContext<MatchUp>,
  dualMatchUp: HydratedMatchUp,
  outcome: MatchUpOutcome,
) {
  const team = { matchUp: dualMatchUp, drawDefinition, structure, event };
  if (!winnerFromLines(team)) return !!dualMatchUp.winningSide;
  if (teamDecisionStands(dualMatchUp.matchUpStatus)) return false;
  const tieFormat = resolveTieFormat(team)?.tieFormat;
  const context = { drawDefinition, dualMatchUp, matchUpsMap, tieFormat, structure, event };
  const { projectedWinningSide } = getProjectedDualWinningSide({ ...context, matchUp, ...outcome });
  if (projectedWinningSide === dualMatchUp.winningSide) return false;
  return !dualKeepsOwnDecision({ ...context, projectedWinningSide }).keepsDecision;
}

// The team result and the actions offered for it use the same scoring source.
export function winnerFromLines(context: TeamContext<MatchUp & { _disableAutoCalc?: boolean }>) {
  const { matchUp } = context;
  return !manualScoring(matchUp) && resolveTieScoreSource(context) !== TieScoreSourceEnum.REPORTED;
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
