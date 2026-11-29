import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { defined } from '@Tests/helpers/defined';
import { ASSIGN_COURT, ASSIGN_VENUE, COURT_ORDER, SCHEDULED_DATE, SCHEDULED_TIME } from '@Constants/timeItemConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { LEGACY, NATIVE, type SchemaWriteMode } from '@Constants/schemaWriteModeConstants';

const placementFields = [
  ['scheduledDate', SCHEDULED_DATE],
  ['scheduledTime', SCHEDULED_TIME],
  ['courtId', ASSIGN_COURT],
  ['venueId', ASSIGN_VENUE],
  ['courtOrder', COURT_ORDER],
] as const;

/** Store a fixture's existing placement in the representation used by older releases. */
export function storePlacement(record: Tournament, drawId: string, matchUpId: string, shape: SchemaWriteMode) {
  if (shape === NATIVE) return;
  const draw = defined(
    record.events?.flatMap((event) => event.drawDefinitions ?? []).find((draw) => draw.drawId === drawId),
  );
  const matchUp = defined(findDrawMatchUp({ drawDefinition: draw, matchUpId }).matchUp);
  const schedule = defined(matchUp.schedule);
  for (const [field, itemType] of placementFields) {
    const itemValue = schedule[field];
    if (itemValue === undefined) continue;
    (matchUp.timeItems ??= []).push({ itemType, itemValue });
    if (shape === LEGACY) delete schedule[field];
  }
}
