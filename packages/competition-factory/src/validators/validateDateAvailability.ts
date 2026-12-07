import { canonicalDate, canonicalTime, isClearingValue } from '@Tools/canonicalClock';
import { validTimePeriod } from './time';

// constants and types
import { Availability, Booking } from '@Types/tournamentTypes';
import {
  INVALID_DATE,
  INVALID_TIME,
  INVALID_VALUES,
  INVALID_BOOKINGS,
  INVALID_DATE_AVAILABILITY,
  MISSING_DATE_AVAILABILITY,
} from '@Constants/errorConditionConstants';

/**
 * Every date is a calendar day and every time a wall-clock time (scheduling-pipeline.md § 9.9). A valid result carries
 * the availability in canonical form, `canonicalAvailability`, `YYYY-MM-DD` and `HH:MM`, which is what a writer stores.
 * Validates untrusted input, so it accepts anything and checks the shape itself.
 *
 * A court or venue has at most one availability window per date, and at most one undated (default) window; a gap in a
 * day is expressed with a booking. With `mergeOverlaps` that rule is left to the caller, which merges overlapping
 * windows first and then applies `severalWindowsPerDate` to the result.
 */
export function validDateAvailability({
  dateAvailability,
  mergeOverlaps,
}: {
  dateAvailability?: unknown;
  mergeOverlaps?: boolean;
}) {
  if (!dateAvailability) return { error: MISSING_DATE_AVAILABILITY };
  if (!Array.isArray(dateAvailability)) return { error: INVALID_DATE_AVAILABILITY };

  for (const availability of dateAvailability) {
    // null is an object to typeof, and is no availability window
    if (typeof availability !== 'object' || availability === null) {
      return { error: INVALID_DATE_AVAILABILITY };
    }

    const { date, startTime, endTime, bookings = [] } = availability;
    if (!startTime || !endTime) {
      return { error: INVALID_DATE_AVAILABILITY };
    }

    const dateError = validateDate(date);
    if (dateError) return dateError;

    const timeError = validateTimePair(startTime, endTime);
    if (timeError) return timeError;

    if (bookings) {
      const bookingsError = validateBookings(bookings);
      if (bookingsError) return bookingsError;
    }
  }

  const canonical: Availability[] = dateAvailability.map(canonicalAvailability);
  if (!mergeOverlaps) {
    const refusal = severalWindowsPerDate(canonical);
    if (refusal) return refusal;
  }

  return { valid: true, canonicalAvailability: canonical };
}

/** Refuses an availability holding more than one window for a date, or more than one undated window. */
export function severalWindowsPerDate(dateAvailability: Availability[]) {
  const seen = new Set<string | undefined>();
  for (const { date } of dateAvailability) {
    if (seen.has(date)) {
      return {
        error: INVALID_VALUES,
        context: date ? { date } : { undated: true },
        info: `more than one availability window for ${date ?? 'undated availability'}; express a gap with a booking`,
      };
    }
    seen.add(date);
  }
  return undefined;
}

function canonicalAvailability(availability: Availability): Availability {
  const canonical: Availability = {
    ...availability,
    startTime: canonicalTime(availability.startTime),
    endTime: canonicalTime(availability.endTime),
  };
  // an undated window has one form, with no date key, so a null or '' date is the same undated window as a missing one
  // and a second undated window is refused however it is written
  if (isClearingValue(availability.date)) delete canonical.date;
  else canonical.date = canonicalDate(availability.date);
  if (Array.isArray(availability.bookings)) {
    canonical.bookings = availability.bookings.map((booking: Booking) => ({
      ...booking,
      startTime: canonicalTime(booking.startTime),
      endTime: canonicalTime(booking.endTime),
    }));
  }
  return canonical;
}

const DATE_NOTE = 'Dates must be formated => YYYY-MM-DD';
const TIME_NOTE = 'Times must be 24 hour => 00:00';

function validateDate(date: unknown) {
  // an absent date (undefined, null or '') is an undated window; any other value must be a calendar day, so 0 and
  // false are refused rather than read as absent
  if (!isClearingValue(date) && !canonicalDate(date)) {
    return {
      error: INVALID_DATE,
      dateAvailability: { date },
      info: DATE_NOTE,
    };
  }
  return undefined;
}

function validateTimePair(startTime: unknown, endTime: unknown) {
  if (!canonicalTime(startTime)) {
    return {
      error: INVALID_TIME,
      dateAvailability: { startTime },
      info: TIME_NOTE,
    };
  }
  if (!canonicalTime(endTime)) {
    return {
      error: INVALID_TIME,
      dateAvailability: { endTime },
      info: TIME_NOTE,
    };
  }
  if (canonicalTime(startTime) === canonicalTime(endTime)) {
    return {
      error: INVALID_TIME,
      dateAvailability: { startTime, endTime },
      info: 'startTime and endTime are equivalent',
    };
  }
  if (!validTimePeriod({ startTime, endTime })) {
    return {
      error: INVALID_TIME,
      dateAvailability: { startTime, endTime },
      info: 'endTime must be after startTime',
    };
  }
  return undefined;
}

function validateBookings(bookings: unknown) {
  if (!Array.isArray(bookings)) {
    return { error: INVALID_BOOKINGS };
  }

  for (const booking of bookings) {
    // null is an object to typeof, and is no booking
    if (typeof booking !== 'object' || booking === null) {
      return { error: INVALID_BOOKINGS };
    }
    const { startTime, endTime } = booking;
    const timeError = validateTimePair(startTime, endTime);
    if (timeError) return timeError;
  }

  return undefined;
}
