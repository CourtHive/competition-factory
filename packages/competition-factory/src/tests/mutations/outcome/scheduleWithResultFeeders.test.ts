import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  QUALIFYING,
  ROUND_ROBIN_WITH_PLAYOFF,
} from '@Constants/drawDefinitionConstants';
import { DOUBLE_WALKOVER, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ANACHRONISM } from '@Constants/errorConditionConstants';
import { TEAM } from '@Constants/matchUpTypes';

/**
 * A schedule sent with a result is judged against the matchUps of the same draw that feed its matchUp (winner links,
 * loser links, a qualifying round, the groups of a playoff) exactly as the scheduling call judges the same schedule
 * sent alone: refused with the same code, and then nothing is written, the result included. A feeder with no schedule
 * refuses nothing, and neither does a matchUp of another draw.
 */

const day0 = '2026-10-01';
const day1 = '2026-10-02';
const day2 = '2026-10-03';
const drawId = 'd';

type Ref = { matchUpId: string; drawId: string };
type Schedule = Record<string, string>;
type Row = [label: string, schedule: Schedule, refused: boolean, outcome?: Record<string, unknown>];

const won = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
const wonBySide2 = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;
const inProgress = { matchUpStatus: IN_PROGRESS, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] } };
const walkover = { matchUpStatus: WALKOVER, winningSide: 1 };

const record = () => makeDeepCopy(tournamentEngine.getTournament().tournamentRecord, false, true);
const matchUps = (): any[] => tournamentEngine.allTournamentMatchUps().matchUps;
const at = (all: any[], roundNumber: number, roundPosition: number) =>
  all.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition);
const scheduleAlone = ({ matchUpId, drawId }: Ref, schedule: Schedule): any =>
  tournamentEngine.addMatchUpScheduleItems({ matchUpId, drawId, schedule });
const withResult = ({ matchUpId, drawId }: Ref, schedule?: Schedule, outcome: any = won): any =>
  tournamentEngine.setMatchUpStatus({ matchUpId, drawId, outcome, schedule });
const storedMatchUp = ({ matchUpId, drawId }: Ref) => tournamentEngine.findMatchUp({ matchUpId, drawId }).matchUp;
const hydrated = ({ matchUpId }: Ref) => matchUps().find((m) => m.matchUpId === matchUpId);

function generate(drawProfiles: any[]) {
  mocksEngine.generateTournamentRecord({ drawProfiles, startDate: day0, endDate: day2, setState: true, nonRandom: 1 });
  return matchUps();
}

/** each feeder placed on day 1 at `time`, then played from `time` to `end` */
function play(feeders: Ref[], time = '10:00', end = '11:30') {
  for (const feeder of feeders) {
    expect(scheduleAlone(feeder, { scheduledDate: day1, scheduledTime: time }).success).toEqual(true);
    expect(withResult(feeder, { startTime: time, endTime: end }).success).toEqual(true);
  }
}

/** the schedule sent alone and sent with a result, each from the same record: the same answer, and a refusal whole */
function judge(target: Ref, [, schedule, refused, outcome = won]: Row) {
  const before = record();

  const alone = scheduleAlone(target, schedule);
  expect(alone.error?.code).toEqual(refused ? ANACHRONISM.code : undefined);
  tournamentEngine.setState(makeDeepCopy(before, false, true));

  const result = withResult(target, schedule, outcome);
  if (refused) {
    expect(result.error).toEqual(ANACHRONISM);
    expect(result.info).toEqual(alone.info);
    expect(result.context.blockingMatchUps).toEqual(alone.context.blockingMatchUps);
    expect(record()).toEqual(before);
  } else {
    expect(result.success).toEqual(true);
    expect(storedMatchUp(target).matchUpStatus).toEqual(outcome.matchUpStatus ?? 'COMPLETED');
    expect(hydrated(target).schedule).toMatchObject(schedule);
  }
  tournamentEngine.setState(makeDeepCopy(before, false, true));
}

