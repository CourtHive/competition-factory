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
