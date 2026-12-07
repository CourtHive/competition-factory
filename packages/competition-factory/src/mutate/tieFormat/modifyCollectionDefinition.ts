import { validateCollectionValueProfiles } from '@Validators/validateCollectionValueProfiles';
import { planCollectionTypeChange, applyCollectionTypeChange } from './collectionTypeChange';
import { tieFormatGenderValidityCheck } from '@Validators/tieFormatGenderValidityCheck';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { calculateWinCriteria } from '@Helpers/tieFormats/calculateWinCriteria';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { copyTieFormat } from '@Query/hierarchical/tieFormats/copyTieFormat';
import { getTieFormat } from '@Query/hierarchical/tieFormats/getTieFormat';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { nonTeamTieFormatTargetRefusal } from '@Validators/nonTeamTieFormat';
import { withEventChangeNotice } from '@Mutate/events/eventChangeNotice';
import { coercedGender, normalizeGender } from '@Helpers/coercedGender';
import { isValidMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { updateTieFormat } from '@Mutate/tieFormat/updateTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { definedAttributes } from '@Tools/definedAttributes';
import { CollectionDefinition, TieScoreSourceEnum } from '@Types/tournamentTypes';
import { tieFormatTelemetry } from './tieFormatTelemetry';
import { isConvertableInteger } from '@Tools/math';

// constants and types
import { INVALID_VALUES, MISSING_VALUE, NOT_FOUND } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_MATCHUP_ACTIONS } from '@Constants/policyConstants';
import { genderConstants } from '@Constants/genderConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import { TEAM } from '@Constants/matchUpTypes';
import type {
  Category,
  CollectionValueProfile,
  DrawDefinition,
  Event,
  MatchUp,
  Structure,
  TieFormat,
  Tournament,
  EventTypeUnion,
  GenderUnion,
} from '@Types/tournamentTypes';

// all child matchUps need to be checked for collectionAssignments / collectionPositions which need to be removed when collectionDefinition.collectionIds are removed
type ModifyCollectionDefinitionArgs = {
  resetMatchUpTypeChoice?: boolean;
  clearCollectionAssignments?: boolean;
  tieFormatUuids?: string[];
  updateInProgressMatchUps?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  collectionOrder?: number;
  collectionName?: string;
  tieFormatName?: string;
  matchUpFormat?: string;
  matchUpType?: EventTypeUnion;
  matchUpCount?: number;
  gender?: GenderUnion;
  // a changed gender is checked against the event's (or this) unless not enforced, as `addCollectionDefinition` checks
  referenceGender?: GenderUnion;
  enforceGender?: boolean;
  collectionId: string;
  structureId?: string;
  category?: Category;
  matchUpId?: string;
  eventId?: string;
  event?: Event;

  // value assignment, only one is allowed to have a value
  collectionValueProfiles?: CollectionValueProfile[];
  collectionValue?: number;
  matchUpValue?: number;
  scoreValue?: number;
  setValue?: number;
};

// A tieFormat written to the event, or to event.tieFormats (where a draw's, structure's or matchUp's
// shared tieFormat lives), modifies the event: announced with MODIFY_EVENT when it changed.
/**
 * One change a tieFormat edit made: a collection's new attributes (`{ collectionId, matchUpFormat }`), its removal from a
 * collection group, its recalculated winCriteria or a reset choice of matchUpType; the new tieFormatName; or a note.
 */
export type TieFormatModification =
  | string
  | (Partial<CollectionDefinition> & { tieFormatName?: string; change?: string; resetMatchUpTypeChoice?: boolean });

export function modifyCollectionDefinition(params: ModifyCollectionDefinitionArgs) {
  // a tieFormat edit on an event or draw that is not TEAM is refused, before anything is written
  const targetRefusal = nonTeamTieFormatTargetRefusal(params);
  if (targetRefusal)
    return { ...targetRefusal, stack: ['modifyCollectionDefinition'] } as ReturnType<typeof modifyDefinition>;
  return withEventChangeNotice(params, () => modifyDefinition(params));
}

