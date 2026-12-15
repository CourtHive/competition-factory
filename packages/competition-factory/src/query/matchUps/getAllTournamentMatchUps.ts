import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { stripCheckInAttribution } from '@Query/participants/participantPrivacy';
import { hydrateParticipants } from '@Query/participants/hydrateParticipants';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { getContextContent } from '@Query/hierarchical/getContextContent';
import { withContextExclusion } from './contextExclusion';
import { allEventMatchUps } from './getAllEventMatchUps';
import { createHydrationCache } from './hydrationCache';
import { filterMatchUps } from '@Query/filterMatchUps';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { GetMatchUpsArgs, MatchUpFilters, ResultType } from '@Types/factoryTypes';
import { MISSING_TOURNAMENT_RECORD } from '@Constants/errorConditionConstants';
import type { HydratingByDefaultSelector } from '@Types/factoryTypes';
import { MatchUp, Participant, Tournament } from '@Types/tournamentTypes';
import { HeldParticipant, HydratedMatchUp, HydratedParticipant } from '@Types/hydrated';

/**
 * every matchUp of a tournament: hydrated in context, otherwise the stored matchUps, which carry no parent ids; with
 * `returnParticipants`, the hydrated participants the read used
 */
export type AllTournamentMatchUpsResult<M extends MatchUp = MatchUp> = ResultType & {
  participants?: HeldParticipant[];
  matchUps?: M[];
};

type AllTournamentMatchUpsArgs = Omit<GetMatchUpsArgs, 'participants'> & {
  /** participants a previous read returned (`returnParticipants`); any other list is not used in place of hydration */
  participants?: (Participant | HydratedParticipant | HeldParticipant)[];
  /** return the hydrated participants the read used, for the caller to pass back as `participants` on a later read */
  returnParticipants?: boolean;
};

/** In context unless `inContext: false`: every matchUp is hydrated; asked for no context, each is the stored matchUp. */
export function allTournamentMatchUps(
  params?: AllTournamentMatchUpsArgs & HydratingByDefaultSelector,
): AllTournamentMatchUpsResult<HydratedMatchUp>;
// eslint-disable-next-line no-redeclare -- TypeScript overload, not a second implementation
export function allTournamentMatchUps(params?: AllTournamentMatchUpsArgs): AllTournamentMatchUpsResult;
// eslint-disable-next-line no-redeclare -- TypeScript overload implementation
export function allTournamentMatchUps(params?: AllTournamentMatchUpsArgs): AllTournamentMatchUpsResult {
  return withContextExclusion(params, allTournamentMatchUpsUnredacted);
}

/**
 * The participant lists this read hydrated and returned (`returnParticipants`): hydrated in context, with no
 * `participantsProfile` or `useParticipantMap`. Only these are taken back as `participants`; any other list, however
 * it was built (a participants read, a record copy), hydrates differently and is never used in place of hydration.
 */
const returnedParticipantLists = new WeakSet<object>();

/**
 * The participants a caller passed, when they are a list this read returned that still holds every participant of the
 * record, in the record's order, and the read asks for no `participantsProfile` or `useParticipantMap` (which change
 * what hydration builds). Anything else is undefined and the read hydrates its own, so a list from another tournament,
 * one missing an added participant or holding a deleted one, or one built some other way is never used. An edit made
 * in place to a participant the record holds is not seen: the caller that holds the list drops it when participants
 * change.
 */
function heldParticipants(params: AllTournamentMatchUpsArgs & { tournamentRecord: Tournament }) {
  const { participants: held, participantsProfile, useParticipantMap, tournamentRecord } = params;
  if (!Array.isArray(held) || !returnedParticipantLists.has(held) || participantsProfile || useParticipantMap) return;
  const recorded = tournamentRecord.participants ?? [];
  if (held.length !== recorded.length) return;
  const sameParticipants = recorded.every(
    (participant, index) => held[index]?.participantId === participant.participantId,
  );
  // in the set, so a list this read hydrated
  return sameParticipants ? (held as HydratedParticipant[]) : undefined;
}

/** the hydrated participants the read used, when asked for and they are a list a later read can take back */
function returnableParticipants(
  params: AllTournamentMatchUpsArgs,
  participants?: (Participant | HydratedParticipant)[],
) {
  const { returnParticipants, participantsProfile, useParticipantMap, inContext = true } = params;
  if (!returnParticipants || !inContext || !participants || participantsProfile || useParticipantMap) return;
  returnedParticipantLists.add(participants);
  return participants as HeldParticipant[];
}

