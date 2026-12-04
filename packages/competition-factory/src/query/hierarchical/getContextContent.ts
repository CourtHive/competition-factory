import { POLICY_TYPE_COMPETITIVE_BANDS } from '@Constants/policyConstants';
import { DrawDefinition, Event, Tournament } from '@Types/tournamentTypes';
import { ContextProfile, PolicyDefinitions } from '@Types/factoryTypes';

type GetContextContentArgs = {
  policyDefinitions?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  contextProfile?: ContextProfile | null; // null is handled as absent
  event?: Event;
};

/**
 * Content shared by every matchUp hydrated in one call.
 *
 * With `withCompetitiveness`, it carries only a competitive bands policy the CALLER passed in
 * `policyDefinitions`. Attached policies are not read here: each matchUp resolves its bands where it
 * sits (structure, draw, event, tournament, nearest first, then the default) through
 * `resolveCompetitiveBands`, so a policy attached to a draw or an event is not hidden by one
 * resolved once at a higher level.
 */
export function getContextContent({ policyDefinitions, contextProfile }: GetContextContentArgs) {
  const contextContent: { policies: PolicyDefinitions } = { policies: {} };

  if (!contextProfile) return contextContent;

  const explicit = policyDefinitions?.[POLICY_TYPE_COMPETITIVE_BANDS];
  if (contextProfile.withCompetitiveness && explicit) {
    contextContent.policies[POLICY_TYPE_COMPETITIVE_BANDS] = explicit;
  }

  return contextContent;
}