describe('winner links: a semifinal whose two feeders were placed at 10:00 and played until 11:30', () => {
  function semifinal({ placed, final }: { placed?: boolean; final?: Schedule } = {}) {
    const all = generate([{ drawId, drawSize: 8 }]);
    const target: Ref = at(all, 2, 1);
    play([at(all, 1, 1), at(all, 1, 2)]);
    if (placed) expect(scheduleAlone(target, { scheduledDate: day1, scheduledTime: '13:00' }).success).toEqual(true);
    if (final) expect(scheduleAlone(at(all, 3, 1), final).success).toEqual(true);
    return target;
  }

  const unplaced: Row[] = [
    ['a time before the feeders, the same day', { scheduledDate: day1, scheduledTime: '09:00' }, true],
    ['the time of the feeders', { scheduledDate: day1, scheduledTime: '10:00' }, true],
    ['an earlier date', { scheduledDate: day0 }, true],
    ['a date-time on an earlier day', { scheduledTime: `${day0}T09:00` }, true],
    ['a time before the feeders, in progress', { scheduledDate: day1, scheduledTime: '09:00' }, true, inProgress],
    ['a time before the feeders, a walkover', { scheduledDate: day1, scheduledTime: '09:00' }, true, walkover],
    [
      'a time before the feeders, a double walkover',
      { scheduledDate: day1, scheduledTime: '09:00' },
      true,
      { matchUpStatus: DOUBLE_WALKOVER },
    ],
    ['the date of the feeders and no time', { scheduledDate: day1 }, false],
    ['a later time the same day', { scheduledDate: day1, scheduledTime: '12:00' }, false],
    ['a later date', { scheduledDate: day2 }, false],
    ['a start time and no date anywhere', { startTime: '09:00' }, false],
  ];
  it.each(unplaced)('not yet placed: %s', (...row) => judge(semifinal(), row));

  const placed: Row[] = [
    ['a start before the feeders ended', { startTime: '11:00' }, true],
    ['a start and an end before the feeders started', { startTime: '08:00', endTime: '09:00' }, true],
    ['an end before the feeders ended', { endTime: '11:00' }, true],
    ['moved to a time before the feeders', { scheduledTime: '09:30' }, true],
    ['a start the minute the feeders ended', { startTime: '11:30' }, false],
    ['a start and an end after the feeders', { startTime: '13:00', endTime: '14:00' }, false],
    ['the schedule it already has', { scheduledDate: day1, scheduledTime: '13:00' }, false],
  ];
  it.each(placed)('placed at 13:00: %s', (...row) => judge(semifinal({ placed: true }), row));

  it('a refused schedule leaves a result already entered as it was', () => {
    const target = semifinal({ placed: true });
    expect(withResult(target).success).toEqual(true);
    const rows: Row[] = [
      ['a changed winner', { startTime: '11:00' }, true, wonBySide2],
      ['the same result', { scheduledTime: '09:00' }, true, won],
    ];
    for (const [, schedule, , outcome] of rows) {
      const before = record();
      expect(scheduleAlone(target, schedule).error).toEqual(ANACHRONISM);
      expect(withResult(target, schedule, outcome).error).toEqual(ANACHRONISM);
      expect(record()).toEqual(before);
      expect(storedMatchUp(target).winningSide).toEqual(1);
    }
  });

  it('the matchUp it feeds orders it the same way', () => {
    const target = semifinal({ placed: true, final: { scheduledDate: day1, scheduledTime: '15:00' } });
    judge(target, ['a time after the final', { scheduledTime: '16:00' }, true]);
    judge(target, ['a time before the final', { scheduledTime: '14:00' }, false]);
  });
});

