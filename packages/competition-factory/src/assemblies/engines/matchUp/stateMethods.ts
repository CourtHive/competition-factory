import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { INVALID_OBJECT, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { MatchUp } from '@Types/tournamentTypes';

type MatchUpArg = {
  [key: string | number | symbol]: unknown;
} & MatchUp;

// TASK: add verify/validate structure as option in setState

let keyedMatchUps: Record<string, MatchUpArg> = {};
let matchUpId: string | undefined;

export function setState(value: MatchUpArg, deepCopyOption = true) {
  if (!value) return { error: MISSING_VALUE };
  if (typeof value !== 'object') return { error: INVALID_OBJECT };

  if (value.matchUpId) {
    const selectedId = value.matchUpId;
    matchUpId = selectedId;
    keyedMatchUps[selectedId] = deepCopyOption ? makeDeepCopy(value) : value;
  } else {
    // a collection, as a list or an ID map: every entry is checked before any is stored, a new collection replaces the
    // stored one, and its first match (list order, or the map's insertion order) is selected. An entry without a
    // matchUpId is skipped, as before; one that is not an object is refused
    const items: MatchUpArg[] = Array.isArray(value) ? [...value] : (Object.values(value) as MatchUpArg[]);
    if (items.some((item) => !item || typeof item !== 'object')) return { error: INVALID_OBJECT };
    storeMatchUpItems(items, deepCopyOption);
  }

  return deepCopyOption ? makeDeepCopy(value) : value;
}

function storeMatchUpItems(items: MatchUpArg[], deepCopyOption: boolean) {
  const keyed = items.filter((m) => m.matchUpId);
  keyedMatchUps = {};
  matchUpId = keyed[0]?.matchUpId;
  for (const m of keyed) keyedMatchUps[m.matchUpId] = deepCopyOption ? makeDeepCopy(m) : m;
}

// no selection reads nothing (the stored map is keyed by matchUpId, so no entry is keyed by an absent one)
function selectedMatchUp(): MatchUpArg | undefined {
  return matchUpId === undefined ? undefined : keyedMatchUps[matchUpId];
}

export function getMatchUp() {
  return selectedMatchUp();
}

export function getMatchUps() {
  return Object.values(keyedMatchUps);
}

export function reset() {
  matchUpId = undefined;
  keyedMatchUps = {};
}

export function getState(params?: { convertExtensions?: boolean; removeExtensions?: boolean } | null) {
  return makeDeepCopy(selectedMatchUp(), params?.convertExtensions, false, params?.removeExtensions);
}
