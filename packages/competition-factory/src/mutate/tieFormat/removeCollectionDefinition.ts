import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { withEventChangeNotice } from '@Mutate/events/eventChangeNotice';
// all child matchUps need to be checked for collectionAssignments which need to be removed when collectionDefinition.collectionIds are removed

import { deleteMatchUpsNotice, modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { updateTieMatchUpScore } from '@Mutate/matchUps/score/updateTieMatchUpScore';
import { compareTieFormats } from '@Query/hierarchical/tieFormats/compareTieFormats';
import { requiredForkIds, writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { setMatchUpStatus } from '@Mutate/matchUps/matchUpStatus/setMatchUpStatus';
import { ensureSideLineUps } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { linesHoldingResults } from '@Mutate/matchUps/score/clearDualLineResults';
import { calculateWinCriteria } from '@Helpers/tieFormats/calculateWinCriteria';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { tieFormatTelemetry } from '@Mutate/tieFormat/tieFormatTelemetry';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { definedAttributes } from '@Tools/definedAttributes';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';

// constants and types
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import type { DrawDefinition, Event, MatchUp, Structure, TieFormat, Tournament } from '@Types/tournamentTypes';
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import type { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { decorateResult } from '@Functions/global/decorateResult';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';
import { isDoubleExit } from '@Validators/isExit';
import {
  ErrorType,
  INSUFFICIENT_UUIDS,
  MISSING_DRAW_DEFINITION,
  NOT_FOUND,
  NO_MODIFICATIONS_APPLIED,
} from '@Constants/errorConditionConstants';

/*
 * if an eventId is provided, will be removed from an event tieFormat
 * if a drawId is provided, will be removed from a draw tieFormat
 * if a matchUpId is provided, will be removed from matchUp.tieFormat
 * if a structureId is provided, will be removed from structure.tieFormat
 */
type RemoveCollectionDefinitionArgs = {
  updateInProgressMatchUps?: boolean;
  tieFormatComparison?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  tieFormatName?: string;
  collectionId: string;
  structureId?: string;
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

// A tieFormat written to the event, or to event.tieFormats (where a draw's, structure's or matchUp's
// shared tieFormat lives), modifies the event: announced with MODIFY_EVENT when it changed.
export function removeCollectionDefinition(params: RemoveCollectionDefinitionArgs) {
  // a tieFormat edit on an event or draw that is not TEAM is refused, before anything is written
  const targetRefusal = nonTeamTieFormatTargetRefusal(params);
  if (targetRefusal)
    return { ...targetRefusal, stack: ['removeCollectionDefinition'] } as ReturnType<typeof removeDefinition>;
  return withEventChangeNotice(params, () => removeDefinition(params));
}

function removeDefinition({
  updateInProgressMatchUps = true,
  tieFormatComparison,
  tournamentRecord,
  drawDefinition,
  tieFormatName,
  collectionId,
  structureId,
  matchUpId,
  eventId,
  matchUp,
  tieFormatUuids,
  event,
}: RemoveCollectionDefinitionArgs): {
  // Produced by `filterTargetMatchUps` which returns `MatchUp[]`; the
  // function doesn't add hydration before returning, so `MatchUp[]` is the
  // honest type.
  targetMatchUps?: MatchUp[];
  deletedMatchUpIds?: string[];
  tieFormat?: TieFormat;
  success?: boolean;
  error?: ErrorType;
} {
  const stack = 'removeCollectionDefinition';
  const plan = planRemoval({
    updateInProgressMatchUps,
    tieFormatComparison,
    drawDefinition,
    tieFormatName,
    collectionId,
    structureId,
    matchUpId,
    eventId,
    matchUp,
    checkFormat: true,
    tieFormatUuids,
    event,
  });
  if (!('targetMatchUps' in plan)) return plan;
  const { structure, tieFormat, targetMatchUps, matchUpDraws } = plan;
  matchUp = plan.matchUp;

  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord });

  if (matchUpId && matchUp && updateInProgressMatchUps) {
    const clearResult = clearCollectionScores({
      tournamentRecord,
      drawDefinition,
      collectionId,
      matchUpId,
      matchUp,
      event,
    });
    if (clearResult.error) return clearResult;
    matchUp = clearResult.matchUp;
  }

  // ONE fork cache for the whole operation. Every target here is written with the
  // SAME pruned tieFormat, so without this a shared centralized format fragments
  // into one identical copy per TEAM matchUp — 1 tieFormat became 4 on a drawSize
  // 4 event. See writeTieFormat's `forkCache`.
  const forkCache = new Map<string, TieFormat>();

  const deletedMatchUpIds: string[] = [];
  const processed = processTargetMatchUps({
    updateInProgressMatchUps,
    deletedMatchUpIds,
    tournamentRecord,
    appliedPolicies,
    drawDefinition,
    targetMatchUps,
    tieFormatUuids,
    collectionId,
    matchUpDraws,
    forkCache,
    tieFormat,
    stack,
    event,
  });
  if (processed.error) return processed;
  const modifiedDraws = processed.modifiedDraws ?? new Set<DrawDefinition>();

  // remove any matchUps which contain collectionId
  if (deletedMatchUpIds.length) {
    // notify subscribers that matchUps have been deleted
    deleteMatchUpsNotice({
      tournamentId: tournamentRecord?.tournamentId,
      matchUpIds: deletedMatchUpIds,
      eventId: event?.eventId,
      drawDefinition,
    });
  }

  const prunedTieFormat = definedAttributes(tieFormat);

  // Target selection extracted so this function keeps ONE write and ONE error
  // check. Inlining a write plus an error branch per candidate pushed cognitive
  // complexity to 38, over the ecosystem's threshold of 30.
  const writeTarget = resolveWriteTarget({ eventId, event, matchUpId, matchUp, structure, drawDefinition });
  if (!writeTarget) return { error: MISSING_DRAW_DEFINITION };

  const writeResult = writeTieFormat({
    target: writeTarget,
    tieFormat: prunedTieFormat,
    event,
    uuids: tieFormatUuids,
    forkCache,
  });
  if (writeResult?.error) return decorateResult({ result: writeResult, stack });

  for (const modifiedDraw of modifiedDraws) modifyDrawNotice({ drawDefinition: modifiedDraw, eventId: event?.eventId });

  const auditData = definedAttributes({
    drawId: drawDefinition?.drawId,
    action: stack,
    collectionId,
    structureId,
    matchUpId,
    eventId,
  });
  tieFormatTelemetry({ appliedPolicies, drawDefinition, auditData });

  return {
    tieFormat: prunedTieFormat,
    deletedMatchUpIds,
    targetMatchUps,
    ...SUCCESS,
  };
}

/**
 * The single object the modified tieFormat is written back to, in precedence
 * order: event, then matchUp, then structure, then drawDefinition.
 *
 * Returns undefined when none applies, which the caller reports as
 * MISSING_DRAW_DEFINITION — preserving the previous behaviour of the if/else
 * chain this replaces.
 */
function resolveWriteTarget({
  eventId,
  event,
  matchUpId,
  matchUp,
  structure,
  drawDefinition,
}: Pick<RemoveCollectionDefinitionArgs, 'eventId' | 'event' | 'matchUpId' | 'matchUp' | 'drawDefinition'> & {
  structure?: Structure;
}) {
  if (eventId && event) return event;
  if (matchUpId && matchUp) return matchUp;
  if (structure) return structure;
  if (drawDefinition) return drawDefinition;
  return undefined;
}

function getScopedMatchUps({
  matchUpId,
  matchUp,
  structureId,
  structure,
  drawDefinition,
  event,
}: Pick<RemoveCollectionDefinitionArgs, 'matchUpId' | 'matchUp' | 'structureId' | 'drawDefinition' | 'event'> & {
  structure?: Structure;
}): { matchUps: MatchUp[]; matchUpDraws: Map<string, DrawDefinition> } {
  const matchUpDraws = new Map<string, DrawDefinition>();
  if (matchUpId && matchUp) return { matchUps: [matchUp], matchUpDraws };

  if (structureId && structure) {
    const matchUps =
      getAllStructureMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        structure,
      })?.matchUps ?? [];
    return { matchUps, matchUpDraws };
  }

  const drawDefinitions = drawDefinition ? [drawDefinition] : (event?.drawDefinitions ?? []);
  const matchUps: MatchUp[] = [];
  for (const draw of drawDefinitions) {
    const drawMatchUps =
      allDrawMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        drawDefinition: draw,
      })?.matchUps ?? [];
    for (const drawMatchUp of drawMatchUps) matchUpDraws.set(drawMatchUp.matchUpId, draw);
    matchUps.push(...drawMatchUps);
  }

  return { matchUps, matchUpDraws };
}

