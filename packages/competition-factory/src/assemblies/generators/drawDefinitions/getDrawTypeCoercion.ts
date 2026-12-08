import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';

type DrawTypeCoercionArgs = {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  drawType?: string;
};
/** true or false for every draw type, or a draw type's own minimum size (a number), as the policy holds it */
export function getDrawTypeCoercion({
  policyDefinitions,
  appliedPolicies,
  drawType,
}: DrawTypeCoercionArgs): boolean | number {
  const policyDefined = policyDefinitions?.[POLICY_TYPE_DRAWS]?.drawTypeCoercion;
  const policyApplied = appliedPolicies?.[POLICY_TYPE_DRAWS]?.drawTypeCoercion;

  // a per-draw-type entry may be a number: the size below which that draw type is coerced. Without a draw type (an
  // empty one is none) a per-draw-type policy names nothing, and the next source is read: never the draw type itself
  return (
    (typeof policyDefined === 'boolean' ? policyDefined : undefined) ??
    (drawType ? policyDefined?.[drawType] : undefined) ??
    (typeof policyApplied === 'boolean' ? policyApplied : undefined) ??
    (drawType ? policyApplied?.[drawType] : undefined) ??
    true
  );
}
