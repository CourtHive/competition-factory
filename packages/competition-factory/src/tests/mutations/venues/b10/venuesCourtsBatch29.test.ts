import { getFirstTimeSlotStartTime } from '@Helpers/scheduling/getFirstTimeSlotStartTime';
import { generateCourts } from '@Assemblies/generators/venues/generateCourts';
import { getTournamentVenuesAndCourts } from '@Query/venues/venuesAndCourtsGetter';
import { getCourtTimeBoundary } from '@Helpers/scheduling/getTimeBoundary';
import garman from '@Assemblies/generators/scheduling/garman/garman';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { findVenue } from '@Query/venues/findVenue';
import { findCourt } from '@Query/venues/findCourt';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { COURT_EXISTS, COURT_NOT_FOUND, INVALID_VALUES, VENUE_NOT_FOUND } from '@Constants/errorConditionConstants';

const D1 = '2026-03-01';
const D2 = '2026-03-02';

const ORIGINAL_TZ = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'UTC';
});
afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

function venueTournament(courtsCount = 2) {
  const result: any = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: 'v1', courtsCount, startTime: '08:00', endTime: '20:00', idPrefix: 'c' }],
    startDate: D1,
    endDate: D2,
    setState: true,
  });
  expect(result.success).toEqual(true);
  return tournamentEngine.getTournament().tournamentRecord;
}

function rewriteRecord(change: (tournamentRecord: any) => void) {
  const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
  change(tournamentRecord);
  const result: any = tournamentEngine.setState(tournamentRecord);
  expect(result.success).toEqual(true);
}

const storedVenue = () => tournamentEngine.getTournament().tournamentRecord.venues[0];

describe('generateCourts', () => {
  it('assigns names and IDs in the order given and leaves the caller arrays alone', () => {
    const uuids = ['a', 'b', 'c'];
    const courtNames = ['A', 'B', 'C'];
    let result: any = generateCourts({ count: 3, uuids, courtNames, dates: [D1] });
    expect(result.success).toEqual(true);
    expect(result.courts.map((court: any) => court.courtId)).toEqual(['a', 'b', 'c']);
    expect(result.courts.map((court: any) => court.courtName)).toEqual(['A', 'B', 'C']);
    expect(uuids).toEqual(['a', 'b', 'c']);
    expect(courtNames).toEqual(['A', 'B', 'C']);

    result = tournamentEngine.generateCourts({ count: 2, uuids: ['x', 'y'], namePrefix: 'Court' });
    expect(result.courts.map((court: any) => court.courtId)).toEqual(['x', 'y']);
    expect(result.courts.map((court: any) => court.courtName)).toEqual(['Court 1', 'Court 2']);
  });
});

describe('addCourt', () => {
  it('refuses a nested courtId that is already in the venue', () => {
    venueTournament(1);
    const existingId = storedVenue().courts[0].courtId;
    let result: any = tournamentEngine.addCourt({ venueId: 'v1', court: { courtId: existingId, courtName: 'Dup' } });
    expect(result.error).toEqual(COURT_EXISTS);
    expect(storedVenue().courts.length).toEqual(1);

    result = tournamentEngine.addCourt({ venueId: 'v1', court: { courtId: 'nested', courtName: 'New' } });
    expect(result.success).toEqual(true);
    expect(result.court.courtId).toEqual('nested');
  });

  it('refuses a courtId argument that differs from the nested courtId', () => {
    venueTournament(1);
    const result: any = tournamentEngine.addCourt({ venueId: 'v1', courtId: 'outer', court: { courtId: 'inner' } });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(storedVenue().courts.length).toEqual(1);
  });

  it('keeps the ID, capacity and notes of a practice booking', () => {
    venueTournament(1);
    const booking = {
      bookingId: 'b1',
      bookingType: 'PRACTICE',
      startTime: '08:00',
      endTime: '09:00',
      capacity: 4,
      notes: 'juniors',
    };
    const court = {
      courtName: 'P',
      dateAvailability: [{ date: D1, startTime: '08:00', endTime: '20:00', bookings: [booking] }],
    };
    const result: any = tournamentEngine.addCourt({ venueId: 'v1', court });
    expect(result.success).toEqual(true);
    const stored = storedVenue().courts.find((c: any) => c.courtName === 'P');
    expect(stored.dateAvailability[0].bookings).toEqual([booking]);
    expect(court.dateAvailability[0].bookings[0]).toEqual(booking);
  });
});

