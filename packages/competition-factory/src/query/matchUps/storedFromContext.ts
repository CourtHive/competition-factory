import type { MatchUpFilters } from '@Types/factoryTypes';
import type { MatchUp } from '@Types/tournamentTypes';

// the context filters a stored matchUp answers without hydration: its structure names the stage and stage sequence
const STRUCTURE_ANSWERED_CONTEXT_FILTERS = new Set(['stages', 'stageSequences']);

/**
 * Whether the filters select by what only a hydrated matchUp carries: its readiness, the participants on its sides,
 * or any context filter its structure cannot answer. Such a read is filtered in context whatever the caller asked for;
 * `storedMatchUpsOf` then returns the stored matchUps it selected when the caller asked for no context.
 */
export function filtersNeedContext({
  matchUpFilters,
  contextFilters,
}: {
  matchUpFilters?: MatchUpFilters;
  contextFilters?: MatchUpFilters;
}): boolean {
  if (matchUpFilters?.readyToScore || matchUpFilters?.hasParticipantsCount) return true;
  return Object.entries(contextFilters ?? {}).some(
    ([key, value]) => value !== undefined && !STRUCTURE_ANSWERED_CONTEXT_FILTERS.has(key),
  );
}

/**
 * The stored matchUps that hydrated matchUps were read from, in the same order. `stored` holds every matchUp the
 * hydrated ones were copied from (a structure's or a draw's stored matchUps; each dual's lines are taken from it),
 * so each is found.
 */
export function storedMatchUpsOf(hydrated: MatchUp[], stored: MatchUp[]): MatchUp[] {
  const storedById = new Map(
    stored
      .flatMap((matchUp) => [matchUp, ...(matchUp.tieMatchUps ?? [])])
      .map((matchUp) => [matchUp.matchUpId, matchUp]),
  );
  return hydrated.flatMap(({ matchUpId }) => storedById.get(matchUpId) ?? []);
}