type CollectionScoreArgs = Pick<RemoveCollectionDefinitionArgs, 'tournamentRecord' | 'drawDefinition' | 'event'> & {
  appliedPolicies?: PolicyDefinitions;
  matchUp: MatchUp;
};

/** The lines about to be removed lose their results first, each cleared as its own call, so the dual is tallied without them. */
function clearCollectionScores({
  tournamentRecord,
  drawDefinition,
  collectionId,
  matchUpId,
  matchUp,
  event,
}: CollectionScoreArgs & { collectionId: string; matchUpId: string }): ResultType & { matchUp?: MatchUp } {
  const scored = linesHoldingResults(matchUp).filter((line) => line.collectionId === collectionId);
  if (!drawDefinition) return { matchUp };
  for (const line of scored) {
    const result = setMatchUpStatus({
      matchUpId: line.matchUpId,
      outcome: toBePlayed,
      tournamentRecord,
      drawDefinition,
      event,
    });
    if (result.error) return result;
  }
  const found = findDrawMatchUp({ drawDefinition, matchUpId });
  if (found.error) return found;
  // the line-ups the dual takes from its draw are stored on it, so the removed collection leaves them too
  ensureSideLineUps({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    dualMatchUp: found.matchUp,
    drawDefinition,
    event,
  });
  return found;
}

