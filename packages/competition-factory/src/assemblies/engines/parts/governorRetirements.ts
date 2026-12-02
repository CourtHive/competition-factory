import { ENGINE_ROUTE_REMOVED, methodRemoved } from '@Global/state/methodRemoved';
import { governorScope } from '@Global/state/registerStateMethods';
import { processResult } from './processResult';

import type { RetiredAdministrationMethod } from '@Assemblies/governors/retiredAdministrationRoutes';
import type { RetiredSpecialistMethod } from '@Assemblies/governors/retiredSpecialistRoutes';
import type { retiredAvailabilityMethods } from '@Assemblies/governors/availabilityGovernor/retiredMethods';
import type { retiredEntryQueries } from '@Assemblies/governors/entriesGovernor/retiredMethods';
import type { retiredEventMutations, retiredEventQueries } from '@Assemblies/governors/eventGovernor/retiredMethods';
import type { retiredMatchUpQueries } from '@Assemblies/governors/matchUpGovernor/retiredMethods';
import type { retiredParticipantQueries } from '@Assemblies/governors/participantGovernor/retiredMethods';
import type { retiredScorePositionalMethods } from '@Assemblies/governors/scoreGovernor/retiredMethods';
import type { retiredPublishingQueries } from '@Assemblies/governors/publishingGovernor/retiredMethods';
import type { retiredDrawTypePredicates } from '@Assemblies/governors/drawsGovernor/retiredMethods';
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

type RetiredGovernorMethod =
  | RetiredAdministrationMethod
  | RetiredSpecialistMethod
  | (typeof retiredAvailabilityMethods)[number]
  | (typeof retiredEntryQueries)[number]
  | (typeof retiredEventQueries)[number]
  | (typeof retiredEventMutations)[number]
  | (typeof retiredMatchUpQueries)[number]
  | (typeof retiredParticipantQueries)[number]
  | (typeof retiredScorePositionalMethods)[number]
  | (typeof retiredPublishingQueries)[number]
  | (typeof retiredDrawTypePredicates)[number];
type RetiredMethods = readonly RetiredGovernorMethod[];
type RetiredSections = {
  methods: RetiredMethods;
  query?: RetiredMethods;
  mutate?: RetiredMethods;
  helpers?: RetiredMethods;
};

export function withGovernorRetirements<T extends object>(namespace: T, retired: RetiredMethods | RetiredSections): T {
  if (!('methods' in retired)) return registerRetirements(namespace, retired);
  const sections: Record<string, object> = {};
  for (const section of ['query', 'mutate', 'helpers'] as const) {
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
  return markGovernorNamespace(namespace, install, sections);
}

// Rollup's CJS namespace is extensible. A native ESM namespace is sealed, has a null prototype and
// rejects assignments even though its export descriptors report writable. Preserve those contracts.
function markGovernorNamespace<T extends object>(namespace: T, install: Install, sections?: Record<string, object>): T {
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
  Object.defineProperty(view, governorScope, { enumerable: true, writable: true, value: visitGovernor });
  Object.defineProperty(view, Symbol(ownerTag), { enumerable: true, value: { marker: governorScope, install } });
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
