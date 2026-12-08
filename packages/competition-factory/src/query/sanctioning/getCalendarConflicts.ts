import { extractDate } from '@Tools/plainDate';

// Constants
import { MISSING_SANCTIONING_RECORD } from '@Constants/sanctioningConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { TierClassification } from '@Types/tournamentTypes';
import type {
  TournamentProposal,
  SanctioningRecord,
  CalendarContext,
  CalendarEvent,
  CalendarRules,
  Coordinates,
} from '@Types/sanctioningTypes';

function eventLabel(event: CalendarEvent): string {
  return event.tournamentName ?? event.sanctioningId ?? 'existing event';
}

/**
 * Whether two tiers are the same rung of the same ladder — used to decide if a proximity rule
 * applies between two events.
 *
 * An absent tier on either side means "unknown", which does NOT exempt the pair: the check stays
 * conservative and reports the conflict, exactly as it did when both sides were bare strings.
 * Tiers from DIFFERENT systems are never the same tier, even when their values coincide —
 * "USTA Level 3" and "ITF_JUNIOR 3" are not one rung.
 */
function isSameTier(a?: TierClassification, b?: TierClassification): boolean {
  if (!a || !b) return true;
  return a.system === b.system && a.value === b.value;
}

export type CalendarConflict = {
  type: 'PROXIMITY' | 'SAME_WEEK' | 'BLACKOUT' | 'MAX_EVENTS_PER_WEEK';
  severity: 'error' | 'warning';
  message: string;
  conflictingEvent?: CalendarEvent;
};

type GetCalendarConflictsArgs = {
  sanctioningRecord: SanctioningRecord;
  calendarContext: CalendarContext;
};

export function getCalendarConflicts({ sanctioningRecord, calendarContext }: GetCalendarConflictsArgs) {
  if (!sanctioningRecord) return { error: MISSING_SANCTIONING_RECORD };
  if (!calendarContext) return { error: INVALID_VALUES, context: { message: 'Missing calendarContext' } };

  const { existingEvents } = calendarContext;
  const calendarRules = calendarContext.calendarRules ?? sanctioningRecord.policySnapshot?.calendarRules ?? {};
  const { proposal } = sanctioningRecord;
  const conflicts: CalendarConflict[] = [];

  const proposedStart = new Date(proposal.proposedStartDate);
  const proposedEnd = new Date(proposal.proposedEndDate);

  checkBlackoutDates(calendarRules, proposedStart, proposedEnd, conflicts);

  for (const existing of existingEvents) {
    checkTemporalProximity(calendarRules, proposal, sanctioningRecord, proposedStart, proposedEnd, existing, conflicts);
    checkGeographicProximity(calendarRules, proposal, proposedStart, proposedEnd, existing, conflicts);
  }

  checkMaxEventsPerWeek(calendarRules, existingEvents, proposal.proposedStartDate, conflicts);

  const errors = conflicts.filter((c) => c.severity === 'error');
  const warnings = conflicts.filter((c) => c.severity === 'warning');

  return { ...SUCCESS, conflicts, errors, warnings, hasConflicts: conflicts.length > 0 };
}

function checkBlackoutDates(
  calendarRules: CalendarRules,
  proposedStart: Date,
  proposedEnd: Date,
  conflicts: CalendarConflict[],
) {
  if (!calendarRules.blackoutDates?.length) return;

  for (const blackout of calendarRules.blackoutDates) {
    const blackoutDate = new Date(blackout);
    if (blackoutDate >= proposedStart && blackoutDate <= proposedEnd) {
      conflicts.push({
        type: 'BLACKOUT',
        severity: 'error',
        message: `Proposed dates overlap with blackout date: ${blackout}`,
      });
    }
  }
}

function computeGap(proposedStart: Date, proposedEnd: Date, existStart: Date, existEnd: Date) {
  const isOverlapping = proposedStart <= existEnd && proposedEnd >= existStart;
  let gap: number;
  if (isOverlapping) {
    gap = 0;
  } else if (proposedStart > existEnd) {
    gap = proposedStart.getTime() - existEnd.getTime();
  } else {
    gap = existStart.getTime() - proposedEnd.getTime();
  }
  return { gap, isOverlapping };
}

