import { isObject, isString } from '@Tools/objects';
import { findMatchUp } from '@Acquire/findMatchUp';

// constants
import { ErrorType, INVALID_VALUES, NOT_FOUND, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { MATCHUP, STRUCTURE } from '@Constants/attributeConstants';
import type { Structure } from '@Types/tournamentTypes';

type Params = { [key: string]: any };
type ParamsToResolve = {
  attr?: { [key: string]: any }; // passed into resolution function
  error?: ErrorType;
  validate?: any;
  param: string;
  type?: string;
}[];

export function resolveFromParameters(params: Params, paramsToResolve: ParamsToResolve) {
  if (!isObject(params)) return { error: INVALID_VALUES };
  if (!Array.isArray(paramsToResolve)) return { error: INVALID_VALUES };

  const resolutions: any = {};
  for (const { param, error, attr } of paramsToResolve) {
    const resolution = findResolution({ params, param, attr, error });
    if (resolution?.error) return resolution;
    resolutions[param] = resolution;
  }

  return resolutions;
}

function findResolution({ params, param, attr, error }) {
  if (param === STRUCTURE && isObject(params.drawDefinition) && isString(params.structureId)) {
    const result = (params.drawDefinition.structures ?? []).find(
      ({ structureId }: Pick<Structure, 'structureId'>) => structureId === params.structureId,
    );
    // the structure when the draw holds it; otherwise the caller's error, or STRUCTURE_NOT_FOUND when none is supplied
    return result ? { structure: result } : { error: error ?? STRUCTURE_NOT_FOUND };
  }

  if (param === MATCHUP) {
    const result = findMatchUp({
      ...params,
      ...attr,
    });
    return result.error && error ? { ...result, error } : result;
  }

  return { error: NOT_FOUND, info: { param } };
}
