import { ENGINE_ROUTE_REMOVED, methodRemoved } from '@Global/state/methodRemoved';
import { governorScope } from '@Global/state/registerStateMethods';
import { processResult } from './processResult';

import type { retiredAvailabilityMethods } from '@Assemblies/governors/availabilityGovernor/retiredMethods';
import type { FactoryEngine } from '@Types/factoryTypes';
import type { RegisteredMethod } from '@Tools/ownMethod';

type Methods = Record<string, RegisteredMethod>;
type RememberRetirement = (name: string, refuse: RegisteredMethod) => void;
type Install = (engine: FactoryEngine | undefined, methods: Methods, remember: RememberRetirement) => void;
const ownerTag = governorScope.description + '/scope';

function visitGovernor(
  namespace: object,
  engine: FactoryEngine | undefined,
  methods: Methods,
  remember: RememberRetirement,
): void {
  // Each scope survives a spread of several governors, including scopes from different module graphs.
  for (const owner of Object.getOwnPropertySymbols(namespace)) {
    if (owner.description !== ownerTag) continue;
    const scope = Object.getOwnPropertyDescriptor(namespace, owner)?.value;
    if (scope?.marker === governorScope) scope.install(engine, methods, remember);
  }
}

type RetiredGovernorMethod = (typeof retiredAvailabilityMethods)[number];
export function withGovernorRetirements<T extends object>(namespace: T, names: readonly RetiredGovernorMethod[]): T {
  const registrations = names.map((method) => {
    const refuse = () => methodRemoved(method, undefined, ENGINE_ROUTE_REMOVED);
    return [method, refuse] as const;
  });
  const raw = Object.fromEntries(registrations);
  const direct = new WeakMap<FactoryEngine, Methods>();
  const registered = new WeakSet<RememberRetirement>();
  const install: Install = (engine, methods, remember) => {
    if (!registered.has(remember)) {
      for (const [method, refuse] of registrations) remember(method, refuse);
      registered.add(remember);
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
  };
  return markGovernorNamespace(namespace, install);
}

// Rollup's CJS namespace is extensible. A native ESM namespace is sealed, has a null prototype and
// rejects assignments even though its export descriptors report writable. Preserve those contracts.
function markGovernorNamespace<T extends object>(namespace: T, install: Install): T {
  const extensible = Object.isExtensible(namespace);
  const view = extensible
    ? namespace
    : Object.create(Object.getPrototypeOf(namespace), Object.getOwnPropertyDescriptors(namespace));
  Object.defineProperty(view, governorScope, { enumerable: true, writable: true, value: visitGovernor });
  Object.defineProperty(view, Symbol(ownerTag), { enumerable: true, value: { marker: governorScope, install } });
  if (extensible) return view;
  return new Proxy(Object.preventExtensions(view), {
    set: () => false,
    defineProperty: (_target, key, descriptor) => Reflect.defineProperty(namespace, key, descriptor),
  });
}