describe('addCourt attribute values', () => {
  it('stores an explicit 0 or false', () => {
    venueTournament(1);
    const court = { courtName: 'Z', altitude: 0, latitude: 0, longitude: 0, floodlit: false };
    const result: any = tournamentEngine.addCourt({ venueId: 'v1', court });
    expect(result.success).toEqual(true);
    expect(result.court).toMatchObject({ altitude: 0, latitude: 0, longitude: 0, floodlit: false });
  });
});

describe('getVenuesAndCourts with ignoreDisabled', () => {
  it('does not restore venue hours on a court disabled for every date it has', () => {
    venueTournament(1);
    rewriteRecord((record) => {
      const venue = record.venues[0];
      venue.defaultStartTime = '07:00';
      venue.defaultEndTime = '21:00';
      venue.courts[0].dateAvailability = [{ date: D1, startTime: '09:00', endTime: '17:00' }];
      venue.courts[0].disabled = { dates: [D1] };
    });
    const result: any = tournamentEngine.getVenuesAndCourts({ ignoreDisabled: true });
    expect(result.success).toEqual(true);
    expect(result.courts[0].dateAvailability).toEqual([]);
  });

  it('reads disabled false as enabled on a court with dated hours', () => {
    venueTournament(1);
    rewriteRecord((record) => {
      record.venues[0].courts[0].dateAvailability = [{ date: D1, startTime: '09:00', endTime: '17:00' }];
      record.venues[0].courts[0].disabled = false;
    });
    const result: any = tournamentEngine.getVenuesAndCourts({ ignoreDisabled: true });
    expect(result.success).toEqual(true);
    expect(result.courts[0].dateAvailability).toEqual([{ date: D1, startTime: '09:00', endTime: '17:00' }]);
  });

  it('gives a date-disabled court with no hours of its own the venue hours on other dates', () => {
    venueTournament(1);
    rewriteRecord((record) => {
      const venue = record.venues[0];
      venue.defaultStartTime = '07:00';
      venue.defaultEndTime = '21:00';
      delete venue.courts[0].dateAvailability;
      venue.courts[0].disabled = { dates: [D1] };
    });
    const result: any = tournamentEngine.getVenuesAndCourts({ ignoreDisabled: true, dates: [D2] });
    expect(result.success).toEqual(true);
    expect(result.courts[0].dateAvailability).toEqual([{ date: D2, startTime: '07:00', endTime: '21:00' }]);
  });
});

describe('time slots and virtual courts', () => {
  it('ends a free slot at closing when a booking begins after closing', () => {
    const courtDate = { startTime: '08:00', endTime: '12:00', bookings: [{ startTime: '13:00', endTime: '14:00' }] };
    const result: any = garman.generateTimeSlots({ courtDate });
    expect(result.timeSlots).toEqual([{ startTime: '08:00', endTime: '12:00' }]);
  });

  it('reports a booking that names an unknown court', () => {
    const courts = [{ courtId: 'c1', dateAvailability: [{ date: D1, startTime: '08:00', endTime: '20:00' }] }];
    const bookings = [{ courtId: 'ghost', matchUpId: 'm1', startTime: '10:00', endTime: '11:30' }];
    const result: any = tournamentEngine.generateVirtualCourts({ courts, bookings, scheduleDate: D1 });
    expect(result.virtualCourts[0].dateAvailability[0].bookings).toEqual([]);
    expect(result.unbookedMatchUpIds).toEqual(['m1']);
  });

  it('refuses a boolean booking filter at a period start', () => {
    const courts = [
      {
        courtId: 'c1',
        dateAvailability: [
          {
            date: D1,
            startTime: '08:00',
            endTime: '20:00',
            bookings: [{ startTime: '08:00', endTime: '09:00', bookingType: 'PRACTICE' }],
          },
        ],
      },
    ];
    const args = { courts, periodStart: '10:00', date: D1, averageMatchUpMinutes: 60 };
    let result: any = garman.getCourtsAvailableAtPeriodStart({ ...args, includeBookingTypes: true } as any);
    expect(result.error).toEqual(INVALID_VALUES);
    result = garman.getCourtsAvailableAtPeriodStart({ ...args, includeBookingTypes: ['PRACTICE'] });
    expect(result.availableToScheduleCount).toEqual(1);
  });
});