describe('feeders with no schedule refuse nothing', () => {
  const rows: Row[] = [
    ['a date and a time', { scheduledDate: day0, scheduledTime: '09:00' }, false],
    ['a date, a start and an end', { scheduledDate: day0, startTime: '09:00', endTime: '10:00' }, false],
    ['a start and an end with no date', { startTime: '09:00', endTime: '10:00' }, false],
  ];
  it.each(rows)('no matchUp of the draw is scheduled: %s', (...row) => {
    const all = generate([{ drawId, drawSize: 8 }]);
    for (const feeder of [at(all, 1, 1), at(all, 1, 2)]) expect(withResult(feeder).success).toEqual(true);
    judge(at(all, 2, 1), row);
  });

  it('a result with no schedule is entered beside scheduled feeders', () => {
    const all = generate([{ drawId, drawSize: 8 }]);
    play([at(all, 1, 1), at(all, 1, 2)]);
    expect(withResult(at(all, 2, 1)).success).toEqual(true);
    expect(storedMatchUp(at(all, 2, 1)).winningSide).toEqual(1);
  });

  it('one feeder scheduled and one not: only the scheduled one is in the way', () => {
    const all = generate([{ drawId, drawSize: 8 }]);
    play([at(all, 1, 1)]);
    expect(withResult(at(all, 1, 2)).success).toEqual(true);
    const target: Ref = at(all, 2, 1);
    const before = record();
    const result = withResult(target, { scheduledDate: day1, scheduledTime: '09:00' });
    expect(result.error).toEqual(ANACHRONISM);
    expect(result.context.blockingMatchUps.map((m: any) => m.matchUpId)).toEqual([at(all, 1, 1).matchUpId]);
    expect(record()).toEqual(before);
    judge(target, ['after the scheduled feeder', { scheduledDate: day1, scheduledTime: '12:00' }, false]);
  });
});

describe('only the same draw is read', () => {
  it('matchUps of another draw, and of another branch of the same draw, are not feeders', () => {
    const all = generate([
      { drawId, drawSize: 8 },
      { drawId: 'other', drawSize: 8 },
    ]);
    const own = all.filter((m) => m.drawId === drawId);
    const other = all.filter((m) => m.drawId === 'other');
    play([at(own, 1, 1), at(own, 1, 2)]);
    // later than the schedule below: the other draw's first round and the other half of this draw
    play([at(other, 1, 1), at(other, 1, 2), at(own, 1, 3)], '14:00', '15:30');
    const schedule = { scheduledDate: day1, scheduledTime: '12:00', startTime: '12:00', endTime: '13:00' };
    judge(at(own, 2, 1), ['between its feeders and the others', schedule, false]);
  });
});

describe('loser links: a consolation matchUp fed by the losers of two first round matchUps', () => {
  function consolation(placed?: boolean) {
    const all = generate([{ drawId, drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION }]);
    const main = all.filter((m) => m.stage === MAIN);
    play([at(main, 1, 1), at(main, 1, 2)]);
    const target: Ref = at(
      matchUps().filter((m) => m.stage !== MAIN),
      1,
      1,
    );
    if (placed) expect(scheduleAlone(target, { scheduledDate: day1, scheduledTime: '13:00' }).success).toEqual(true);
    return target;
  }
  const unplaced: Row[] = [
    ['a time before the feeders', { scheduledDate: day1, scheduledTime: '09:00' }, true],
    ['an earlier date', { scheduledDate: day0 }, true],
    ['a later time', { scheduledDate: day1, scheduledTime: '12:00' }, false],
  ];
  it.each(unplaced)('not yet placed: %s', (...row) => judge(consolation(), row));
  const placed: Row[] = [
    ['a start before the feeders ended', { startTime: '11:00' }, true],
    ['a start after the feeders', { startTime: '13:00' }, false],
  ];
  it.each(placed)('placed at 13:00: %s', (...row) => judge(consolation(true), row));
});

