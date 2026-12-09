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
import type { HydratingSelector } from '@Types/factoryTypes';
import { HydratedParticipant } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import { MatchUp, Participant } from '@Types/tournamentTypes';
import { GroupedMatchUp, HydratedMatchUp } from '@Types/hydrated';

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

/** every matchUp of a draw: hydrated in context, otherwise the stored matchUps, which carry no parent ids */
export type AllDrawMatchUpsResult<M extends MatchUp = MatchUp> = ResultType & {
  matchUps?: M[];
  matchUpsMap?: MatchUpsMap;
};

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function getAllDrawMatchUps(
  params: GetAllDrawMatchUpsArgs & HydratingSelector,
): AllDrawMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getAllDrawMatchUps(params: GetAllDrawMatchUpsArgs): AllDrawMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function getAllDrawMatchUps(params: GetAllDrawMatchUpsArgs): AllDrawMatchUpsResult {
  return withContextExclusion(params, getAllDrawMatchUpsUnredacted);
}

function getAllDrawMatchUpsUnredacted(params: GetAllDrawMatchUpsArgs): AllDrawMatchUpsResult {
  const stack = 'getAllDrawMatchUps';
  // a copy, so the caller's request is not changed
  const result = getDrawMatchUps({ ...params, requireParticipants: false });

  if (result.error) return decorateResult({ result, stack });

  const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps, matchUpsMap } = result;

  // read without context, these are the stored matchUps, with no parent ids
  const matchUps: MatchUp[] = (abandonedMatchUps ?? []).concat(
    ...(completedMatchUps ?? []),
    ...(upcomingMatchUps ?? []),
    ...(pendingMatchUps ?? []),
    ...(byeMatchUps ?? []),
  );

  return { matchUps, matchUpsMap };
}

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function getDrawMatchUps(
  params: GetAllDrawMatchUpsArgs & HydratingSelector,
): GroupsMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getDrawMatchUps(params: GetAllDrawMatchUpsArgs): GroupsMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function getDrawMatchUps(params: GetAllDrawMatchUpsArgs): GroupsMatchUpsResult {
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
    status,
    event,
  } = params;

  // read without context, these are stored matchUps, which carry no parent ids
  let allAbandonedMatchUps: GroupedMatchUp[] = [];
  let allCompletedMatchUps: GroupedMatchUp[] = [];
  let allUpcomingMatchUps: GroupedMatchUp[] = [];
  let allPendingMatchUps: GroupedMatchUp[] = [];
  let allByeMatchUps: GroupedMatchUp[] = [];

  // Every draw, event, tournament and competition query reaches here, and not all of them derive these first:
  // a recovery time needs the scheduling policy's timing, and the published view needs the event's publish status.
  // a draw with its own scheduling policy times its matchUps by it, not by its event's
  const drawSchedulingPolicy =
    afterRecoveryTimes && getAppliedPolicies({ drawDefinition }).appliedPolicies?.[POLICY_TYPE_SCHEDULING];
  if (afterRecoveryTimes && (!scheduleTiming || drawSchedulingPolicy)) {
    scheduleTiming = getScheduleTiming({ policyDefinitions, tournamentRecord, drawDefinition, event }).scheduleTiming;
  }
  if (usePublishState && !publishStatus && event) {
    publishStatus = getEventPublishStatus({ event, status });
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

  matchUpsMap ??= getMatchUpsMap({ drawDefinition });

  const exitProfiles = drawDefinition && getExitProfiles({ drawDefinition }).exitProfiles;
  const hydrationCache = params.hydrationCache ?? createHydrationCache();

  structures.forEach((structure) => {
    // hydrated when read in context, otherwise the stored matchUps: a grouped matchUp either way
    const {
      byeMatchUps = [],
      pendingMatchUps = [],
      upcomingMatchUps = [],
      completedMatchUps = [],
      abandonedMatchUps = [],
    } = getStructureMatchUps({
      // if nextMatchUps then the filters can't be applied at this level; otherwise each structure's read applies them,
      // in context where they need it, and returns the matchUps in the context asked for
      matchUpFilters: !nextMatchUps ? matchUpFilters : undefined,
      contextFilters: !nextMatchUps ? contextFilters : undefined,
      // nextMatchUps adds what exists only in context, so its matchUps are hydrated whatever inContext says
      inContext: !!(inContext || nextMatchUps),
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
    }) as GroupsMatchUpsResult;

    allAbandonedMatchUps = allAbandonedMatchUps.concat(...abandonedMatchUps);
    allCompletedMatchUps = allCompletedMatchUps.concat(...completedMatchUps);
    allUpcomingMatchUps = allUpcomingMatchUps.concat(...upcomingMatchUps);
    allPendingMatchUps = allPendingMatchUps.concat(...pendingMatchUps);
    allByeMatchUps = allByeMatchUps.concat(...byeMatchUps);
  });

  // only with nextMatchUps: otherwise each structure's read has applied the filters
  const applyFilter = (grouped: GroupedMatchUp[]): GroupedMatchUp[] => {
    if (!nextMatchUps) return grouped;
    // the filter reads a stored matchUp's own attributes, and the parent ids only of one read in context
    let matchUps = grouped as HydratedMatchUp[];
    if (matchUpFilters) {
      // with nextMatchUps the read applied no filter, and its matchUps are in context and name their stage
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
    // the groups whose matchUps are given their next matchUps: every group unless an object names them
    const nextFilter: Partial<Record<'abandoned' | 'completed' | 'upcoming' | 'pending' | 'bye', boolean>> =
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
    // a group set to false contributes nothing; `false ?? []` would be spread as false and throw
    // the matchUps as read: next matchUps are added to them whether or not they are in context
    const matchUps = [
      ...(abandoned ? allAbandonedMatchUps : []),
      ...(completed ? allCompletedMatchUps : []),
      ...(upcoming ? allUpcomingMatchUps : []),
      ...(pending ? allPendingMatchUps : []),
      ...(bye ? allByeMatchUps : []),
    ] as HydratedMatchUp[];
    addUpcomingMatchUps({
      inContextDrawMatchUps: matchUps,
      drawDefinition,
    });
  }

  return drawMatchUpsResult;
}
