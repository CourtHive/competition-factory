import { getGridBookings } from '@Helpers/scheduling/getGridBookings';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { BLOCKED } from '@Constants/scheduleConstants';

/**
 * Removing a grid booking for one date leaves every other date alone. A court whose dates share the undated default
 * window used to have the booking spliced out of that shared window, freeing the row on every date.
 * removeCourtGridBooking now isolates the date as addCourtGridBooking does: the date gets its own copy of the default.
 */
const MONDAY = '2026-06-15';
const TUESDAY = '2026-06-16';

function courtWithDefaultBlocks() {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 1 }],
    startDate: MONDAY,
    endDate: TUESDAY,
  });
  const court = tournamentRecord.venues![0].courts![0];
  court.dateAvailability = [
    {
      startTime: '08:00',
      endTime: '20:00',
      bookings: [
        { bookingType: BLOCKED, courtOrder: 2 },
        { bookingType: BLOCKED, courtOrder: 4 },
      ],
    },
  ];
  tournamentEngine.setState(tournamentRecord);
  return court.courtId;
}

const blockedRows = (date: string) => {
  const court = tournamentEngine.getTournament().tournamentRecord!.venues![0].courts![0];
  return [...getGridBookings({ court, date }).gridBookings.keys()].sort();
};

it('removes the booking from the date asked for only', () => {
  const courtId = courtWithDefaultBlocks();
  expect(blockedRows(MONDAY)).toEqual([2, 4]);

  let result: any = tournamentEngine.removeCourtGridBooking({ courtId, scheduledDate: MONDAY, courtOrder: 2 });
  expect(result.success).toBe(true);

  // Monday lost row 2 and kept row 4; Tuesday, still on the default, kept both
  expect(blockedRows(MONDAY)).toEqual([4]);
  expect(blockedRows(TUESDAY)).toEqual([2, 4]);

  // Monday now has a window of its own beside the default
  const court = tournamentEngine.getTournament().tournamentRecord!.venues![0].courts![0];
  expect(court.dateAvailability?.map((availability) => availability.date ?? 'default')).toEqual(['default', MONDAY]);

  // a second removal on Monday works on Monday's own window
  result = tournamentEngine.removeCourtGridBooking({ courtId, scheduledDate: MONDAY, courtOrder: 4 });
  expect(result.success).toBe(true);
  expect(blockedRows(MONDAY)).toEqual([]);
  expect(blockedRows(TUESDAY)).toEqual([2, 4]);
});

it('a removal that finds nothing writes nothing', () => {
  const courtId = courtWithDefaultBlocks();
  const result: any = tournamentEngine.removeCourtGridBooking({ courtId, scheduledDate: MONDAY, courtOrder: 7 });
  expect(result.error).toBeDefined();
  const court = tournamentEngine.getTournament().tournamentRecord!.venues![0].courts![0];
  expect(court.dateAvailability).toHaveLength(1);
  expect(blockedRows(MONDAY)).toEqual([2, 4]);
});
