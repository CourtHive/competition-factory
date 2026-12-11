import { scheduledSortedMatchUps } from '@Functions/sorters/scheduledSortedMatchUps';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { SCHEDULED_DATE, SCHEDULED_TIME } from '@Constants/timeItemConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * `schedule.timeOrder` orders the matchUps that share one scheduled date and time. It is written through
 * `addMatchUpScheduleItems`, stored first-class, hydrated with the other schedule attributes, removed by the write that
 * changes the matchUp's date or time, and refused (writing nothing) when it is not a non-negative integer.
 */

const START_DATE = '2026-06-15';
const NEXT_DATE = '2026-06-16';

function setup() {
  const {
    venueIds: [venueId],
  } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 3 }],
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 16 }],
    endDate: '2026-06-18',
    startDate: START_DATE,
    setState: true,
  });
  const { courts } = tournamentEngine.getVenuesAndCourts();
  const { matchUps }: any = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } });
  const { matchUpId, drawId } = matchUps[0];
  return { matchUpId, drawId, venueId, courts, matchUps };
}

/** Raw read of the stored matchUp, not the hydrated one. */
function storedMatchUp(matchUpId: string, drawId: string) {
  const { drawDefinition }: any = tournamentEngine.getEvent({ drawId });
  for (const structure of drawDefinition?.structures ?? []) {
    const found = (structure.matchUps ?? []).find((m: any) => m.matchUpId === matchUpId);
    if (found) return found;
  }
  return undefined;
}

const storedSchedule = (matchUpId: string, drawId: string) => storedMatchUp(matchUpId, drawId)?.schedule ?? {};

function hydratedSchedule(matchUpId: string) {
  const { matchUps }: any = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { matchUpIds: [matchUpId] },
    inContext: true,
  });
  return matchUps[0]?.schedule ?? {};
}

function placeInBlock({ matchUpId, drawId }: { matchUpId: string; drawId: string }, timeOrder = 2) {
  const result: any = tournamentEngine.addMatchUpScheduleItems({
    schedule: { scheduledDate: START_DATE, scheduledTime: '09:00', timeOrder },
    matchUpId,
    drawId,
  });
  expect(result).toMatchObject(SUCCESS);
  expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(timeOrder);
}

describe('schedule.timeOrder: write and hydration', () => {
  it('is written first-class and read back in the hydrated schedule', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId }, 3);

    const stored = storedMatchUp(matchUpId, drawId);
    expect(stored.schedule).toEqual({ scheduledDate: START_DATE, scheduledTime: '09:00', timeOrder: 3 });
    // no legacy timeItem mirror
    expect(stored.timeItems ?? []).toEqual([]);

    expect(hydratedSchedule(matchUpId)).toMatchObject({
      scheduledDate: START_DATE,
      scheduledTime: '09:00',
      timeOrder: 3,
    });

    const { matchUp }: any = tournamentEngine.findMatchUp({ matchUpId, drawId, inContext: true });
    expect(matchUp.schedule.timeOrder).toEqual(3);

    const { dateMatchUps }: any = tournamentEngine.competitionScheduleMatchUps({
      matchUpFilters: { scheduledDate: START_DATE },
    });
    expect(dateMatchUps.find((m: any) => m.matchUpId === matchUpId).schedule.timeOrder).toEqual(3);
  });

  it('accepts 0 and keeps it (a stated zero is a value)', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId }, 0);
    expect(hydratedSchedule(matchUpId).timeOrder).toEqual(0);
  });

  it('is written alone, on a matchUp that already has its time', () => {
    const { matchUpId, drawId } = setup();
    tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: START_DATE, scheduledTime: '09:00' },
      matchUpId,
      drawId,
    });
    const result: any = tournamentEngine.addMatchUpScheduleItems({ schedule: { timeOrder: 1 }, matchUpId, drawId });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId)).toEqual({
      scheduledDate: START_DATE,
      scheduledTime: '09:00',
      timeOrder: 1,
    });
  });

  it('is removed by an explicit null', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const result: any = tournamentEngine.addMatchUpScheduleItems({ schedule: { timeOrder: null }, matchUpId, drawId });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId)).toEqual({ scheduledDate: START_DATE, scheduledTime: '09:00' });
    expect(hydratedSchedule(matchUpId).timeOrder).toBeUndefined();
  });

  it('is not an unwritable attribute: no warning, and errorOnUnknownAttributes does not refuse it', () => {
    const { matchUpId, drawId } = setup();
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { timeOrder: 4 },
      errorOnUnknownAttributes: true,
      matchUpId,
      drawId,
    });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(4);
  });

  it('is written by bulkScheduleMatchUps, per matchUp', () => {
    const { matchUps, drawId } = setup();
    const [first, second] = matchUps;
    const result: any = tournamentEngine.bulkScheduleMatchUps({
      matchUpDetails: [
        { matchUpId: first.matchUpId, schedule: { scheduledDate: START_DATE, scheduledTime: '10:00', timeOrder: 1 } },
        { matchUpId: second.matchUpId, schedule: { scheduledDate: START_DATE, scheduledTime: '10:00', timeOrder: 0 } },
      ],
    });
    expect(result.success).toEqual(true);
    expect(storedSchedule(first.matchUpId, drawId).timeOrder).toEqual(1);
    expect(storedSchedule(second.matchUpId, drawId).timeOrder).toEqual(0);
  });
});

