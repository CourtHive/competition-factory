import { removeExtension } from '@Mutate/extensions/removeExtension';
import type { ErrorType } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { Extension } from '@Types/tournamentTypes';

export function writeAppliedPolicies(
  element: { appliedPolicies?: PolicyDefinitions; extensions?: Extension[] },
  policies?: PolicyDefinitions,
): { success?: boolean; error?: ErrorType } {
  if (policies) element.appliedPolicies = policies;
  else delete element.appliedPolicies;

  if (
    Array.isArray(element.extensions) &&
    element.extensions.some((extension) => extension?.name === APPLIED_POLICIES)
  ) {
    return removeExtension({ element, name: APPLIED_POLICIES });
  }
  return { ...SUCCESS };
}
