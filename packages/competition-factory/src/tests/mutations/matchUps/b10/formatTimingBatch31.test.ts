import { findCategoryTiming } from '@Acquire/findCategoryTiming';
import { setClock, setCompetitionClock } from '@Tools/clock';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as tools from '@Assemblies/tools';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// constants
import { END_DATE, END_TIME, RESUME_TIME, SCHEDULED_DATE, START_TIME, STOP_TIME } from '@Constants/timeItemConstants';
import { POLICY_TYPE_SCHEDULING } from '@Constants/policyConstants';
import { DOUBLES_SINGLES, SINGLES_DOUBLES } from '@Constants/scheduleConstants';
import { SCHEDULE_TIMING } from '@Constants/extensionConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

const ORIGINAL_TZ = process.env.TZ;
const MATCHUP_FORMAT = 'SET3-S:6/TB7';
const MINUTE = 60 * 1000;

// bare HH:MM times are read as process-local wall time: every expectation below holds in UTC
beforeEach(() => {
  process.env.TZ = 'UTC';
});

afterEach(() => {
  setCompetitionClock();
  setClock();
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** A one-matchUp tournament whose first matchUp carries `timeItems` exactly as an import would store them. */
function hydratedSchedule(timeItems: { itemType: string; itemValue: string }[]) {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 2 }], setState: true });
  const { tournamentRecord } = tournamentEngine.getTournament();
  const matchUp = tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps[0];
  matchUp.timeItems = timeItems;
  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  return matchUps.find(({ matchUpId }) => matchUpId === matchUp.matchUpId).schedule;
}

describe('matchUp duration across a midnight pause', () => {
  it('counts play on both sides of midnight when a pause spans it', () => {
    const schedule = hydratedSchedule([
      { itemType: SCHEDULED_DATE, itemValue: '2026-07-11' },
      { itemType: START_TIME, itemValue: '23:00' },
      { itemType: STOP_TIME, itemValue: '23:30' },
      { itemType: RESUME_TIME, itemValue: '00:30' },
      { itemType: END_TIME, itemValue: '01:00' },
      { itemType: END_DATE, itemValue: '2026-07-12' },
    ]);
    // 23:00-23:30 and 00:30-01:00
    expect(schedule.milliseconds).toEqual(60 * MINUTE);
    expect(schedule.time).toEqual('01:00:00');
  });

  it('still reads a same-day pause as before', () => {
    const schedule = hydratedSchedule([
      { itemType: SCHEDULED_DATE, itemValue: '2026-07-11' },
      { itemType: START_TIME, itemValue: '10:00' },
      { itemType: STOP_TIME, itemValue: '10:30' },
      { itemType: RESUME_TIME, itemValue: '11:00' },
      { itemType: END_TIME, itemValue: '12:00' },
    ]);
    expect(schedule.milliseconds).toEqual(90 * MINUTE);
  });

  it('reports no duration rather than NaN when a recorded start is not a time', () => {
    const schedule = hydratedSchedule([
      { itemType: START_TIME, itemValue: 'not a time' },
      { itemType: END_TIME, itemValue: '12:00' },
    ]);
    expect(Number.isNaN(schedule.milliseconds)).toEqual(false);
    expect(schedule.time).not.toEqual('NaN:NaN:NaN');
    expect(schedule.milliseconds).toBeUndefined();
    expect(schedule.time).toBeUndefined();
  });
});

describe('format average times', () => {
  it('treats a stored flat minutes block as no event timing instead of throwing', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventId: 'e1', drawProfiles: [{ drawSize: 4 }] }],
    });
    tournamentEngine.setState(tournamentRecord);
    let result: any = tournamentEngine.getMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, eventId: 'e1' });
    const withoutEventTiming = result.averageMinutes;
    expect(withoutEventTiming).toBeGreaterThan(0);

    result = tournamentEngine.addEventExtension({
      eventId: 'e1',
      extension: {
        name: SCHEDULE_TIMING,
        value: {
          matchUpAverageTimes: [{ matchUpFormatCodes: [MATCHUP_FORMAT], averageTimes: { minutes: { default: 40 } } }],
        },
      },
    });
    expect(result.success).toEqual(true);

    result = tournamentEngine.getMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, eventId: 'e1' });
    expect(result.error).toBeUndefined();
    expect(result.averageMinutes).toEqual(withoutEventTiming);
  });
});

