import { ENGINE_ROUTE_REMOVED, methodRemoved, REMOVED_METHOD_MIGRATIONS } from '@Global/state/methodRemoved';
import { registerGovernorInstaller } from '@Global/state/registerStateMethods';
import { registerRemovedMethod } from '@Tools/ownMethod';
import { processResult } from './processResult';

import type { RetiredAdministrationMethod } from '@Assemblies/governors/retiredAdministrationRoutes';
import type { RetiredSpecialistMethod } from '@Assemblies/governors/retiredSpecialistRoutes';
import type { retiredAvailabilityMethods } from '@Assemblies/governors/availabilityGovernor/retiredMethods';
import type { retiredEntryQueries } from '@Assemblies/governors/entriesGovernor/retiredMethods';
import type { retiredEventMutations, retiredEventQueries } from '@Assemblies/governors/eventGovernor/retiredMethods';
import type { retiredMatchUpQueries } from '@Assemblies/governors/matchUpGovernor/retiredMethods';
import type { retiredParticipantQueries } from '@Assemblies/governors/participantGovernor/retiredMethods';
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

type RetiredGovernorMethod =
  | RetiredAdministrationMethod
  | RetiredSpecialistMethod
  | (typeof retiredAvailabilityMethods)[number]
  | (typeof retiredEntryQueries)[number]
  | (typeof retiredEventQueries)[number]
  | (typeof retiredEventMutations)[number]
  | (typeof retiredMatchUpQueries)[number]
  | (typeof retiredParticipantQueries)[number];
type RetiredMethods = readonly RetiredGovernorMethod[];
type RetiredSections = { methods: RetiredMethods; query?: RetiredMethods; mutate?: RetiredMethods };

export function withGovernorRetirements<T extends object>(namespace: T, retired: RetiredMethods | RetiredSections): T {
  if (!('methods' in retired)) return registerRetirements(namespace, retired);
  const sections: Record<string, object> = {};
  for (const section of ['query', 'mutate'] as const) {
    const names = retired[section];
    if (!names) continue;
    const nested: unknown = Reflect.get(namespace, section);
    if (!nested || typeof nested !== 'object') throw new TypeError(`Missing governor section: ${section}`);
    sections[section] = registerRetirements(nested, names);
  }
  return registerRetirements(namespace, retired.methods, sections);
}

function registerRetirements<T extends object>(
  namespace: T,
  names: RetiredMethods,
  sections?: Record<string, object>,
): T {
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
  return markGovernorNamespace(namespace, owner, sections);
}

// Rollup's CJS namespace is extensible. A native ESM namespace is sealed, has a null prototype and
// rejects assignments even though its export descriptors report writable. Preserve those contracts.
function markGovernorNamespace<T extends object>(namespace: T, owner: symbol, sections?: Record<string, object>): T {
  const extensible = Object.isExtensible(namespace);
  const replacements = Object.entries(sections ?? {}).filter(([key, value]) => Reflect.get(namespace, key) !== value);
  let view = namespace;
  if (!extensible || replacements.length) {
    const descriptors: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(namespace);
    for (const [key, value] of replacements) {
      const original = descriptors[key];
      descriptors[key] = 'value' in original ? { ...original, value } : { ...original, get: () => value };
    }
    view = Object.create(Object.getPrototypeOf(namespace), descriptors);
  }
  Object.defineProperty(view, hasRetirements, { enumerable: true, writable: true, value: true });
  Object.defineProperty(view, owner, { enumerable: true, value: true });
  if (extensible) return view;
  return new Proxy(Object.preventExtensions(view), {
    set: () => false,
    defineProperty: (_target, key, descriptor) => {
      if (typeof key === 'string' && sections && Object.hasOwn(sections, key) && 'value' in descriptor) {
        if (descriptor.value !== sections[key]) return false;
        return Reflect.defineProperty(namespace, key, { ...descriptor, value: Reflect.get(namespace, key) });
      }
      return Reflect.defineProperty(namespace, key, descriptor);
    },
  });
}
