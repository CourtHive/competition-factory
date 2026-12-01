import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { isFunction, isObject } from '@Tools/objects';

import type { RegisteredMethod } from '@Tools/ownMethod';
import type { FactoryEngine } from '@Types/factoryTypes';

type GovernorInstaller = (
  engine: FactoryEngine | undefined,
  namespace: Record<symbol, unknown>,
  methods: Record<string, RegisteredMethod>,
) => void;

// Each import visits the same namespaces as the ordinary method walker. Only a selected governor installs stubs.
// A unique enumerable symbol survives object spread and never appears in the public string-keyed method list.
const governorInstallers: GovernorInstaller[] = [];
export function registerGovernorInstaller(install: GovernorInstaller): void {
  governorInstallers.push(install);
}

export function registerStateMethods(
  submittedMethods: unknown,
  traverse: boolean | string[] | undefined,
  maxDepth: number | undefined,
  register: (methods: Record<string, RegisteredMethod>) => unknown,
  engine?: FactoryEngine,
) {
  if (!isObject(submittedMethods)) return { error: INVALID_VALUES };

  const collectionFilter = Array.isArray(traverse) ? traverse : [];
  const methods = {};
  const attrWalker = (obj, depth = 0) => {
    for (const install of governorInstallers) install(engine, obj, methods);
    Object.keys(obj).forEach((key) => {
      if (isFunction(obj[key])) {
        methods[key] = obj[key];
      } else if (
        isObject(obj[key]) &&
        (traverse === true || collectionFilter?.includes(key)) &&
        (maxDepth === undefined || depth < maxDepth)
      ) {
        attrWalker(obj[key], depth + 1);
      }
    });
  };
  attrWalker(submittedMethods);

  register(methods);

  return { methods };
}
