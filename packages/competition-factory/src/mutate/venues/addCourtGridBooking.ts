import { decorateResult } from '@Functions/global/decorateResult';
import { addNotice } from '@Global/state/globalState';
import { isValidDateString } from '@Tools/plainDate';
import { findCourt } from '@Query/venues/findCourt';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { sameDay } from '@Tools/dateTime';
import { nowIso } from '@Tools/clock';

// constants and types
import { INVALID_VALUES, INVALID_DATE, COURT_NOT_FOUND, EXISTING_MATCHUPS } from '@Constants/errorConditionConstants';
import { Booking, Tournament } from '@Types/tournamentTypes';
import { MODIFY_VENUE } from '@Constants/topicConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type AddCourtGridBookingArgs = {
  tournamentRecord: Tournament;
  disableNotice?: boolean;
  bookingType: string;
  courtOrder: number;
  scheduledDate: string;
  courtId: string;
  rowCount?: number;
  notes?: string;
  /**
   * ISO string recording when the booking was actually made, rather than when
   * this instance wrote it. Defaults to now.
   */
  occurredAt?: string;
};

/**
 * Adds a grid-based booking to a court, blocking one or more rows in the schedule grid.
 * Grid bookings use courtOrder (row number) instead of time-based startTime/endTime.
 *
 * @param courtOrder - The grid row number to start blocking (1-based)
 * @param rowCount - Number of consecutive rows to block (default: 1)
 * @param bookingType - Type of booking (e.g., 'PRACTICE', 'MAINTENANCE', 'BLOCKED')
 */
export function addCourtGridBooking(params: AddCourtGridBookingArgs): ResultType & { booking?: Booking } {
  const {
    tournamentRecord,
    disableNotice,
    scheduledDate,
    bookingType,
    courtOrder,
    rowCount = 1,
    courtId,
    notes,
    occurredAt,
  } = params;

  // Validate required parameters
  if (!tournamentRecord) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'tournamentRecord is required',
    });
  }
  if (!courtId) {
    return { error: COURT_NOT_FOUND };
  }
  if (!scheduledDate) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'scheduledDate is required',
    });
  }
  if (!isValidDateString(scheduledDate)) {
    return decorateResult({ result: { error: INVALID_DATE }, context: { scheduledDate } });
  }
  if (!bookingType) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'bookingType is required',
    });
  }
  if (courtOrder === undefined || courtOrder === null) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'courtOrder is required',
    });
  }

  // Validate courtOrder is positive integer
  if (!Number.isInteger(courtOrder) || courtOrder < 1) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'courtOrder must be a positive integer',
    });
  }

  // Validate rowCount is positive integer
  if (!Number.isInteger(rowCount) || rowCount < 1) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'rowCount must be a positive integer',
    });
  }

  // Find the court
  const { court, venue } = findCourt({ tournamentRecord, courtId });
  if (!court) return { error: COURT_NOT_FOUND };

  // a grid booking belongs to its date's own window: written into the undated default window it would block the same
  // row on every date. A date without a window of its own gets one, copied from the default window (its times and
  // bookings), because a dated window replaces the default for that day. It is attached only once the booking fits.
  const datedWindow = court.dateAvailability?.find((availability) => sameDay(availability.date, scheduledDate));
  const defaultWindow = court.dateAvailability?.find((availability) => !availability.date);
  const targetCourtDate = datedWindow ?? {
    ...(defaultWindow ? makeDeepCopy(defaultWindow, false, true) : {}),
    date: scheduledDate,
    bookings: defaultWindow?.bookings ? makeDeepCopy(defaultWindow.bookings, false, true) : [],
  };

  // Check for conflicts with existing grid bookings
  if (targetCourtDate.bookings) {
    for (const existingBooking of targetCourtDate.bookings) {
      if (typeof existingBooking.courtOrder === 'number') {
        const existingStart = existingBooking.courtOrder;
        const existingEnd = existingStart + (existingBooking.rowCount || 1) - 1;
        const newStart = courtOrder;
        const newEnd = courtOrder + rowCount - 1;

        // Check for overlap
        if (newStart <= existingEnd && newEnd >= existingStart) {
          return decorateResult({
            result: { error: EXISTING_MATCHUPS },
            info: `Booking conflicts with existing booking at rows ${existingStart}-${existingEnd}`,
          });
        }
      }
    }
  }

  // Add booking
  const booking = {
    courtOrder,
    rowCount,
    bookingType,
    notes,
    createdAt: occurredAt ?? nowIso(),
  };

  targetCourtDate.bookings ??= [];
  targetCourtDate.bookings.push(booking);
  if (!datedWindow) {
    court.dateAvailability ??= [];
    court.dateAvailability.push(targetCourtDate);
  }

  if (!disableNotice && venue) {
    addNotice({
      payload: { venue, tournamentId: tournamentRecord.tournamentId },
      topic: MODIFY_VENUE,
      key: venue.venueId,
    });
  }

  return { ...SUCCESS, booking };
}
