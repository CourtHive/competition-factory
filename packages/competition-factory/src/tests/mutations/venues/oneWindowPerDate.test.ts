import { AvailabilityEngine } from '@Assemblies/engines/availability/AvailabilityEngine';
import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { captureNotices } from '../notifications/noticeConformance/harness';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

/*
 * A court or venue holds at most one availability window per date and one undated window; a gap in a day is a booking.
 * A second window was stored, but the scheduler read only the first and the AvailabilityEngine the last.
 */

const date = '2024-03-20';
const venueId = 'v1';
const morning = { startTime: '08:00', endTime: '13:00' };
const evening = { startTime: '15:00', endTime: '21:00' };

function tournament() {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId, courtsCount: 1 }],
    startDate: date,
    endDate: date,
    setState: true,
  });
  return tournamentEngine.getCourts().courts[0].courtId;
}

/** the call is refused with INVALID_VALUES naming the date; nothing is written or announced */
function expectRefused(call: () => any, context: any) {
  const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  let result: any;
  const notices = captureNotices(() => {
    result = call();
  });
  expect(result.error).toEqual(INVALID_VALUES);
  expect(result.context).toEqual(context);
  expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
  expect(notices).toEqual([]);
}

describe('one availability window per date', () => {
  const twoDated = [
    { date, ...morning },
    { date, ...evening },
  ];
  const twoUndated = [morning, evening];

  it('addCourts refuses two windows on a date, and two undated windows', () => {
    tournament();
    for (const [dateAvailability, context] of [
      [twoDated, { date }],
      [twoUndated, { undated: true }],
    ] as const) {
      expectRefused(() => tournamentEngine.addCourts({ venueId, courtsCount: 1, dateAvailability }), context);
    }
  });

  it('addCourt refuses two windows on a date', () => {
    tournament();
    const court = { courtName: 'New', dateAvailability: twoDated };
    expectRefused(() => tournamentEngine.addCourt({ venueId, court }), { date });
  });

  it('modifyCourt and modifyCourtAvailability refuse windows that stay apart', () => {
    const courtId = tournament();
    expectRefused(() => tournamentEngine.modifyCourtAvailability({ courtId, dateAvailability: twoDated }), { date });
    expectRefused(() => tournamentEngine.modifyCourt({ courtId, modifications: { dateAvailability: twoUndated } }), {
      undated: true,
    });
  });

  it('addVenue and modifyVenue refuse two windows on a date', () => {
    tournament();
    expectRefused(() => tournamentEngine.addVenue({ venue: { venueName: 'Other', dateAvailability: twoDated } }), {
      date,
    });
    expectRefused(() => tournamentEngine.modifyVenue({ venueId, modifications: { dateAvailability: twoDated } }), {
      date,
    });
    const courtId = tournamentEngine.getCourts().courts[0].courtId;
    expectRefused(
      () =>
        tournamentEngine.modifyVenue({
          modifications: { courts: [{ courtId, dateAvailability: twoDated }] },
          venueId,
        }),
      { date },
    );
  });

  it('a dated and an undated window together, and windows on different dates, are accepted', () => {
    const courtId = tournament();
    const dateAvailability = [{ ...morning }, { date, ...evening }, { date: '2024-03-21', ...morning }];
    expect(tournamentEngine.modifyCourtAvailability({ courtId, dateAvailability }).success).toEqual(true);
    expect(tournamentEngine.addCourts({ venueId, courtsCount: 1, dateAvailability }).success).toEqual(true);
  });

  it('modifyCourtAvailability merges overlapping windows into one, keeping the later end', () => {
    const courtId = tournament();
    const result = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [
        { date, startTime: '08:00', endTime: '17:00' },
        { date, startTime: '09:00', endTime: '10:00' },
      ],
      courtId,
    });
    expect(result.success).toEqual(true);
    const court = tournamentEngine.getCourts().courts.find((c) => c.courtId === courtId);
    expect(court.dateAvailability).toEqual([{ date, startTime: '08:00', endTime: '17:00' }]);
  });

  it('a gap is a booking, and the scheduler and AvailabilityEngine read the same window', () => {
    const courtId = tournament();
    const dateAvailability = [
      // the dated window is listed after the undated one: both readers still take it for its date
      { startTime: '07:00', endTime: '22:00' },
      { date, startTime: '08:00', endTime: '21:00', bookings: [{ startTime: '13:00', endTime: '15:00' }] },
    ];
    expect(tournamentEngine.modifyCourtAvailability({ courtId, dateAvailability }).success).toEqual(true);

    const { tournamentRecord } = tournamentEngine.getTournament();
    const court = tournamentEngine.getCourts().courts.find((c) => c.courtId === courtId);
    const engine = new AvailabilityEngine();
    engine.init(tournamentRecord, { tournamentId: tournamentRecord.tournamentId });
    const courtRef = { tournamentId: tournamentRecord.tournamentId, venueId, courtId };

    for (const day of [date, '2024-03-22']) {
      const { startTime, endTime } = getCourtDateAvailability({ court, date: day })!;
      expect(engine.getCourtAvailability(courtRef, day)).toEqual({ startTime, endTime });
    }
    expect(engine.getCourtAvailability(courtRef, date)).toEqual({ startTime: '08:00', endTime: '21:00' });
    expect(engine.getCourtAvailability(courtRef, '2024-03-22')).toEqual({ startTime: '07:00', endTime: '22:00' });
  });
});