type ProcessTargetMatchUpsArgs = Pick<
  RemoveCollectionDefinitionArgs,
  'collectionId' | 'tieFormatUuids' | 'tournamentRecord' | 'drawDefinition' | 'event'
> & {
  matchUpDraws: Map<string, DrawDefinition>;
  appliedPolicies?: PolicyDefinitions;
  forkCache: Map<string, TieFormat>;
  updateInProgressMatchUps: boolean;
  deletedMatchUpIds: string[];
  targetMatchUps: MatchUp[];
  tieFormat: TieFormat;
  stack: string;
};

function processTargetMatchUps({
  updateInProgressMatchUps,
  deletedMatchUpIds,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  targetMatchUps,
  tieFormatUuids,
  collectionId,
  matchUpDraws,
  forkCache,
  tieFormat,
  stack,
  event,
}: ProcessTargetMatchUpsArgs): { error?: ErrorType; modifiedDraws?: Set<DrawDefinition> } {
  const modifiedDraws = new Set<DrawDefinition>();
  if (drawDefinition) modifiedDraws.add(drawDefinition);

  for (const targetMatchUp of targetMatchUps) {
    // an event-only edit spans the event's draws, so each matchUp is processed against the draw that holds it
    const targetDrawDefinition = drawDefinition ?? matchUpDraws.get(targetMatchUp.matchUpId);
    if (targetDrawDefinition) modifiedDraws.add(targetDrawDefinition);
    const processResult = processTargetMatchUp({
      drawDefinition: targetDrawDefinition,
      deletedMatchUpIds,
      tournamentRecord,
      collectionId,
      tieFormatUuids,
      forkCache,
      tieFormat,
      stack,
      event,
      matchUp: targetMatchUp,
    });
    if (processResult?.error) return decorateResult({ result: processResult, stack });
    const scoreResult = updateTargetMatchUpScore({
      drawDefinition: targetDrawDefinition,
      updateInProgressMatchUps,
      tournamentRecord,
      appliedPolicies,
      matchUp: targetMatchUp,
      event,
    });
    if (scoreResult?.error) return scoreResult;
  }

  return { modifiedDraws };
}

function processTargetMatchUp({
  deletedMatchUpIds,
  collectionId,
  tieFormatUuids,
  forkCache,
  tieFormat,
  stack,
  event,
  matchUp,
  tournamentRecord,
  drawDefinition,
}: Pick<
  RemoveCollectionDefinitionArgs,
  'collectionId' | 'tieFormatUuids' | 'tournamentRecord' | 'drawDefinition' | 'event'
> & {
  deletedMatchUpIds: string[];
  forkCache: Map<string, TieFormat>;
  tieFormat: TieFormat;
  stack: string;
  matchUp: MatchUp;
}) {
  for (const side of matchUp?.sides ?? []) {
    side.lineUp = (side.lineUp ?? []).map((assignment) => ({
      participantId: assignment.participantId,
      collectionAssignments: (assignment?.collectionAssignments ?? []).filter(
        (collectionAssignment) => collectionAssignment.collectionId !== collectionId,
      ),
    }));
  }

  matchUp.tieMatchUps = (matchUp.tieMatchUps ?? []).filter((tieMatchUp) => {
    const deleteTarget = tieMatchUp.collectionId === collectionId;
    if (deleteTarget) deletedMatchUpIds.push(tieMatchUp.matchUpId);
    return !deleteTarget;
  });

  if (matchUp.tieFormat || matchUp.tieFormatId) {
    const writeResult = writeTieFormat({
      target: matchUp,
      tieFormat: copyTieFormat(tieFormat),
      event,
      uuids: tieFormatUuids,
      forkCache,
    });
    if (writeResult?.error) return writeResult;
  }

  modifyMatchUpNotice({
    tournamentId: tournamentRecord?.tournamentId,
    eventId: event?.eventId,
    event,
    drawDefinition,
    context: stack,
    matchUp,
  });

  return undefined;
}

