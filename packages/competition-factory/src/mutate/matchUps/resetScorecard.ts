import { compareTieFormats } from '@Query/hierarchical/tieFormats/compareTieFormats';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { NOT_IMPLEMENTED } from '@Constants/errorConditionConstants';
import { scorecardReset } from './outcome/scorecardReset';
import { setMatchUpStatus } from './matchUpStatus/setMatchUpStatus';
import { decorateResult } from '@Functions/global/decorateResult';
import { resetTieFormat } from '@Mutate/tieFormat/resetTieFormat';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { findStructure } from '@Acquire/findStructure';
import { isString } from '@Tools/objects';

// constants and types
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { DrawDefinition, Event, TieFormat, Tournament } from '@Types/tournamentTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  MATCHUP_NOT_FOUND,
  MISSING_DRAW_DEFINITION,
  INVALID_VALUES,
  CANNOT_CHANGE_WINNING_SIDE,
  MISSING_MATCHUP_ID,
  INVALID_MATCHUP,
} from '@Constants/errorConditionConstants';

type ResetScoreCardArgs = {
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  tiebreakReset?: boolean;
  matchUpId: string;
  event?: Event;
};

export function resetScorecard(params: ResetScoreCardArgs): ResultType {
  const { tournamentRecord, drawDefinition, matchUpId, event } = params;
  const stack = 'resetScorecard';

  // Check for missing parameters ---------------------------------------------
  if (!drawDefinition)
    return decorateResult({
      result: { error: MISSING_DRAW_DEFINITION },
      stack,
    });
  if (!matchUpId) return decorateResult({ result: { error: MISSING_MATCHUP_ID }, stack });
  if (!isString(matchUpId))
    return decorateResult({
      result: { error: INVALID_VALUES, matchUpId },
      stack,
    });

  // Get map of all drawMatchUps and inContextDrawMatchUPs ---------------------
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  const choiceReset = choiceScorecardResetRefusal(params, matchUpsMap);
  if (choiceReset) return choiceReset;

  const { matchUps: inContextDrawMatchUps } = getAllDrawMatchUps({
    nextMatchUps: true,
    inContext: true,
    drawDefinition,
    matchUpsMap,
  });

  // Find target matchUp ------------------------------------------------------
  const matchUp = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);

  const inContextMatchUp = inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === matchUpId);

  if (!matchUp || !inContextDrawMatchUps) return { error: MATCHUP_NOT_FOUND };

  // only accept matchUpType: TEAM, with its lines
  if (matchUp.matchUpType !== TEAM_EVENT || !matchUp.tieMatchUps) return { error: INVALID_MATCHUP };

  // Get winner/loser position targets ----------------------------------------
  const source = { inContextDrawMatchUps, drawDefinition, matchUpId };
  const targets = getTargetsDownstream(source);
  if (targets.error) return decorateResult({ result: targets, stack });
  const { targetData, activeDownstream } = targets;

  const structureId = inContextMatchUp?.structureId;
  const { structure } = findStructure({ drawDefinition, structureId });

  Object.assign(params, {
    inContextDrawMatchUps,
    inContextMatchUp,
    matchUpsMap,
    targetData,
    structure,
    matchUp,
  });

  // with propagating winningSide changes, activeDownstream only applies to eventType: TEAM
  if (activeDownstream) {
    // Keep the reset's original refusal. To name the same match as a clear,
    // the walk needs both participants to recognise an entered double exit.
    const { matchUps } = getAllDrawMatchUps({ tournamentRecord, drawDefinition, matchUpsMap, event, inContext: true });
    const { blockingMatchUpId } = getTargetsDownstream({
      ...source,
      inContextDrawMatchUps: matchUps ?? inContextDrawMatchUps,
      clearing: true,
      releasesUnassignedLines: true,
    });
    return { error: CANNOT_CHANGE_WINNING_SIDE, ...(blockingMatchUpId && { context: { blockingMatchUpId } }) };
  }

  // clearing the dual clears its lines with it, planned whole before anything is written
  const result: ResultType & { tieFormatRemoved?: boolean } = setMatchUpStatus({
    ...{ [scorecardReset]: true },
    outcome: toBePlayed,
    tournamentRecord,
    drawDefinition,
    matchUpId,
    event,
  });
  if (result.error) return decorateResult({ result, stack });

  if (params.tiebreakReset && !result.tieFormatRemoved) {
    // check for scenarios where an added "Tiebreaker" collectionDefinition/matchUp has been added
    const inheritedTieFormat = resolveTieFormat({
      drawDefinition,
      structure,
      event,
    })?.tieFormat;

    if (matchUp.tieFormat && inheritedTieFormat) {
      const { matchUpCountDifference, descendantDifferences, ancestorDifferences, valueDifference } = compareTieFormats(
        {
          descendant: matchUp.tieFormat,
          ancestor: inheritedTieFormat,
        },
      );

      if (
        descendantDifferences.collectionIds.length === 1 &&
        !ancestorDifferences.collectionIds.length &&
        !ancestorDifferences.groupsCount &&
        matchUpCountDifference === 1 &&
        valueDifference === 1
      ) {
        const result = resetTieFormat({
          tournamentRecord,
          drawDefinition,
          matchUpId,
          event,
        });
        if (result.error) return result;
      }
    }
  }

  return { ...SUCCESS };
}

function choiceScorecardResetRefusal(
  params: ResetScoreCardArgs,
  map: ReturnType<typeof getMatchUpsMap>,
): ResultType | undefined {
  if (!params.tiebreakReset) return undefined;
  const matchUp = map.drawMatchUps.find((item) => item.matchUpId === params.matchUpId);
  if (!matchUp?.tieFormat && !matchUp?.tieFormatId) return undefined;
  const format: TieFormat | undefined = resolveTieFormat({
    matchUp,
    drawDefinition: params.drawDefinition,
    event: params.event,
  }).tieFormat;
  return format?.collectionDefinitions.some((definition) => definition.matchUpTypeOptions !== undefined)
    ? { error: NOT_IMPLEMENTED, info: 'Clear scores without tiebreakReset; reset choice selections explicitly' }
    : undefined;
}
