import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { matchUpCompletion } from '@Query/matchUp/checkMatchUpIsComplete';
import type { HydrationCache } from '@Query/matchUps/hydrationCache';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import type { ResolvedScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { ABANDONED, upcomingMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import {
  ContextContent,
  ContextProfile,
  ExitProfiles,
  MatchUpFilters,
  MatchUpsMap,
  ParticipantMap,
  PolicyDefinitions,
  ResultType,
  ScheduleVisibilityFilters,
} from '@Types/factoryTypes';
import type {
  DrawDefinition,
  Event,
  MatchUp,
  Participant,
  PositionAssignment,
  Structure,
  Tournament,
} from '@Types/tournamentTypes';

/*
  completedMatchUps are those matchUps where a winningSide is defined
  upcomingMatchUps are those matchUps where both drawPositions are defined
  ===> If requireParticipants then upcmoingMatchUps require drawPositions to be assigned
  pendingMatchUps are those matchUps where a drawPosition is undefined
  *AND* where both drawPositions map to assigned participantIds
*/

type GroupsMatchUpsResult<M extends MatchUp = MatchUp> = {
  abandonedMatchUps?: M[];
  completedMatchUps?: M[];
  upcomingMatchUps?: M[];
  pendingMatchUps?: M[];
  byeMatchUps?: M[];
  includesTeamMatchUps?: boolean;
  structure?: Structure;
};

type GetStructureMatchUpsArgs = {
  scheduleVisibilityFilters?: ScheduleVisibilityFilters;
  tournamentAppliedPolicies?: PolicyDefinitions;
  tournamentParticipants?: Participant[];
  policyDefinitions?: PolicyDefinitions;
  context?: { [key: string]: any };
  matchUpFilters?: MatchUpFilters;
  contextFilters?: MatchUpFilters;
  contextContent?: ContextContent;
  participantMap?: ParticipantMap;
  scheduleTiming?: ResolvedScheduleTiming;
  hydrateParticipants?: boolean;
  requireParticipants?: boolean;
  tournamentRecord?: Tournament;
  contextProfile?: ContextProfile;
  drawDefinition?: DrawDefinition;
  hydrationCache?: HydrationCache;
  afterRecoveryTimes?: boolean;
  usePublishState?: boolean;
  exitProfiles?: ExitProfiles;
  matchUpsMap?: MatchUpsMap;
  structure?: Structure;
  structureId?: string;
  inContext?: boolean;
  publishStatus?: any;
  event?: Event;
};

export function getStructureMatchUps(
  params: GetStructureMatchUpsArgs & { inContext: true },
): ResultType & GroupsMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function getStructureMatchUps(params: GetStructureMatchUpsArgs): ResultType & GroupsMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function getStructureMatchUps({
  requireParticipants = true,
  scheduleVisibilityFilters,
  tournamentAppliedPolicies,
  tournamentParticipants,
  hydrateParticipants,
  afterRecoveryTimes,
  policyDefinitions,
  tournamentRecord,
  usePublishState,
  hydrationCache,
  matchUpFilters,
  contextFilters,
  contextContent,
  participantMap,
  scheduleTiming,
  publishStatus,
  contextProfile,
  drawDefinition,
  exitProfiles,
  matchUpsMap,
  structureId,
  inContext,
  structure,
  context,
  event,
}: GetStructureMatchUpsArgs): ResultType & GroupsMatchUpsResult {
  if (!structure && structureId) {
    ({ structure } = findStructure({ drawDefinition, structureId }));
  }

  const result = getAllStructureMatchUps({
    tournamentAppliedPolicies,
    scheduleVisibilityFilters,
    tournamentParticipants,
    hydrateParticipants,
    afterRecoveryTimes,
    policyDefinitions,
    tournamentRecord,
    usePublishState,
    hydrationCache,
    matchUpFilters,
    contextFilters,
    contextContent,
    participantMap,
    scheduleTiming,
    publishStatus,
    contextProfile,
    drawDefinition,
    exitProfiles,
    matchUpsMap,
    structure,
    inContext,
    context,
    event,
  });

  if (result.error) return result;

  const buckets = bucketStructureMatchUps({
    matchUps: result.matchUps,
    structure,
    requireParticipants,
    matchUpFilters,
  });

  return {
    ...buckets,
    structure,
  };
}

/**
 * A structure's matchUps sorted into the buckets a draw's matchUps are read in: abandoned, completed, upcoming, pending,
 * and BYE; each in the structure's matchUp order. Shared by the hydration and the scheduling projection, which must
 * read a draw's matchUps in the same order (the potential participants a target collects depend on it).
 */
export function bucketStructureMatchUps<M extends MatchUp>({
  requireParticipants = true,
  matchUpFilters,
  structure,
  matchUps,
}: {
  matchUpFilters?: GetStructureMatchUpsArgs['matchUpFilters'];
  requireParticipants?: boolean;
  structure?: Structure;
  matchUps: M[];
}) {
  const abandonedMatchUps: M[] = [];
  const completedMatchUps: M[] = [];
  const upcomingMatchUps: M[] = [];
  const pendingMatchUps: M[] = [];
  const byeMatchUps: M[] = [];

  const { assignedPositions }: { assignedPositions?: PositionAssignment[] } = structureAssignedDrawPositions({
    structure,
  });
  const participantAssignedDrawPositions = assignedPositions
    ?.filter((assignment) => assignment.participantId)
    .map((assignment) => assignment.drawPosition);

  let includesTeamMatchUps;

  matchUps
    .filter((matchUp) => {
      const teamsMatchUpsOnly = matchUpFilters?.matchUpTypes?.length === 1 && matchUpFilters.matchUpTypes[0] === TEAM;
      return !(matchUp.matchUpType !== TEAM && teamsMatchUpsOnly);
    })
    .forEach((matchUp) => {
      if (matchUp.matchUpStatus === ABANDONED) {
        abandonedMatchUps.push(matchUp);
        return;
      }

      if (matchUp.matchUpType === TEAM) includesTeamMatchUps = true;

      const isCollectionMatchUp = Boolean(matchUp.collectionId);
      const collectionSidesAssigned = isCollectionMatchUp && matchUp.sides?.every((side) => side.participantId);

      const drawPositionsFilled = !isCollectionMatchUp && matchUp.drawPositions?.filter(Boolean).length === 2;
      const drawPositionsAssigned =
        !isCollectionMatchUp &&
        matchUp.drawPositions?.every((drawPosition) => participantAssignedDrawPositions?.includes(drawPosition));

      const byeAssignedDrawPositions = assignedPositions
        ?.filter((assignment) => assignment.bye)
        .map((assignment) => assignment.drawPosition);

      const isByeMatchUp =
        !isCollectionMatchUp &&
        matchUp.drawPositions?.find((drawPosition) => byeAssignedDrawPositions?.includes(drawPosition));

      const validUpcomingMatchUpStatus =
        matchUp.matchUpStatus !== undefined && upcomingMatchUpStatuses.includes(matchUp.matchUpStatus);
      const isUpcomingMatchUp =
        validUpcomingMatchUpStatus &&
        (collectionSidesAssigned || (drawPositionsFilled && (!requireParticipants || drawPositionsAssigned)));

      if (isByeMatchUp) return byeMatchUps.push(matchUp);
      if (matchUpCompletion(matchUp)) return completedMatchUps.push(matchUp);
      if (isUpcomingMatchUp) return upcomingMatchUps.push(matchUp);
      return pendingMatchUps.push(matchUp);
    });

  return {
    includesTeamMatchUps,
    abandonedMatchUps,
    completedMatchUps,
    upcomingMatchUps,
    pendingMatchUps,
    byeMatchUps,
  };
}
