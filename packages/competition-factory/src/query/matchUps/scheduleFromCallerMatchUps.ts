import { bucketStructureMatchUps } from '@Query/structure/getStructureMatchUps';
import { matchUpsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { filterMatchUps } from '@Query/filterMatchUps';

// types
import type { MatchUp, Structure } from '@Types/tournamentTypes';
import type { MatchUpFilters, TournamentRecords } from '@Types/factoryTypes';
import type { HeldMatchUp, HydratedMatchUp } from '@Types/hydrated';

type CallerMatchUpsArgs = {
  policyDefinitions?: unknown;
  usePublishState?: boolean;
  contextFilters?: MatchUpFilters;
  contextProfile?: unknown;
  hydrateParticipants?: boolean;
  alwaysReturnCompleted?: boolean;
  nextMatchUps?: boolean;
  matchUps?: HeldMatchUp[];
};

/**
 * Whether a schedule read may use the matchUps its caller already holds (`matchUps`, read `{ inContext: true }` from
 * the same records) instead of hydrating them. Only for the plain read a scheduling client makes: policies, publish
 * state, context filters and profiles, participant hydration, `alwaysReturnCompleted` and `nextMatchUps` shape the hydration
 * itself, so a read asking for any of them reads as before.
 */
export function canUseCallerMatchUps(params: CallerMatchUpsArgs): boolean {
  return (
    Array.isArray(params.matchUps) &&
    !params.policyDefinitions &&
    !params.usePublishState &&
    !params.contextFilters &&
    !params.contextProfile &&
    !params.hydrateParticipants &&
    !params.alwaysReturnCompleted &&
    !params.nextMatchUps
  );
}

type Buckets = {
  abandonedMatchUps: HydratedMatchUp[];
  completedMatchUps: HydratedMatchUp[];
  upcomingMatchUps: HydratedMatchUp[];
  pendingMatchUps: HydratedMatchUp[];
  byeMatchUps: HydratedMatchUp[];
};

/**
 * The caller's matchUps in the groups a competition read gives (abandoned, completed, upcoming, pending, BYE), in its
 * order: tournament, event, draw, top-level structure, each structure bucketed by `bucketStructureMatchUps` as the
 * hydrating read buckets it. A round robin group's matchUps go with their container, as the read takes them. Within a
 * structure the caller's matchUps are first put back in the structure's own order: a list read with other grouping
 * (`allCompetitionMatchUps` does not require participants) holds them in another.
 *
 * Undefined when the caller's matchUps do not cover the records (a structure holding a different number of matchUps
 * than the record stores: a tournament, draw or matchUp missing or extra), so the read hydrates instead of laying out
 * an incomplete schedule.
 */
export function groupCallerMatchUps({
  tournamentRecords,
  matchUpFilters,
  matchUps,
}: {
  tournamentRecords: TournamentRecords;
  matchUpFilters?: MatchUpFilters;
  matchUps: HydratedMatchUp[];
}): Buckets | undefined {
  const byStructure = new Map<string, HydratedMatchUp[]>();
  for (const matchUp of matchUps) {
    const structureId = matchUp.containerStructureId ?? matchUp.structureId;
    if (!structureId) return undefined;
    const list = byStructure.get(structureId);
    if (list) list.push(matchUp);
    else byStructure.set(structureId, [matchUp]);
  }

  const buckets: Buckets = {
    abandonedMatchUps: [],
    completedMatchUps: [],
    upcomingMatchUps: [],
    pendingMatchUps: [],
    byeMatchUps: [],
  };
  let covered = 0;
  for (const structure of recordStructures(tournamentRecords)) {
    const held = byStructure.get(structure.structureId) ?? [];
    const order = structureOrder(structure);
    if (held.length !== order.size) return undefined;
    covered += held.length;
    if (held.length) addStructureBuckets({ buckets, structure, order, held, matchUpFilters });
  }
  // every held matchUp belongs to a structure of these records, each once
  return covered === matchUps.length ? buckets : undefined;
}

/** Every top-level structure of the records, in the order a competition read takes them. */
function* recordStructures(tournamentRecords: TournamentRecords): Generator<Structure> {
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    for (const event of tournamentRecord.events ?? []) {
      for (const drawDefinition of event.drawDefinitions ?? []) {
        yield* drawDefinition.structures ?? [];
      }
    }
  }
}

/** One structure's held matchUps, in its order and filtered, added to the buckets as the hydrating read buckets them. */
function addStructureBuckets({
  matchUpFilters,
  structure,
  buckets,
  order,
  held,
}: {
  matchUpFilters?: MatchUpFilters;
  order: Map<string, number>;
  held: HydratedMatchUp[];
  structure: Structure;
  buckets: Buckets;
}) {
  const inOrder = [...held].sort((a, b) => order.get(a.matchUpId)! - order.get(b.matchUpId)!);
  const filtered = matchUpFilters
    ? (filterMatchUps({ matchUps: inOrder, ...matchUpFilters }) as HydratedMatchUp[])
    : inOrder;
  if (!filtered.length) return;
  const bucketed = bucketStructureMatchUps({ matchUps: filtered, matchUpFilters, structure });
  buckets.abandonedMatchUps.push(...bucketed.abandonedMatchUps);
  buckets.completedMatchUps.push(...bucketed.completedMatchUps);
  buckets.upcomingMatchUps.push(...bucketed.upcomingMatchUps);
  buckets.pendingMatchUps.push(...bucketed.pendingMatchUps);
  buckets.byeMatchUps.push(...bucketed.byeMatchUps);
}

/**
 * A structure's matchUps by their place in the order its read takes them: its own, then each round robin group's,
 * then the collection matchUps of each team matchUp in turn.
 */
function structureOrder(structure: Structure): Map<string, number> {
  const stored: MatchUp[] = (matchUpsOf(structure) ?? []).concat(
    ...(structuresOf(structure) ?? []).map((item) => matchUpsOf(item) ?? []),
  );
  const withCollections = stored.concat(...stored.map((matchUp) => matchUp.tieMatchUps ?? []));
  return new Map(withCollections.map((matchUp, index) => [matchUp.matchUpId, index]));
}