describe('first time slot and boundaries', () => {
  const courts: any = [{ courtId: 'c1', dateAvailability: [{ date: D1, startTime: '09:00', endTime: '12:00' }] }];

  it('starts at the window start inside a court slot that opened earlier', () => {
    const result: any = getFirstTimeSlotStartTime({
      averageMinutes: 60,
      startTime: '10:00',
      endTime: '12:00',
      courts,
      date: D1,
    });
    expect(result.firstTimeSlotStartTime).toEqual('10:00');
  });

  it('does not admit a slot with less time than a matchUp before the window ends', () => {
    const result: any = getFirstTimeSlotStartTime({
      averageMinutes: 60,
      startTime: '08:00',
      endTime: '09:30',
      courts,
      date: D1,
    });
    expect(result.firstTimeSlotStartTime).toBeUndefined();
  });

  it('returns no start without courts or hours', () => {
    const result: any = getFirstTimeSlotStartTime({ averageMinutes: 60, date: D1 });
    expect(result.firstTimeSlotStartTime).toBeUndefined();
  });

  it('takes the latest closing across dates as the closing boundary', () => {
    const court: any = {
      courtId: 'c1',
      dateAvailability: [
        { date: D1, startTime: '08:00', endTime: '16:00' },
        { date: D2, startTime: '10:00', endTime: '22:00' },
      ],
    };
    expect(getCourtTimeBoundary({ endTime: true, court })).toEqual('22:00');
    expect(getCourtTimeBoundary({ startTime: true, court })).toEqual('08:00');
  });
});

describe('getVenuesReport', () => {
  function twoTournaments() {
    const first: any = mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId: 'v1', courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
      startDate: D1,
      endDate: D1,
    });
    const second: any = mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId: 'v2', courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
      startDate: D1,
      endDate: D1,
    });
    const t1 = first.tournamentRecord;
    const t2 = second.tournamentRecord;
    return { t1, t2 };
  }

  function report(records: any[], args: any) {
    const result: any = tournamentEngine.setState(records);
    expect(result.success).toEqual(true);
    return tournamentEngine.getVenuesReport(args);
  }

  it('reports only the venues of the tournament asked for', () => {
    const { t1, t2 } = twoTournaments();
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId });
    expect(result.venuesReport.map((report: any) => report.venueId)).toEqual(['v1']);
  });

  it('does not count a disabled court', () => {
    const { t1, t2 } = twoTournaments();
    t1.venues[0].courts[1].disabled = true;
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId, dates: [D1] });
    expect(result.venuesReport[0].venueReport[D1].availableCourts).toEqual(1);
    expect(result.venuesReport[0].venueReport[D1].availableMinutes).toEqual(720);
  });

  it('reports a requested date from default court hours', () => {
    const { t1, t2 } = twoTournaments();
    for (const court of t1.venues[0].courts) court.dateAvailability = [{ startTime: '08:00', endTime: '10:00' }];
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId, dates: [D2] });
    expect(result.venuesReport[0].venueReport[D2]).toMatchObject({ availableCourts: 2, availableMinutes: 240 });
  });

  it('adds nothing for a court without hours on the date while another court is open', () => {
    const { t1, t2 } = twoTournaments();
    t1.venues[0].courts[1].dateAvailability = [{ date: D2, startTime: '08:00', endTime: '20:00' }];
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId, dates: [D1] });
    expect(result.venuesReport[0].venueReport[D1]).toMatchObject({ availableCourts: 1, availableMinutes: 720 });
  });

  it('reads a court without dateAvailability as having no hours', () => {
    const { t1, t2 } = twoTournaments();
    delete t1.venues[0].courts[1].dateAvailability;
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId, dates: [D1] });
    expect(result.venuesReport[0].venueReport[D1]).toMatchObject({ availableCourts: 1, availableMinutes: 720 });
  });

  it('reports a venue that omits courts', () => {
    const { t1, t2 } = twoTournaments();
    delete t1.venues[0].courts;
    t1.venues[0].dateAvailability = [{ date: D1, startTime: '08:00', endTime: '20:00' }];
    const result: any = report([t1, t2], { tournamentId: t1.tournamentId, dates: [D1] });
    expect(result.venuesReport[0].venueReport[D1]).toMatchObject({ availableCourts: 0, availableMinutes: 0 });
  });
});

