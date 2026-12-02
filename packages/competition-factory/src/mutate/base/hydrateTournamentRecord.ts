import { hydrateRoundNames } from '@Mutate/drawDefinitions/hydrateRoundNames';

// constants
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import type { Tournament } from '@Types/tournamentTypes';

type HydrationDirectives = { hydrateRoundNames?: boolean };

type HydrateTournamentRecordArgs = {
  tournamentRecord?: Tournament;
  /** per-event directives and policies, matched by eventId */
  eventProfiles?: { eventId?: string; directives?: HydrationDirectives; policyDefinitions?: PolicyDefinitions }[];
  directives?: HydrationDirectives;
  policyDefinitions?: PolicyDefinitions;
};

export function hydrateTournamentRecord(params: HydrateTournamentRecordArgs) {
  const { tournamentRecord, eventProfiles = [], directives, policyDefinitions } = params;
  if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

  const events = tournamentRecord.events ?? [];

  events.forEach((event) => {
    const eventProfile = eventProfiles.find((ep) => ep.eventId && ep.eventId === event.eventId);
    if (eventProfile?.directives?.hydrateRoundNames || directives?.hydrateRoundNames) {
      event.drawDefinitions?.forEach((drawDefinition) => {
        const roundNamingPolicy =
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy value falls through, as before
          eventProfile?.policyDefinitions?.[POLICY_TYPE_ROUND_NAMING] || policyDefinitions?.[POLICY_TYPE_ROUND_NAMING];
        if (roundNamingPolicy) hydrateRoundNames({ drawDefinition, appliedPolicies: policyDefinitions });
      });
    }
  });

  return { tournamentRecord };
}
