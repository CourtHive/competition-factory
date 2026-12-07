import { validDateAvailability } from '@Validators/validateDateAvailability';
import { matchUpStartTime } from '@Query/matchUp/startTime';
import { matchUpEndTime } from '@Query/matchUp/endTime';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MATCHUPS_SCHEDULED_OUTSIDE_DATES } from '@Constants/errorConditionConstants';

const startDate = '2026-12-01';
const endDate = '2026-12-10';
const matchDay = '2026-12-06';

function oneMatchOnTheSixth() {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ venueId: 'v', courtsCount: 2, startTime: '08:00', endTime: '20:00' }],
    drawProfiles: [{ drawId: 'd', drawSize: 4 }],
    setState: true,
    startDate,
    endDate,
  });
  const { matchUpId } = tournamentEngine
    .allTournamentMatchUps()
    .matchUps.find((matchUp: any) => matchUp.roundNumber === 1);
  let result: any = tournamentEngine.addMatchUpScheduleItems({
    schedule: { scheduledDate: matchDay, scheduledTime: '15:00' },
    drawId: 'd',
    matchUpId,
  });
  expect(result.success).toEqual(true);
  result = tournamentEngine.allTournamentMatchUps({ inContext: false }).matchUps;
  expect(result.filter((m: any) => m.schedule?.scheduledDate).length).toEqual(1);
  return matchUpId;
}

describe('a new start date is compared with matches by calendar day', () => {
  it('control: the date alone accepts the match on that day', () => {
    oneMatchOnTheSixth();
    const result: any = tournamentEngine.setTournamentDates({ startDate: matchDay });
    expect(result.success).toEqual(true);
  });

  it.each(['12:00', '23:00'])('the same date at %s accepts it too', (time) => {
    oneMatchOnTheSixth();
    const result: any = tournamentEngine.setTournamentDates({ startDate: `${matchDay}T${time}` });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });

  it('control: a start date after the match day still refuses it', () => {
    const matchUpId = oneMatchOnTheSixth();
    const result: any = tournamentEngine.setTournamentDates({ startDate: '2026-12-07T00:00' });
    expect(result.error?.code).toEqual(MATCHUPS_SCHEDULED_OUTSIDE_DATES.code);
    expect(result.outOfRangeMatchUpIds).toEqual([matchUpId]);
  });
});

describe('start and end of play read alike', () => {
  function storedWith(patch: (stored: any) => void) {
    mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawId: 'd', drawSize: 4 }], setState: true });
    const record = tournamentEngine.getTournament().tournamentRecord;
    const stored = record.events[0].drawDefinitions[0].structures[0].matchUps[0];
    patch(stored);
    tournamentEngine.setState(record);
    const { matchUp } = tournamentEngine.findMatchUp({ drawId: 'd', matchUpId: stored.matchUpId });
    return matchUp;
  }

  it('first-class start and end times both reach the schedule', () => {
    const matchUp = storedWith((stored) => {
      stored.schedule = { ...stored.schedule, startTime: '10:00', endTime: '11:15' };
    });
    expect([matchUp.schedule.startTime, matchUp.schedule.endTime]).toEqual(['10:00', '11:15']);
  });

  it('numeric time items reach the schedule as strings', () => {
    const ms = Date.UTC(2026, 11, 6, 10, 0);
    const matchUp = storedWith((stored) => {
      stored.timeItems = [
        { itemType: 'SCHEDULE.TIME.START', itemValue: ms },
        { itemType: 'SCHEDULE.TIME.END', itemValue: ms + 3_600_000 },
      ];
    });
    expect(matchUp.schedule.startTime).toEqual('2026-12-06T10:00:00.000Z');
    expect(matchUp.schedule.endTime).toEqual('2026-12-06T11:00:00.000Z');
  });

  it('a value that is not a time does not reach the schedule', () => {
    const timeItems = [
      { itemType: 'SCHEDULE.TIME.START', itemValue: { at: 1 } },
      { itemType: 'SCHEDULE.TIME.END', itemValue: Number.NaN },
    ];
    expect(matchUpStartTime({ matchUp: { timeItems } }).startTime).toBeUndefined();
    expect(matchUpEndTime({ matchUp: { timeItems } }).endTime).toBeUndefined();
    expect(matchUpEndTime({ matchUp: { schedule: { endTime: 0 } } }).endTime).toEqual('1970-01-01T00:00:00.000Z');
  });
});

