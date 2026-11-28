import { METHOD_REMOVED } from '@Constants/errorConditionConstants';

export function availabilityMethodRemoved() {
  return {
    error: METHOD_REMOVED,
    context: {
      method: 'todsAvailabilityToBlocks',
      replacement: 'dateAvailabilityToBlocks',
      migration:
        'https://courthive.github.io/competition-factory/docs/migration-8.0.0#removed-options-constants-and-fields',
    },
  };
}
