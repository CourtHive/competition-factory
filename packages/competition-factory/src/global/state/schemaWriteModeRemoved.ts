import { METHOD_REMOVED } from '@Constants/errorConditionConstants';

export function schemaWriteModeRemoved(method: 'schemaWriteMode' | 'setSchemaWriteMode' | 'getSchemaWriteMode') {
  return {
    error: METHOD_REMOVED,
    context: {
      method,
      migration: 'https://courthive.github.io/competition-factory/docs/migration-8.0.0#behaviour-changes',
    },
  };
}
