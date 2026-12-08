/**
 * The value a level-keyed element holds for `target`: by index (`target - 1`) for an array, by key for an object.
 * An explicit 0 is a value ("no points") and is returned as it stands; only a level the element does not name is absent.
 */
export function getTargetElement<T>(
  target: number | undefined,
  element: Record<number, T> | T[] | undefined,
): T | undefined;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getTargetElement(target: number | undefined, element: unknown): unknown;
// eslint-disable-next-line no-redeclare -- overload implementation
export function getTargetElement(target: number | undefined, element: unknown): unknown {
  if (!element || typeof element !== 'object') return undefined;
  if (Array.isArray(element)) return target ? element[target - 1] : undefined;
  // a non-array object is keyed by level; without a target it is read at the key "undefined", as it always was
  return (element as Record<string, unknown>)[String(target)];
}