describe('a qualifying round: a main draw matchUp whose qualifier won a final played 12:00 to 13:30', () => {
  function qualifierSeat(placed?: boolean) {
    const qualifyingProfiles = [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }];
    const qualifying = generate([{ drawId, drawSize: 8, qualifyingProfiles }]).filter((m) => m.stage === QUALIFYING);
    play(qualifying.filter((m) => m.roundNumber === 1));
    play(
      qualifying.filter((m) => m.roundNumber === 2),
      '12:00',
      '13:30',
    );
    expect(tournamentEngine.qualifierProgression({ drawId }).success).toEqual(true);
    const target: Ref = matchUps().find(
      (m) => m.stage === MAIN && m.roundNumber === 1 && m.sides?.some((side: any) => side.qualifier),
    );
    if (placed) expect(scheduleAlone(target, { scheduledDate: day1, scheduledTime: '15:00' }).success).toEqual(true);
    return target;
  }
  const unplaced: Row[] = [
    ['a time before the qualifying final', { scheduledDate: day1, scheduledTime: '11:00' }, true],
    ['a time after it', { scheduledDate: day1, scheduledTime: '15:00' }, false],
  ];
  it.each(unplaced)('not yet placed: %s', (...row) => judge(qualifierSeat(), row));
  const placed: Row[] = [
    ['a start before the qualifying final ended', { startTime: '13:00' }, true],
    ['a start after it ended', { startTime: '14:00' }, false],
  ];
  it.each(placed)('placed at 15:00: %s', (...row) => judge(qualifierSeat(true), row));
});

describe('groups and a playoff: a playoff matchUp fed by every matchUp of the groups', () => {
  function playoff(placed?: boolean) {
    const groups = generate([{ drawId, drawSize: 8, drawType: ROUND_ROBIN_WITH_PLAYOFF }]).filter(
      (m) => m.stage === MAIN,
    );
    play(groups);
    const structureId = groups[0].containerStructureId ?? groups[0].structureId;
    expect(tournamentEngine.automatedPlayoffPositioning({ drawId, structureId }).success).toEqual(true);
    const target: Ref = matchUps().find((m) => m.stage !== MAIN && m.roundNumber === 1);
    if (placed) expect(scheduleAlone(target, { scheduledDate: day1, scheduledTime: '13:00' }).success).toEqual(true);
    return target;
  }
  const unplaced: Row[] = [
    ['a time before the groups', { scheduledDate: day1, scheduledTime: '09:00' }, true],
    ['an earlier date', { scheduledDate: day0 }, true],
    ['a later time', { scheduledDate: day1, scheduledTime: '14:00' }, false],
  ];
  it.each(unplaced)('not yet placed: %s', (...row) => judge(playoff(), row));
  const placed: Row[] = [
    ['a start before the groups ended', { startTime: '11:00' }, true],
    ['a start after the groups', { startTime: '13:00' }, false],
  ];
  it.each(placed)('placed at 13:00: %s', (...row) => judge(playoff(true), row));
});

describe('team matches: a final fed by two team matches placed at 10:00 and played until 11:30', () => {
  function teamFinal(placed?: boolean) {
    generate([{ drawId, drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat('DOMINANT_DUO') }]);
    expect(generateAndAttachLineUps(tournamentEngine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const duals = () => matchUps().filter((m) => m.matchUpType === TEAM);
    for (const dual of duals().filter((m) => m.roundNumber === 1)) {
      expect(scheduleAlone(dual, { scheduledDate: day1, scheduledTime: '10:00' }).success).toEqual(true);
      expect(scheduleAlone(dual, { startTime: '10:00', endTime: '11:30' }).success).toEqual(true);
      for (const { matchUpId } of dual.tieMatchUps)
        expect(withResult({ matchUpId, drawId }, undefined, { winningSide: 1 }).success).toEqual(true);
    }
    const target: Ref = duals().find((m) => m.roundNumber === 2);
    if (placed) expect(scheduleAlone(target, { scheduledDate: day1, scheduledTime: '13:00' }).success).toEqual(true);
    return target;
  }
  const unplaced: Row[] = [
    ['a time before the feeders', { scheduledDate: day1, scheduledTime: '09:00' }, true, walkover],
    ['a later time', { scheduledDate: day1, scheduledTime: '12:00' }, false, walkover],
  ];
  it.each(unplaced)('not yet placed: %s', (...row) => judge(teamFinal(), row));
  const placed: Row[] = [
    ['a start before the feeders ended', { startTime: '11:00' }, true, walkover],
    ['a start after the feeders', { startTime: '13:00' }, false, walkover],
  ];
  it.each(placed)('placed at 13:00: %s', (...row) => judge(teamFinal(true), row));
});
