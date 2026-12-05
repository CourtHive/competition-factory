import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';

type DrawTypeCoercionArgs = {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  drawType?: string;
};
export function getDrawTypeCoercion({ policyDefinitions, appliedPolicies, drawType }: DrawTypeCoercionArgs): boolean {
  const policyDefined = policyDefinitions?.[POLICY_TYPE_DRAWS]?.drawTypeCoercion;
  const policyApplied = appliedPolicies?.[POLICY_TYPE_DRAWS]?.drawTypeCoercion;

  // TODO(B10): A per-draw numeric threshold is returned unchanged, although the published result is boolean.
  return (
    (typeof policyDefined === 'boolean' ? policyDefined : undefined) ??
    (drawType && policyDefined?.[drawType]) ??
    (typeof policyApplied === 'boolean' ? policyApplied : undefined) ??
    (drawType && policyApplied?.[drawType]) ??
    true
  );
}
