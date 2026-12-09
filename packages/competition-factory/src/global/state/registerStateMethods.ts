import { removedGovernorMethods } from './methodRemoved';
import { registerRemovedMethod } from '@Tools/ownMethod';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { isFunction, isObject } from '@Tools/objects';

import type { RegisteredMethod } from '@Tools/ownMethod';
import type { FactoryEngine } from '@Types/factoryTypes';

// The public CJS and ESM entry points use separate module graphs. Keep each importing graph's
// registry private, but let it recognize a governor supplied by either format or a separate bundle.
export const governorScope = Symbol.for('tods/g1');

function rememberRetirement(name: string, refuse: RegisteredMethod): void {
  removedGovernorMethods.add(name);
  registerRemovedMethod(refuse);
}

export function registerStateMethods(
  submittedMethods: unknown,
  traverse: boolean | string[] | undefined,
  maxDepth: number | undefined,
  register: (methods: Record<string, RegisteredMethod>) => unknown,
  engine?: FactoryEngine,
) {
  if (!isObject(submittedMethods)) return { error: INVALID_VALUES };

  const methods: Record<string, RegisteredMethod> = {};
  const attrWalker = (obj: Record<string, unknown>, depth = 0) => {
    const visit = Object.getOwnPropertyDescriptor(obj, governorScope)?.value;
    if (isFunction(visit)) visit(obj, engine, methods, rememberRetirement);
    for (const key of Object.keys(obj)) {
      if (isFunction(obj[key])) {
        // isFunction is not a type guard: the value was just checked to be a function
        methods[key] = obj[key] as RegisteredMethod;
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