function modifyDefinition({
  resetMatchUpTypeChoice,
  clearCollectionAssignments,
  tieFormatUuids,
  updateInProgressMatchUps = false,
  tournamentRecord,
  collectionOrder,
  collectionName,
  tieFormatName,
  drawDefinition,
  matchUpFormat,
  matchUpCount,
  collectionId,
  matchUpType,
  structureId,
  matchUpId,
  referenceGender,
  enforceGender,
  category,
  eventId,
  gender,
  event,

  // value assignment, only one is allowed to have a value
  collectionValueProfiles,
  collectionValue,
  matchUpValue,
  scoreValue,
  setValue,
}: ModifyCollectionDefinitionArgs): ResultType & {
  tieFormat?: TieFormat;
  modifications?: TieFormatModification[];
} {
  const stack = 'modifyCollectionDefinition';
  const valueAssignments = {
    collectionValueProfiles,
    collectionValue,
    matchUpValue,
    scoreValue,
    setValue,
  };

  const checked = checkModification({
    resetMatchUpTypeChoice,
    clearCollectionAssignments,
    tieFormatUuids,
    tournamentRecord,
    collectionOrder,
    collectionName,
    drawDefinition,
    matchUpFormat,
    matchUpCount,
    collectionId,
    matchUpType,
    structureId,
    matchUpId,
    referenceGender,
    enforceGender,
    category,
    eventId,
    gender,
    event,
    collectionValueProfiles,
    collectionValue,
    matchUpValue,
    scoreValue,
    setValue,
  });
  if (checked.refusal) return checked.refusal;
  const { matchUp, structure, existingTieFormat, tieFormat, sourceCollectionDefinition, targetCollectionDefinition } =
    checked;
  const { typeChange } = checked;
  let result: ResultType;

  const modifications: TieFormatModification[] = [];
  const valueModified = isValueModified({
    collectionValueProfiles,
    sourceCollectionDefinition,
    collectionValue,
    matchUpValue,
    scoreValue,
    setValue,
  });

  if (valueModified) {
    targetCollectionDefinition.collectionValueProfiles = undefined;
    targetCollectionDefinition.collectionValue = undefined;
    targetCollectionDefinition.matchUpValue = undefined;
    targetCollectionDefinition.scoreValue = undefined;
    targetCollectionDefinition.setValue = undefined;

    Object.assign(targetCollectionDefinition, valueAssignments);
    modifications.push({
      collectionId,
      ...definedAttributes(valueAssignments),
    });
  }

  // must remove all collectionGroups which contain the collection which has been modified
  if (
    (isConvertableInteger(scoreValue) || isConvertableInteger(setValue)) &&
    targetCollectionDefinition.collectionGroupNumber
  ) {
    const targetCollectionGroupNumber = targetCollectionDefinition.collectionGroupNumber;
    tieFormat.collectionDefinitions = tieFormat.collectionDefinitions.map((collectionDefinition) => {
      const { collectionGroupNumber, ...rest } = collectionDefinition;
      if (collectionGroupNumber === targetCollectionGroupNumber) {
        return rest;
      } else {
        return collectionDefinition;
      }
    });
    tieFormat.collectionGroups = tieFormat.collectionGroups!.filter(
      ({ groupNumber }) => groupNumber !== targetCollectionGroupNumber,
    );
    modifications.push({
      collectionId,
      change: 'collectionGroupNumber removed',
    });
  }

  // calculate new winCriteria for tieFormat
  // if existing winCriteria is aggregateValue, retain
  const { aggregateValue, valueGoal } = calculateWinCriteria(tieFormat);
  const winCriteria = definedAttributes({ aggregateValue, valueGoal });
  if (
    winCriteria.aggregateValue !== existingTieFormat?.winCriteria.aggregateValue ||
    winCriteria.valueGoal !== existingTieFormat?.winCriteria.valueGoal
  ) {
    tieFormat.winCriteria = winCriteria;
    modifications.push({ collectionId, winCriteria });
  }

  applyFieldModifications({
    targetCollectionDefinition,
    resetMatchUpTypeChoice: typeChange.plan?.reset,
    sourceCollectionDefinition,
    collectionOrder,
    collectionName,
    matchUpFormat,
    matchUpCount,
    matchUpType,
    collectionId,
    modifications,
    category,
    gender,
  });

  const modifiedTieFormat = definedAttributes(tieFormat);
  result = validateTieFormat({
    tieFormat: modifiedTieFormat,
    enforceValues: true,
    allowResolvedMatchUpTypeOptions: !!matchUp,
  });
  if (result.error) {
    return decorateResult({ result, stack });
  }

  if (!modifications.length) {
    return decorateResult({ result: { ...SUCCESS, modifications } });
  }

  // Note: this logic needs to exist both here and in `modifyTieFormat`
  // it is duplicated because this method can be called independently
  const changedTieFormatName = existingTieFormat?.tieFormatName !== tieFormatName;

  // if tieFormat has changed, force renaming of the tieFormat
  if (changedTieFormatName) {
    modifiedTieFormat.tieFormatName = tieFormatName;
    modifications.push({ tieFormatName });
  } else if (modifications.length) {
    delete modifiedTieFormat.tieFormatName;
    modifications.push('tieFormatName removed: modifications without new tieFormatName');
  }
  result = typeChange.plan
    ? applyCollectionTypeChange({
        plan: typeChange.plan,
        tieFormat: modifiedTieFormat,
        event,
        drawDefinition,
        tournamentRecord,
      })
    : updateTieFormat({
        tieFormat: modifiedTieFormat,
        updateInProgressMatchUps,
        tournamentRecord,
        drawDefinition,
        structure,
        eventId,
        matchUp,
        event,
      });

  if (!result.error) {
    const genderModified = gender && coercedGender(sourceCollectionDefinition.gender) !== coercedGender(gender);
    if (genderModified && !typeChange.plan) {
      const affectedMatchUps = getAffectedMatchUps({ matchUp, structure, drawDefinition });
      for (const affectedMatchUp of affectedMatchUps) {
        const sidesBefore = JSON.stringify(affectedMatchUp?.sides ?? []);
        removeCollectionAssignmentsForCollection(affectedMatchUp, collectionId);
        // the lineUps live on the TEAM matchUp's sides: a pruned collectionAssignment modifies it
        if (JSON.stringify(affectedMatchUp?.sides ?? []) !== sidesBefore) {
          modifyMatchUpNotice({
            tournamentId: tournamentRecord?.tournamentId,
            eventId: event?.eventId ?? eventId,
            matchUp: affectedMatchUp,
            drawDefinition,
            event,
          });
        }
      }
    }

    const { appliedPolicies } = getAppliedPolicies({ tournamentRecord });
    const auditData = definedAttributes({
      collectionDefinition: targetCollectionDefinition,
      drawId: drawDefinition?.drawId,
      action: stack,
      structureId,
      matchUpId,
      eventId,
    });
    tieFormatTelemetry({ appliedPolicies, drawDefinition, auditData });
  }

  return decorateResult({ result: { ...result, modifications }, stack });
}

