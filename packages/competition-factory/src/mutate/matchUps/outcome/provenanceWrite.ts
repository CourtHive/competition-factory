import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { OutcomeOp } from './ops';
import type { MatchUp, SideExitProvenance } from '@Types/tournamentTypes';

export function unmigratedProvenanceRefusal(matchUp?: MatchUp) {
  if (hasPositionalReceipts(matchUp)) {
    return {
      error: INVALID_VALUES,
      info: 'The matchUp has unmigrated sideExitProvenance. Migrate it or pass force: true.',
    };
  }
  return undefined;
}

export function unverifiedFeederRefusal(receipts?: SideExitProvenance) {
  if (receipts && (Object.hasOwn(receipts, '1') || Object.hasOwn(receipts, '2'))) {
    return { error: INVALID_VALUES, info: 'The receiving feeder for the new sideExitProvenance cannot be verified.' };
  }
  return undefined;
}

/** Only writes carrying a new or replaced receipt need an edge. Clearing a receipt never creates one. */
function writtenReceipts(op: OutcomeOp) {
  switch (op.op) {
    case 'replaceMatchUp':
      return op.matchUp.sideExitProvenance;
    case 'setMatchUpDrawPositions':
      return op.placementOrigin;
    case 'mergeSideExitProvenance':
    case 'setSideExitProvenance':
      return op.provenance;
    default:
      return undefined;
  }
}

function* writtenMatchUps(op: OutcomeOp) {
  if (op.op === 'withdrawBye') {
    yield* op.clearedWinnerIds ?? [];
  } else if (op.op === 'stampUpdatedAt') {
    if (op.entity === 'matchUp') yield op.id;
  } else if ('matchUpId' in op && op.matchUpId && (op.op !== 'assignBye' || op.clearsDisplacedPosition)) {
    yield op.matchUpId;
  }
}

export function plannedProvenanceRefusal(
  ops: OutcomeOp[],
  stored: ReadonlyMap<string, MatchUp>,
  refuseUnmigrated: boolean,
) {
  for (const op of ops) {
    if (refuseUnmigrated) {
      for (const id of writtenMatchUps(op)) {
        const refusal = unmigratedProvenanceRefusal(stored.get(id));
        if (refusal) return refusal;
      }
    }
    const unverified = unverifiedFeederRefusal(writtenReceipts(op));
    if (unverified) return unverified;
  }
  return undefined;
}
