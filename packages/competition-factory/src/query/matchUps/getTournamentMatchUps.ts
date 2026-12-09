import { applyParticipantPrivacy, getParticipantPrivacyTemplate } from '@Query/participants/participantPrivacy';
import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { getFlightProfile } from '@Query/event/getFlightProfile';
import { withContextExclusion } from './contextExclusion';

// Constants and types
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import { GetMatchUpsArgs, GroupsMatchUpsResult } from '@Types/factoryTypes';
import type { HydratingByDefaultSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { eventMatchUps } from './getEventMatchUps';

/** In context unless `inContext: false`: every matchUp is hydrated; asked for no context, each is the stored matchUp. */
export function tournamentMatchUps(
  params: GetMatchUpsArgs & HydratingByDefaultSelector,
): GroupsMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function tournamentMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function tournamentMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  return withContextExclusion(params, tournamentMatchUpsUnredacted);
}

function tournamentMatchUpsUnredacted(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  if (!params?.tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  let contextContent = params.contextContent;
  const {
    scheduleVisibilityFilters,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    tournamentRecord,
    inContext = true,
    usePublishState,
    contextFilters,
    matchUpFilters,
    contextProfile,
    nextMatchUps,
    context,
    status,
  } = params;
  const tournamentId = params.tournamentId ?? tournamentRecord.tournamentId;
  const events = tournamentRecord?.events ?? [];

  const { participants, participantMap, groupInfo } = hydrateParticipants({
    participantsProfile,
    policyDefinitions,
    tournamentRecord,
    contextProfile,
    inContext,
  });

  if (contextProfile && !contextContent)
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
    });

  const { appliedPolicies: tournamentAppliedPolicies } = getAppliedPolicies({
    tournamentRecord,
  });
  // a context filter naming events keeps those events; the rest are not read at all
  const filteredEventIds = contextFilters?.eventIds ?? [];
  const eventsDrawsMatchUps = events
    .filter((event) => !filteredEventIds.length || filteredEventIds.includes(event.eventId))
    .map((event) => {
      const flightProfile = getFlightProfile({ event }).flightProfile;
      const additionalContext = {
        eventDrawsCount: flightProfile?.flights?.length || event.drawDefinitions?.length || 0,
        ...context,
      };

      return eventMatchUps({
        hydrateParticipants: params.hydrateParticipants,
        context: additionalContext,
        tournamentAppliedPolicies,
        scheduleVisibilityFilters,
        participantsProfile,
        afterRecoveryTimes,
        policyDefinitions,
        tournamentRecord,
        usePublishState,
        contextFilters,
        contextProfile,
        contextContent,
        matchUpFilters,
        participantMap,
        participants,
        tournamentId,
        nextMatchUps,
        inContext,
        status,
        event,
      });
    });

  const eventsDrawMatchUpsResult = eventsDrawsMatchUps.reduce<{
    [key: string]: MatchUp[] | number;
    matchUpsCount: number;
  }>(
    (
      matchUps,
      eventMatchUps: Omit<GroupsMatchUpsResult<MatchUp>, 'participants' | 'matchUpsCount' | 'matchUpsMap'>,
    ) => {
      const keys =
        eventMatchUps &&
        (Object.keys(eventMatchUps) as (keyof typeof eventMatchUps)[]).filter(
          (key) => !['success', 'matchUpsMap'].includes(key),
        );
      keys?.forEach((key) => {
        if (Array.isArray(eventMatchUps[key])) {
          if (!matchUps[key]) matchUps[key] = [];
          matchUps[key] = (matchUps[key] as MatchUp[]).concat(eventMatchUps[key]);
          if (matchUps.matchUpsCount !== undefined) {
            matchUps.matchUpsCount += eventMatchUps[key].length;
          } else {
            matchUps.matchUpsCount = eventMatchUps[key].length;
          }
        }
      });

      return matchUps;
    },
    { matchUpsCount: 0 },
  );

  // Emission boundary. `participants` above is the hydrated, UNFILTERED array that context assembly
  // needs (scale values read `timeItems`, participant resolution reads `personId`); the copy that
  // leaves the engine is the one a supplied privacy policy governs. `getCompetitionMatchUps` folds
  // this array into `mappedParticipants`, which `competitionScheduleMatchUps` returns to public
  // callers, so an unfiltered array here is an unfiltered public payload.
  const template = getParticipantPrivacyTemplate(policyDefinitions);

  return {
    ...eventsDrawMatchUpsResult,
    participants: applyParticipantPrivacy({ participants, template }),
    groupInfo,
  };
}
