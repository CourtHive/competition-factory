import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { changedOwnState, drawMatchUps } from './plan/recordedDiff';
import { MATCHUP_CHILDREN } from './ops';

// types
import type { PlacementRecords, UnitRun } from './plan/recordedUnit';
import type { MatchUp } from '@Types/tournamentTypes';

/** The temporary undefined value keeps the key's place on an untouched record. */
function prepareMatchUp(matchUp: MatchUp, sourceId?: string) {
  const original = matchUp.sideExitProvenance;
  if (!original || !hasPositionalReceipts(matchUp)) return undefined;
  const current = Object.fromEntries(Object.entries(original).filter(([key]) => key !== '1' && key !== '2'));
  matchUp.sideExitProvenance = Object.keys(current).length ? current : undefined;
  const changed = changedOwnState(matchUp, MATCHUP_CHILDREN);
  return (accepted: boolean) => {
    if (!accepted || (matchUp.matchUpId !== sourceId && !changed())) matchUp.sideExitProvenance = original;
    else if (matchUp.sideExitProvenance === undefined) delete matchUp.sideExitProvenance;
  };
}

/** The ordinary outcome and placement planners already check refusals before committing.
 * Force changes only the receipts they can read. Keep the original object and key order
 * for every unmodified match, and restore all receipts if the planner refuses. */
export function forceProvenanceWrite<T extends PlacementRecords>({
  records,
  matchUpId,
  run,
}: {
  records: T;
  matchUpId?: string;
  run: UnitRun<T>;
}) {
  const restore: ((accepted: boolean) => void)[] = [];
  let accepted = false;
  try {
    for (const matchUp of drawMatchUps(records.drawDefinition)) {
      const restoreReceipt = prepareMatchUp(matchUp, matchUpId);
      if (restoreReceipt) restore.push(restoreReceipt);
    }
    const result = run(records);
    accepted = !!result.success;
    return result;
  } finally {
    for (const restoreReceipt of restore) restoreReceipt(accepted);
  }
}
