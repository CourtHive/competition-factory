import { schemaWriteModeRemoved } from '@Global/state/schemaWriteModeRemoved';
import { availabilityMethodRemoved } from '@Global/state/availabilityMethodRemoved';
import { engineLogging } from '@Global/state/engineLogging';

// constants and types
import { METHOD_NOT_FOUND } from '@Constants/errorConditionConstants';
import { ResultType } from '@Types/factoryTypes';

type LogMethodNotFoundArgs = {
  params?: { [key: string]: any };
  methodName: string;
  start?: number;
};

export function logMethodNotFound({ methodName, params, start }: LogMethodNotFoundArgs): ResultType {
  let result: ResultType & { methodName: string };
  switch (methodName) {
    case 'todsAvailabilityToBlocks':
    case 'dateAvailabilityToBlocks':
      result = { ...availabilityMethodRemoved(methodName), methodName };
      break;
    case 'schemaWriteMode':
    case 'getSchemaWriteMode':
      result = { ...schemaWriteModeRemoved(methodName), methodName };
      break;
    default:
      result = { error: METHOD_NOT_FOUND, methodName };
  }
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
