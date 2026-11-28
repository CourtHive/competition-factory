import { METHOD_REMOVED } from '@Constants/errorConditionConstants';

export function availabilityMethodRemoved() {
  return {
    error: {
      code: METHOD_REMOVED.code,
      message:
        'todsAvailabilityToBlocks was renamed to dateAvailabilityToBlocks. The availability governor provides the replacement.',
    },
    context: {
      method: 'todsAvailabilityToBlocks',
      replacement: 'dateAvailabilityToBlocks',
      migration:
        'https://courthive.github.io/competition-factory/docs/migration-8.0.0#removed-options-constants-and-fields',
    },
  };
}
