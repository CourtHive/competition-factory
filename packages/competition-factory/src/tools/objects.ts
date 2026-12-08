export function isFunction(obj: unknown) {
  return typeof obj === 'function';
}

export function isString(obj: unknown): obj is string {
  return typeof obj === 'string';
}

export function isObject<T>(obj: T): obj is T & Record<string, unknown> {
  return obj !== null && typeof obj === 'object' && !Array.isArray(obj);
}

export function objShallowEqual(o1: unknown, o2: unknown) {
  if (!isObject(o1) || !isObject(o2)) return false;
  const keys1 = Object.keys(o1);
  const keys2 = Object.keys(o2);

  if (keys1.length !== keys2.length) {
    return false;
  }

  for (const key of keys1) {
    if (o1[key] !== o2[key]) {
      return false;
    }
  }

  return true;
}

export function createMap<A extends readonly unknown[]>(
  objectArray: A | null | undefined,
  attribute: string,
): { [key: string]: A[number] };
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function createMap(objectArray: unknown, attribute: string): { [key: string]: unknown };
// eslint-disable-next-line no-redeclare -- overload implementation
export function createMap(objectArray: unknown, attribute: string) {
  if (!Array.isArray(objectArray)) return {};

  return Object.assign(
    {},
    ...(objectArray ?? [])
      .filter(isObject)
      .map((obj) => {
        return (
          obj[attribute] && {
            [obj[attribute]]: obj,
          }
        );
      })
      .filter(Boolean),
  );
}

// e.g. result.find(hav({ attr: value })) -or- result.filter(hav({ attr: value }))
type Obj = { [key: string]: unknown };
export const hasAttributeValues = (a: Obj) => (o: unknown) => Object.keys(a).every((key) => (o as Obj)[key] === a[key]);
export const hav = hasAttributeValues;

// useful in notifications where back end does not recognize undefined for updates
/** isObject as a type guard, for callers that accept any input. */
const isRecord = (value: unknown): value is { [key: string]: unknown } => isObject(value);

/** `T` with each `undefined` value read as `null`, through objects and (unless shallow) arrays. */
export type UndefinedToNull<T> = T extends undefined
  ? null
  : T extends (infer E)[]
    ? UndefinedToNull<E>[]
    : T extends object
      ? { [K in keyof T]: UndefinedToNull<T[K]> }
      : T;

/** Any input is accepted: undefined becomes null, and a non-object is returned as it is. */
export function undefinedToNull<T>(obj: T, shallow?: boolean): UndefinedToNull<T>;
// eslint-disable-next-line no-redeclare -- overload implementation
export function undefinedToNull(obj: unknown, shallow?: boolean) {
  if (obj === undefined) return null;
  if (!isRecord(obj)) return obj;

  const definedKeys = Object.keys(obj);
  const notNull = (value: unknown) => (value === undefined ? null : value);

  return Object.assign(
    {},
    ...definedKeys.map((key) => {
      return Array.isArray(obj[key])
        ? {
            [key]: shallow ? obj[key] : obj[key].map((m) => undefinedToNull(m)),
          }
        : { [key]: shallow ? notNull(obj[key]) : undefinedToNull(obj[key]) };
    }),
  );
}

function countKeys(o: unknown): number {
  if (Array.isArray(o)) {
    return o.length + o.map(countKeys).reduce((a, b) => a + b, 0);
  } else if (isObject(o) && o !== null) {
    return (
      Object.keys(o).length +
      Object.keys(o)
        .map((k) => countKeys(o[k]))
        .reduce((a, b) => a + b, 0)
    );
  }
  return 0;
}

export function generateHashCode(o: unknown): string | undefined {
  if (o === null || typeof o !== 'object') return undefined;
  const str = JSON.stringify(o);
  const keyCount = countKeys(o);
  const charSum = str.split('').reduce((a, b) => a + b.charCodeAt(0), 0);
  return [str.length, keyCount, charSum].map((e) => e.toString(36)).join('');
}
