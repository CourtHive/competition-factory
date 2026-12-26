import { scheduledMatchUpDate } from '@Query/matchUp/scheduledMatchUpDate';
import { matchUpAssignedCourtId } from '@Query/matchUp/courtAssignment';
import { matchUpCourtOrder } from '@Query/matchUp/courtOrder';
import { getCapturedStamps } from '@Global/state/globalState';

// types
import type { MatchUp } from '@Types/tournamentTypes';

/** Where a matchUp sits on one day's court grid; any part may be absent. */
export type CourtRowPosition = { scheduledDate?: string; courtId?: string; courtOrder?: number };

/** A matchUp whose grid position an engine call wrote: where it was before the first write, and the order of writes. */
export type CourtRowWrite = { before: CourtRowPosition; seq: number };

// the attributes that place a matchUp on a court row
const ROW_ATTRIBUTES = new Set(['scheduledDate', 'courtId', 'courtOrder']);

/**
 * One ledger per outer engine call, keyed by that call's stamp ledger (tools/clock.ts opens it with the captured
 * instant, and an async provider scopes it per request). Nothing is noted outside an engine call, and a provider
 * without the stamp hooks notes nothing.
 */
const ledgers = new WeakMap<object, Map<string, CourtRowWrite>>();

export function readCourtRowPosition(matchUp: MatchUp): CourtRowPosition {
  const { scheduledDate } = scheduledMatchUpDate({ matchUp }) as { scheduledDate?: string };
  const { courtId } = matchUpAssignedCourtId({ matchUp }) as { courtId?: string };
  const { courtOrder } = matchUpCourtOrder({ matchUp }) as { courtOrder?: number | string };
  const order = Number(courtOrder);
  return {
    scheduledDate: scheduledDate || undefined,
    courtId: courtId || undefined,
    courtOrder: Number.isInteger(order) && order > 0 ? order : undefined,
  };
}

/**
 * Called by the first-class schedule writer before it writes `attribute` on `element`. The first write to a matchUp's
 * date, court or court order in an engine call records where the matchUp stood; later writes keep that record.
 * The element may be a working copy of the stored matchUp: it is identified by its matchUpId.
 */
export function noteCourtRowWrite(element: object, scheduleObject: string, attribute: string) {
  if (scheduleObject !== 'schedule' || !ROW_ATTRIBUTES.has(attribute)) return;
  const matchUp = element as MatchUp; // the schedule object is a matchUp's; one without a matchUpId is not noted
  const matchUpId = matchUp.matchUpId;
  const stamps = getCapturedStamps();
  if (typeof matchUpId !== 'string' || !stamps) return;
  let ledger = ledgers.get(stamps);
  if (!ledger) {
    ledger = new Map();
    ledgers.set(stamps, ledger);
  }
  if (!ledger.has(matchUpId)) ledger.set(matchUpId, { before: readCourtRowPosition(matchUp), seq: ledger.size });
}

/** The engine call's ledger, removed: writes made while settling are not noted again. */
export function takeCourtRowLedger(): Map<string, CourtRowWrite> | undefined {
  const stamps = getCapturedStamps();
  if (!stamps) return undefined;
  const ledger = ledgers.get(stamps);
  ledgers.delete(stamps);
  return ledger;
}
