import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { ErrorType, MISSING_POLICY_TYPE, POLICY_NOT_FOUND } from '@Constants/errorConditionConstants';
import { DrawDefinition, Event, Structure, Tournament } from '@Types/tournamentTypes';
import { APPLIED_POLICIES } from '@Constants/extensionConstants';
import { PolicyDefinitions } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';

type GetAppliedPoliciesArgs = {
  onlySpecifiedPolicyTypes?: boolean;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  policyTypes?: string[];
  structure?: Structure;
  event?: Event;
};

export function getAppliedPolicies({
  onlySpecifiedPolicyTypes = false,
  policyTypes = [],
  tournamentRecord,
  drawDefinition,
  structure,
  event,
}: GetAppliedPoliciesArgs): {
  appliedPolicies?: PolicyDefinitions;
  error?: ErrorType;
} {
  if (!Array.isArray(policyTypes)) return { error: MISSING_POLICY_TYPE };
  const appliedPolicies: Record<string, unknown> = {};

  if (tournamentRecord) extractAppliedPolicies(tournamentRecord);
  if (event) extractAppliedPolicies(event);
  if (drawDefinition) extractAppliedPolicies(drawDefinition);
  if (structure) extractAppliedPolicies(structure);

  return { appliedPolicies, ...SUCCESS };

  function extractAppliedPolicies(params: Pick<Tournament, 'extensions' | 'appliedPolicies'>) {
    const extensions = params?.extensions;
    // `.find()` takes the FIRST extension of this name, which is correct because `addExtension`
    // maintains at most one per name per element — it replaces in place and pushes only when
    // absent, and `attachPolicies` goes through it (guarding again per policyType with
    // EXISTING_POLICY_TYPE unless `allowReplacement`). Writer and reader agree by construction.
    //
    // This is NOT a fail-open, and it has been mistaken for one: a dropped duplicate is not
    // systematically more permissive — the surviving FIRST extension may be stricter or looser than
    // the one ignored. The real exposure is narrower: the invariant is convention rather than
    // enforcement, so a record built outside the API can carry duplicates whose later entries
    // vanish without error. `analyzeTournament` reports those as `extensionAnomalies`.
    // the first-class attribute (CODES), else the legacy extension: records in any write mode read the same
    const extensionPolicies = (params?.appliedPolicies ??
      extensions?.find((extension) => extension.name === APPLIED_POLICIES)?.value) as
      Record<string, unknown> | undefined;
    if (extensionPolicies) {
      for (const key of Object.keys(extensionPolicies))
        if (onlySpecifiedPolicyTypes ? policyTypes.includes(key) : !policyTypes.length || policyTypes.includes(key)) {
          appliedPolicies[key] = makeDeepCopy(extensionPolicies[key], false, true);
        }
    }
  }
}

type GetPolicyDefinitionsArgs = {
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  policyTypes?: string[];
  structure?: Structure;
  event?: Event;
};
export function getPolicyDefinitions({
  policyTypes = [],
  tournamentRecord,
  drawDefinition,
  structure,
  event,
}: GetPolicyDefinitionsArgs): {
  policyDefinitions?: PolicyDefinitions;
  error?: ErrorType;
  info?: string;
} {
  if (!Array.isArray(policyTypes)) return { error: MISSING_POLICY_TYPE };

  const { appliedPolicies } = getAppliedPolicies({
    tournamentRecord,
    drawDefinition,
    structure,
    event,
  });

  const policyDefinitions: Record<string, unknown> = {};

  for (const policyType of policyTypes) {
    const policy = (appliedPolicies as Record<string, unknown> | undefined)?.[policyType];
    if (policy) policyDefinitions[policyType] = policy;
  }

  return Object.keys(policyDefinitions).length ? { policyDefinitions } : { info: POLICY_NOT_FOUND.message };
}
