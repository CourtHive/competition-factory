import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import type { MatchUp, SideExitProvenance } from '@Types/tournamentTypes';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { OutcomeOp } from './ops';

export function unmigratedProvenanceRefusal(matchUp?: MatchUp) {
  if (hasPositionalReceipts(matchUp)) {
    return {
      error: INVALID_VALUES,
      info: 'The matchUp has unmigrated sideExitProvenance. Migrate it or pass force: true.',
    };
  }
  return undefined;
}

export function unverifiedFeederRefusal(
  receipts: SideExitProvenance | undefined,
  receiverId: string,
  matchUps: () => Iterable<MatchUp>,
) {
  if (!receipts || (!Object.hasOwn(receipts, '1') && !Object.hasOwn(receipts, '2'))) return undefined;
  return feederConflict(receiverId, matchUps());
}

export function feederConflict(receiverId: string, matches: Iterable<MatchUp>) {
  const feeders: string[] = [];
  for (const matchUp of matches) {
    if (matchUp.winnerMatchUpId === receiverId || matchUp.loserMatchUpId === receiverId)
      feeders.push(matchUp.matchUpId);
  }
  const conflict = feeders.length ? ` Incoming feeders: ${feeders.sort().join(', ')}.` : '';
  return {
    error: INVALID_VALUES,
    info: `The receiving feeder for matchUp ${receiverId} cannot be verified.${conflict}`,
  };
}

export function changedProvenanceRefusal(
  changedMatchUps: Iterable<MatchUp>,
  originals: ReadonlyMap<string, MatchUp> | undefined,
  matchUps: () => Iterable<MatchUp>,
) {
  let unverified: MatchUp | undefined;
  for (const changed of changedMatchUps) {
    const refusal = unmigratedProvenanceRefusal(originals?.get(changed.matchUpId));
    if (refusal) return refusal;
    if (!unverified && hasPositionalReceipts(changed)) unverified = changed;
  }
  return unverified && unverifiedFeederRefusal(unverified.sideExitProvenance, unverified.matchUpId, matchUps);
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
  const matchUps = () => stored.values();
  if (refuseUnmigrated) {
    for (const op of ops) {
      for (const id of writtenMatchUps(op)) {
        const refusal = unmigratedProvenanceRefusal(stored.get(id));
        if (refusal) return refusal;
      }
    }
  }
  for (const op of ops) {
    if ('matchUpId' in op && op.matchUpId) {
      const unverified = unverifiedFeederRefusal(writtenReceipts(op), op.matchUpId, matchUps);
      if (unverified) return unverified;
    }
  }
  return undefined;
}