describe('court availability refuses what is not a date or a window', () => {
  function court() {
    mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId: 'v', courtsCount: 1, startTime: '08:00', endTime: '20:00' }],
      setState: true,
      startDate,
      endDate,
    });
    return tournamentEngine.getVenuesAndCourts().courts[0];
  }

  it.each([0, false])('an availability date of %s is refused', (date) => {
    const { courtId, dateAvailability } = court();
    const result: any = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ date, startTime: '08:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getVenuesAndCourts().courts[0].dateAvailability).toEqual(dateAvailability);
  });

  it('control: an undated window is accepted', () => {
    const { courtId } = court();
    const result: any = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ startTime: '08:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.success).toEqual(true);
  });

  it('a null availability is refused, not thrown', () => {
    const result: any = validDateAvailability({ dateAvailability: [null] });
    expect(result.error).toBeDefined();
  });

  it('a null booking is refused, not thrown', () => {
    const result: any = validDateAvailability({
      dateAvailability: [{ startTime: '08:00', endTime: '20:00', bookings: [null] }],
    });
    expect(result.error).toBeDefined();
  });

  it('a null availability through the engine is refused', () => {
    const { courtId } = court();
    const result: any = tournamentEngine.modifyCourtAvailability({ dateAvailability: [null], courtId });
    expect(result.error).toBeDefined();
  });
});

describe('every tournament date bound is a calendar day', () => {
  function tournament() {
    mocksEngine.generateTournamentRecord({ setState: true, startDate, endDate });
  }
  const info = () => tournamentEngine.getTournamentInfo().tournamentInfo;

  it('an active date on the day of a start carrying a time is in range', () => {
    tournament();
    const result: any = tournamentEngine.setTournamentDates({
      startDate: `${matchDay}T12:00`,
      activeDates: [matchDay],
    });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
  });

  it('a start and end on the same day are in order whatever their times', () => {
    tournament();
    const result: any = tournamentEngine.setTournamentDates({ startDate: `${matchDay}T12:00`, endDate: matchDay });
    expect(result.error).toBeUndefined();
    expect([info().startDate, info().endDate]).toEqual([matchDay, matchDay]);
  });

  it('a start carrying a time on the last day leaves the end date as it was', () => {
    tournament();
    const result: any = tournamentEngine.setTournamentStartDate({ startDate: `${endDate}T12:00` });
    expect(result.success).toEqual(true);
    expect(info().endDate).toEqual(endDate);
  });

  it('a start or end given with a time is stored as its calendar day', () => {
    tournament();
    const result: any = tournamentEngine.setTournamentDates({
      startDate: '2026-12-03T12:00',
      endDate: '2026-12-08T18:30',
    });
    expect(result.success).toEqual(true);
    expect([info().startDate, info().endDate]).toEqual(['2026-12-03', '2026-12-08']);
  });
});

describe('an undated availability window has one form', () => {
  function courtAndVenue() {
    mocksEngine.generateTournamentRecord({
      venueProfiles: [{ venueId: 'v', courtsCount: 1, startTime: '08:00', endTime: '20:00' }],
      setState: true,
      startDate,
      endDate,
    });
    return tournamentEngine.getVenuesAndCourts().courts[0];
  }

  it.each([null, ''])('a court refuses a second undated window written as %j', (date) => {
    const { courtId, dateAvailability } = courtAndVenue();
    const result: any = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [
        { startTime: '08:00', endTime: '12:00' },
        { date, startTime: '14:00', endTime: '20:00' },
      ],
      courtId,
    });
    expect(result.error).toBeDefined();
    expect(tournamentEngine.getVenuesAndCourts().courts[0].dateAvailability).toEqual(dateAvailability);
  });

  it.each([null, ''])('a venue refuses a second undated window written as %j', (date) => {
    courtAndVenue();
    const result: any = tournamentEngine.modifyVenue({
      venueId: 'v',
      modifications: {
        dateAvailability: [
          { startTime: '08:00', endTime: '12:00' },
          { date, startTime: '14:00', endTime: '20:00' },
        ],
      },
    });
    expect(result.error).toBeDefined();
  });

  it.each([null, ''])('a single undated window written as %j is stored without a date', (date) => {
    const { courtId } = courtAndVenue();
    const result: any = tournamentEngine.modifyCourtAvailability({
      dateAvailability: [{ date, startTime: '08:00', endTime: '20:00' }],
      courtId,
    });
    expect(result.success).toEqual(true);
    const [stored] = tournamentEngine.getVenuesAndCourts().courts[0].dateAvailability;
    expect('date' in stored).toEqual(false);
  });
});