/**
 * A collection whose gender changes is checked against the event's gender (or `referenceGender`), as an added collection
 * is (`addCollectionDefinition`): unless `enforceGender` is false, or the matchUpActions policy says so. A collection
 * whose gender does not change is not re-checked, so other edits to a format stored before the check still apply.
 */
function changedGenderRefusal({
  tournamentRecord,
  referenceGender,
  drawDefinition,
  enforceGender,
  matchUpType,
  source,
  gender,
  event,
  stack,
}: {
  source: { gender?: GenderUnion; matchUpType?: string };
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  referenceGender?: GenderUnion;
  enforceGender?: boolean;
  matchUpType?: string;
  gender?: GenderUnion;
  event?: Event;
  stack: string;
}): ResultType | undefined {
  const typeChanged = matchUpType && source.matchUpType !== matchUpType;
  if (!typeChanged && (!gender || coercedGender(source.gender) === coercedGender(gender))) return undefined;
  const reference = referenceGender ?? event?.gender;
  if (!reference) return undefined;
  const { appliedPolicies } = getAppliedPolicies({ tournamentRecord, drawDefinition, event });
  const policy = appliedPolicies?.[POLICY_TYPE_MATCHUP_ACTIONS];
  if ((enforceGender ?? policy?.participants?.enforceGender) === false) return undefined;
  const result = tieFormatGenderValidityCheck({
    matchUpType: matchUpType ?? source.matchUpType,
    referenceGender: reference,
    gender: gender ?? source.gender,
  });
  return result.error ? decorateResult({ result, context: { referenceGender: reference, gender }, stack }) : undefined;
}