describe('findVenue and findCourt across linked records', () => {
  it('refuses rather than throws when the record is absent from the records given', () => {
    const { tournamentRecord: tA }: any = mocksEngine.generateTournamentRecord({ venueProfiles: [{ courtsCount: 1 }] });
    const { tournamentRecord: tB }: any = mocksEngine.generateTournamentRecord({ venueProfiles: [{ courtsCount: 1 }] });
    const tournamentRecords = { [tB.tournamentId]: tB };
    let result: any = findVenue({ tournamentRecords, tournamentRecord: tA, venueId: 'missing' });
    expect(result.error).toEqual(VENUE_NOT_FOUND);
    result = findCourt({ tournamentRecords, tournamentRecord: tA, courtId: 'missing' });
    expect(result.error).toEqual(COURT_NOT_FOUND);
  });
});

describe('disabled courts across requested dates', () => {
  function dateDisabledCourt() {
    venueTournament(2);
    rewriteRecord((record) => {
      for (const court of record.venues[0].courts) {
        court.dateAvailability = [
          { date: D1, startTime: '08:00', endTime: '20:00' },
          { date: D2, startTime: '08:00', endTime: '20:00' },
        ];
      }
      record.venues[0].courts[0].disabled = { dates: [D1] };
    });
  }

  it('keeps a court available on one of the requested dates', () => {
    dateDisabledCourt();
    let result: any = tournamentEngine.getVenuesAndCourts({ ignoreDisabled: true, dates: [D1, D2] });
    expect(result.courts.length).toEqual(2);
    const court = result.courts.find((c: any) => c.courtId === 'c-1');
    expect(court.dateAvailability).toEqual([{ date: D2, startTime: '08:00', endTime: '20:00' }]);

    result = tournamentEngine.getVenuesAndCourts({ ignoreDisabled: true, dates: [D1] });
    expect(result.courts.map((c: any) => c.courtId)).toEqual(['c-2']);
  });

  it('keeps the courts that are not disabled for a tournament', () => {
    dateDisabledCourt();
    rewriteRecord((record) => {
      record.venues[0].courts[1].disabled = true;
    });
    const tournamentRecord = tournamentEngine.getTournament().tournamentRecord;
    let result: any = getTournamentVenuesAndCourts({ tournamentRecord, ignoreDisabled: true, dates: [D1] });
    expect(result.courts.map((c: any) => c.courtId)).toEqual([]);
    result = getTournamentVenuesAndCourts({ tournamentRecord, ignoreDisabled: true, dates: [D2] });
    expect(result.courts.map((c: any) => c.courtId)).toEqual(['c-1']);
    result = getTournamentVenuesAndCourts({ tournamentRecord, ignoreDisabled: true });
    expect(result.courts.map((c: any) => c.courtId)).toEqual(['c-1']);
  });
});

describe('generateCourts with an empty idPrefix', () => {
  it('reads an empty prefix as no prefix', () => {
    const result: any = tournamentEngine.generateCourts({ count: 2, idPrefix: '' });
    expect(result.success).toEqual(true);
    for (const court of result.courts) expect(court.courtId).toBeTruthy();
    expect(result.courts[0].courtId).not.toEqual(result.courts[1].courtId);
  });
});
