import { unique } from './arrays';

type Absent = undefined | null;
type Keyed = Record<string, unknown>;

/**
 * What a key holds after the merge: the incoming value unless it is absent, when the existing one stays. Two lists
 * are typed as a list of either side's members (the incoming list replaces, or with `arrayMerge` both are kept), and
 * two objects merge key by key.
 */
type MergedMember<E, I> = I extends Absent
  ? E
  : [E] extends [Absent]
    ? I
    : I extends readonly unknown[]
      ? E extends readonly unknown[]
        ? (E[number] | I[number])[]
        : I
      : I extends object
        ? E extends readonly unknown[]
          ? I
          : E extends object
            ? MergedObject<E, I>
            : I
        : I;

type MergedObject<E, I> = {
  [K in keyof E | keyof I]: K extends keyof I
    ? K extends keyof E
      ? MergedMember<E[K], I[K]>
      : I[K]
    : K extends keyof E
      ? E[K]
      : never;
};

/**
 * The result of `deepMerge(existing, incoming)`: `existing` when nothing is incoming, either side when one of them is
 * not an object (which of the two depends on the values), and otherwise every key of both.
 */
type DeepMerged<E, I> = [I] extends [Absent]
  ? E
  : E extends object
    ? I extends object
      ? MergedObject<E, I>
      : E | I
    : E | I;

const isKeyed = (value: unknown): value is Keyed => typeof value === 'object' && value !== null;

// arrayMerge can be boolean or an array of target attributes which are arrays to merge
export function deepMerge<E, I>(existing: E, incoming: I, arrayMerge?: boolean | string[]): DeepMerged<E, I>;
// eslint-disable-next-line no-redeclare -- overload implementation
export function deepMerge(existing: unknown, incoming: unknown, arrayMerge?: boolean | string[]): unknown {
  if (!existing && incoming) return incoming;
  if (existing && !incoming) return existing;
  // two nulls reach here (each is an object to typeof): there is nothing to merge, and nothing to read keys from
  if (!isKeyed(existing) || !isKeyed(incoming)) return existing;

  const keys = unique(Object.keys(existing).concat(Object.keys(incoming)));

  return keys.reduce<Keyed>((merged, key) => {
    const [held, given] = [existing[key], incoming[key]];
    // only an absent (undefined or null) value defers to the other side: an incoming 0, false or '' is a value
    if (given === undefined || given === null) {
      merged[key] = held;
    } else if (held === undefined || held === null) {
      merged[key] = given;
    } else if (typeof held !== typeof given) {
      merged[key] = given;
    } else if (Array.isArray(held) !== Array.isArray(given)) {
      // a list replaced by an object (or the reverse) is a replacement: there is nothing to merge element-wise
      merged[key] = given;
    } else if (Array.isArray(held) && Array.isArray(given)) {
      if (arrayMerge === true || (Array.isArray(arrayMerge) && arrayMerge.includes(key))) {
        const mergedArrays = unique(
          held.map((e: unknown) => JSON.stringify(e)).concat(given.map((i: unknown) => JSON.stringify(i))),
        ).map((u) => JSON.parse(u));
        merged[key] = mergedArrays;
      } else {
        // default is to overwrite existing array with incoming
        merged[key] = given;
      }
    } else if (typeof held === 'object') {
      merged[key] = deepMerge(held, given, arrayMerge);
    } else {
      merged[key] = given;
    }
    return merged;
  }, {});
}
