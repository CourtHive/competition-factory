import { decorateResult } from '@Functions/global/decorateResult';
import { removeExtension } from './removeExtension';

// constants
import { ErrorType, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

type SetFirstClassOrExtensionArgs = {
  element: any;
  attribute: string;
  name: string;
  value: any;
  creationTime?: boolean;
};

/**
 * Write or clear a first-class attribute and remove its legacy extension.
 */
export function setFirstClassOrExtension(params?: SetFirstClassOrExtensionArgs): {
  success?: boolean;
  error?: ErrorType;
} {
  const stack = 'setFirstClassOrExtension';
  if (typeof params !== 'object') return { error: MISSING_VALUE };
  const { element, attribute, name, value } = params;
  if (!element || typeof element !== 'object') return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof attribute !== 'string' || !attribute) return decorateResult({ result: { error: INVALID_VALUES }, stack });
  if (typeof name !== 'string' || !name) return decorateResult({ result: { error: INVALID_VALUES }, stack });

  if (value === undefined || value === null) {
    delete element[attribute];
  } else {
    element[attribute] = value;
  }

  if (Array.isArray(element.extensions) && element.extensions.some((ext: any) => ext?.name === name)) {
    removeExtension({ element, name });
  }

  return { ...SUCCESS };
}
