import { governorsProviding } from '@Assemblies/engines/parts/governorMethodLookup';
import { removedMethodResult } from '@Global/state/methodRemoved';
import { engineLogging } from '@Global/state/engineLogging';

// constants and types
import { METHOD_NOT_FOUND, METHOD_NOT_LOADED } from '@Constants/errorConditionConstants';
import { ResultType } from '@Types/factoryTypes';

type LogMethodNotFoundArgs = {
  params?: { [key: string]: any };
  methodName: string;
  start?: number;
};

type MissingMethodResult = ResultType & { methodName: string; governors?: string[]; message?: string };

// A retired name is told so first; then a governor method this engine does not carry names its governors (once any
// governor is registered, see governorMethodLookup); any other name is unknown
function missingMethod(methodName: string): MissingMethodResult {
  const removed = removedMethodResult(methodName);
  if (removed) return { ...removed, methodName };
  const governors = governorsProviding(methodName);
  if (!governors) return { error: METHOD_NOT_FOUND, methodName };
  return {
    error: METHOD_NOT_LOADED,
    message: `${methodName} is not loaded on this engine: import ${governors.join(' or ')} and add it with importMethods`,
    governors,
    methodName,
  };
}

export function logMethodNotFound({ methodName, params, start }: LogMethodNotFoundArgs): MissingMethodResult {
  const result = missingMethod(methodName);
  const elapsed = start ? Date.now() - start : 0;
  engineLogging({
    result,
    methodName,
    elapsed,
    params,
    engineType: 'sync',
  });
  return result;
}
