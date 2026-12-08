import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { EXISTING_MATCHUPS, INVALID_DATE } from '@Constants/errorConditionConstants';
import { BLOCKED } from '@Constants/scheduleConstants';

function courtWithDefaultWindow() {
  tournamentEngine.newTournamentRecord();
  const {
    venue: { venueId },
  } = tournamentEngine.addVenue({ venue: { venueName: 'Venue' } });
  const {
    court: { courtId },
  } = tournamentEngine.addCourt({
    venueId,
    court: { courtName: 'Court 1', dateAvailability: [{ startTime: '08:00', endTime: '20:00' }] },
  });
  return courtId;
}

const availability = (courtId: string) =>
  tournamentEngine
    .getTournament()
    .tournamentRecord.venues.flatMap(({ courts }) => courts)
    .find((court) => court.courtId === courtId).dateAvailability;

describe('addCourtGridBooking', () => {
  it('books a date in a window of its own, leaving the default window and other dates free', () => {
    const courtId = courtWithDefaultWindow();
    const result: any = tournamentEngine.addCourtGridBooking({
      scheduledDate: '2024-01-15',
      bookingType: BLOCKED,
      courtOrder: 2,
      courtId,
    });
    expect(result.success).toEqual(true);

    const windows = availability(courtId);
    const defaultWindow = windows.find((window) => !window.date);
    const dated = windows.find((window) => window.date === '2024-01-15');
    expect(defaultWindow.bookings ?? []).toEqual([]);
    expect(dated).toMatchObject({ startTime: '08:00', endTime: '20:00' });
    expect(dated.bookings.map(({ courtOrder }) => courtOrder)).toEqual([2]);
  });

  it('refuses an invalid date and changes nothing', () => {
    const courtId = courtWithDefaultWindow();
    const before = availability(courtId);
    const result: any = tournamentEngine.addCourtGridBooking({
      scheduledDate: 'not-a-date',
      bookingType: BLOCKED,
      courtOrder: 1,
      courtId,
    });
    expect(result.error).toEqual(INVALID_DATE);
    expect(availability(courtId)).toEqual(before);
  });

  it('refuses a booking on a row already booked that date, changing nothing', () => {
    const courtId = courtWithDefaultWindow();
    const booking = { scheduledDate: '2024-01-15', bookingType: BLOCKED, courtOrder: 2, courtId };
    let result: any = tournamentEngine.addCourtGridBooking(booking);
    expect(result.success).toEqual(true);
    const before = availability(courtId);
    result = tournamentEngine.addCourtGridBooking(booking);
    expect(result.error).toEqual(EXISTING_MATCHUPS);
    expect(availability(courtId)).toEqual(before);
  });
});
