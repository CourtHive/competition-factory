import { callRuntime, copySnapshot, type DeepCopySnapshot } from './runtime';
import { isDateObject } from './dateTime';
import { isFunction } from './objects';

export function makeDeepCopy<T>(
  // arbitrary JSON-like value. Functions are returned unchanged (not stripped); null attribute values become
  // undefined; Date objects become ISO strings; beyond `threshold` depth the original (aliased) references are returned.
  sourceObject: T,
  convertExtensions?: boolean, // optional - all extension objects converted to attributes ._key
  internalUse?: boolean, // disregard deepCopy being disabled within the engine - necessary for query results
  removeExtensions?: boolean, // optional - strip all extension attributes
  iteration = 0, // escape hatch - check against iteration threshold
): T {
  if (callRuntime.makeDeepCopy)
    return callRuntime.makeDeepCopy(sourceObject, convertExtensions, internalUse, removeExtensions) as T;

  if (!copySnapshot.enabled && !internalUse) return sourceObject;

  // the settings are read once per copy, not once per copied value: a large record has tens of thousands of values
  return copyValue(
    sourceObject,
    iteration,
    getCopySettings(copySnapshot, convertExtensions, internalUse, removeExtensions),
  ) as T;
}

type CopySettings = {
  keepKey: (key: string) => boolean;
  modulate?: (value: unknown) => unknown;
  convertExtensions?: boolean;
  removeExtensions?: boolean;
  stringify?: string[];
  threshold?: number;
  toJSON?: string[];
};

function getCopySettings(
  deepCopy: DeepCopySnapshot,
  convertExtensions?: boolean,
  internalUse?: boolean,
  removeExtensions?: boolean,
): CopySettings {
  const { stringify, toJSON, ignore, modulate, threshold } = deepCopy ?? {};

  let keepKey: CopySettings['keepKey'] = () => true;
  if (internalUse && ignore) {
    if (Array.isArray(ignore)) keepKey = (key) => !ignore.includes(key);
    else if (typeof ignore === 'function') keepKey = (key) => !ignore(key);
    else keepKey = () => false;
  }

  return {
    stringify: Array.isArray(stringify) ? stringify : undefined,
    toJSON: Array.isArray(toJSON) ? toJSON : undefined,
    threshold: typeof threshold === 'number' ? threshold : undefined,
    modulate: isFunction(modulate) ? modulate : undefined,
    convertExtensions,
    removeExtensions,
    keepKey,
  };
}

function copyValue(sourceObject: unknown, iteration: number, settings: CopySettings): unknown {
  if (
    typeof sourceObject !== 'object' ||
    isFunction(sourceObject) ||
    sourceObject === null ||
    (settings.threshold !== undefined && iteration >= settings.threshold)
  ) {
    return sourceObject;
  }

  // a Date passed at the root becomes an ISO string, as a nested Date does
  if (iteration === 0 && isDateObject(sourceObject)) return new Date(sourceObject as Date).toISOString();

  const { convertExtensions, removeExtensions, stringify, toJSON, modulate, keepKey } = settings;
  const targetObject = (Array.isArray(sourceObject) ? [] : {}) as Record<string, unknown>;

  for (const key of Object.keys(sourceObject)) {
    if (!keepKey(key)) continue;
    const value = (sourceObject as Record<string, unknown>)[key];
    const modulated = modulate ? modulate(value) : undefined;
    if (modulated !== undefined) {
      targetObject[key] = modulated;
    } else if (convertExtensions && key === 'extensions' && Array.isArray(value)) {
      const extensionConversions = extensionsToAttributes(value);
      Object.assign(targetObject, ...extensionConversions);
    } else if (removeExtensions && key === 'extensions') {
      targetObject[key] = [];
    } else if (stringify?.includes(key)) {
      targetObject[key] = isFunction(value?.toString)
        ? (value as { toString(): string }).toString()
        : JSON.stringify(value);
    } else if (toJSON?.includes(key) && isFunction((value as { toJSON?: unknown } | null)?.toJSON)) {
      targetObject[key] = (value as { toJSON(): unknown }).toJSON();
    } else if (value === null) {
      targetObject[key] = undefined;
    } else if (isDateObject(value)) {
      targetObject[key] = new Date(value as Date).toISOString();
    } else {
      targetObject[key] = copyValue(value, iteration + 1, settings);
    }
  }

  return targetObject;
}

type NamedValue = { name: string; value: unknown };

export function extensionsToAttributes(extensions: NamedValue[]): Record<string, unknown>[];
// eslint-disable-next-line no-redeclare -- overload
export function extensionsToAttributes(extensions?: NamedValue[] | null): Record<string, unknown>[] | undefined;
// eslint-disable-next-line no-redeclare -- overload implementation
export function extensionsToAttributes(extensions?: NamedValue[] | null): Record<string, unknown>[] | undefined {
  // only an absent (undefined or null) value is skipped: false, 0 and '' are extension values
  return extensions?.flatMap((extension) => {
    const { name, value } = extension;
    return name && value !== undefined && value !== null ? [{ [`_${name}`]: value }] : [];
  });
}
