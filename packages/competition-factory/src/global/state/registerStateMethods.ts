import { removedGovernorMethods } from './methodRemoved';
import { removedMethodRegistrations } from '@Tools/ownMethod';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { isFunction, isObject } from '@Tools/objects';

import type { RegisteredMethod } from '@Tools/ownMethod';
import type { FactoryEngine } from '@Types/factoryTypes';

// The public CJS and ESM entry points use separate module graphs. Keep each importing graph's
// registry private, but let it recognize a governor supplied by either format or a separate bundle.
export const governorScope = Symbol.for('tods/g1');

function rememberRetirement(name: string, refuse: RegisteredMethod): void {
  removedGovernorMethods.add(name);
  removedMethodRegistrations.add(refuse);
}

export function registerStateMethods(
  submittedMethods: unknown,
  traverse: boolean | string[] | undefined,
  maxDepth: number | undefined,
  register: (methods: Record<string, RegisteredMethod>) => unknown,
  engine?: FactoryEngine,
) {
  if (!isObject(submittedMethods)) return { error: INVALID_VALUES };

  const methods = {};
  const attrWalker = (obj, depth = 0) => {
    const visit = Object.getOwnPropertyDescriptor(obj, governorScope)?.value;
    if (isFunction(visit)) visit(obj, engine, methods, rememberRetirement);
    for (const key of Object.keys(obj)) {
      if (isFunction(obj[key])) {
        methods[key] = obj[key];
      } else if (
        isObject(obj[key]) &&
        (traverse === true || (Array.isArray(traverse) && traverse.includes(key))) &&
        (maxDepth === undefined || depth < maxDepth)
      ) {
        attrWalker(obj[key], depth + 1);
      }
    }
  };
  attrWalker(submittedMethods);

  register(methods);

  return { methods };
}
