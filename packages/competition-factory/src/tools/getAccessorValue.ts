import { makeDeepCopy } from './makeDeepCopy';

type ProcessKeysArgs = {
  attributes: string[];
  targetElement: any;
};

export function getAccessorValue({ element, accessor }: { element?: unknown; accessor?: unknown }) {
  if (typeof accessor !== 'string') return { values: [] };
  const targetElement = makeDeepCopy(element);
  const attributes = accessor.split('.');

  const values: unknown[] = [];
  let value: unknown;
  processKeys({ targetElement, attributes });

  const result: any = { value };
  if (values.length) result.values = values;
  return result;

  // Each key is read from the object the previous key reached: a missing (undefined or null) key ends the path, so a
  // later key is never matched on the wrong object. A present 0, false or '' is a value.
  function processKeys({ targetElement, attributes = [] }: ProcessKeysArgs) {
    for (const [index, attribute] of attributes.entries()) {
      const next = targetElement?.[attribute];
      if (next === undefined || next === null) return;

      const remainingKeys = attributes.slice(index + 1);
      if (!remainingKeys.length) {
        if (value === undefined) value = next;
        if (!values.includes(next)) values.push(next);
      } else if (Array.isArray(next)) {
        next.forEach((nestedTarget) => processKeys({ targetElement: nestedTarget, attributes: remainingKeys }));
        return;
      } else {
        targetElement = next;
      }
    }
  }
}