function updateTargetMatchUpScore({
  updateInProgressMatchUps,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUp,
  event,
}: CollectionScoreArgs & { updateInProgressMatchUps: boolean }) {
  // a dual called off keeps its double exit, and what that sent on; its cleared lines have taken their points
  if (!updateInProgressMatchUps || isDoubleExit(matchUp.matchUpStatus)) return undefined;

  return updateTieMatchUpScore({
    matchUpId: matchUp.matchUpId,
    exitWhenNoValues: true,
    tournamentRecord,
    appliedPolicies,
    drawDefinition,
    event,
  });
}

function filterTargetMatchUps({
  updateInProgressMatchUps,
  tieFormatComparison,
  collectionId,
  tieFormat,
  matchUps,
}: {
  updateInProgressMatchUps: boolean;
  tieFormatComparison?: boolean;
  collectionId: string;
  tieFormat: TieFormat;
  matchUps: MatchUp[];
}): MatchUp[] {
  return (matchUps ?? []).filter((matchUp) => {
    const collectionMatchUps = matchUp.tieMatchUps?.filter((tieMatchUp) => tieMatchUp.collectionId === collectionId);
    const collectionScore = collectionMatchUps?.some(checkScoreHasValue);

    if (updateInProgressMatchUps && !collectionScore) return true;
    if (matchUp.winningSide || matchUp.matchUpStatus === COMPLETED) return false;

    const tieFormatDifference =
      tieFormatComparison && matchUp.tieFormat
        ? compareTieFormats({
            descendant: matchUp.tieFormat,
            ancestor: tieFormat,
          })?.different
        : false;

    return (
      updateInProgressMatchUps ||
      (matchUp.matchUpStatus !== IN_PROGRESS && !checkScoreHasValue(matchUp) && !tieFormatDifference)
    );
  });
}

type RemovalPlan = {
  matchUpDraws: Map<string, DrawDefinition>;
  targetMatchUps: MatchUp[];
  structure?: Structure;
  tieFormat: TieFormat;
  matchUp?: MatchUp;
};

/**
 * Everything a removal checks before it writes, and what it will write with: the pruned tieFormat, the matchUps it
 * changes and the target that receives the tieFormat. Writes nothing, so a caller that removes collections after
 * changing or adding others (modifyTieFormat) asks it of every removal first.
 */
