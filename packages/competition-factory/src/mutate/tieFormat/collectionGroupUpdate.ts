import { getTargetTeamMatchUps } from '@Query/hierarchical/tieFormats/getTargetTeamMatchUps';
import { updateTargetTeamMatchUps } from '@Mutate/tieFormat/updateTargetTeamMatchUps';
import { calculateWinCriteria } from '@Helpers/tieFormats/calculateWinCriteria';
import { modifyDrawNotice } from '@Mutate/notifications/drawNotifications';
import { writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { definedAttributes } from '@Tools/definedAttributes';

// constants and types
import { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import { MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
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

  updateTargetTeamMatchUps({
    updateInProgressMatchUps,
    targetMatchUps: targetResult.targetMatchUps ?? [],
    tournamentRecord,
    drawDefinition,
    tieFormat,
    event,
  });

  const prunedTieFormat = definedAttributes(tieFormat);
  const result = validateTieFormat({ tieFormat: prunedTieFormat, enforceValues: true });
  if (result.error) return result;

  if (eventId && event) {
    const writeResult = writeTieFormat({ target: event, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;
  } else if (matchUpId && matchUp) {
    const writeResult = writeTieFormat({ target: matchUp, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;
  } else if (structure) {
    const writeResult = writeTieFormat({ target: structure, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;
  } else if (drawDefinition) {
    const writeResult = writeTieFormat({
      target: drawDefinition,
      tieFormat: prunedTieFormat,
      event,
      uuids: tieFormatUuids,
    });
    if (writeResult?.error) return writeResult;
  } else if (!matchUp || !drawDefinition) {
    return { error: MISSING_DRAW_DEFINITION };
  }

  modifyDrawNotice({ drawDefinition, eventId: event?.eventId });

  // team matchUps that carry their own tieFormat and so were left unchanged
  return { ...SUCCESS, skippedMatchUpIds };
}