type CollectionValues = Pick<
  ModifyCollectionDefinitionArgs,
  'collectionValueProfiles' | 'collectionValue' | 'matchUpValue' | 'scoreValue' | 'setValue'
>;
type ModifiedCollectionFields = Pick<
  ModifyCollectionDefinitionArgs,
  | 'resetMatchUpTypeChoice'
  | 'collectionOrder'
  | 'collectionName'
  | 'matchUpFormat'
  | 'matchUpCount'
  | 'matchUpType'
  | 'category'
  | 'gender'
>;

function validateModificationInputs({
  resetMatchUpTypeChoice,
  collectionName,
  matchUpFormat,
  matchUpCount,
  matchUpType,
  collectionOrder,
  valueAssignments,
  category,
  gender,
  stack,
}: ModifiedCollectionFields & { valueAssignments: CollectionValues; stack: string }) {
  if (matchUpFormat && !isValidMatchUpFormat({ matchUpFormat })) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { matchUpFormat },
      stack,
    });
  }
  if (collectionName && typeof collectionName !== 'string') {
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { collectionName },
      stack,
    });
  }
  if (gender && !Object.values(genderConstants).includes(gender)) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { gender },
      stack,
    });
  }
  if (category && typeof category !== 'object') {
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { category },
      stack,
    });
  }

  const valueCount = Object.values(valueAssignments).filter(Boolean).length;
  if (
    !valueCount &&
    !collectionOrder &&
    !collectionName &&
    !matchUpFormat &&
    !matchUpCount &&
    !matchUpType &&
    !resetMatchUpTypeChoice
  ) {
    return decorateResult({ result: { error: MISSING_VALUE }, stack });
  }

  if (valueCount > 1) {
    return decorateResult({
      info: 'Only one value assignment allowed per collectionDefinition',
      result: { error: INVALID_VALUES },
      stack,
    });
  }

  return undefined;
}

function validateValueAssignment({
  collectionValueProfiles,
  sourceCollectionDefinition,
  collectionValue,
  matchUpValue,
  matchUpCount,
  scoreValue,
  setValue,
  stack,
}: CollectionValues & { sourceCollectionDefinition: CollectionDefinition; matchUpCount?: number; stack: string }) {
  const value = collectionValue ?? matchUpValue ?? scoreValue ?? setValue;
  if (collectionValueProfiles?.length) {
    const result = validateCollectionValueProfiles({
      matchUpCount: matchUpCount ?? sourceCollectionDefinition?.matchUpCount ?? 0,
      collectionValueProfiles,
    });
    if (result.errors) {
      return decorateResult({
        result: { error: INVALID_VALUES },
        info: result.errors,
        stack,
      });
    }
  } else if (value && !isConvertableInteger(value)) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'value is not an integer',
      context: { value },
      stack,
    });
  }

  return undefined;
}

function isValueModified({
  collectionValueProfiles,
  sourceCollectionDefinition,
  collectionValue,
  matchUpValue,
  scoreValue,
  setValue,
}: CollectionValues & { sourceCollectionDefinition: CollectionDefinition }) {
  // Profiles are compared by value: one matchUpValue per collectionPosition, in any order. Comparing the profile
  // objects themselves treated an equal copy as a change.
  const profileValues = (profiles: CollectionValueProfile[]) =>
    profiles
      .map(({ collectionPosition, matchUpValue }) => `${collectionPosition}:${matchUpValue}`)
      .sort((a, b) => a.localeCompare(b));
  const equivalentValueProfiles = (a: CollectionValueProfile[], b: CollectionValueProfile[]) => {
    const aValues = profileValues(a);
    const bValues = profileValues(b);
    return aValues.length === bValues.length && aValues.every((value, index) => value === bValues[index]);
  };

  const valueProfileModified =
    collectionValueProfiles &&
    (!sourceCollectionDefinition.collectionValueProfiles ||
      !equivalentValueProfiles(sourceCollectionDefinition.collectionValueProfiles, collectionValueProfiles));

  return (
    (isConvertableInteger(collectionValue) && sourceCollectionDefinition.collectionValue !== collectionValue) ||
    (isConvertableInteger(matchUpValue) && sourceCollectionDefinition.matchUpValue !== matchUpValue) ||
    (isConvertableInteger(scoreValue) && sourceCollectionDefinition.scoreValue !== scoreValue) ||
    (isConvertableInteger(setValue) && sourceCollectionDefinition.setValue !== setValue) ||
    valueProfileModified
  );
}

