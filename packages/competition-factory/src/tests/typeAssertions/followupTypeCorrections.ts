/** Compiler assertions for 8.0.0 published-type corrections that now describe what the runtime returns; imported by nothing. */
import type { getRoundRobinGroupMatchUps } from '@Helpers/drawTopology/roundRobin/roundRobinGroups';
import type { getDrawTypeCoercion } from '@Generators/drawDefinitions/getDrawTypeCoercion';
import type { bulkUpdatePublishedEventIds } from '@Query/event/bulkUpdatePublishedEventIds';
import type { getTournamentRecord } from '@Global/state/syncGlobalState';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import type { GenerateDrawDefinitionArgs, GroupsMatchUpsResult } from '@Types/factoryTypes';
import type { DrawDefinition, MatchUp, Tournament } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

type Grouped = NonNullable<GroupsMatchUpsResult['completedMatchUps']>[number];

export type FollowupTypeCorrections = [
  // a per-draw-type coercion threshold is a number, returned as the policy holds it
  Assert<Equal<ReturnType<typeof getDrawTypeCoercion>, boolean | number>>,
  Assert<Equal<GenerateDrawDefinitionArgs['drawTypeCoercion'], boolean | number | undefined>>,
  // the published map is keyed by eventId and holds that event's drawIds
  Assert<
    Equal<
      ReturnType<typeof bulkUpdatePublishedEventIds>['eventIdPublishedDrawIdsMap'],
      Record<string, string[]> | undefined
    >
  >,
  // a group's matchUps are drawPosition pairs
  Assert<Equal<NonNullable<ReturnType<typeof getRoundRobinGroupMatchUps>['groupMatchUps']>[number], number[]>>,
  // an unknown tournamentId finds no record
  Assert<Equal<ReturnType<typeof getTournamentRecord>, Tournament | undefined>>,
  // without inContext: true, the stored matchUp, which has none of the hydrated parent ids
  Assert<Equal<ReturnType<typeof findDrawMatchUp>['matchUp'], MatchUp | undefined>>,
  // a raw read returns stored matchUps: the parent ids are present only in context
  Assert<Equal<Grouped['drawId'], string | undefined>>,
  Assert<Equal<Grouped['structureId'], string | undefined>>,
  Assert<Equal<Grouped['eventId'], string | undefined>>,
  Assert<Equal<Grouped['tournamentId'], string | undefined>>,
];

/** Uncalled: tsc checks which overload each call selects. */
export function findDrawMatchUpCallSites(drawDefinition: DrawDefinition) {
  const { matchUp } = findDrawMatchUp({ drawDefinition, matchUpId: 'M1', inContext: true });
  const inContextAssertion: Assert<Equal<typeof matchUp, HydratedMatchUp | undefined>> = true;
  return [matchUp, inContextAssertion];
}
