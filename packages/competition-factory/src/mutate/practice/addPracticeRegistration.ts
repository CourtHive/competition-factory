import { countOverlappingRegistrations, resolveBookingCapacity } from './resolveCapacity';
import { detectParticipantConflicts, ConflictReport } from './detectConflicts';
import { requireParams } from '@Helpers/parameters/requireParams';
import { findPracticeBooking } from './findPracticeBooking';
import { addNotice } from '@Global/state/globalState';
import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants and types
import { PracticeRegistration, PracticeRegistrationStatusEnum, Tournament } from '@Types/tournamentTypes';
import { COURT_ID, PARTICIPANT_ID, TOURNAMENT_RECORD } from '@Constants/attributeConstants';
import { MODIFY_VENUE } from '@Constants/topicConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  CAPACITY_EXCEEDED,
  ErrorType,
  INVALID_VALUES,
  PARTICIPANT_NOT_FOUND,
  REGISTRATION_ID_EXISTS,
} from '@Constants/errorConditionConstants';

type AddPracticeRegistrationArgs = {
  tournamentRecord: Tournament;
  courtId: string;
  date: string;
  bookingId: string;
  participantId: string;
  startTime: string;
  endTime: string;
  notes?: string;
  disableNotice?: boolean;
  registrationId?: string;
  /**
   * ISO string recording when the registration was actually made, rather than
   * when this instance wrote it. Defaults to now, so existing callers are
   * unaffected.
   */
  occurredAt?: string;
};

type AddPracticeRegistrationResult = ResultType & {
  registration?: PracticeRegistration;
  conflicts?: ConflictReport;
};

/**
 * Adds a participant registration to a PRACTICE booking sub-window.
 *
 * Capacity is enforced as a HARD reject (CAPACITY_EXCEEDED). Participant
 * double-bookings (matchUp during the slot, or another practice
 * registration on a different court) are returned as a `conflicts`
 * payload alongside the success result — never block the registration.
 * Callers (TMX) surface a confirmModal and decide whether to proceed.
 */
export function addPracticeRegistration(params: AddPracticeRegistrationArgs): AddPracticeRegistrationResult {
  const {
    tournamentRecord,
    courtId,
    date,
    bookingId,
    participantId,
    startTime,
    endTime,
    notes,
    disableNotice,
    registrationId,
    occurredAt,
  } = params;

  const stampedAt = occurredAt ?? nowIso();

  const paramsCheck = requireParams({ tournamentRecord, courtId, participantId }, [
    TOURNAMENT_RECORD,
    COURT_ID,
    PARTICIPANT_ID,
  ]);
  if (paramsCheck.error) return paramsCheck;
  if (!date) return { error: INVALID_VALUES, info: 'date is required' };
  if (!bookingId) return { error: INVALID_VALUES, info: 'bookingId is required' };
  if (!startTime || !endTime) return { error: INVALID_VALUES, info: 'startTime and endTime are required' };
  if (startTime >= endTime) return { error: INVALID_VALUES, info: 'startTime must be before endTime' };

  const participantExists = tournamentRecord.participants?.some((p) => p.participantId === participantId);
  if (!participantExists) return { error: PARTICIPANT_NOT_FOUND };

  // A supplied id is checked before anything else is: the same request replayed (a mirrored queue applied twice)
  // is answered with the registration it made, writing nothing; the id reused for anything else is refused.
  if (registrationId) {
    const existing = findRegistration({ tournamentRecord, registrationId });
    if (existing) {
      const replay =
        existing.courtId === courtId &&
        existing.date === date &&
        existing.bookingId === bookingId &&
        existing.registration.participantId === participantId &&
        existing.registration.startTime === startTime &&
        existing.registration.endTime === endTime;
      if (replay) return { ...SUCCESS, registration: existing.registration };
      return { error: REGISTRATION_ID_EXISTS, context: { registrationId } };
    }
  }

  const found = findPracticeBooking({ tournamentRecord, courtId, date, bookingId, forDate: true });
  if (found.error) return { error: found.error };
  const { booking, venue, court, datedWindow } = found;
  if (!booking) return { error: INVALID_VALUES, info: 'booking lookup returned no booking' };

  const insideWindow =
    (!booking.startTime || startTime >= booking.startTime) && (!booking.endTime || endTime <= booking.endTime);
  if (!insideWindow) {
    return {
      error: INVALID_VALUES,
      info: 'sub-window must fall inside the booking window',
    };
  }

  const capacityError = checkCapacity({ tournamentRecord, booking, startTime, endTime });
  if (capacityError) return { error: capacityError };

  const conflicts = detectParticipantConflicts({
    tournamentRecord,
    participantId,
    date,
    startTime,
    endTime,
  });

  const registration: PracticeRegistration = {
    // Caller-supplied id wins — see addReviewNote for why this is not cosmetic.
    // The `'reg'` prefix applies only to the minted path; a supplied id is taken
    // verbatim rather than re-prefixed, so round-tripping an existing id is safe.
    registrationId: registrationId ?? UUID('reg'),
    participantId,
    startTime,
    endTime,
    status: PracticeRegistrationStatusEnum.CONFIRMED,
    // One resolved value for the whole mutation rather than three separate
    // `new Date()` calls, which could otherwise differ for a single logical
    // event. `registeredAt` is when the player actually booked the court.
    registeredAt: stampedAt,
    createdAt: stampedAt,
  };
  if (notes) registration.notes = notes;

  booking.registrations ??= [];
  booking.registrations.push(registration);
  booking.updatedAt = stampedAt;
  if (datedWindow && court) {
    court.dateAvailability ??= [];
    court.dateAvailability.push(datedWindow);
  }

  if (!disableNotice && venue) {
    addNotice({
      payload: { venue, tournamentId: tournamentRecord.tournamentId },
      topic: MODIFY_VENUE,
      key: venue.venueId,
    });
  }

  const result: AddPracticeRegistrationResult = { ...SUCCESS, registration };
  if (conflicts.matchUps.length || conflicts.practiceRegistrations.length) {
    result.conflicts = conflicts;
  }
  return result;
}

function checkCapacity({
  tournamentRecord,
  booking,
  startTime,
  endTime,
}: {
  tournamentRecord: Tournament;
  booking: { capacity?: number | null; registrations?: PracticeRegistration[] };
  startTime: string;
  endTime: string;
}): ErrorType | undefined {
  const capacity = resolveBookingCapacity({ tournamentRecord, booking });
  if (capacity === null) return undefined;
  if (capacity === 0) return CAPACITY_EXCEEDED;
  const existingCount = countOverlappingRegistrations({ booking, startTime, endTime });
  if (existingCount + 1 > capacity) return CAPACITY_EXCEEDED;
  return undefined;
}

type FoundRegistration = { courtId: string; date?: string; bookingId?: string; registration: PracticeRegistration };

/** The registration holding `registrationId`, anywhere in the tournament's courts, with where it is held. */
function findRegistration({
  tournamentRecord,
  registrationId,
}: {
  tournamentRecord: Tournament;
  registrationId: string;
}): FoundRegistration | undefined {
  for (const venue of tournamentRecord.venues ?? []) {
    for (const court of venue.courts ?? []) {
      for (const availability of court.dateAvailability ?? []) {
        for (const booking of availability.bookings ?? []) {
          const registration = booking.registrations?.find((r) => r.registrationId === registrationId);
          if (registration) {
            return { courtId: court.courtId, date: availability.date, bookingId: booking.bookingId, registration };
          }
        }
      }
    }
  }
  return undefined;
}
