import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { definedAttributes } from '@Tools/definedAttributes';
import { withContextExclusion } from './contextExclusion';
import { getDrawMatchUps } from './drawMatchUps';

// types
import { GetMatchUpsArgs, GroupInfo, GroupsMatchUpsResult } from '@Types/factoryTypes';
import type { HydratingSelector } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

/** In context, every matchUp is hydrated; read without context, each is the stored matchUp, with no parent ids. */
export function drawMatchUps(params: GetMatchUpsArgs & HydratingSelector): GroupsMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function drawMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function drawMatchUps(params: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  return withContextExclusion(params, drawMatchUpsUnredacted);
}

function drawMatchUpsUnredacted({
  participants: tournamentParticipants,
  tournamentAppliedPolicies,
  scheduleVisibilityFilters,
  participantsProfile,
  afterRecoveryTimes,
  policyDefinitions,
  useParticipantMap,
  tournamentRecord,
  usePublishState,
  contextFilters,
  contextContent,
  matchUpFilters,
  participantMap,
  publishStatus,
  contextProfile,
  drawDefinition,
  nextMatchUps,
  tournamentId,
  inContext,
  context,
  event,
}: GetMatchUpsArgs): GroupsMatchUpsResult<MatchUp> {
  const { eventId, eventName, endDate, eventType, category, gender } = event ?? {};

  const additionalContext = {
    ...context,
    ...definedAttributes({
      surfaceCategory: event?.surfaceCategory ?? tournamentRecord?.surfaceCategory,
      indoorOutDoor: event?.indoorOutdoor ?? tournamentRecord?.indoorOutdoor,
      endDate: endDate ?? event?.endDate ?? tournamentRecord?.endDate,
      tournamentId: tournamentId ?? tournamentRecord?.tournamentId,
      eventName,
      eventType,
      category,
      eventId,
      gender,
    }),
  };

  let groupInfo: GroupInfo | undefined;
  if (!tournamentParticipants?.length && tournamentRecord) {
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

  if (event && contextProfile && !contextContent)
    contextContent = getContextContent({
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      drawDefinition,
      event,
    });

  const drawMatchUpsResult = getDrawMatchUps({
    context: additionalContext,
    tournamentAppliedPolicies,
    scheduleVisibilityFilters,
    tournamentParticipants,
    participantsProfile,
    afterRecoveryTimes,
    policyDefinitions,
    tournamentRecord,
    usePublishState,
    participantMap,
    contextContent,
    contextFilters,
    matchUpFilters,
    publishStatus,
    contextProfile,
    drawDefinition,
    nextMatchUps,
    inContext,
    event,
  });

  return { ...drawMatchUpsResult, groupInfo };
}
