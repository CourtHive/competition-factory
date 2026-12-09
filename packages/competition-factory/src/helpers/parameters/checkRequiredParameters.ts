import { validateMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { validateTieFormat } from '@Validators/validateTieFormat';
import { isFunction, isObject, isString } from '@Tools/objects';
import { entityIdMismatch } from './entityIdMismatch';
import { intersection } from '@Tools/arrays';

// Constants and types
import { IDENTIFIER, RESOURCE_SUB_TYPE, RESOURCE_TYPE } from '@Constants/resourceConstants';
import type { ErrorType } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { validStages } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';
import {
  EVENT_NOT_FOUND,
  INVALID_EVENT_TYPE,
  INVALID_OBJECT,
  INVALID_TIE_FORMAT,
  INVALID_VALUES,
  MISSING_COURT_ID,
  MISSING_DRAW_DEFINITION,
  MISSING_DRAW_ID,
  MISSING_EVENT,
  MISSING_MATCHUP,
  MISSING_MATCHUPS,
  MISSING_MATCHUP_FORMAT,
  MISSING_MATCHUP_ID,
  MISSING_MATCHUP_IDS,
  MISSING_PARTICIPANT,
  MISSING_PARTICIPANT_ID,
  MISSING_POLICY_DEFINITION,
  MISSING_STRUCTURE,
  MISSING_STRUCTURES,
  MISSING_STRUCTURE_ID,
  MISSING_PENALTY_ID,
  MISSING_PENALTY_TYPE,
  MISSING_STAGE,
  MISSING_TOURNAMENT_ID,
  MISSING_TOURNAMENT_RECORD,
  MISSING_TOURNAMENT_RECORDS,
  MISSING_VALUE,
  MISSING_VENUE_ID,
} from '@Constants/errorConditionConstants';

// constants
import {
  ARRAY,
  COURT_ID,
  COURT_IDS,
  DRAW_DEFINITION,
  DRAW_ID,
  ENTRY_STAGE,
  ERROR,
  EVENT,
  EVENT_ID,
  EVENT_TYPE,
  INVALID,
  MATCHUP,
  MATCHUPS,
  MATCHUP_FORMAT,
  MATCHUP_ID,
  MATCHUP_IDS,
  MESSAGE,
  OBJECT,
  ONE_OF,
  ONLINE_RESOURCE,
  PARTICIPANT,
  PARTICIPANT_ID,
  PENALTY_ID,
  PENALTY_TYPE,
  POLICY_DEFINITIONS,
  SCHEDULE_DATES,
  STAGE,
  STRUCTURE,
  STRUCTURES,
  STRUCTURE_ID,
  TIE_FORMAT,
  TOURNAMENT_ID,
  TOURNAMENT_RECORD,
  TOURNAMENT_RECORDS,
  UUIDS,
  VALIDATE,
  VENUE_ID,
  VENUE_IDS,
} from '@Constants/attributeConstants';

type Params = { [key: string]: any };
type RequiredParams = {
  _anyOf?: { [key: string]: boolean };
  _oneOf?: { [key: string]: boolean };
  [key: string]: any;
  _ofType?: string;
  validate?: any;
  resolve?: any;
}[];

// looked up by any parameter name: a name without a validator reads undefined
const validators: Partial<Record<string, (value: unknown) => boolean>> = {
  // reached only for a present object (the OBJECT type check runs first); an array names none of these keys
  [ONLINE_RESOURCE]: (value: unknown) =>
    isObject(value) && intersection(Object.keys(value), [RESOURCE_SUB_TYPE, RESOURCE_TYPE, IDENTIFIER]).length === 3,
  [UUIDS]: (value: unknown) => !value || (Array.isArray(value) && value.every(isString)),
  [TIE_FORMAT]: (value: unknown) => !validateTieFormat({ tieFormat: value }).error,
  [EVENT_TYPE]: (value: unknown) => ([SINGLES, DOUBLES, TEAM] as readonly unknown[]).includes(value),
  [ENTRY_STAGE]: (value: unknown) => (validStages as readonly unknown[]).includes(value),
};

const errors: Partial<Record<string, ErrorType>> = {
  [TOURNAMENT_RECORDS]: MISSING_TOURNAMENT_RECORDS,
  [TOURNAMENT_RECORD]: MISSING_TOURNAMENT_RECORD,
  [POLICY_DEFINITIONS]: MISSING_POLICY_DEFINITION,
  [DRAW_DEFINITION]: MISSING_DRAW_DEFINITION,
  [PARTICIPANT_ID]: MISSING_PARTICIPANT_ID,
  [MATCHUP_FORMAT]: MISSING_MATCHUP_FORMAT,
  [TOURNAMENT_ID]: MISSING_TOURNAMENT_ID,
  [STRUCTURE_ID]: MISSING_STRUCTURE_ID,
  [MATCHUP_IDS]: MISSING_MATCHUP_IDS,
  [PARTICIPANT]: MISSING_PARTICIPANT,
  [ONLINE_RESOURCE]: INVALID_OBJECT,
  [EVENT_TYPE]: INVALID_EVENT_TYPE,
  [STRUCTURES]: MISSING_STRUCTURES,
  [MATCHUP_ID]: MISSING_MATCHUP_ID,
  [TIE_FORMAT]: INVALID_TIE_FORMAT,
  [STRUCTURE]: MISSING_STRUCTURE,
  [COURT_ID]: MISSING_COURT_ID,
  [MATCHUPS]: MISSING_MATCHUPS,
  [EVENT_ID]: EVENT_NOT_FOUND,
  [MATCHUP]: MISSING_MATCHUP,
  [COURT_IDS]: MISSING_VALUE,
  [VENUE_IDS]: MISSING_VALUE,
  [PENALTY_TYPE]: MISSING_PENALTY_TYPE,
  [PENALTY_ID]: MISSING_PENALTY_ID,
  [VENUE_ID]: MISSING_VENUE_ID,
  [DRAW_ID]: MISSING_DRAW_ID,
  [EVENT]: MISSING_EVENT,
  [STAGE]: MISSING_STAGE,
};

const paramTypes: Partial<Record<string, string>> = {
  [TOURNAMENT_RECORDS]: OBJECT,
  [POLICY_DEFINITIONS]: OBJECT,
  [TOURNAMENT_RECORD]: OBJECT,
  [DRAW_DEFINITION]: OBJECT,
  [ONLINE_RESOURCE]: OBJECT,
  [SCHEDULE_DATES]: ARRAY,
  [PARTICIPANT]: OBJECT,
  [MATCHUP_IDS]: ARRAY,
  [STRUCTURES]: ARRAY,
  [TIE_FORMAT]: OBJECT,
  [STRUCTURE]: OBJECT,
  [COURT_IDS]: ARRAY,
  [VENUE_IDS]: ARRAY,
  [MATCHUPS]: ARRAY,
  [MATCHUP]: OBJECT,
  [EVENT]: OBJECT,
  [UUIDS]: ARRAY,
};

export function checkRequiredParameters(
  params?: Params,
  requiredParams?: RequiredParams,
  stack?: string,
): ResultType & {
  valid?: boolean;
} {
  if (!params && !isObject(params)) return { error: INVALID_VALUES };
  // an entity given both as an object and by id must be one entity, whatever else is required
  const mismatch = entityIdMismatch(params);
  if (mismatch) return mismatch;
  if (!requiredParams?.length || params?._bypassParamCheck) return { valid: true };

  if (!Array.isArray(requiredParams)) return { error: INVALID_VALUES };

  const { paramError, errorParam } = findParamError(params!, requiredParams);
  if (!paramError) return { valid: true };

  const error =
    (paramError[VALIDATE] && (paramError[ERROR] || paramError[INVALID])) ||
    (params?.[errorParam] == null &&
      (paramError[ERROR] || paramError[INVALID] || errors[errorParam] || INVALID_VALUES)) ||
    INVALID_VALUES;

  const param = errorParam ?? (paramError[ONE_OF] && Object.keys(paramError[ONE_OF]).join(', '));
  const formatExplanation =
    errorParam === MATCHUP_FORMAT ? validateMatchUpFormat({ matchUpFormat: params?.[MATCHUP_FORMAT] }).info : undefined;

  return decorateResult({
    info: { param, message: paramError[MESSAGE] ?? formatExplanation },
    result: { error },
    stack,
  });
}

function getIntersection(params: object, constraint: object) {
  const paramKeys = Object.keys(params);
  const constraintKeys = Object.keys(constraint);
  return intersection(paramKeys, constraintKeys);
}

function getOneOf(params: object, _oneOf?: Record<string, boolean>) {
  if (!_oneOf) return;
  const overlap = getIntersection(params, _oneOf);
  if (overlap.length !== 1) return { error: INVALID_VALUES };
  return overlap.reduce<Partial<Record<string, true>>>((attr, param) => ({ ...attr, [param]: true }), {});
}

function getAnyOf(params: Record<string, unknown>, _anyOf?: Record<string, boolean>) {
  if (!_anyOf) return;
  const overlap = getIntersection(params, _anyOf).filter((param) => params[param]);
  if (overlap.length < 1) return { error: INVALID_VALUES };
  return overlap.reduce<Partial<Record<string, true>>>((attr, param) => ({ ...attr, [param]: true }), {});
}

function findParamError(params: Record<string, unknown>, requiredParams: RequiredParams) {
  let errorParam, paramInfo;
  const paramError = requiredParams.find(({ _ofType, _oneOf, _anyOf, _validate, _info, ...attrs }) => {
    const oneOf = _oneOf && getOneOf(params, _oneOf);
    if (oneOf?.error) return oneOf.error;
    oneOf && Object.assign(attrs, oneOf);

    const anyOf = _anyOf && getAnyOf(params, _anyOf);
    if (anyOf?.error) return anyOf.error;
    anyOf && Object.assign(attrs, anyOf);

    const booleanParams = Object.keys(attrs).filter((key) => typeof attrs[key] === 'boolean');

    const invalidParam = booleanParams.find((param) => {
      const invalidValidationFunction = _validate && !isFunction(_validate); // validate is specified but not a function
      const faliedTypeCheck = params[param] !== undefined && !_validate && invalidType(params, param, _ofType); // param is present, no validation function provided, and invalid type
      const paramNotPresent = attrs[param] && params[param] == null; // attrs[param] boolean value is true and param is not present
      const invalid = invalidValidationFunction || faliedTypeCheck || paramNotPresent;

      const hasError =
        invalid ||
        (_validate && params[param] !== undefined && !checkValidation(params[param], _validate)) ||
        (validators[param] && !validators[param](params[param]));
      if (hasError) {
        errorParam = param;
        paramInfo = _info;
      }

      return hasError;
    });

    return !booleanParams.length || invalidParam;
  });
  return { paramError, errorParam, paramInfo };
}

function invalidType(params: Record<string, unknown>, param: string, _ofType?: string) {
  _ofType = _ofType || paramTypes[param] || 'string';
  if (_ofType === 'array') {
    return !Array.isArray(params[param]);
  }
  return typeof params[param] !== _ofType;
}

function checkValidation(value: unknown, validate: unknown) {
  if (isFunction(validate)) return (validate as (input: unknown) => unknown)(value);
  return true;
}
