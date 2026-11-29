import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { OutcomeOp } from './ops';
import type { MatchUp } from '@Types/tournamentTypes';

export function unmigratedProvenanceRefusal(matchUp?: MatchUp) {
  if (hasPositionalReceipts(matchUp)) {
    return {
      error: INVALID_VALUES,
      info: 'The matchUp has unmigrated sideExitProvenance. Migrate it or pass force: true.',
    };
  }
  return undefined;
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

export function plannedProvenanceRefusal(ops: OutcomeOp[], stored: ReadonlyMap<string, MatchUp>) {
  for (const op of ops) {
    for (const id of writtenMatchUps(op)) {
      const refusal = unmigratedProvenanceRefusal(stored.get(id));
      if (refusal) return refusal;
    }
  }
  return undefined;
}