function allTournamentMatchUpsUnredacted(params?: AllTournamentMatchUpsArgs): AllTournamentMatchUpsResult {
  const paramsCheck = checkRequiredParameters(params, [{ tournamentRecord: true }]);
  if (paramsCheck.error) return paramsCheck;

  if (!params?.tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };
  let { participantMap } = params;
  let participants = heldParticipants({ ...params, tournamentRecord: params.tournamentRecord });
  const {
    scheduleVisibilityFilters,
    participantsProfile,
    afterRecoveryTimes,
    useParticipantMap, // will default to true in future release
    policyDefinitions,
    tournamentRecord,
    hydrateParticipants: hydrateSideParticipants,
    inContext = true,
    usePublishState,
    contextProfile,
    matchUpFilters,
    contextFilters,
    nextMatchUps,
    context,
  } = params;

  const tournamentId = params.tournamentId ?? tournamentRecord.tournamentId;
  const hydrationCache = params.hydrationCache ?? createHydrationCache();
  const events = tournamentRecord?.events ?? [];

  if (!participants) {
    ({ participants, participantMap } = hydrateParticipants({
      participantsProfile,
      useParticipantMap,
      policyDefinitions,
      tournamentRecord,
      contextProfile,
      inContext,
    }));
  }

  const { appliedPolicies: tournamentAppliedPolicies } = getAppliedPolicies({
    tournamentRecord,
  });

  const additionalContext: { [key: string]: unknown } = {
    ...context,
    tournamentId,
    indoorOutDoor: tournamentRecord.indoorOutdoor,
    surfaceCategory: tournamentRecord.surfaceCategory,
    endDate: tournamentRecord.endDate,
  };

  const contextContent = getContextContent({
    policyDefinitions,
    tournamentRecord,
    contextProfile,
  });

  const matchUps = events
    .flatMap((event) => {
      additionalContext.eventDrawsCount = event.drawDefinitions?.length ?? 0;

      return (
        allEventMatchUps({
          context: additionalContext,
          scheduleVisibilityFilters,
          hydrationCache,
          tournamentAppliedPolicies,
          participantsProfile,
          afterRecoveryTimes,
          policyDefinitions,
          tournamentRecord,
          usePublishState,
          contextContent,
          hydrateParticipants: hydrateSideParticipants,
          contextFilters,
          contextProfile,
          matchUpFilters,
          participantMap,
          nextMatchUps,
          participants,
          inContext,
          event,
        }).matchUps ?? []
      );
    })
    .concat(...getStandaloneMatchUps({ tournamentRecord, matchUpFilters, contextFilters, inContext }));

  const returned = returnableParticipants(params, participants);
  return returned ? { matchUps, participants: returned } : { matchUps };
}

/**
 * matchUps on the tournamentRecord have no drawPositions and no structureId/drawId/eventId/tournamentId
 * (they're standalone matchUps, not inside a structure). The cast acknowledges that the merged array is a
 * mix of HydratedMatchUp[] (from the per-event hydration above) and base MatchUp[]; downstream consumers
 * that rely on hydrated fields must check `matchUp.structureId` first.
 *
 * They pass through the same boundary as drawn matchUps: the same filters, and when `inContext` a copy
 * with check-in attribution stripped (D-PRIV). Without `inContext` the stored objects are returned, as
 * they are for drawn matchUps, because mutations read this list to find the matchUps they edit.
 */
function getStandaloneMatchUps(params: {
  matchUpFilters?: MatchUpFilters;
  contextFilters?: MatchUpFilters;
  tournamentRecord: Tournament;
  inContext?: boolean;
}): HydratedMatchUp[] {
  const { tournamentRecord, matchUpFilters, contextFilters, inContext } = params;
  let matchUps = (tournamentRecord.matchUps ?? []) as HydratedMatchUp[];
  if (!matchUps.length) return matchUps;

  // a filter scoped to events, draws or structures selects none of them: a standalone matchUp belongs to none
  if (scopesStructures(matchUpFilters) || scopesStructures(contextFilters)) return [];

  if (matchUpFilters) matchUps = filterMatchUps({ ...matchUpFilters, matchUps });
  if (contextFilters) matchUps = filterMatchUps({ processContext: true, ...contextFilters, matchUps });
  if (!inContext) return matchUps;

  return (stripCheckInAttribution(matchUps.map((matchUp) => makeDeepCopy(matchUp, true, true))) ??
    []) as HydratedMatchUp[];
}

function scopesStructures(filters?: MatchUpFilters): boolean {
  return [filters?.eventIds, filters?.drawIds, filters?.structureIds].some(
    (ids) => Array.isArray(ids) && ids.some(Boolean),
  );
}
