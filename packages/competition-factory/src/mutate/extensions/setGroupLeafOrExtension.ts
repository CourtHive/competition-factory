import { decorateResult } from '@Functions/global/decorateResult';
import { removeExtension } from './removeExtension';

// constants
import { ErrorType, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type SetGroupLeafOrExtensionArgs = {
  element: any;
  groupAttribute: string;
  leafAttribute: string;
  name: string;
  value: any;
  creationTime?: boolean;
};

function writeNativeGroupLeaf(element: any, groupAttribute: string, leafAttribute: string, value: any) {
  if (value === undefined || value === null) {
    if (element[groupAttribute]) {
      delete element[groupAttribute][leafAttribute];
      if (Object.keys(element[groupAttribute]).length === 0) delete element[groupAttribute];
    }
    return;
  }
  if (!element[groupAttribute]) element[groupAttribute] = {};
  element[groupAttribute][leafAttribute] = value;
}

function stripExtensionByName(element: any, name: string) {
  if (Array.isArray(element.extensions) && element.extensions.some((ext: any) => ext?.name === name)) {
    removeExtension({ element, name });
  }
}

/**
 * Write a nested attribute and remove its legacy extension. Clearing the last leaf removes the group.
 */
export function setGroupLeafOrExtension(params?: SetGroupLeafOrExtensionArgs): {
  success?: boolean;
  error?: ErrorType;
} {
  const stack = 'setGroupLeafOrExtension';
  if (typeof params !== 'object') return { error: MISSING_VALUE };
  const { element, groupAttribute, leafAttribute, name, value } = params;
  if (!element || typeof element !== 'object') return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof groupAttribute !== 'string' || !groupAttribute)
    return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof leafAttribute !== 'string' || !leafAttribute)
    return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof name !== 'string' || !name) return decorateResult({ result: { error: INVALID_VALUES }, stack });

  writeNativeGroupLeaf(element, groupAttribute, leafAttribute, value);
  stripExtensionByName(element, name);

  return { ...SUCCESS };
}

/**
 * Capture the target group and extensions before committing the planned changes.
 */
export function planGroupLeafOrExtension({
  element,
  groupAttribute,
  leafAttribute,
  name,
  value,
}: SetGroupLeafOrExtensionArgs): () => void {
  const writes: (() => void)[] = [];
  const clearing = value === undefined || value === null;
  if (clearing) {
    const group = element[groupAttribute];
    if (group)
      writes.push(() => {
        delete group[leafAttribute];
        if (Object.keys(group).length === 0) delete element[groupAttribute];
      });
  } else {
    const group = element[groupAttribute];
    writes.push(
      group ? () => (group[leafAttribute] = value) : () => (element[groupAttribute] = { [leafAttribute]: value }),
    );
  }
  const extensions: { name?: string; value?: unknown }[] | undefined = element.extensions;
  const existing = extensions?.find((extension) => extension?.name === name);
  if (extensions && existing) {
    writes.push(() => (element.extensions = extensions.filter((extension) => extension?.name !== name)));
  }
  return () => {
    for (const write of writes) write();
  };
}
