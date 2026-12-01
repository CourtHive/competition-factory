import { ENGINE_ROUTE_REMOVED, methodRemoved, REMOVED_METHOD_MIGRATIONS } from '@Global/state/methodRemoved';
import { registerGovernorInstaller } from '@Global/state/registerStateMethods';
import { registerRemovedMethod } from '@Tools/ownMethod';
import { processResult } from './processResult';

import type { retiredAvailabilityMethods } from '@Assemblies/governors/availabilityGovernor/retiredMethods';

type RetiredGovernorMethod = (typeof retiredAvailabilityMethods)[number];
export function withGovernorRetirements<T extends object>(namespace: T, names: readonly RetiredGovernorMethod[]): T {
  const owner = Symbol();
  const registrations = names.map((method) => {
    const refuse = registerRemovedMethod(() => methodRemoved(method, undefined, ENGINE_ROUTE_REMOVED));
    return [method, refuse] as const;
  });
  registerGovernorInstaller((engine, namespace, methods) => {
    if (!Object.hasOwn(namespace, owner)) return;
    for (const [method, refuse] of registrations) {
      REMOVED_METHOD_MIGRATIONS.set(method, ENGINE_ROUTE_REMOVED);
      methods[method] = refuse;
      if (!engine) continue;
      engine[method] = () => {
        const result = refuse();
        processResult(engine, result);
        return result;
      };
    }
  });
  return markGovernorNamespace(namespace, owner);
}

// Rollup's CJS namespace is extensible. A native ESM namespace is sealed, has a null prototype and
// rejects assignments even though its export descriptors report writable. Preserve those contracts.
function markGovernorNamespace<T extends object>(namespace: T, owner: symbol): T {
  const extensible = Object.isExtensible(namespace);
  const view = extensible
    ? namespace
    : Object.create(Object.getPrototypeOf(namespace), Object.getOwnPropertyDescriptors(namespace));
  Object.defineProperty(view, owner, { enumerable: true, value: true });
  if (extensible) return view;
  return new Proxy(Object.preventExtensions(view), {
    set: () => false,
    defineProperty: (_target, key, descriptor) => Reflect.defineProperty(namespace, key, descriptor),
  });
}
