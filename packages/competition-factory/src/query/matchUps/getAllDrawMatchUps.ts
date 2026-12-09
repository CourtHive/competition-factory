import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { withContextExclusion } from './contextExclusion';
import { AllDrawMatchUpsResult, getAllDrawMatchUps } from './drawMatchUps';

// types
import { GetMatchUpsArgs, GroupInfo } from '@Types/factoryTypes';
import type { HydratingSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type AllDrawMatchUpsWithGroupsResult<M extends MatchUp = MatchUp> = AllDrawMatchUpsResult<M> & {
  groupInfo?: GroupInfo;
};

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function allDrawMatchUps(
  params: GetMatchUpsArgs & HydratingSelector,
): AllDrawMatchUpsWithGroupsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function allDrawMatchUps(params: GetMatchUpsArgs): AllDrawMatchUpsWithGroupsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function allDrawMatchUps(params: GetMatchUpsArgs): AllDrawMatchUpsWithGroupsResult {
  return withContextExclusion(params, allDrawMatchUpsUnredacted);
}

function allDrawMatchUpsUnredacted(params: GetMatchUpsArgs): AllDrawMatchUpsWithGroupsResult {
  let { participants: tournamentParticipants, participantMap, contextContent } = params;

  const {
    scheduleVisibilityFilters,
    tournamentAppliedPolicies,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    useParticipantMap,
    tournamentRecord,
    usePublishState,
    matchUpFilters,
    contextFilters,
    contextProfile,
    drawDefinition,
    publishStatus,
    nextMatchUps,
    inContext,
    context,
    event,
  } = params;

  const { eventId, eventName, endDate, eventType, category, gender, matchUpFormat } = event ?? {};
  const additionalContext = {
    ...context,
    surfaceCategory: event?.surfaceCategory ?? tournamentRecord?.surfaceCategory,
    indoorOutDoor: event?.indoorOutdoor ?? tournamentRecord?.indoorOutdoor,
    matchUpFormat,
    eventType,
    eventName,
    category,
    eventId,
    endDate,
    gender,
  };

  let groupInfo: GroupInfo | undefined;
  if (!tournamentParticipants?.length && !participantMap && tournamentRecord) {
    ({
      participants: tournamentParticipants = [],
      participantMap,
      groupInfo,
    } = hydrateParticipants({
      participantsProfile,
      useParticipantMap,
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      inContext,
    }));
  }

  if (contextProfile && !contextContent) {
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      drawDefinition,
      event,
    });
  }

  const allDrawMatchUpsResult = getAllDrawMatchUps({
    hydrateParticipants: params.hydrateParticipants,
    hydrationCache: params.hydrationCache,
    context: additionalContext,
    tournamentAppliedPolicies,
    scheduleVisibilityFilters,
    tournamentParticipants,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    tournamentRecord,
    usePublishState,
    drawDefinition,
    contextContent,
    contextFilters,
    contextProfile,
    matchUpFilters,
    participantMap,
    publishStatus,
    nextMatchUps,
    inContext,
    event,
  });

  return { ...allDrawMatchUpsResult, groupInfo };
}
