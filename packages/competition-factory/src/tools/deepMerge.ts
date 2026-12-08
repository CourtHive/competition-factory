import { unique } from './arrays';

// arrayMerge can be boolean or an array of target attributes which are arrays to merge
export function deepMerge(existing, incoming, arrayMerge?: boolean | string[]) {
  if (!existing && incoming) return incoming;
  if (existing && !incoming) return existing;
  // two nulls reach here (each is an object to typeof): there is nothing to merge, and nothing to read keys from
  if (typeof existing !== 'object' || typeof incoming !== 'object' || existing === null) return existing;

  const keys = unique(Object.keys(existing).concat(Object.keys(incoming)));

  return keys.reduce<Record<string, unknown>>((merged, key) => {
    // only an absent (undefined or null) value defers to the other side: an incoming 0, false or '' is a value
    if (incoming[key] === undefined || incoming[key] === null) {
      merged[key] = existing[key];
    } else if (existing[key] === undefined || existing[key] === null) {
      merged[key] = incoming[key];
    } else if (typeof existing[key] !== typeof incoming[key]) {
      merged[key] = incoming[key];
    } else if (Array.isArray(existing[key]) !== Array.isArray(incoming[key])) {
      // a list replaced by an object (or the reverse) is a replacement: there is nothing to merge element-wise
      merged[key] = incoming[key];
    } else if (Array.isArray(existing[key])) {
      if (arrayMerge === true || (Array.isArray(arrayMerge) && arrayMerge.includes(key))) {
        const mergedArrays = unique(
          existing[key].map((e) => JSON.stringify(e)).concat(incoming[key].map((i: unknown) => JSON.stringify(i))),
        ).map((u) => JSON.parse(u));
        merged[key] = mergedArrays;
      } else {
        // default is to overwrite existing array with incoming
        merged[key] = incoming[key];
      }
    } else if (typeof existing[key] === 'object') {
      merged[key] = deepMerge(existing[key], incoming[key], arrayMerge);
    } else {
      merged[key] = incoming[key];
    }
    return merged;
  }, {});
}
