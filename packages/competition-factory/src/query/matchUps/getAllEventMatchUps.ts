import { getScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { definedAttributes } from '@Tools/definedAttributes';
import { withContextExclusion } from './contextExclusion';
import { createHydrationCache } from './hydrationCache';
import { getAllDrawMatchUps } from './drawMatchUps';

// constants and types
import { MISSING_EVENT } from '@Constants/errorConditionConstants';
import { GetMatchUpsArgs, GroupInfo, ResultType } from '@Types/factoryTypes';
import type { HydratingSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import { HydratedMatchUp } from '@Types/hydrated';

/** every matchUp of an event's draws: hydrated in context, otherwise the stored matchUps, which carry no parent ids */
type AllEventMatchUpsResult<M extends MatchUp = MatchUp> = ResultType & { matchUps?: M[]; groupInfo?: GroupInfo };

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function allEventMatchUps(params: GetMatchUpsArgs & HydratingSelector): AllEventMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function allEventMatchUps(params: GetMatchUpsArgs): AllEventMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function allEventMatchUps(params: GetMatchUpsArgs): AllEventMatchUpsResult {
  return withContextExclusion(params, allEventMatchUpsUnredacted);
}

function allEventMatchUpsUnredacted(params: GetMatchUpsArgs): AllEventMatchUpsResult {
  let { participants = [], contextContent, participantMap } = params;
  const {
    scheduleVisibilityFilters,
    tournamentAppliedPolicies,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    useParticipantMap,
    tournamentRecord,
    usePublishState,
    contextFilters,
    matchUpFilters,
    contextProfile,
    publishStatus,
    nextMatchUps,
    inContext,
    context,
    event,
  } = params;
  if (!event) return { error: MISSING_EVENT };
  const { eventId, eventName, endDate, eventType, category, gender, matchUpFormat } = event ?? {};

  const additionalContext = {
    ...context,
    ...definedAttributes({
      indoorOutDoor: event.indoorOutdoor ?? tournamentRecord?.indoorOutdoor,
      surfaceCategory: event.surfaceCategory ?? tournamentRecord?.surfaceCategory,
      endDate: event.endDate ?? tournamentRecord?.endDate,
      tournamentId: tournamentRecord?.tournamentId,
      matchUpFormat,
      eventName,
      eventType,
      category,
      eventId,
      gender,
    }),
  };
  if (endDate) additionalContext.endDate = endDate;

  if (contextProfile && !contextContent) {
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      event,
    });
  }

  let groupInfo: GroupInfo | undefined;
  if (!participants?.length && !participantMap && tournamentRecord) {
    const hydratedParticipantResult = hydrateParticipants({
      participantsProfile,
      useParticipantMap,
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      inContext,
    });
    participantMap = hydratedParticipantResult.participantMap;
    participants = hydratedParticipantResult.participants ?? [];
    groupInfo = hydratedParticipantResult.groupInfo;
  }

  const drawDefinitions = event.drawDefinitions ?? [];
  const hydrationCache = params.hydrationCache ?? createHydrationCache();
  const scheduleTiming = getScheduleTiming({
    tournamentRecord,
    event,
  }).scheduleTiming;

  const matchUps: MatchUp[] = drawDefinitions.flatMap((drawDefinition) => {
    const { matchUps } = getAllDrawMatchUps({
      tournamentParticipants: participants,
      tournamentAppliedPolicies,
      hydrationCache,
      scheduleVisibilityFilters,
      context: additionalContext,
      hydrateParticipants: params.hydrateParticipants,
      participantsProfile,
      afterRecoveryTimes,
      policyDefinitions,
      tournamentRecord,
      usePublishState,
      contextFilters,
      contextProfile,
      drawDefinition,
      contextContent,
      matchUpFilters,
      participantMap,
      scheduleTiming,
      publishStatus,
      nextMatchUps,
      inContext,
      event,
    });

    return matchUps ?? [];
  });

  return { matchUps, groupInfo };
}
