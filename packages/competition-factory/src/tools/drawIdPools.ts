// constants and types
import { INSUFFICIENT_UUIDS, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ErrorType } from '@Constants/errorConditionConstants';

/**
 * The caller-supplied id pools a draw generation draws from, one per kind of id, so a mutation executed on both client
 * and server mints the same ids. Each pool is optional: absent, that kind is minted as before. Collection ids come from
 * the separate `tieFormatUuids` pool, which tieFormat normalization (`checkTieFormat`) reads.
 *
 * - `structureUuids`: one id for every structure the generation creates (a structureId the generation derives from
 *   `idPrefix` or `isMock`, or one the caller names, takes none)
 * - `matchUpUuids`: one id for every matchUp the generation creates, the tieMatchUps of a TEAM draw included (a
 *   matchUpId derived from `idPrefix` takes none)
 *
 * Ids are taken from the END of each pool (`pop`). The caller's arrays are copied, never consumed.
 */
export type DrawIdPools = {
  structureUuids?: string[];
  matchUpUuids?: string[];
};

type PoolName = keyof DrawIdPools;
type ContextName = PoolName | 'tieFormatUuids';
type PoolShortfall = { supplied: number; required: number; shortfall: number };

/** a refusal of the pools: `context` is keyed by the pool refused, never an open record */
export type DrawIdPoolsRefusal = {
  context?: { [name in ContextName]?: unknown };
  error: ErrorType;
  info: string;
};
type IdKind = 'structure' | 'matchUp';

type Pool = {
  name: PoolName;
  ids: string[];
  supplied: number;
  shortfall: number;
  // the pool's ids taken and not released, and the placeholders answered for want of one
  takenIds: Set<string>;
  placeholders: Set<string>;
  placeholderCount: number;
};
type Scope = Partial<Record<IdKind, Pool>>;

const POOL_NAMES: Record<IdKind, PoolName> = { structure: 'structureUuids', matchUp: 'matchUpUuids' };

// The pools of the draw generation running now. Generation is synchronous, so one scope is current at a time; a
// generation nested in another (playoffs or qualifying added by generateDrawDefinition) supplies no pools of its own
// and draws from the enclosing generation's.
let scope: Scope | undefined;

/**
 * The next id of `kind` from the current generation's pool, or `undefined` when no pool of that kind was supplied, in
 * which case the caller mints as it always has. A supplied pool that is exhausted is counted short and answered with a
 * placeholder that never reaches a record: the generation that opened the pool refuses with INSUFFICIENT_UUIDS before
 * anything is written. The placeholder is not minted: it draws nothing from the random source.
 */
export function takePooledId(kind: IdKind): string | undefined {
  const pool = scope?.[kind];
  if (!pool) return undefined;
  const id = pool.ids.pop();
  if (id !== undefined) {
    pool.takenIds.add(id);
    return id;
  }
  pool.shortfall += 1;
  pool.placeholderCount += 1;
  const placeholder = `${pool.name}-exhausted-${pool.placeholderCount}`;
  pool.placeholders.add(placeholder);
  return placeholder;
}

/**
 * Gives back the ids of matchUps a generator built and then discarded (an elimination tree trimmed to the rounds a
 * qualifying structure or playoff plays), so a pool is sized by the matchUps the draw holds. The ids return to the end
 * of the pool, the next to be taken. Without a pool it does nothing: minted ids are not reused, so a generation with no
 * pool draws on the random source exactly as before.
 */
export function releasePooledIds(kind: IdKind, ids: string[]) {
  const pool = scope?.[kind];
  if (!pool) return;
  for (const id of [...ids].reverse()) {
    if (pool.takenIds.delete(id)) {
      pool.ids.push(id);
    } else if (pool.placeholders.delete(id)) {
      pool.shortfall -= 1;
    }
  }
}

/**
 * `uuids` once fed structure, matchUp and collection ids from one pool, so its size could not say how many of each a
 * draw needed, and generation minted when it ran dry. It is refused rather than read as any one of the pools.
 */
export function drawIdPoolsRefusal(params: {
  structureUuids?: unknown;
  matchUpUuids?: unknown;
  tieFormatUuids?: unknown;
  uuids?: unknown;
}): DrawIdPoolsRefusal | undefined {
  if (params?.uuids !== undefined)
    return {
      error: INVALID_VALUES,
      info: 'draw generation does not accept uuids: pass structureUuids, matchUpUuids and tieFormatUuids',
    };

  // an id is one entity's: repeated within a pool or across pools, two entities would share it
  const seen = new Set<string>();
  for (const name of ['structureUuids', 'matchUpUuids', 'tieFormatUuids'] as const) {
    const pool = params?.[name];
    if (pool === undefined) continue;
    if (!Array.isArray(pool) || pool.some((id) => typeof id !== 'string' || !id))
      return poolRefusal(name, pool, `${name} must be an array of non-empty strings`);
    for (const id of pool) {
      if (seen.has(id)) return poolRefusal(name, id, `${name} repeats an id`);
      seen.add(id);
    }
  }

  return undefined;
}

function poolRefusal(name: ContextName, value: unknown, info: string): DrawIdPoolsRefusal {
  const context: DrawIdPoolsRefusal['context'] = {};
  context[name] = value;
  return { error: INVALID_VALUES, info, context };
}

/**
 * Runs a draw generation with the caller's pools current. Each pool is checked once generation has finished, which is
 * before the caller attaches anything: a pool shorter than the ids the generation took refuses with INSUFFICIENT_UUIDS,
 * the context naming each short pool with the ids supplied and required. With no pool supplied `generate` runs as it
 * always has, inside any enclosing generation's pools.
 */
export function withDrawIdPools<T extends { error?: ErrorType }>(
  pools: DrawIdPools,
  generate: () => T,
): T | DrawIdPoolsRefusal {
  const opened: Scope = {};
  for (const kind of ['structure', 'matchUp'] as const) {
    const ids = pools?.[POOL_NAMES[kind]];
    if (ids)
      opened[kind] = {
        name: POOL_NAMES[kind],
        placeholders: new Set(),
        supplied: ids.length,
        takenIds: new Set(),
        ids: [...ids],
        shortfall: 0,
        placeholderCount: 0,
      };
  }
  if (!opened.structure && !opened.matchUp) return generate();

  const enclosing = scope;
  scope = { ...enclosing, ...opened };
  let result: T;
  try {
    result = generate();
  } finally {
    scope = enclosing;
  }
  if (result.error) return result;

  const short = Object.values(opened).filter((pool) => pool.shortfall);
  if (!short.length) return result;

  const context: { [name in PoolName]?: PoolShortfall } = {};
  for (const { name, supplied, shortfall } of short)
    context[name] = { supplied, required: supplied + shortfall, shortfall };
  return {
    error: INSUFFICIENT_UUIDS,
    info: `${short.map(({ name }) => name).join(' and ')} too short for the draw generated`,
    context,
  };
}

/** the ids of `built` matchUps that `kept` leaves out, in the order they were built */
export function discardedIds(built: { matchUpId: string }[], kept: { matchUpId: string }[]): string[] {
  const keptIds = new Set(kept.map(({ matchUpId }) => matchUpId));
  return built.map(({ matchUpId }) => matchUpId).filter((matchUpId) => !keptIds.has(matchUpId));
}
