import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { deriveBookingId } from '@Helpers/scheduling/bookingId';
import { findCourt } from '@Query/venues/findCourt';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants and types
import { BOOKING_NOT_FOUND, COURT_NOT_FOUND, ErrorType } from '@Constants/errorConditionConstants';
import { Availability, Booking, Court, Tournament, Venue } from '@Types/tournamentTypes';
import { PRACTICE } from '@Constants/scheduleConstants';

type FindPracticeBookingArgs = {
  tournamentRecord: Tournament;
  courtId: string;
  date: string;
  bookingId: string;
  /**
   * For a writer: a date read from the undated default window gets a window of its own, so that what is written
   * belongs to that date. Returned as `datedWindow`; the caller attaches it once its write succeeds.
   */
  forDate?: boolean;
};

type FindPracticeBookingResult = {
  /** A new window for the date, copied from the default; set only with `forDate`, and not yet attached to the court. */
  datedWindow?: Availability;
  availability?: Availability;
  booking?: Booking;
  court?: Court;
  error?: ErrorType;
  venue?: Venue;
};

/**
 * Resolves a PRACTICE booking by id with deterministic fallback for legacy
 * bookings that predate the bookingId field. The fallback id is
 * `${courtId}-${date}-${startTime}` — stable for a given (court, date, slot).
 *
 * Side effect: stamps `booking.bookingId` on hit when the booking lacks one,
 * promoting legacy bookings to the new addressing scheme on first touch.
 */
export function findPracticeBooking({
  tournamentRecord,
  courtId,
  date,
  bookingId,
  forDate,
}: FindPracticeBookingArgs): FindPracticeBookingResult {
  const courtResult = findCourt({ tournamentRecord, courtId });
  if (courtResult.error) return courtResult;
  const { court, venue } = courtResult;
  if (!court) return { error: COURT_NOT_FOUND };

  const found = getCourtDateAvailability({ court, date });
  if (!found?.bookings?.length) return { error: BOOKING_NOT_FOUND };

  // The undated default window is shared by every date without a window of its own. A registration written there
  // belongs to no date: no roster lists it, and every date counts it against capacity. A writer works on a copy for
  // the date instead, with the default's times and bookings but none of its registrations.
  const datedWindow = forDate && !found.date ? datedCopy(found, date) : undefined;
  const availability = datedWindow ?? found;

  const booking = (availability.bookings ?? []).find((b) => {
    if (b.bookingType !== PRACTICE) return false;
    if (b.bookingId === bookingId) return true;
    const derivedId = deriveBookingId({ courtId, date, startTime: b.startTime });
    return derivedId === bookingId;
  });

  if (!booking) return { error: BOOKING_NOT_FOUND };

  booking.bookingId ??= bookingId;

  return { court, venue, availability, booking, ...(datedWindow && { datedWindow }) };
}

function datedCopy(defaultWindow: Availability, date: string): Availability {
  const copy: Availability = { ...makeDeepCopy(defaultWindow, false, true), date };
  for (const booking of copy.bookings ?? []) delete booking.registrations;
  return copy;
}