describe('schedule.timeOrder: removed when the time block changes', () => {
  it('a new scheduledTime removes it in the same write', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledTime: '11:00' },
      matchUpId,
      drawId,
    });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId)).toEqual({ scheduledDate: START_DATE, scheduledTime: '11:00' });
    expect(hydratedSchedule(matchUpId).timeOrder).toBeUndefined();
  });

  it('a new scheduledDate removes it in the same write', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: NEXT_DATE },
      matchUpId,
      drawId,
    });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId)).toEqual({ scheduledDate: NEXT_DATE, scheduledTime: '09:00' });
    expect(hydratedSchedule(matchUpId).timeOrder).toBeUndefined();
  });

  it('clearing the time removes it', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    tournamentEngine.addMatchUpScheduleItems({ schedule: { scheduledTime: '' }, matchUpId, drawId });
    expect(storedSchedule(matchUpId, drawId)).toEqual({ scheduledDate: START_DATE });
  });

  it('the same time, in any spelling that converts to it, keeps it', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    for (const scheduledTime of ['09:00', '9:00', '9:00 AM', `${START_DATE}T09:00`]) {
      const result: any = tournamentEngine.addMatchUpScheduleItems({ schedule: { scheduledTime }, matchUpId, drawId });
      expect(result).toEqual(SUCCESS);
      expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(2);
    }
    tournamentEngine.addMatchUpScheduleItems({ schedule: { scheduledDate: START_DATE }, matchUpId, drawId });
    expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(2);
  });

  it('a new time and a new timeOrder in the same call: the new timeOrder wins', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const result: any = tournamentEngine.addMatchUpScheduleItems({
      schedule: { scheduledDate: NEXT_DATE, scheduledTime: '13:00', timeOrder: 5 },
      matchUpId,
      drawId,
    });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(matchUpId, drawId)).toEqual({
      scheduledDate: NEXT_DATE,
      scheduledTime: '13:00',
      timeOrder: 5,
    });
  });

  it('the direct date and time writers remove it too', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    let result: any = tournamentEngine.addMatchUpScheduledTime({ scheduledTime: '15:00', matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toBeUndefined();

    placeInBlock({ matchUpId, drawId });
    result = tournamentEngine.addMatchUpScheduledDate({ scheduledDate: NEXT_DATE, matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toBeUndefined();
  });

  it('a schedule given with an outcome that changes the time removes it; one that states it writes it', () => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
    let result: any = tournamentEngine.setMatchUpStatus({
      schedule: { scheduledTime: '10:30' },
      outcome,
      matchUpId,
      drawId,
    });
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).scheduledTime).toEqual('10:30');
    expect(storedSchedule(matchUpId, drawId).timeOrder).toBeUndefined();

    result = tournamentEngine.setMatchUpStatus({ schedule: { timeOrder: 7 }, outcome, matchUpId, drawId });
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(7);
  });

  it('clearMatchUpSchedule and clearScheduledMatchUps remove it with the date and time', () => {
    const { matchUps, drawId } = setup();
    const [first, second] = matchUps;
    placeInBlock({ matchUpId: first.matchUpId, drawId });
    placeInBlock({ matchUpId: second.matchUpId, drawId });

    let result: any = tournamentEngine.clearMatchUpSchedule({
      scheduleAttributes: [SCHEDULED_TIME],
      matchUpId: first.matchUpId,
      drawId,
    });
    expect(result).toEqual(SUCCESS);
    expect(storedSchedule(first.matchUpId, drawId)).toEqual({ scheduledDate: START_DATE });

    result = tournamentEngine.clearScheduledMatchUps({ scheduledDates: [START_DATE] });
    expect(result.success).toEqual(true);
    expect(storedMatchUp(second.matchUpId, drawId).schedule?.timeOrder).toBeUndefined();

    placeInBlock({ matchUpId: first.matchUpId, drawId });
    tournamentEngine.clearMatchUpSchedule({ scheduleAttributes: [SCHEDULED_DATE], matchUpId: first.matchUpId, drawId });
    expect(storedSchedule(first.matchUpId, drawId).timeOrder).toBeUndefined();
  });
});

