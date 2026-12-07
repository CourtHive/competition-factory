import { addMatchUpsNotice, modifyDrawNotice, modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { generateCollectionMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { validateCollectionDefinition } from '@Validators/validateCollectionDefinition';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { calculateWinCriteria } from '@Helpers/tieFormats/calculateWinCriteria';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { tieFormatTelemetry } from '@Mutate/tieFormat/tieFormatTelemetry';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { withEventChangeNotice } from '@Mutate/events/eventChangeNotice';
import { decorateResult } from '@Functions/global/decorateResult';
import { writeTieFormat } from '@Mutate/tieFormat/writeTieFormat';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { definedAttributes } from '@Tools/definedAttributes';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { validUpdate } from '@Validators/validUpdate';
import { isObject } from '@Tools/objects';
import { takeUUID } from '@Tools/UUID';

// constants and types
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';
import {
  CANNOT_MODIFY_TIEFORMAT,
  DUPLICATE_VALUE,
  INSUFFICIENT_UUIDS,
  MISSING_DRAW_DEFINITION,
} from '@Constants/errorConditionConstants';
import type {
  Category,
  CollectionDefinition,
  DrawDefinition,
  Event,
  GenderUnion,
  MatchUp,
  Structure,
  TieFormat,
  Tournament,
} from '@Types/tournamentTypes';

/*
 * collectionDefinition will be added to an event tieFormat (if present)
 * if a matchUpId is provided, will be added to matchUp.tieFormat
 * if a structureId is provided, will be added to structure.tieFormat
 */

type AddCollectionDefinitionArgs = {
  collectionDefinition: CollectionDefinition;
  policyDefinitions?: PolicyDefinitions;
  updateInProgressMatchUps?: boolean;
  referenceGender?: GenderUnion;
  drawDefinition: DrawDefinition;
  referenceCategory?: Category;
  tournamentRecord: Tournament;
  enforceCategory?: boolean;
  enforceGender?: boolean;
  tieFormatName?: string;
  structureId?: string;
  matchUpId?: string;
  matchUp?: MatchUp;
  eventId?: string;
  uuids?: string[];
  /**
   * Pool for tieFormat identities — copy-on-write forks in `writeTieFormat`, and the
   * `collectionId` minted for a definition that arrives without one. SEPARATE from `uuids`, which
   * feeds matchUp id minting.
   *
   * Two pools rather than one so a shortfall is attributable: sharing a pool with the matchUp
   * stream couples two unrelated id streams, and `INSUFFICIENT_UUIDS` could not say which ran
   * short. A collectionId belongs on THIS side of that line — it identifies a collection within the
   * tieFormat, the same container the forks describe — so it draws here rather than from a third
   * pool. Strict when supplied: an exhausted pool signals that this replay needed a different
   * number of ids than the origin did.
   */
  tieFormatUuids?: string[];
  event?: Event;
};

// A tieFormat written to the event, or to event.tieFormats (where a draw's, structure's or matchUp's
// shared tieFormat lives), modifies the event: announced with MODIFY_EVENT when it changed.
export function addCollectionDefinition(params: AddCollectionDefinitionArgs) {
  // a tieFormat edit on an event or draw that is not TEAM is refused, before anything is written
  const targetRefusal = nonTeamTieFormatTargetRefusal(params);
  if (targetRefusal)
    return { ...targetRefusal, stack: ['addCollectionDefinition'] } as ReturnType<typeof addDefinition>;
  // the definition is worked on as a copy: its minted collectionId and its collectionOrder are written to the copy
  // that is stored, never to the caller's object (or, through modifyTieFormat, the caller's modifiedTieFormat)
  const collectionDefinition = isObject(params.collectionDefinition)
    ? makeDeepCopy(params.collectionDefinition, false, true)
    : params.collectionDefinition;
  return withEventChangeNotice(params, () => addDefinition({ ...params, collectionDefinition }));
}

function addDefinition({
  updateInProgressMatchUps = true,
  collectionDefinition,
  referenceCategory,
  tournamentRecord,
  policyDefinitions,
  enforceCategory,
  referenceGender,
  drawDefinition,
  tieFormatName,
  enforceGender,
  structureId,
  matchUpId,
  matchUp,
  eventId,
  uuids,
  tieFormatUuids,
  event,
}: AddCollectionDefinitionArgs): ResultType & {
  tieFormat?: TieFormat;
  /** the TEAM matchUps given the new collection */
  targetMatchUps?: MatchUp[];
  /** the collection's new tieMatchUps */
  addedMatchUps?: MatchUp[];
} {
  const stack = 'addCollectionDefinition';
  const { appliedPolicies, refusal } = checkDefinition({
    collectionDefinition,
    referenceCategory,
    tournamentRecord,
    policyDefinitions,
    enforceCategory,
    referenceGender,
    drawDefinition,
    enforceGender,
    matchUpId,
    eventId,
    event,
  });
  if (refusal) return refusal;

  let result = matchUp?.tieFormat
    ? undefined
    : getTieFormat({
        drawDefinition,
        structureId,
        matchUpId,
        eventId,
        event,
      });

  if (result?.error) return decorateResult({ result: { error: result.error }, stack });

  const structure = result?.structure;
  matchUp = matchUp ?? result?.matchUp;
  const existingTieFormat = matchUp?.tieFormat ?? result?.tieFormat;
  const tieFormat = copyTieFormat(existingTieFormat)!;

  result = validateTieFormat({ tieFormat });
  if (result?.error) {
    return decorateResult({ result: { error: result.error }, stack });
  }

  if (collectionDefinition.collectionId) {
    const collectionIds = tieFormat.collectionDefinitions.map(({ collectionId }) => collectionId);
    if (collectionIds.includes(collectionDefinition.collectionId))
      return decorateResult({
        context: { collectionId: collectionDefinition.collectionId },
        result: { error: DUPLICATE_VALUE },
      });
  } else {
    // Drawn from `tieFormatUuids` so a mutation executed on both client and server mints the same
    // id. Without a pool this called `UUID()` on each side and the two copies of the record
    // diverged silently — see `checkTieFormat`. `takeUUID` returns INSUFFICIENT_UUIDS rather than a
    // fresh id when a supplied pool runs out, so a shortfall surfaces as a conflict.
    const { uuid, error: uuidError } = takeUUID({ uuids: tieFormatUuids });
    if (uuidError || !uuid) return decorateResult({ result: { error: uuidError ?? INSUFFICIENT_UUIDS }, stack });
    collectionDefinition.collectionId = uuid;
  }

  tieFormat.collectionDefinitions.push(collectionDefinition);
  tieFormat.collectionDefinitions
    .sort((a, b) => (a.collectionOrder || 0) - (b.collectionOrder || 0))
    .forEach((collectionDefinition, i) => (collectionDefinition.collectionOrder = i + 1));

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

  const modifiedStructureIds: string[] = [];
  const addedMatchUps: MatchUp[] = [];
  let targetMatchUps: MatchUp[] = [];

  const prunedTieFormat = definedAttributes(tieFormat);
  result = validateTieFormat({
    tieFormat: prunedTieFormat,
    enforceValues: true,
    allowResolvedMatchUpTypeOptions: !!matchUpId && !eventId,
  });
  if (result?.error) {
    return decorateResult({ result: { error: result.error }, stack });
  }

  const scopeResult = applyTieFormatToScope({
    updateInProgressMatchUps,
    collectionDefinition,
    modifiedStructureIds,
    prunedTieFormat,
    tournamentRecord,
    drawDefinition,
    targetMatchUps,
    addedMatchUps,
    structureId,
    structure,
    matchUpId,
    matchUp,
    eventId,
    event,
    uuids,
    tieFormatUuids,
    stack,
  });
  if (scopeResult?.error) return scopeResult;
  targetMatchUps = scopeResult?.targetMatchUps ?? targetMatchUps;

  const auditData = definedAttributes({
    drawId: drawDefinition?.drawId,
    collectionDefinition,
    action: stack,
    structureId,
    matchUpId,
    eventId,
  });
  tieFormatTelemetry({ appliedPolicies, drawDefinition, auditData });

  return {
    tieFormat: prunedTieFormat,
    targetMatchUps,
    addedMatchUps,
    ...SUCCESS,
  };
}

function resolveEnforcementFlags({
  policyDefinitions,
  appliedPolicies,
  enforceCategory,
  enforceGender,
  referenceCategory,
  referenceGender,
  event,
}: Pick<
  AddCollectionDefinitionArgs,
  'policyDefinitions' | 'enforceGender' | 'enforceCategory' | 'referenceCategory' | 'referenceGender' | 'event'
> & { appliedPolicies: PolicyDefinitions }) {
  const matchUpActionsPolicy =
    policyDefinitions?.[POLICY_TYPE_MATCHUP_ACTIONS] ?? appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS];

  const resolvedEnforceCategory = enforceCategory ?? matchUpActionsPolicy?.participants?.enforceCategory;
  const genderEnforced = (enforceGender ?? matchUpActionsPolicy?.participants?.enforceGender) !== false;

  const checkCategory = !!((referenceCategory ?? event?.category) && resolvedEnforceCategory !== false);
  const checkGender = !!((referenceGender ?? event?.gender) && genderEnforced);

  return { checkCategory, checkGender };
}

type AddCollectionScopeArgs = AddCollectionDefinitionArgs & {
  updateInProgressMatchUps: boolean;
  modifiedStructureIds: string[];
  prunedTieFormat: TieFormat;
  targetMatchUps: MatchUp[];
  addedMatchUps: MatchUp[];
  structure?: Structure;
  stack: string;
};

/**
 * Apply the new collectionDefinition to every structure that INHERITS the event's
 * tieFormat — i.e. skipping any drawDefinition or structure carrying its own.
 *
 * Extracted from `applyTieFormatToScope` to keep that function under the
 * ecosystem's cognitive-complexity threshold of 30: two nested loops each with a
 * `continue` guard concentrate a lot of the score once per-branch error handling
 * is added around them.
 */
function applyToInheritingStructures({
  updateInProgressMatchUps,
  modifiedStructureIds,
  collectionDefinition,
  targetMatchUps,
  addedMatchUps,
  event,
  uuids,
}: Pick<
  AddCollectionScopeArgs,
  | 'updateInProgressMatchUps'
  | 'modifiedStructureIds'
  | 'collectionDefinition'
  | 'targetMatchUps'
  | 'addedMatchUps'
  | 'uuids'
> & { event: Event }) {
  for (const dd of event.drawDefinitions ?? []) {
    if (dd.tieFormat || dd.tieFormatId) continue;
    for (const s of dd.structures ?? []) {
      if (s.tieFormat || s.tieFormatId) continue;
      const result = updateStructureMatchUps({
        updateInProgressMatchUps,
        collectionDefinition,
        structure: s,
        uuids,
      });
      addedMatchUps.push(...result.newMatchUps);
      targetMatchUps.push(...result.targetMatchUps);
      modifiedStructureIds.push(s.structureId);
    }
  }
}

function applyTieFormatToScope({
  updateInProgressMatchUps,
  collectionDefinition,
  modifiedStructureIds,
  prunedTieFormat,
  tournamentRecord,
  drawDefinition,
  targetMatchUps,
  addedMatchUps,
  structureId,
  structure,
  matchUpId,
  matchUp,
  eventId,
  event,
  uuids,
  tieFormatUuids,
  stack,
}: AddCollectionScopeArgs): ResultType & { targetMatchUps?: MatchUp[] } {
  if (eventId && event) {
    const writeResult = writeTieFormat({ target: event, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;

    applyToInheritingStructures({
      updateInProgressMatchUps,
      modifiedStructureIds,
      collectionDefinition,
      targetMatchUps,
      addedMatchUps,
      event,
      uuids,
    });

    queueNoficiations({
      modifiedMatchUps: targetMatchUps,
      eventId: event?.eventId,
      modifiedStructureIds,
      tournamentRecord,
      drawDefinition,
      addedMatchUps,
      stack,
    });
    return { targetMatchUps };
  }

  if (structureId && structure) {
    const writeResult = writeTieFormat({ target: structure, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;
    const result = updateStructureMatchUps({
      updateInProgressMatchUps,
      collectionDefinition,
      structure,
      uuids,
    });
    addedMatchUps.push(...result.newMatchUps);
    const updatedTargetMatchUps = result.targetMatchUps;

    queueNoficiations({
      modifiedMatchUps: updatedTargetMatchUps,
      eventId: event?.eventId,
      modifiedStructureIds,
      tournamentRecord,
      drawDefinition,
      addedMatchUps,
      stack,
    });
    return { targetMatchUps: updatedTargetMatchUps };
  }

  if (matchUpId && matchUp) {
    if (!validUpdate({ matchUp, updateInProgressMatchUps })) {
      return decorateResult({
        result: { error: CANNOT_MODIFY_TIEFORMAT },
        stack,
      });
    }

    const writeResult = writeTieFormat({ target: matchUp, tieFormat: prunedTieFormat, event, uuids: tieFormatUuids });
    if (writeResult?.error) return writeResult;
    const newMatchUps: MatchUp[] = generateCollectionMatchUps({
      collectionDefinition,
      matchUp,
      uuids,
    });

    if (!Array.isArray(matchUp.tieMatchUps)) matchUp.tieMatchUps = [];
    matchUp.tieMatchUps.push(...newMatchUps);
    addedMatchUps.push(...newMatchUps);

    queueNoficiations({
      modifiedMatchUps: [matchUp],
      eventId: event?.eventId,
      modifiedStructureIds,
      tournamentRecord,
      drawDefinition,
      addedMatchUps,
      stack,
    });
    return { targetMatchUps };
  }

  if (drawDefinition) {
    const writeResult = writeTieFormat({
      target: drawDefinition,
      tieFormat: prunedTieFormat,
      event,
      uuids: tieFormatUuids,
    });
    if (writeResult?.error) return writeResult;

    for (const s of drawDefinition.structures ?? []) {
      const result = updateStructureMatchUps({
        updateInProgressMatchUps,
        collectionDefinition,
        structure: s,
        uuids,
      });
      modifiedStructureIds.push(s.structureId);
      addedMatchUps.push(...result.newMatchUps);
      targetMatchUps.push(...result.targetMatchUps);
    }

    queueNoficiations({
      modifiedMatchUps: targetMatchUps,
      eventId: event?.eventId,
      tournamentRecord,
      drawDefinition,
      addedMatchUps,
      stack,
    });
    return { targetMatchUps };
  }

  return { error: MISSING_DRAW_DEFINITION };
}

function updateStructureMatchUps({
  updateInProgressMatchUps,
  collectionDefinition,
  structure,
  uuids,
}: Pick<AddCollectionScopeArgs, 'updateInProgressMatchUps' | 'collectionDefinition' | 'uuids'> & {
  structure: Structure;
}) {
  const newMatchUps: MatchUp[] = [];
  const matchUps = getAllStructureMatchUps({
    matchUpFilters: { matchUpTypes: [TEAM] },
    structure,
  })?.matchUps;

  // all team matchUps in the structure which are not completed and which have no score value should have matchUps added
  const targetMatchUps = matchUps.filter(
    (matchUp) => validUpdate({ matchUp, updateInProgressMatchUps }) && !matchUp.tieFormat && !matchUp.tieFormatId,
  );

  for (const matchUp of targetMatchUps) {
    const tieMatchUps: MatchUp[] = generateCollectionMatchUps({
      collectionDefinition,
      matchUp,
      uuids,
    });

    if (!Array.isArray(matchUp.tieMatchUps)) matchUp.tieMatchUps = [];
    matchUp.tieMatchUps.push(...tieMatchUps);
    newMatchUps.push(...tieMatchUps);
  }
  return { newMatchUps, targetMatchUps };
}

type QueueNotificationsArgs = {
  /** Supplied so notices can carry the sanctioning origin; resolved by paramsMiddleware. */
  event?: any;
  modifiedStructureIds?: string[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  modifiedMatchUps: MatchUp[];
  addedMatchUps: MatchUp[];
  eventId?: string;
  stack: string;
};
function queueNoficiations({
  modifiedStructureIds,
  tournamentRecord,
  modifiedMatchUps,
  drawDefinition,
  addedMatchUps,
  eventId,
  stack,
  event,
}: QueueNotificationsArgs) {
  addMatchUpsNotice({
    tournamentId: tournamentRecord?.tournamentId,
    matchUps: addedMatchUps,
    drawDefinition,
    eventId,
  });
  modifiedMatchUps?.forEach((matchUp) => {
    modifyMatchUpNotice({
      tournamentId: tournamentRecord?.tournamentId,
      drawDefinition,
      context: stack,
      matchUp,
      eventId,
      event,
    });
  });
  modifyDrawNotice({
    structureIds: modifiedStructureIds,
    drawDefinition,
    eventId,
  });
}

/**
 * The refusal `addCollectionDefinition` makes of the definition itself (its shape, gender and category against the
 * event), made without writing. A batch of collection edits (`modifyTieFormat`) asks it before changing any.
 */
export function addCollectionDefinitionRefusal(params: AddCollectionDefinitionArgs): ResultType | undefined {
  return checkDefinition(params).refusal;
}

function checkDefinition({
  collectionDefinition,
  referenceCategory,
  tournamentRecord,
  policyDefinitions,
  enforceCategory,
  referenceGender,
  drawDefinition,
  enforceGender,
  matchUpId,
  eventId,
  event,
}: AddCollectionDefinitionArgs) {
  const appliedPolicies =
    getAppliedPolicies({
      tournamentRecord,
      drawDefinition,
      event,
    }).appliedPolicies ?? {};

  const { checkCategory, checkGender } = resolveEnforcementFlags({
    policyDefinitions,
    appliedPolicies,
    enforceCategory,
    enforceGender,
    referenceCategory,
    referenceGender,
    event,
  });

  const validationResult = validateCollectionDefinition({
    referenceCategory: referenceCategory ?? event?.category,
    collectionDefinition,
    referenceGender,
    checkCategory,
    checkGender,
    newUse: true,
    allowResolvedMatchUpTypeOptions: !!matchUpId && !eventId,
    event,
  });
  const refusal: ResultType | undefined = validationResult.error
    ? decorateResult({ result: validationResult, stack: 'addCollectionDefinition' })
    : undefined;
  return { appliedPolicies, refusal };
}
