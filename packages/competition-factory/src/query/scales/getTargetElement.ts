/**
 * The value a level-keyed element holds for `target`: by index (`target - 1`) for an array, by key for an object.
 * An explicit 0 is a value ("no points") and is returned as it stands; only a level the element does not name is absent.
 */
export function getTargetElement(target, element) {
  if (!element || typeof element !== 'object') return undefined;
  if (Array.isArray(element)) return target ? element[target - 1] : undefined;
  return element[target];
}