describe('category timing', () => {
  const policyWith = (averageTimes: any[]) => ({
    [POLICY_TYPE_SCHEDULING]: {
      matchUpAverageTimes: [{ matchUpFormatCodes: [MATCHUP_FORMAT], averageTimes }],
    },
  });

  it('prefers a category-type entry over a catch-all listed before it', () => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: policyWith([
        { minutes: { default: 50 } },
        { categoryTypes: ['JUNIOR'], minutes: { default: 70 } },
      ]),
      setState: true,
    });
    let result: any = tournamentEngine.getMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      categoryType: 'JUNIOR',
    });
    expect(result.averageMinutes).toEqual(70);
    result = tournamentEngine.getMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, categoryType: 'ADULT' });
    expect(result.averageMinutes).toEqual(50);
  });

  it('prefers a category-name entry over a category-type entry', () => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: policyWith([
        // a type match that also lists two other names, ahead of the name match
        { categoryNames: ['U14', 'U16'], categoryTypes: ['JUNIOR'], minutes: { default: 70 } },
        { categoryNames: ['U18'], minutes: { default: 80 } },
      ]),
      setState: true,
    });
    let result: any = tournamentEngine.getMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      categoryName: 'U18',
      categoryType: 'JUNIOR',
    });
    expect(result.averageMinutes).toEqual(80);
  });

  it('gives a wheelchair category the default policy wheelchair time for the standard format', () => {
    // the default policy lists its catch-all ahead of its WHEELCHAIR entry for this format
    mocksEngine.generateTournamentRecord({ setState: true });
    let result: any = tournamentEngine.getMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      categoryType: 'WHEELCHAIR',
    });
    expect(result.averageMinutes).toEqual(120);
    result = tournamentEngine.getMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, categoryType: 'ADULT' });
    expect(result.averageMinutes).toEqual(90);
  });

  it('never reorders the arrays it is given', () => {
    const table = [{ minutes: { default: 50 } }, { categoryNames: ['U18'], minutes: { default: 80 } }];
    const copy = structuredClone(table);
    let result: any = findCategoryTiming({ timesBlockArray: [table as any], categoryName: 'U18' });
    expect(result.minutes.default).toEqual(80);
    expect(table).toEqual(copy);
  });
});

describe('modifyMatchUpFormatTiming recovery edits', () => {
  it('keeps a stored minutes-range recovery rule that names no format', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord();
    const rangeRule = {
      averageTimes: { greaterThan: 0, lessThan: 100 },
      recoveryTimes: [{ minutes: { default: 15 } }],
    };
    tournamentRecord.extensions = [
      ...(tournamentRecord.extensions ?? []),
      { name: SCHEDULE_TIMING, value: { matchUpRecoveryTimes: [rangeRule] } },
    ];
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.modifyMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      recoveryTimes: [{ categoryNames: ['U18'], minutes: { default: 10 } }],
    });
    expect(result.success).toEqual(true);

    const { tournamentRecord: updated } = tournamentEngine.getTournament();
    const timing =
      updated.scheduling?.timing ?? updated.extensions?.find(({ name }) => name === SCHEDULE_TIMING)?.value;
    expect(timing.matchUpRecoveryTimes).toEqual([
      rangeRule,
      {
        matchUpFormatCodes: [MATCHUP_FORMAT],
        recoveryTimes: [{ categoryNames: ['U18'], minutes: { default: 10 } }],
      },
    ]);
  });
});