function planRemoval({
  updateInProgressMatchUps,
  tieFormatComparison,
  drawDefinition,
  tieFormatName,
  collectionId,
  structureId,
  matchUpId,
  eventId,
  matchUp,
  tieFormatUuids,
  checkFormat,
  event,
}: Omit<RemoveCollectionDefinitionArgs, 'tournamentRecord'> & {
  updateInProgressMatchUps: boolean;
  checkFormat: boolean;
}): ResultType | RemovalPlan {
  const stack = 'removeCollectionDefinition';
  // resolved even when the caller passes the matchUp: skipping it left no tieFormat to remove from, so a matchUp-level
  // removal always refused (after modifyTieFormat had already added the replacement collection)
  let result = getTieFormat({
    drawDefinition,
    structureId,
    matchUpId,
    eventId,
    event,
  });

  if (result?.error) return decorateResult({ result, stack });

  const structure = result?.structure;
  matchUp = matchUp ?? result?.matchUp;
  const existingTieFormat = result?.tieFormat;
  const tieFormat = copyTieFormat(existingTieFormat)!;

  result = validateTieFormat({ tieFormat });
  if (result.error) return decorateResult({ result, stack });

  const targetCollection = tieFormat?.collectionDefinitions?.find(
    (collectionDefinition) => collectionDefinition.collectionId === collectionId,
  );
  if (!targetCollection) return decorateResult({ result: { error: NOT_FOUND, collectionId } });

  tieFormat.collectionDefinitions = tieFormat.collectionDefinitions.filter(
    (collectionDefinition) => collectionDefinition.collectionId !== collectionId,
  );

  // if the collectionDefinition being removed contains a collectionGroupNumber,
  // remove the collectionGroup and all references to it in other collectionDefinitions
  if (targetCollection.collectionGroupNumber) {
    tieFormat.collectionDefinitions = tieFormat.collectionDefinitions.map((collectionDefinition) => {
      const { collectionGroupNumber, ...rest } = collectionDefinition;
      if (collectionGroupNumber) {
        // collectionGroupNumber removed
      }
      return rest;
    });
    tieFormat.collectionGroups = tieFormat.collectionGroups!.filter(
      ({ groupNumber }) => groupNumber !== targetCollection.collectionGroupNumber,
    );
  }

  // calculate new winCriteria for tieFormat
  // if existing winCriteria is aggregateValue, retain
  const { aggregateValue, valueGoal } = calculateWinCriteria(tieFormat);
  tieFormat.winCriteria = definedAttributes({ aggregateValue, valueGoal });

  // if valueGoal has changed, force renaming of the tieFormat
  const originalValueGoal = existingTieFormat?.winCriteria.valueGoal;
  const wasAggregateValue = existingTieFormat?.winCriteria.aggregateValue;
  if ((originalValueGoal && originalValueGoal !== valueGoal) || (aggregateValue && !wasAggregateValue)) {
    if (tieFormatName) {
      tieFormat.tieFormatName = tieFormatName;
    } else {
      delete tieFormat.tieFormatName;
    }
  }

  // the tieFormat that will be written is validated before any matchUp loses the collection's tieMatchUps
  if (checkFormat) {
    result = validateTieFormat({ tieFormat: definedAttributes(tieFormat), enforceValues: true });
    if (result.error) return decorateResult({ result, stack });
  }

  const { matchUps, matchUpDraws } = getScopedMatchUps({
    matchUpId,
    matchUp,
    structureId,
    structure,
    drawDefinition,
    event,
  });

  const targetMatchUps = filterTargetMatchUps({
    updateInProgressMatchUps,
    tieFormatComparison,
    collectionId,
    tieFormat,
    matchUps,
  });

  // an event-scope edit with no TEAM matchUps in scope (an event with no draws yet) changes only the event's tieFormat
  const eventOnly = !!(eventId && event && !drawDefinition && !matchUps.length);
  if (!targetMatchUps.length && !eventOnly) {
    return { error: NO_MODIFICATIONS_APPLIED };
  }

  // Validate the pool BEFORE mutating anything.
  //
  // Reporting an exhausted pool part-way is not enough: `processTargetMatchUp`
  // splices a matchUp's tieMatchUps BEFORE writing its tieFormat, so a failure at
  // the write leaves the splice behind. Measured: an empty pool took
  // tieMatchUp counts from [9,9,9,9,9,9,9] to [6,9,9,9,9,9,9] and still returned
  // an error. A method's error must leave the record unchanged on a direct call,
  // without relying on `rollbackOnError`, so the mutation must not
  // begin at all when it cannot finish.
  const requiredIds = requiredForkIds({
    targets: [...targetMatchUps, resolveWriteTarget({ eventId, event, matchUpId, matchUp, structure, drawDefinition })],
    event,
  });
  if (tieFormatUuids !== undefined && tieFormatUuids.length < requiredIds) {
    return decorateResult({
      result: { error: INSUFFICIENT_UUIDS },
      context: { required: requiredIds, supplied: tieFormatUuids.length },
      stack,
    });
  }

  return { structure, tieFormat, targetMatchUps, matchUpDraws, matchUp };
}

/**
 * The refusal `removeCollectionDefinition` would return before its first write, or undefined when it would go ahead.
 * Writes nothing. The resulting tieFormat is not checked: a caller that adds collections before removing others
 * (modifyTieFormat) validates the whole resulting tieFormat itself, and the removal is checked against the tieFormat
 * as it stands before those additions.
 */
export function removeCollectionDefinitionRefusal(params: RemoveCollectionDefinitionArgs) {
  const targetRefusal = nonTeamTieFormatTargetRefusal(params);
  if (targetRefusal) return targetRefusal;
  const { tournamentRecord: _tournamentRecord, updateInProgressMatchUps = true, ...rest } = params;
  const plan = planRemoval({ ...rest, updateInProgressMatchUps, checkFormat: false });
  return 'targetMatchUps' in plan ? undefined : plan;
}
