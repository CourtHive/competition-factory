import { applyUnit, planUnit, type PlacementRecords, type UnitRun } from './plan/recordedUnit';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { changedOwnState, drawMatchUps } from './plan/recordedDiff';
import { MATCHUP_CHILDREN } from './ops';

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

/** A forced write judges the incoming result without interpreting positional receipts. The unit recorder
 * commits only the entities the call writes. A read of a legacy receipt on another match never migrates it. */
export function forceProvenanceWrite<T extends PlacementRecords>({
  records,
  matchUpId,
  run,
}: {
  records: T;
  matchUpId?: string;
  run: UnitRun<T>;
}) {
  const planned = planUnit({
    // A forced hand placement uses the same notice-producing writer as an ordinary placement.
    commitWithWriter: matchUpId === undefined,
    returnStoredObjects: true,
    checkWrittenReceipts: 'new',
    records,
    matchUpId,
    run: (target) => {
      const restore = drawMatchUps(target.drawDefinition)
        .map((matchUp) => prepareMatchUp(matchUp, matchUpId))
        .filter((restoreReceipt) => restoreReceipt !== undefined);
      let accepted = false;
      try {
        const result = run(target);
        accepted = !!result.success;
        return result;
      } finally {
        for (const restoreReceipt of restore) restoreReceipt(accepted);
      }
    },
  });
  return 'refused' in planned ? planned.refused : applyUnit(planned, true);
}
