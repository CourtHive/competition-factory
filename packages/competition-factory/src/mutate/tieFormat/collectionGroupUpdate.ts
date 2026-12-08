import { getTargetTeamMatchUps } from '@Query/hierarchical/tieFormats/getTargetTeamMatchUps';
import { updateTargetTeamMatchUps } from '@Mutate/tieFormat/updateTargetTeamMatchUps';
import { requiredForkIds, writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { calculateWinCriteria } from '@Helpers/tieFormats/calculateWinCriteria';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { decorateResult } from '@Functions/global/decorateResult';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { definedAttributes } from '@Tools/definedAttributes';

// constants and types
import { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import {
  INSUFFICIENT_UUIDS,
  INVALID_MATCHUP,
  MISSING_DRAW_DEFINITION,
  MISSING_TOURNAMENT_RECORD,
} from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type CollectionGroupUpdateArgs = {
  updateInProgressMatchUps?: boolean;
  /** the format before this edit: team matchUps holding a copy of it receive the edit */
  originalTieFormat?: TieFormat;
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  wasAggregateValue?: boolean;
  originalValueGoal?: number;
  tieFormatName?: string;
  structure?: Structure;
  structureId?: string;
  tieFormat: TieFormat;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  /**
   * Pool for tieFormat copy-on-write forks in `writeTieFormat`. Separate from any
   * matchUp-id pool so an `INSUFFICIENT_UUIDS` shortfall is attributable to one
   * stream. Strict when supplied.
   */
  tieFormatUuids?: string[];
  event?: Event;
};
export function collectionGroupUpdate({
  updateInProgressMatchUps,
  originalTieFormat,
  originalValueGoal,
  tournamentRecord,
  wasAggregateValue,
  tieFormatName,
  drawDefinition,
  structureId,
  structure,
  tieFormat,
  matchUpId,
  matchUp,
  eventId,
  tieFormatUuids,
  event,
}: CollectionGroupUpdateArgs) {
  // calculate new winCriteria for tieFormat
  // if existing winCriteria is aggregateValue, retain
  const { aggregateValue, valueGoal } = calculateWinCriteria(tieFormat);
  tieFormat.winCriteria = definedAttributes({ aggregateValue, valueGoal });

  // if valueGoal has changed, force renaming of the tieFormat
  if ((originalValueGoal && originalValueGoal !== valueGoal) || (aggregateValue && !wasAggregateValue)) {
    if (tieFormatName) {
      tieFormat.tieFormatName = tieFormatName;
    } else {
      delete tieFormat.tieFormatName;
    }
  }

  // Everything that can refuse is checked before any matchUp is changed: the targeting, the new format's
  // validity, the write target and its id pool, and what rescoring in-progress matchUps needs.
  const targetResult = getTargetTeamMatchUps({
    inheritedTieFormat: originalTieFormat,
    updateInProgressMatchUps,
    drawDefinition,
    structureId,
    structure,
    matchUpId,
    matchUp,
  });
  if (targetResult.error) return targetResult;
  const { skippedMatchUpIds } = targetResult;
  const targetMatchUps = targetResult.targetMatchUps ?? [];

  const prunedTieFormat = definedAttributes(tieFormat);
  const result = validateTieFormat({ tieFormat: prunedTieFormat, enforceValues: true });
  if (result.error) return result;

  const writeTarget = getWriteTarget({ eventId, event, matchUpId, matchUp, structure, drawDefinition });
  if (!writeTarget) return { error: MISSING_DRAW_DEFINITION };

  const requiredIds = requiredForkIds({ targets: [writeTarget], event });
  if (tieFormatUuids !== undefined && tieFormatUuids.length < requiredIds) {
    return decorateResult({
      result: { error: INSUFFICIENT_UUIDS },
      context: { required: requiredIds, supplied: tieFormatUuids.length },
      stack: 'collectionGroupUpdate',
    });
  }

  if (updateInProgressMatchUps && targetMatchUps.length) {
    if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
    if (targetMatchUps.some((target) => !Array.isArray(target.tieMatchUps))) return { error: INVALID_MATCHUP };
  }

  const updateResult = updateTargetTeamMatchUps({
    updateInProgressMatchUps,
    tournamentRecord,
    targetMatchUps,
    drawDefinition,
    tieFormat,
    event,
  });
  if (updateResult?.error) return updateResult;

  const writeResult = writeTieFormat({ target: writeTarget, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
  if (writeResult?.error) return writeResult;

  modifyDrawNotice({ drawDefinition, eventId: event?.eventId });

  // team matchUps that carry their own tieFormat and so were left unchanged
  return { ...SUCCESS, skippedMatchUpIds };
}

/** the object the edited tieFormat is written to: the event, the matchUp, the structure or the draw */
function getWriteTarget({
  drawDefinition,
  structure,
  matchUpId,
  matchUp,
  eventId,
  event,
}: {
  drawDefinition?: DrawDefinition;
  structure?: Structure;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  event?: Event;
}) {
  if (eventId && event) return event;
  if (matchUpId && matchUp) return matchUp;
  return structure ?? drawDefinition;
}