describe('schedule.timeOrder: kept by changes that leave the time block alone', () => {
  it('a court, a venue, a court order, an annotation and time modifiers keep it', () => {
    const { matchUpId, drawId, venueId, courts } = setup();
    placeInBlock({ matchUpId, drawId });

    const writes = [
      { venueId },
      { scheduledDate: START_DATE, courtId: courts[0].courtId },
      { scheduledDate: START_DATE, courtId: courts[1].courtId },
      { courtOrder: 3 },
      { courtAnnotation: 'Show court' },
      { calledAt: `${START_DATE}T09:10:00.000Z` },
    ];
    for (const schedule of writes) {
      const result: any = tournamentEngine.addMatchUpScheduleItems({ schedule, matchUpId, drawId });
      expect(result.success).toEqual(true);
      expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(2);
    }
    expect(hydratedSchedule(matchUpId)).toMatchObject({ courtId: courts[1].courtId, courtOrder: 3, timeOrder: 2 });
  });
});

describe('schedule.timeOrder: invalid values are refused and nothing is written', () => {
  const invalid = [-1, 1.5, '2', '', Number.NaN, Number.POSITIVE_INFINITY, true, {}, [1]];

  it.each(invalid)('refuses %j', (timeOrder) => {
    const { matchUpId, drawId } = setup();
    placeInBlock({ matchUpId, drawId });
    const before = structuredClone(storedMatchUp(matchUpId, drawId));

    // given alone, and given with a time change that would otherwise remove the stored order
    for (const schedule of [{ timeOrder }, { scheduledTime: '16:00', timeOrder }]) {
      const result: any = tournamentEngine.addMatchUpScheduleItems({ schedule: schedule as any, matchUpId, drawId });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(storedMatchUp(matchUpId, drawId)).toEqual(before);
    }

    const result: any = tournamentEngine.bulkScheduleMatchUps({
      matchUpDetails: [{ matchUpId, schedule: { scheduledTime: '16:00', timeOrder } }],
    });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(storedMatchUp(matchUpId, drawId)).toEqual(before);
  });
});

describe('schedule.timeOrder: executionQueue and a saved record', () => {
  it('round-trips through executionQueue and a serialized record', () => {
    const { matchUpId, drawId } = setup();
    let result: any = tournamentEngine.executionQueue([
      {
        method: 'addMatchUpScheduleItems',
        params: { schedule: { scheduledDate: START_DATE, scheduledTime: '09:00', timeOrder: 6 }, matchUpId, drawId },
      },
    ]);
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toEqual(6);

    const { tournamentRecord }: any = tournamentEngine.getTournament();
    // the record as a server stores it: serialized text, read back
    const storedText = JSON.stringify(tournamentRecord);
    const saved = JSON.parse(storedText);
    result = tournamentEngine.setState(saved);
    expect(result.success).toEqual(true);
    expect(hydratedSchedule(matchUpId).timeOrder).toEqual(6);

    // a time change in a queue removes it there too
    result = tournamentEngine.executionQueue([
      { method: 'addMatchUpScheduleItems', params: { schedule: { scheduledTime: '12:00' }, matchUpId, drawId } },
    ]);
    expect(result.success).toEqual(true);
    expect(storedSchedule(matchUpId, drawId).timeOrder).toBeUndefined();
  });
});

describe('schedule.timeOrder: the scheduled order', () => {
  it('competitionScheduleMatchUps orders a time block by timeOrder; unordered matchUps follow, in their prior order', () => {
    const { matchUps, drawId } = setup();
    const ids = matchUps.slice(0, 5).map((m: any) => m.matchUpId);
    const block = { scheduledDate: START_DATE, scheduledTime: '09:00' };
    const orders = [3, undefined, 1, 1, undefined];
    ids.forEach((matchUpId: string, index: number) => {
      const timeOrder = orders[index];
      const schedule = timeOrder === undefined ? block : { ...block, timeOrder };
      tournamentEngine.addMatchUpScheduleItems({ schedule, matchUpId, drawId });
    });

    const { dateMatchUps }: any = tournamentEngine.competitionScheduleMatchUps({
      matchUpFilters: { scheduledDate: START_DATE },
    });
    const sorted = dateMatchUps.map((m: any) => m.matchUpId);
    // the two at timeOrder 1 tie and keep their order; then 3; then the two without one, in their order
    expect(sorted).toEqual([ids[2], ids[3], ids[0], ids[1], ids[4]]);
  });

  it('the sort reads timeOrder within a block only: an earlier time still comes first', () => {
    const early = {
      matchUpId: 'early',
      roundNumber: 1,
      schedule: { scheduledDate: START_DATE, scheduledTime: '08:00' },
    };
    const late = {
      schedule: { scheduledDate: START_DATE, scheduledTime: '10:00', timeOrder: 0 },
      matchUpId: 'late',
      roundNumber: 1,
    };
    const sorted = scheduledSortedMatchUps({ matchUps: [late, early] }).map(({ matchUpId }) => matchUpId);
    expect(sorted).toEqual(['early', 'late']);
  });
});
