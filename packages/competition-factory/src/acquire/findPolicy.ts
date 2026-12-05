import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';

// constants and types
import { ErrorType, MISSING_TOURNAMENT_RECORD, POLICY_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Structure, Tournament } from '@Types/tournamentTypes';
import type { PolicyDefinitions } from '@Types/factoryTypes';

type FindPolicyArgs = {
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  structure?: Structure;
  event?: Event;
};

/** the policy body attached for `policyType`: typed for the factory's policy types, `unknown` for another */
type FoundPolicy<K extends string> = K extends keyof PolicyDefinitions ? PolicyDefinitions[K] : unknown;

export function findPolicy<K extends string>({
  tournamentRecord,
  drawDefinition,
  policyType,
  structure,
  event,
}: FindPolicyArgs & { policyType: K }): {
  policy?: FoundPolicy<K>;
  error?: ErrorType;
  info?: string;
} {
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const { appliedPolicies } = getAppliedPolicies({
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });

  return appliedPolicies?.[policyType as keyof PolicyDefinitions]
    ? { policy: appliedPolicies[policyType as keyof PolicyDefinitions] as FoundPolicy<K> }
    : { info: POLICY_NOT_FOUND?.message };
}
