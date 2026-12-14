/**
 * A view of a value held in engine state that refuses every write, at any depth.
 *
 * `getTournament({ readOnly: true })` and `getState({ readOnly: true })` hand back the records the engine holds
 * rather than deep copies. A caller that wrote into one would be editing engine state behind the notices, the
 * caches, the save and the server, so with the `readOnlyGuard` dev context on (development and tests) those reads
 * return this view: reads pass through, and a set, a delete, a property definition or a prototype change throws.
 *
 * Nested objects are wrapped when they are read and remembered, so reading the same object twice returns the same
 * view, and reading is a property access, not a copy. The view is of live state: it shows later mutations.
 *
 * Without the guard the records come back as they are, at no cost: the guard is how a consumer's own tests prove
 * that no reader writes.
 */
const views = new WeakMap<object, object>();

function refuse(action: string, key: PropertyKey): never {
  throw new TypeError(`read-only engine state: cannot ${action} '${String(key)}'; copy it first (makeDeepCopy)`);
}

const handler: ProxyHandler<object> = {
  get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver);
    return value && typeof value === 'object' ? readOnlyView(value) : value;
  },
  set: (_target, key) => refuse('set', key),
  deleteProperty: (_target, key) => refuse('delete', key),
  defineProperty: (_target, key) => refuse('define', key),
  setPrototypeOf: () => refuse('change the prototype of', 'object'),
};

export function readOnlyView<T>(value: T): T {
  if (!value || typeof value !== 'object') return value;
  const target = value as unknown as object;
  let view = views.get(target);
  if (!view) {
    view = new Proxy(target, handler);
    views.set(target, view);
  }
  return view as T;
}
