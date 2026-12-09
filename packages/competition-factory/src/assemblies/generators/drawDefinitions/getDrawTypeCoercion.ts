import { POLICY_TYPE_DRAWS } from '@Constants/policyConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';

// types
import type { DrawTypeUnion } from '@Types/tournamentTypes';

type DrawTypeCoercionArgs = {
  policyDefinitions?: PolicyDefinitions;
  appliedPolicies?: PolicyDefinitions;
  drawType?: string;
};

type DrawTypeCoercions = Partial<Record<DrawTypeUnion, boolean | number>>;
type PolicyCoercion = boolean | DrawTypeCoercions | undefined;

// a policy's own entries are keyed by draw type: a key it holds is one
const isEntryOf = (coercions: DrawTypeCoercions, drawType: string): drawType is DrawTypeUnion =>
  Object.hasOwn(coercions, drawType);

/** a policy's entry for one draw type; a policy that is one boolean for every draw type has none, nor does no type */
function drawTypeEntry(coercion: PolicyCoercion, drawType?: string) {
  return drawType && typeof coercion === 'object' && isEntryOf(coercion, drawType) ? coercion[drawType] : undefined;
}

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
    drawTypeEntry(policyDefined, drawType) ??
    (typeof policyApplied === 'boolean' ? policyApplied : undefined) ??
    drawTypeEntry(policyApplied, drawType) ??
    true
  );
}
