import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { CAPACITY_EXCEEDED, REGISTRATION_ID_EXISTS } from '@Constants/errorConditionConstants';
import { PRACTICE } from '@Constants/scheduleConstants';
import type { Booking } from '@Types/tournamentTypes';

/**
 * A practice registration belongs to the date it was made for.
 *  - On a court whose dates share the undated default window, a signup used to be written into that shared window: no
 *    roster listed it, and it took a place on every date. It now goes to a window of the date's own.
 *  - The same signup replayed (a mirrored queue applied twice) used to take a second place. It is now answered with
 *    the registration it made, and an id reused for anything else is refused.
 *  - Editing a cancelled registration used to move its recorded cancellation time to the time of the edit.
 */
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';
const slot = { bookingId: 'practice', bookingType: PRACTICE, startTime: '14:00', endTime: '15:00' };

function loadCourt(booking: Booking, date?: string) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 4 },
    venueProfiles: [{ courtsCount: 1 }],
    startDate: MONDAY,
    endDate: TUESDAY,
    nonRandom: 1,
  });
  const court = tournamentRecord.venues![0].courts![0];
  court.dateAvailability = [{ ...(date && { date }), startTime: '08:00', endTime: '20:00', bookings: [booking] }];
  tournamentEngine.setState(tournamentRecord);
  const [first, second, third] = tournamentRecord.participants!;
  return {
    secondId: second.participantId,
    thirdId: third.participantId,
    signup: {
      courtId: court.courtId,
      date: MONDAY,
      bookingId: slot.bookingId,
      startTime: '14:00',
      endTime: '14:30',
      participantId: first.participantId,
      registrationId: 'reg-1',
    },
  };
}

const rosterIds = (date?: string) =>
  tournamentEngine
    .getPracticeRegistrations(date ? { date } : {})
    .registrations.map(({ registration }) => registration.registrationId);

it('a signup on the default window is listed on its date and takes a place on that date only', () => {
  const { signup, secondId, thirdId } = loadCourt({ ...slot, capacity: 1 });

  let result: any = tournamentEngine.addPracticeRegistration(signup);
  expect(result.success).toBe(true);
  expect(rosterIds(MONDAY)).toEqual(['reg-1']);
  expect(rosterIds()).toEqual(['reg-1']);

  // Tuesday still has its one place
  result = tournamentEngine.addPracticeRegistration({
    ...signup,
    date: TUESDAY,
    participantId: secondId,
    registrationId: 'reg-2',
  });
  expect(result.success).toBe(true);
  expect(rosterIds(TUESDAY)).toEqual(['reg-2']);

  // and Monday's place is taken
  result = tournamentEngine.addPracticeRegistration({ ...signup, participantId: thirdId, registrationId: 'reg-3' });
  expect(result.error).toEqual(CAPACITY_EXCEEDED);

  // the default window is untouched: no registrations, and later dates read it as before
  const court = tournamentEngine.getTournament().tournamentRecord!.venues![0].courts![0];
  const defaultWindow = court.dateAvailability!.find((availability) => !availability.date);
  expect(defaultWindow?.bookings?.[0].registrations).toBeUndefined();
  expect(court.dateAvailability!.map((availability) => availability.date ?? 'default')).toEqual([
    'default',
    MONDAY,
    TUESDAY,
  ]);
});

it('a refused signup on the default window leaves no window behind', () => {
  const { signup } = loadCourt({ ...slot, capacity: 0 });
  const result: any = tournamentEngine.addPracticeRegistration(signup);
  expect(result.error).toEqual(CAPACITY_EXCEEDED);
  const court = tournamentEngine.getTournament().tournamentRecord!.venues![0].courts![0];
  expect(court.dateAvailability).toHaveLength(1);
});

it('a replayed signup takes one place, and an id reused for another signup is refused', () => {
  const { signup, secondId, thirdId } = loadCourt({ ...slot, capacity: 2 }, MONDAY);

  let result: any = tournamentEngine.addPracticeRegistration(signup);
  expect(result.success).toBe(true);
  result = tournamentEngine.addPracticeRegistration(signup);
  expect(result.success).toBe(true);
  expect(result.registration.registrationId).toEqual('reg-1');
  expect(rosterIds(MONDAY)).toEqual(['reg-1']);

  // the second place is still there
  result = tournamentEngine.addPracticeRegistration({ ...signup, participantId: secondId, registrationId: 'reg-2' });
  expect(result.success).toBe(true);

  // reg-1 again, for someone else: refused, and nothing is written
  result = tournamentEngine.addPracticeRegistration({ ...signup, participantId: thirdId });
  expect(result.error).toEqual(REGISTRATION_ID_EXISTS);
  expect(rosterIds(MONDAY)).toEqual(['reg-1', 'reg-2']);
});

it('editing a cancelled registration keeps the time it was cancelled', () => {
  const { signup } = loadCourt({ ...slot, capacity: 1 }, MONDAY);
  tournamentEngine.addPracticeRegistration({ ...signup, occurredAt: `${MONDAY}T08:00:00Z` });
  const cancelled = `${MONDAY}T09:00:00Z`;
  const edited = `${MONDAY}T10:00:00Z`;

  let result: any = tournamentEngine.updatePracticeRegistration({
    ...signup,
    updates: { status: 'CANCELLED' },
    occurredAt: cancelled,
  });
  expect(result.registration.cancelledAt).toBe(cancelled);

  result = tournamentEngine.updatePracticeRegistration({
    ...signup,
    updates: { notes: 'Called the desk' },
    occurredAt: edited,
  });
  expect(result.success).toBe(true);
  const [{ registration }] = tournamentEngine.getPracticeRegistrations({
    date: MONDAY,
    includeCancelled: true,
  }).registrations;
  expect(registration).toMatchObject({ status: 'CANCELLED', cancelledAt: cancelled, updatedAt: edited });

  // re-confirming clears it, and a second cancellation records its own time
  const recancelled = `${MONDAY}T11:30:00Z`;
  tournamentEngine.updatePracticeRegistration({
    ...signup,
    updates: { status: 'CONFIRMED' },
    occurredAt: `${MONDAY}T11:00:00Z`,
  });
  result = tournamentEngine.updatePracticeRegistration({
    ...signup,
    updates: { status: 'CANCELLED' },
    occurredAt: recancelled,
  });
  expect(result.registration.cancelledAt).toBe(recancelled);
});
