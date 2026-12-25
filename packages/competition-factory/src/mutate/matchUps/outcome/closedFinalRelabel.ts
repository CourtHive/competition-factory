import { isDoubleExit } from '@Validators/isExit';

// constants and types
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';

// Withdrawal removes the receipts that identify the closed paths before
// the replacement arrives. Remember their owners for this draw's write
// only. A recording works on a different draw from the live one.
const relabelling = new WeakMap<DrawDefinition, Set<string>>();

export function relabelsClosedPath(draw?: DrawDefinition, matchUpId?: string): boolean {
  return !!draw && !!matchUpId && !!relabelling.get(draw)?.has(matchUpId);
}

export function withClosedFinalRelabel<T>(
  draw: DrawDefinition,
  matches: MatchUp[],
  closedFinals: Set<string>,
  matchUpId: string,
  status: string,
  write: () => T,
): T {
  const source = matches.find((match) => match.matchUpId === matchUpId);
  if (!source || !isDoubleExit(source.matchUpStatus) || source.matchUpStatus === status) return write();
  const final = matches.find(
    (match) =>
      closedFinals.has(match.matchUpId) &&
      isDoubleExit(match.matchUpStatus) &&
      (match === source || Object.values(match.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === matchUpId)),
  );
  if (!final) return write();

  const ids = new Set([matchUpId, final.matchUpId]);
  if (source.loserMatchUpId) ids.add(source.loserMatchUpId);
  if (final.winnerMatchUpId === final.loserMatchUpId && final.winnerMatchUpId) ids.add(final.winnerMatchUpId);
  const previous = relabelling.get(draw);
  relabelling.set(draw, ids);
  try {
    return write();
  } finally {
    if (previous) relabelling.set(draw, previous);
    else relabelling.delete(draw);
  }
}
