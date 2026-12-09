import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { getDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { definedAttributes } from '@Tools/definedAttributes';
import { withContextExclusion } from './contextExclusion';

// constants and types
import { GetMatchUpsArgs, GroupInfo, GroupsMatchUpsResult } from '@Types/factoryTypes';
import { MISSING_EVENT } from '@Constants/errorConditionConstants';
import type { HydratingSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function eventMatchUps(params: GetMatchUpsArgs & HydratingSelector): GroupsMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function eventMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function eventMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  return withContextExclusion(params, eventMatchUpsUnredacted);
}

function eventMatchUpsUnredacted(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  let { participants: tournamentParticipants, contextContent, participantMap } = params;

  const {
    tournamentAppliedPolicies,
    scheduleVisibilityFilters,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    useParticipantMap,
    tournamentRecord,
    usePublishState,
    contextFilters,
    matchUpFilters,
    contextProfile,
    nextMatchUps,
    tournamentId,
    inContext,
    context,
    status,
    event,
  } = params;

  if (!event) return { error: MISSING_EVENT };
  const { eventId, eventName, endDate, eventType, category, gender } = event ?? {};

  const additionalContext = {
    ...context,
    ...definedAttributes({
      surfaceCategory: event.surfaceCategory ?? tournamentRecord?.surfaceCategory,
      indoorOutDoor: event.indoorOutdoor ?? tournamentRecord?.indoorOutdoor,
      tournamentId: tournamentId ?? tournamentRecord?.tournamentId,
      endDate: endDate ?? tournamentRecord?.endDate,
      eventName,
      eventType,
      category,
      eventId,
      gender,
    }),
  };

  let groupInfo: GroupInfo | undefined;
  if (!tournamentParticipants && tournamentRecord) {
    ({
      participants: tournamentParticipants,
      participantMap,
      groupInfo,
    } = hydrateParticipants({
      participantsProfile,
      policyDefinitions,
      useParticipantMap,
      tournamentRecord,
      contextProfile,
      inContext,
    }));
  }

  if (contextProfile && !contextContent)
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      event,
    });

  const publishStatus = getEventPublishStatus({ event, status });
  const drawDefinitions = event.drawDefinitions ?? [];
  const eventResult = drawDefinitions.reduce<Record<string, MatchUp[]>>((results, drawDefinition) => {
    const drawMatchUpsResult: Omit<GroupsMatchUpsResult, 'participants'> = getDrawMatchUps({
      hydrateParticipants: params.hydrateParticipants,
      context: additionalContext,
      tournamentAppliedPolicies,
      scheduleVisibilityFilters,
      tournamentParticipants,
      participantsProfile,
      afterRecoveryTimes,
      policyDefinitions,
      tournamentRecord,
      usePublishState,
      contextContent,
      contextFilters,
      matchUpFilters,
      participantMap,
      publishStatus,
      contextProfile,
      drawDefinition,
      nextMatchUps,
      inContext,
      event,
    });

    const keys = Object.keys(drawMatchUpsResult) as (keyof typeof drawMatchUpsResult)[];
    keys?.forEach((key) => {
      if (Array.isArray(drawMatchUpsResult[key])) {
        if (!results[key]) results[key] = [];
        results[key] = results[key].concat(drawMatchUpsResult[key]);
      }
    });

    return results;
  }, {});

  return { ...eventResult, ...SUCCESS, groupInfo };
}