function checkTemporalProximity(
  calendarRules: CalendarRules,
  proposal: TournamentProposal,
  sanctioningRecord: SanctioningRecord,
  proposedStart: Date,
  proposedEnd: Date,
  existing: CalendarEvent,
  conflicts: CalendarConflict[],
) {
  if (!calendarRules.proximityWeeks) return;

  const existStart = new Date(existing.startDate);
  const existEnd = new Date(existing.endDate);
  const proximityMs = calendarRules.proximityWeeks * 7 * 24 * 60 * 60 * 1000;
  const { gap, isOverlapping } = computeGap(proposedStart, proposedEnd, existStart, existEnd);

  if (gap >= proximityMs) return;

  const sameSection =
    !proposal.calendarSection || !existing.calendarSection || proposal.calendarSection === existing.calendarSection;
  const sameTier = isSameTier(sanctioningRecord.sanctioningTier, existing.sanctioningTier);

  if (!sameSection || !sameTier) return;

  if (isOverlapping) {
    conflicts.push({
      type: 'SAME_WEEK',
      severity: 'error',
      message: `Overlapping dates with ${eventLabel(existing)} (${existing.startDate} - ${existing.endDate})`,
      conflictingEvent: existing,
    });
  } else {
    conflicts.push({
      type: 'PROXIMITY',
      severity: 'warning',
      message: `Within ${calendarRules.proximityWeeks} week(s) of ${eventLabel(existing)} (${existing.startDate} - ${existing.endDate})`,
      conflictingEvent: existing,
    });
  }
}

function checkGeographicProximity(
  calendarRules: CalendarRules,
  proposal: TournamentProposal,
  proposedStart: Date,
  proposedEnd: Date,
  existing: CalendarEvent,
  conflicts: CalendarConflict[],
) {
  if (!calendarRules.proximityRadiusKm || !proposal.venues?.length || !existing.coordinates) return;

  // Every proposed venue with coordinates is measured; the nearest one decides, so the order in
  // which venues are listed never hides a conflict.
  const existingCoords = existing.coordinates;
  const distances = proposal.venues
    .filter((v) => v.coordinates)
    .map((v) => haversineKm(v.coordinates as Coordinates, existingCoords));
  if (!distances.length) return;

  const existStart = new Date(existing.startDate);
  const existEnd = new Date(existing.endDate);
  const distance = Math.min(...distances);
  if (distance >= calendarRules.proximityRadiusKm) return;

  const isOverlapping = proposedStart <= existEnd && proposedEnd >= existStart;
  if (isOverlapping) {
    conflicts.push({
      type: 'PROXIMITY',
      severity: 'error',
      message: `Within ${Math.round(distance)}km of ${eventLabel(existing)} (min ${calendarRules.proximityRadiusKm}km required)`,
      conflictingEvent: existing,
    });
  }
}

function checkMaxEventsPerWeek(
  calendarRules: CalendarRules,
  existingEvents: CalendarEvent[],
  proposedStartDate: string,
  conflicts: CalendarConflict[],
) {
  if (!calendarRules.maxEventsPerWeek) return;

  const proposedWeekStart = getWeekStart(proposedStartDate);
  const overlapping = existingEvents.filter((e) => {
    const eWeekStart = getWeekStart(e.startDate);
    return eWeekStart !== undefined && eWeekStart === proposedWeekStart;
  });
  if (overlapping.length >= calendarRules.maxEventsPerWeek) {
    conflicts.push({
      type: 'MAX_EVENTS_PER_WEEK',
      severity: 'warning',
      message: `Week already has ${overlapping.length} events (max ${calendarRules.maxEventsPerWeek})`,
    });
  }
}

function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h = sinLat * sinLat + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * sinLon * sinLon;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * The Sunday that starts the week containing the calendar day written in `dateString`, as epoch
 * milliseconds of that Sunday at UTC midnight. Event dates are calendar days, so the day is read
 * as written and the arithmetic is done in UTC; the result never depends on the process time zone.
 * Undefined for a value that is not a calendar date, which therefore shares no week with anything.
 */
function getWeekStart(dateString: string): number | undefined {
  const day = extractDate(dateString);
  if (!day) return undefined;
  const [year, month, date] = day.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, date));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.getTime();
}
