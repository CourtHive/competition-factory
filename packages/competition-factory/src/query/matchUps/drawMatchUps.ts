import { addParticipantGroupings } from '@Query/drawDefinition/avoidance/addParticipantGroupings';
import { getScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { getStructureMatchUps } from '@Query/structure/getStructureMatchUps';
import { getEventPublishStatus } from '@Query/event/getEventPublishStatus';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { addUpcomingMatchUps } from '@Query/matchUp/addUpcomingMatchUps';
import { getExitProfiles } from '@Query/drawDefinition/getExitProfile';
import { decorateResult } from '@Functions/global/decorateResult';
import { getDrawStructures } from '@Acquire/findStructure';
import { withContextExclusion } from './contextExclusion';
import { createHydrationCache } from './hydrationCache';
import { filterMatchUps } from '@Query/filterMatchUps';
import { getMatchUpsMap } from './getMatchUpsMap';

// constants and types
import { GetMatchUpsArgs, GroupsMatchUpsResult, MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { MISSING_DRAW_DEFINITION, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_SCHEDULING } from '@Constants/policyConstants';
import { HydratedParticipant } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { Participant } from '@Types/tournamentTypes';
import { HydratedMatchUp } from '@Types/hydrated';

/*
  return ALL matchUps within a drawDefinition, regardless of state
*/
/** the matchUp getters' request, with what a caller that already holds them may pass in */
export type GetAllDrawMatchUpsArgs = GetMatchUpsArgs & {
  tournamentParticipants?: (Participant | HydratedParticipant)[];
  scheduleTiming?: ReturnType<typeof getScheduleTiming>['scheduleTiming'];
  /** internal: the getters that need no participants set this */
  requireParticipants?: boolean;
  matchUpsMap?: MatchUpsMap;
};

export function getAllDrawMatchUps(params: GetAllDrawMatchUpsArgs) {
  return withContextExclusion(params, getAllDrawMatchUpsUnredacted);
}

function getAllDrawMatchUpsUnredacted(params: GetAllDrawMatchUpsArgs): ResultType & {
  matchUps?: HydratedMatchUp[];
  matchUpsMap?: MatchUpsMap;
} {
  const stack = 'getAllDrawMatchUps';
  // TODO(B10): Reading all matches adds requireParticipants to the request object supplied by the caller.
  Object.assign(params, { requireParticipants: false });

  const result = getDrawMatchUps(params);

  if (result.error) return decorateResult({ result, stack });

  const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps, matchUpsMap } = result;

  const matchUps: HydratedMatchUp[] = (abandonedMatchUps ?? []).concat(
    ...(completedMatchUps ?? []),
    ...(upcomingMatchUps ?? []),
    ...(pendingMatchUps ?? []),
    ...(byeMatchUps ?? []),
  );

  return { matchUps, matchUpsMap };
}

export function getDrawMatchUps(params): GroupsMatchUpsResult {
  if (!params?.drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  let { tournamentParticipants, contextContent, matchUpsMap, scheduleTiming, publishStatus } = params;
  const {
    scheduleVisibilityFilters,
    tournamentAppliedPolicies,
    requireParticipants,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    tournamentRecord,
    usePublishState,
    contextFilters,
    matchUpFilters,
    participantMap,
    contextProfile,
    drawDefinition,
    nextMatchUps,
    inContext,
    context,
    event,
  } = params;

  // TODO(B10): A raw read omits the parent ids declared on each HydratedMatchUp in the grouped result.
  let allAbandonedMatchUps: HydratedMatchUp[] = [];
  let allCompletedMatchUps: HydratedMatchUp[] = [];
  let allUpcomingMatchUps: HydratedMatchUp[] = [];
  let allPendingMatchUps: HydratedMatchUp[] = [];
  let allByeMatchUps: HydratedMatchUp[] = [];

  // Every draw, event, tournament and competition query reaches here, and not all of them derive these first:
  // a recovery time needs the scheduling policy's timing, and the published view needs the event's publish status.
  // a draw with its own scheduling policy times its matchUps by it, not by its event's
  const drawSchedulingPolicy =
    afterRecoveryTimes && getAppliedPolicies({ drawDefinition }).appliedPolicies?.[POLICY_TYPE_SCHEDULING];
  if (afterRecoveryTimes && (!scheduleTiming || drawSchedulingPolicy)) {
    scheduleTiming = getScheduleTiming({ policyDefinitions, tournamentRecord, drawDefinition, event }).scheduleTiming;
  }
  if (usePublishState && !publishStatus && event) {
    publishStatus = getEventPublishStatus({ event });
  }

  if (contextProfile && !contextContent) {
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      event,
    });
  }

  // getParticipants() calls allEventMatchUps()
  // ...so participants must be sourced directly from tournamentRecord
  // ...and groupings must be added independent of that

  let groupInfo;
  if (!tournamentParticipants?.length && tournamentRecord) {
    tournamentParticipants = tournamentRecord?.participants;

    if ((inContext || participantsProfile?.withGroupings) && tournamentParticipants?.length) {
      ({ participantsWithGroupings: tournamentParticipants, groupInfo } = addParticipantGroupings({
        participants: tournamentParticipants,
        participantsProfile,
      }));
    }
  }

  const { structures } = getDrawStructures({ drawDefinition });
  if (!structures) return { error: STRUCTURE_NOT_FOUND };

  if (!matchUpsMap) {
    matchUpsMap = getMatchUpsMap({ drawDefinition });
  }

  const exitProfiles = drawDefinition && getExitProfiles({ drawDefinition }).exitProfiles;
  const hydrationCache = params.hydrationCache ?? createHydrationCache();

  structures.forEach((structure) => {
    const {
      byeMatchUps = [],
      pendingMatchUps = [],
      upcomingMatchUps = [],
      completedMatchUps = [],
      abandonedMatchUps = [],
    } = getStructureMatchUps({
      // if nextMatchUps then the filters can't be applied at this level
      matchUpFilters: !nextMatchUps ? matchUpFilters : undefined,
      contextFilters: !nextMatchUps ? contextFilters : undefined,
      inContext: inContext || nextMatchUps || contextFilters,
      hydrateParticipants: params.hydrateParticipants,
      tournamentAppliedPolicies,
      hydrationCache,
      scheduleVisibilityFilters,
      tournamentParticipants,
      requireParticipants,
      afterRecoveryTimes,
      policyDefinitions,
      tournamentRecord,
      usePublishState,
      contextContent,
      participantMap,
      scheduleTiming,
      publishStatus,
      contextProfile,
      drawDefinition,
      exitProfiles,
      matchUpsMap,
      structure,
      context,
      event,
    });

    allAbandonedMatchUps = allAbandonedMatchUps.concat(...abandonedMatchUps);
    allCompletedMatchUps = allCompletedMatchUps.concat(...completedMatchUps);
    allUpcomingMatchUps = allUpcomingMatchUps.concat(...upcomingMatchUps);
    allPendingMatchUps = allPendingMatchUps.concat(...pendingMatchUps);
    allByeMatchUps = allByeMatchUps.concat(...byeMatchUps);
  });

  // only apply this filter if filters haven't already been applied
  const applyFilter = (matchUps) => {
    if (!matchUpFilters && !nextMatchUps && !contextFilters) return matchUps;
    if (matchUpFilters) {
      matchUps = filterMatchUps({ matchUps, ...matchUpFilters });
    }
    if (contextFilters) {
      matchUps = filterMatchUps({
        matchUps,
        ...contextFilters,
        processContext: true,
      });
    }
    return matchUps;
  };

  const drawMatchUpsResult = {
    abandonedMatchUps: applyFilter(allAbandonedMatchUps),
    completedMatchUps: applyFilter(allCompletedMatchUps),
    upcomingMatchUps: applyFilter(allUpcomingMatchUps),
    pendingMatchUps: applyFilter(allPendingMatchUps),
    byeMatchUps: applyFilter(allByeMatchUps),
    matchUpsMap,
    ...SUCCESS,
    groupInfo,
  };

  if (nextMatchUps) {
    const nextFilter: any =
      typeof nextMatchUps === 'object'
        ? nextMatchUps
        : {
            abandoned: true,
            completed: true,
            upcoming: true,
            pending: true,
            bye: true,
          };
    const { abandoned, completed, upcoming, pending, bye } = nextFilter;
    // TODO(B10): An explicit false in a next-match group selector is spread as an iterable and throws.
    const matchUps = [].concat(
      ...((abandoned && allAbandonedMatchUps) ?? []),
      ...((completed && allCompletedMatchUps) ?? []),
      ...((upcoming && allUpcomingMatchUps) ?? []),
      ...((pending && allPendingMatchUps) ?? []),
      ...((bye && allByeMatchUps) ?? []),
    );
    addUpcomingMatchUps({
      inContextDrawMatchUps: matchUps,
      drawDefinition,
    });
  }

  return drawMatchUpsResult;
}
