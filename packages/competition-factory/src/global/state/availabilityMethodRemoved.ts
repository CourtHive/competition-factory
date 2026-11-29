import { METHOD_REMOVED } from '@Constants/errorConditionConstants';

export function availabilityMethodRemoved(method: string) {
  return {
    error: {
      code: METHOD_REMOVED.code,
      message: 'todsAvailabilityToBlocks and dateAvailabilityToBlocks were removed in 8.0.0. There is no replacement.',
    },
    context: {
      method,
      replacement: null,
      migration:
        'https://courthive.github.io/competition-factory/docs/migration-8.0.0#removed-options-constants-and-fields',
    },
  };
}
