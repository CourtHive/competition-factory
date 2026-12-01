import { ENGINE_ROUTE_REMOVED, methodRemoved, REMOVED_METHOD_MIGRATIONS } from '@Global/state/methodRemoved';
import { registerGovernorInstaller } from '@Global/state/registerStateMethods';
import { registerRemovedMethod } from '@Tools/ownMethod';
import { processResult } from './processResult';

import type { retiredAvailabilityMethods } from '@Assemblies/governors/availabilityGovernor/retiredMethods';
import type { FactoryEngine } from '@Types/factoryTypes';
import type { RegisteredMethod } from '@Tools/ownMethod';

type Methods = Record<string, RegisteredMethod>;
const hasRetirements = Symbol();
const installers = new Map<symbol, (engine: FactoryEngine | undefined, methods: Methods) => void>();
function visitGovernor(engine: FactoryEngine | undefined, namespace: object, methods: Methods) {
  // An unrelated import is walked once, including a caller-provided Proxy with an ownKeys trap.
  if (!Object.hasOwn(namespace, hasRetirements)) return;
  for (const owner of Object.getOwnPropertySymbols(namespace)) installers.get(owner)?.(engine, methods);
}

type RetiredGovernorMethod = (typeof retiredAvailabilityMethods)[number];
export function withGovernorRetirements<T extends object>(namespace: T, names: readonly RetiredGovernorMethod[]): T {
  const owner = Symbol();
  const registrations = names.map((method) => {
    const refuse = registerRemovedMethod(() => methodRemoved(method, undefined, ENGINE_ROUTE_REMOVED));
    return [method, refuse] as const;
  });
  const raw = Object.fromEntries(registrations);
  const direct = new WeakMap<FactoryEngine, Methods>();
  let migrationsRegistered = false;
  registerGovernorInstaller(visitGovernor);
  installers.set(owner, (engine, methods) => {
    if (!migrationsRegistered) {
      for (const method of names) REMOVED_METHOD_MIGRATIONS.set(method, ENGINE_ROUTE_REMOVED);
      migrationsRegistered = true;
    }
    Object.assign(methods, raw);
    if (!engine) return;
    const installed = direct.get(engine);
    if (installed) {
      Object.assign(engine, installed);
      return;
    }
    const stubs: Methods = {};
    for (const [method, refuse] of registrations) {
      const mounted = () => {
        const result = refuse();
        processResult(engine, result);
        return result;
      };
      engine[method] = mounted;
      stubs[method] = mounted;
    }
    direct.set(engine, stubs);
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
  Object.defineProperty(view, hasRetirements, { enumerable: true, writable: true, value: true });
  Object.defineProperty(view, owner, { enumerable: true, value: true });
  if (extensible) return view;
  return new Proxy(Object.preventExtensions(view), {
    set: () => false,
    defineProperty: (_target, key, descriptor) => Reflect.defineProperty(namespace, key, descriptor),
  });
}
