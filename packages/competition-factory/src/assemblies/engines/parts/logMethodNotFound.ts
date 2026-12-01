import { methodRemoved, REMOVED_METHOD_MIGRATIONS } from '@Global/state/methodRemoved';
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
  if (methodName === 'todsAvailabilityToBlocks' || methodName === 'dateAvailabilityToBlocks') {
    result = { ...availabilityMethodRemoved(methodName), methodName };
  } else if (methodName === 'schemaWriteMode' || methodName === 'getSchemaWriteMode') {
    result = { ...schemaWriteModeRemoved(methodName), methodName };
  } else {
    const migrations: ReadonlyMap<string, string> = REMOVED_METHOD_MIGRATIONS;
    const migration = migrations.get(methodName);
    result = migration
      ? { ...methodRemoved(methodName, undefined, migration), methodName }
      : { error: METHOD_NOT_FOUND, methodName };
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
