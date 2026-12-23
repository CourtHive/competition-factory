import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';

// types
import type { DrawDefinition, Event, MatchUp, Structure } from '@Types/tournamentTypes';

/** A dual with no result can return to its inherited format. Keep a format
 * supplied on the dual when it differs from the one its parent provides. */
export function inheritsTieFormat({
  matchUp,
  ...parents
}: {
  drawDefinition: DrawDefinition;
  structure?: Structure;
  matchUp: MatchUp;
  event?: Event;
}): boolean {
  if (!matchUp.tieFormat && !matchUp.tieFormatId) return false;
  const current = resolveTieFormat({ ...parents, matchUp }).tieFormat;
  const inherited = resolveTieFormat(parents).tieFormat;
  return !!current && !!inherited && JSON.stringify(current) === JSON.stringify(inherited);
}

export function clearInheritedTieFormat(params: Parameters<typeof inheritsTieFormat>[0]) {
  if (inheritsTieFormat(params)) dropInheritedTieFormat(params.matchUp);
}

export function dropInheritedTieFormat(matchUp: MatchUp) {
  delete matchUp.tieFormatId;
  delete matchUp.tieFormat;
}