function applyFieldModifications({
  resetMatchUpTypeChoice,
  targetCollectionDefinition,
  sourceCollectionDefinition,
  collectionOrder,
  collectionName,
  matchUpFormat,
  matchUpCount,
  matchUpType,
  collectionId,
  modifications,
  category,
  gender,
}: ModifiedCollectionFields & {
  targetCollectionDefinition: CollectionDefinition;
  sourceCollectionDefinition: CollectionDefinition;
  collectionId: string;
  modifications: TieFormatModification[];
}) {
  if (isConvertableInteger(collectionOrder) && sourceCollectionDefinition.collectionOrder !== collectionOrder) {
    targetCollectionDefinition.collectionOrder = collectionOrder;
    modifications.push({ collectionId, collectionOrder });
  }
  if (collectionName && sourceCollectionDefinition.collectionName !== collectionName) {
    targetCollectionDefinition.collectionName = collectionName;
    modifications.push({ collectionId, collectionName });
  }
  if (matchUpFormat && sourceCollectionDefinition.matchUpFormat !== matchUpFormat) {
    targetCollectionDefinition.matchUpFormat = matchUpFormat;
    modifications.push({ collectionId, matchUpFormat });
  }
  if (isConvertableInteger(matchUpCount) && sourceCollectionDefinition.matchUpCount !== matchUpCount) {
    targetCollectionDefinition.matchUpCount = matchUpCount;
    modifications.push({ collectionId, matchUpCount });
  }
  if (resetMatchUpTypeChoice) {
    delete targetCollectionDefinition.matchUpType;
    modifications.push({ collectionId, resetMatchUpTypeChoice: true });
  } else if (matchUpType && sourceCollectionDefinition.matchUpType !== matchUpType) {
    targetCollectionDefinition.matchUpType = matchUpType;
    modifications.push({ collectionId, matchUpType });
  }
  if (category && sourceCollectionDefinition.category !== category) {
    targetCollectionDefinition.category = category;
    modifications.push({ collectionId, category });
  }
  const canonicalGender = gender && normalizeGender(gender);
  if (canonicalGender && coercedGender(sourceCollectionDefinition.gender) !== coercedGender(canonicalGender)) {
    targetCollectionDefinition.gender = canonicalGender;
    modifications.push({ collectionId, gender: canonicalGender });
  }

  return undefined;
}

function getAffectedMatchUps({
  matchUp,
  structure,
  drawDefinition,
}: {
  matchUp?: MatchUp;
  structure?: Structure;
  drawDefinition?: DrawDefinition;
}) {
  if (matchUp) return [matchUp];

  if (structure) {
    return (
      getAllStructureMatchUps({
        matchUpFilters: { matchUpTypes: [TEAM] },
        structure,
      })?.matchUps ?? []
    );
  }

  if (drawDefinition) {
    const allMatchUps: MatchUp[] = [];
    for (const struct of drawDefinition.structures ?? []) {
      const structMatchUps =
        getAllStructureMatchUps({
          matchUpFilters: { matchUpTypes: [TEAM] },
          structure: struct,
        })?.matchUps ?? [];
      allMatchUps.push(...structMatchUps);
    }
    return allMatchUps;
  }

  return [];
}

function removeCollectionAssignmentsForCollection(matchUp: MatchUp, collectionId: string) {
  for (const side of matchUp?.sides ?? []) {
    side.lineUp = (side.lineUp ?? []).map((assignment) => ({
      participantId: assignment.participantId,
      collectionAssignments: (assignment?.collectionAssignments ?? []).filter(
        (collectionAssignment) => collectionAssignment.collectionId !== collectionId,
      ),
    }));
  }
}