describe('stringify refuses what parse rejects', () => {
  const { stringify, parse } = tools.formats;
  const base = { setFormat: { setTo: 6, tiebreakFormat: { tiebreakTo: 7 }, tiebreakAt: 6 } };

  it.each([-3, 2.5, 0])('refuses bestOf %s', (bestOf) => {
    let result: any = stringify({ ...base, bestOf });
    expect(result).toBeUndefined();
    result = stringify({ ...base, bestOf, exactly: 3 });
    expect(result).toBeUndefined();
  });

  it.each([-2, 1.5, 0])('refuses exactly %s', (exactly) => {
    let result: any = stringify({ ...base, exactly });
    expect(result).toBeUndefined();
  });

  it('still writes a positive integer count', () => {
    let result: any = stringify({ ...base, bestOf: 3 });
    expect(result).toEqual(MATCHUP_FORMAT);
    expect(stringify(parse(result))).toEqual(MATCHUP_FORMAT);
  });

  it('refuses a timed set without minutes', () => {
    let result: any = stringify({ bestOf: 1, setFormat: { timed: true } });
    expect(result).toBeUndefined();
    result = stringify({ bestOf: 1, simplified: true, setFormat: { timed: true } });
    expect(result).toBeUndefined();
    result = stringify({ bestOf: 1, setFormat: { timed: true, minutes: 0 } });
    expect(result).toBeUndefined();
    result = stringify({ bestOf: 1, setFormat: { timed: true, minutes: 20 } });
    expect(result).toEqual('SET1-S:T20');
  });

  it('refuses a whole-match time limit without minutes', () => {
    let result: any = stringify({ ...base, bestOf: 3, matchUpConstraint: { timed: true } });
    expect(result).toBeUndefined();
    result = stringify({ ...base, bestOf: 3, matchUpConstraint: { timed: true, minutes: 60 } });
    expect(result).toEqual(`${MATCHUP_FORMAT}-M:T60`);
  });

  it('refuses a consecutive count of zero', () => {
    let result: any = stringify({ ...base, bestOf: 3, gameFormat: { type: 'CONSECUTIVE', count: 0 } });
    expect(result).toBeUndefined();
    result = stringify({ ...base, bestOf: 3, gameFormat: { type: 'CONSECUTIVE', count: 3 } });
    expect(parse(result)?.gameFormat).toEqual({ type: 'CONSECUTIVE', count: 3 });
  });

  it('refuses a null finalSetFormat without throwing', () => {
    let result: any = stringify({ ...base, bestOf: 3, finalSetFormat: null });
    expect(result).toBeUndefined();
  });

  it('emits nothing parse rejects for these shapes', () => {
    const shapes = [
      { ...base, bestOf: -3 },
      { ...base, bestOf: 2.5 },
      { bestOf: 1, setFormat: { timed: true } },
      { ...base, bestOf: 3, gameFormat: { type: 'CONSECUTIVE', count: 0 } },
    ];
    for (const shape of shapes) {
      const code = stringify(shape);
      if (code !== undefined) expect(parse(code)).toBeDefined();
    }
  });
});

describe('findMatchUpFormatTiming keeps an explicit 0', () => {
  it('returns a policy recovery of 0 minutes rather than the caller default', () => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: {
        [POLICY_TYPE_SCHEDULING]: {
          matchUpRecoveryTimes: [
            { matchUpFormatCodes: [MATCHUP_FORMAT], recoveryTimes: [{ minutes: { default: 0 } }] },
          ],
        },
      },
      setState: true,
    });
    let result: any = tournamentEngine.findMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      defaultRecoveryMinutes: 15,
    });
    expect(result.recoveryMinutes).toEqual(0);
    expect(result.typeChangeRecoveryMinutes).toEqual(0);
  });

  it('returns a policy average of 0 minutes rather than the caller default', () => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: {
        [POLICY_TYPE_SCHEDULING]: {
          matchUpAverageTimes: [{ matchUpFormatCodes: [MATCHUP_FORMAT], averageTimes: [{ minutes: { default: 0 } }] }],
        },
      },
      setState: true,
    });
    let result: any = tournamentEngine.findMatchUpFormatTiming({
      matchUpFormat: MATCHUP_FORMAT,
      defaultAverageMinutes: 80,
    });
    expect(result.averageMinutes).toEqual(0);
  });
});

describe('format timing keeps an explicit 0 for an event type', () => {
  const recoveryPolicy = (minutes: Record<string, number>) => ({
    [POLICY_TYPE_SCHEDULING]: {
      matchUpRecoveryTimes: [{ matchUpFormatCodes: [MATCHUP_FORMAT], recoveryTimes: [{ minutes }] }],
    },
  });

  it('reads an event type stated as 0 minutes rather than the default minutes', () => {
    const policyDefinitions: any = recoveryPolicy({ [SINGLES]: 0, default: 60 });
    policyDefinitions[POLICY_TYPE_SCHEDULING].matchUpAverageTimes = [
      { matchUpFormatCodes: [MATCHUP_FORMAT], averageTimes: [{ minutes: { [SINGLES]: 0, default: 75 } }] },
    ];
    mocksEngine.generateTournamentRecord({ policyDefinitions, setState: true });
    let result: any = tournamentEngine.findMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, eventType: SINGLES });
    expect(result.recoveryMinutes).toEqual(0);
    expect(result.averageMinutes).toEqual(0);
    result = tournamentEngine.findMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, eventType: DOUBLES });
    expect(result.recoveryMinutes).toEqual(60);
    expect(result.averageMinutes).toEqual(75);
  });

  it.each([
    [SINGLES, SINGLES_DOUBLES],
    [DOUBLES, DOUBLES_SINGLES],
  ])('keeps a %s type-change recovery stated as 0 (%s)', (eventType, key) => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: recoveryPolicy({ default: 30, [key]: 0 }),
      setState: true,
    });
    let result: any = tournamentEngine.findMatchUpFormatTiming({ matchUpFormat: MATCHUP_FORMAT, eventType });
    expect(result.recoveryMinutes).toEqual(30);
    expect(result.typeChangeRecoveryMinutes).toEqual(0);
  });
});