type CheckedModification =
  | { refusal: ResultType; [key: string]: unknown }
  | {
      refusal?: undefined;
      sourceCollectionDefinition: CollectionDefinition;
      targetCollectionDefinition: CollectionDefinition;
      existingTieFormat?: TieFormat;
      typeChange: ReturnType<typeof planCollectionTypeChange>;
      structure?: Structure;
      tieFormat: TieFormat;
      matchUp?: MatchUp;
    };

/**
 * Every refusal `modifyCollectionDefinition` can make before its write, made without writing. A batch of collection
 * edits (`modifyTieFormat`) asks it of each collection before changing any.
 */
export function modifyCollectionDefinitionRefusal(params: ModifyCollectionDefinitionArgs): ResultType | undefined {
  return checkModification(params).refusal;
}

function checkModification({
  resetMatchUpTypeChoice,
  clearCollectionAssignments,
  tieFormatUuids,
  tournamentRecord,
  collectionOrder,
  collectionName,
  drawDefinition,
  matchUpFormat,
  matchUpCount,
  collectionId,
  matchUpType,
  structureId,
  matchUpId,
  referenceGender,
  enforceGender,
  category,
  eventId,
  gender,
  event,
  collectionValueProfiles,
  collectionValue,
  matchUpValue,
  scoreValue,
  setValue,
}: ModifyCollectionDefinitionArgs): CheckedModification {
  const stack = 'modifyCollectionDefinition';
  const valueAssignments = {
    collectionValueProfiles,
    collectionValue,
    matchUpValue,
    scoreValue,
    setValue,
  };

  const inputValidation = validateModificationInputs({
    resetMatchUpTypeChoice,
    collectionName,
    matchUpFormat,
    matchUpCount,
    matchUpType,
    collectionOrder,
    valueAssignments,
    category,
    gender,
    stack,
  });
  if (inputValidation) return { refusal: inputValidation };

  const result = getTieFormat({
    drawDefinition,
    structureId,
    matchUpId,
    eventId,
    event,
  });
  if (result.error) return { refusal: decorateResult({ result, stack }) };

  const { matchUp, structure, tieFormat: existingTieFormat } = result;
  const tieFormat = copyTieFormat(existingTieFormat)!;

  const sourceCollectionDefinition = existingTieFormat?.collectionDefinitions.find(
    (collectionDefinition) => collectionDefinition.collectionId === collectionId,
  );
  const targetCollectionDefinition = tieFormat?.collectionDefinitions.find(
    (collectionDefinition) => collectionDefinition.collectionId === collectionId,
  ) as CollectionDefinition;

  if (!sourceCollectionDefinition)
    return {
      refusal: decorateResult({
        info: 'source collectionDefinition',
        result: { error: NOT_FOUND },
        context: { collectionId },
        stack,
      }),
    };

  const typeChange = planCollectionTypeChange({
    source: sourceCollectionDefinition,
    valueAssignments,
    resetMatchUpTypeChoice,
    reportedScoreSource: existingTieFormat?.scoreSource === TieScoreSourceEnum.REPORTED,
    matchUpType,
    matchUpCount,
    matchUp,
    drawDefinition,
    event,
    clearCollectionAssignments,
    tieFormatUuids,
  });
  if (typeChange.error) return { refusal: decorateResult({ result: typeChange, stack }) };

  const genderRefusal = changedGenderRefusal({
    source: sourceCollectionDefinition,
    tournamentRecord,
    referenceGender,
    drawDefinition,
    enforceGender,
    matchUpType,
    gender,
    event,
    stack,
  });
  if (genderRefusal) return { refusal: genderRefusal };

  const valueValidation = validateValueAssignment({
    collectionValueProfiles,
    sourceCollectionDefinition,
    collectionValue,
    matchUpValue,
    matchUpCount,
    scoreValue,
    setValue,
    stack,
  });
  if (valueValidation?.error) return { refusal: valueValidation as ResultType };

  return {
    sourceCollectionDefinition,
    targetCollectionDefinition,
    existingTieFormat,
    tieFormat,
    typeChange,
    structure,
    matchUp,
  };
}
