import { projectMatchUpsFinish } from '@Query/matchUps/finishProjection/projectMatchUpsFinish';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import { SINGLES } from '@Constants/matchUpTypes';

/** one matchUp's projection, or the value of one line in a keyed list, by matchUpId */
const byId = (list: any[] | undefined, matchUpId: string) => list?.find((item: any) => item.matchUpId === matchUpId);

const STANDARD = 'SET3-S:6/TB7';
const MATCH_TIEBREAK = 'SET3-S:6/TB7-F:TB10';

/** a real mocks matchUp, with the format and score under test */
function singlesMatchUps() {
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 32 }], setState: true });
  return tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [SINGLES] } }).matchUps;
}

const scoreOf = (matchUpFormat: string, scoreString: string) =>
  (mocksEngine.generateOutcomeFromScoreString({ matchUpFormat, scoreString }) as any).outcome.score;

function scored(matchUpFormat: string, scoreStrings: string[]) {
  const pool = singlesMatchUps();
  return scoreStrings.map((scoreString, index) => ({
    ...pool[index],
    matchUpFormat,
    matchUpStatus: 'IN_PROGRESS',
    winningSide: undefined,
    score: scoreString ? scoreOf(matchUpFormat, scoreString) : undefined,
  }));
}

function project(matchUpFormat: string, scoreStrings: string[], averageMinutes = 90) {
  const matchUps = scored(matchUpFormat, scoreStrings);
  const result: any = projectMatchUpsFinish({ matchUps, assumptions: { averageMinutes } });
  expect(result.success).toEqual(true);
  return matchUps.map((matchUp) => byId(result.projections, matchUp.matchUpId));
}

describe('projectMatchUpsFinish: one match', () => {
  it('reproduces the plan figures for best of three with a deciding match tiebreak', () => {
    const [fresh, firstSet, ahead, closing, behind, decider, tiebreak, nearlyDone] = project(MATCH_TIEBREAK, [
      '',
      '6-3',
      '6-3 4-2',
      '6-3 5-2',
      '6-3 2-4',
      '6-3 3-6',
      '6-3 6-6',
      '6-3 3-6 [7-4]',
    ]);
    expect(fresh.expectedPointsLeft).toBeCloseTo(140, 0);
    expect(fresh.expectedMinutesLeft).toBeCloseTo(90, 5);
    expect(firstSet.expectedPointsLeft).toBeCloseTo(74, 0);
    expect(ahead.expectedPointsLeft).toBeCloseTo(28, 0);
    expect(ahead.expectedMinutesLeft).toBeCloseTo(18, 0);
    expect(ahead.winProbability[0]).toBeCloseTo(0.93, 2);
    expect(closing.expectedPointsLeft).toBeCloseTo(13, 0);
    expect(behind.expectedPointsLeft).toBeCloseTo(40, 0);
    expect(decider.expectedPointsLeft).toBeCloseTo(17, 0);
    expect(decider.endsThisSet).toEqual(1);
    expect(tiebreak.expectedPointsLeft).toBeCloseTo(20, 0);
    expect(nearlyDone.expectedPointsLeft).toBeCloseTo(6, 0);
    expect(nearlyDone.winProbability[0]).toBeCloseTo(0.86, 1);
    // a match tiebreak is short: going into one ranks above 6-3 4-2
    expect(decider.expectedMinutesLeft).toBeLessThan(ahead.expectedMinutesLeft);
  });

  it('drops a match down when the trailing side levels: the full third set', () => {
    const [ahead, level, third, thirdAhead] = project(STANDARD, ['6-3 4-2', '6-3 5-5', '6-3 3-6', '6-3 3-6 4-1'], 110);
    expect(ahead.expectedMinutesLeft).toBeCloseTo(24, 0);
    expect(level.expectedMinutesLeft).toBeCloseTo(36, 0);
    expect(third.expectedMinutesLeft).toBeCloseTo(44, 0);
    expect(thirdAhead.expectedMinutesLeft).toBeCloseTo(17, 0);
    // progress can go down: 6-3 5-5 is less finished than 6-3 4-2
    expect(level.fractionComplete).toBeLessThan(ahead.fractionComplete);
    expect(third.fractionComplete).toBeLessThan(level.fractionComplete);
  });

  it('returns every field, and a range around the expectation', () => {
    const [projection] = project(STANDARD, ['6-3 4-2']);
    expect(Object.keys(projection).sort()).toEqual(
      [
        'basis',
        'endsThisSet',
        'expectedMinutesLeft',
        'expectedPointsLeft',
        'fractionComplete',
        'matchUpId',
        'minPointsLeft',
        'pointsLeftSpread',
        'range',
        'winProbability',
      ].sort(),
    );
    expect(projection.basis).toEqual('games');
    expect(projection.minPointsLeft).toEqual(8);
    expect(projection.range[0]).toBeLessThan(projection.expectedMinutesLeft);
    expect(projection.range[1]).toBeGreaterThan(projection.expectedMinutesLeft);
    expect(projection.pointsLeftSpread).toBeGreaterThan(0);
  });

  it('uses the point score when one is recorded', () => {
    const [matchUp] = scored(STANDARD, ['6-3 5-2']);
    let result: any = projectMatchUpsFinish({ matchUps: [matchUp] });
    const games = byId(result.projections, matchUp.matchUpId);
    const withPoints = { ...matchUp, score: { ...matchUp.score, side1PointScore: '40', side2PointScore: '0' } };
    result = projectMatchUpsFinish({ matchUps: [withPoints] });
    const points = byId(result.projections, matchUp.matchUpId);
    expect(points.basis).toEqual('points');
    expect(points.minPointsLeft).toEqual(1);
    expect(points.expectedPointsLeft).toBeLessThan(games.expectedPointsLeft);
    expect(points.endsThisSet).toBeGreaterThan(games.endsThisSet);
  });

  it('projects a tiebreak in progress from its points', () => {
    const [matchUp] = scored(STANDARD, ['6-3 6-6']);
    const set = { ...matchUp.score.sets[1], side1TiebreakScore: 6, side2TiebreakScore: 2, winningSide: undefined };
    const inTiebreak = { ...matchUp, score: { sets: [matchUp.score.sets[0], set] } };
    const result: any = projectMatchUpsFinish({ matchUps: [inTiebreak] });
    const projection = byId(result.projections, matchUp.matchUpId);
    expect(projection.minPointsLeft).toEqual(1);
    expect(projection.winProbability[0]).toBeGreaterThan(0.9);
  });

  it('covers each format kind the point model reads, and falls back for the rest', () => {
    const fresh = (matchUpFormat: string) => project(matchUpFormat, [''])[0];
    const advantage = fresh('SET3-S:6');
    const noAd = fresh('SET3-S:6NOAD/TB7');
    const tiebreakSets = fresh(STANDARD);
    expect(advantage.expectedPointsLeft).toBeGreaterThan(tiebreakSets.expectedPointsLeft);
    expect(noAd.expectedPointsLeft).toBeLessThan(tiebreakSets.expectedPointsLeft);
    for (const projection of [advantage, noAd, tiebreakSets]) expect(projection.basis).toEqual('games');

    const exactly = fresh('SET3X-S:6/TB7');
    expect(exactly.minPointsLeft).toEqual(72);
    const consecutive = fresh('SET1-S:6-G:3C');
    expect(consecutive.expectedPointsLeft).toBeGreaterThan(18);
    const rally = fresh('SET3-S:TB11');
    expect(rally.minPointsLeft).toEqual(22);
    expect(rally.winProbability).toEqual([0.5, 0.5]);

    const timed = fresh('SET1-S:T20');
    expect(timed.basis).toEqual('clock');
    expect(timed.expectedMinutesLeft).toEqual(20);
    expect(fresh('SET1-S:O3').basis).toEqual('average');
    expect(fresh('SET1-S:P32').basis).toEqual('average');
    expect(fresh('not a format').basis).toEqual('average');
  });

  it('blends in the match pace once it has a start time, and gives an expected end', () => {
    const [matchUp] = scored(STANDARD, ['6-3 4-2']);
    const now = Date.parse('2026-12-26T15:00:00Z');
    const slow = { ...matchUp, schedule: { ...matchUp.schedule, startTime: '2026-12-26T13:30:00Z' } };
    let result: any = projectMatchUpsFinish({ matchUps: [matchUp], now });
    const policyPace = byId(result.projections, matchUp.matchUpId);
    result = projectMatchUpsFinish({ matchUps: [slow], now: '2026-12-26T15:00:00Z' });
    const ownPace = byId(result.projections, matchUp.matchUpId);
    expect(ownPace.expectedMinutesLeft).toBeGreaterThan(policyPace.expectedMinutesLeft);
    expect(Date.parse(ownPace.expectedEnd)).toBeCloseTo(now + ownPace.expectedMinutesLeft * 60000, -3);
    const measured = { ...matchUp, schedule: { ...matchUp.schedule, milliseconds: 90 * 60000 } };
    result = projectMatchUpsFinish({ matchUps: [measured] });
    expect(byId(result.projections, matchUp.matchUpId).expectedMinutesLeft).toEqual(ownPace.expectedMinutesLeft);
  });

  it('orders by expected end, leaves out finished matchUps, and is deterministic', () => {
    const matchUps = scored(STANDARD, ['6-3 2-4', '6-3 5-2', '', '6-3 4-2']);
    const done = { ...matchUps[2], matchUpId: 'done', winningSide: 1, matchUpStatus: COMPLETED };
    const first: any = projectMatchUpsFinish({ matchUps: [...matchUps, done] });
    const second: any = projectMatchUpsFinish({ matchUps: [...matchUps, done] });
    expect(first).toEqual(second);
    expect(byId(first.projections, 'done')).toBeUndefined();
    expect(first.order).toEqual([1, 3, 0, 2].map((index) => matchUps[index].matchUpId));
    // the projections come in the same order
    expect(first.projections.map(({ matchUpId }: any) => matchUpId)).toEqual(first.order);
  });

  it('is an engine method that resolves the average from the record', () => {
    const matchUps = singlesMatchUps();
    const [matchUp] = matchUps;
    const result: any = tournamentEngine.projectMatchUpsFinish({
      matchUps: [{ ...matchUp, matchUpFormat: STANDARD, score: scoreOf(STANDARD, '6-3') }],
    });
    expect(result.success).toEqual(true);
    expect(byId(result.projections, matchUp.matchUpId).expectedMinutesLeft).toBeGreaterThan(0);
  });

  it('refuses what it cannot project from', () => {
    let result: any = projectMatchUpsFinish({ matchUps: undefined as any });
    expect(result.error).toEqual(INVALID_VALUES);
    result = projectMatchUpsFinish({ matchUps: [], assumptions: { serverPointWin: 1 } });
    expect(result.error).toEqual(INVALID_VALUES);
    result = projectMatchUpsFinish({ matchUps: [], assumptions: { serverPointWin: 0.7 } });
    expect(result.order).toEqual([]);
  });

  it('a stronger serve makes sets longer', () => {
    const matchUps = scored(STANDARD, ['']);
    const even: any = projectMatchUpsFinish({ matchUps, assumptions: { serverPointWin: 0.5 } });
    const strong: any = projectMatchUpsFinish({ matchUps, assumptions: { serverPointWin: 0.7 } });
    const id = matchUps[0].matchUpId;
    expect(byId(strong.projections, id).expectedPointsLeft).toBeGreaterThan(
      byId(even.projections, id).expectedPointsLeft,
    );
  });
});

describe('projectMatchUpsFinish: inputs at the edges', () => {
  it('resolves the average from the timing policy once per event and format, else the default', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    const [first, second] = (tournamentRecord.events![0].drawDefinitions![0].structures![0] as any).matchUps.map(
      (matchUp: any) => ({ ...matchUp, eventId: tournamentRecord.events![0].eventId, matchUpFormat: STANDARD }),
    );
    let result: any = projectMatchUpsFinish({ matchUps: [first, second], tournamentRecord });
    expect(byId(result.projections, first.matchUpId).expectedMinutesLeft).toBeGreaterThan(0);
    expect(byId(result.projections, second.matchUpId).expectedMinutesLeft).toEqual(
      byId(result.projections, first.matchUpId).expectedMinutesLeft,
    );
    const unformatted = { ...first, matchUpFormat: undefined };
    result = projectMatchUpsFinish({ matchUps: [unformatted], tournamentRecord });
    expect(byId(result.projections, first.matchUpId)).toMatchObject({ basis: 'average', expectedMinutesLeft: 90 });
    result = projectMatchUpsFinish({ matchUps: [first], now: 'not a time' });
    expect(byId(result.projections, first.matchUpId).expectedEnd).toBeUndefined();
  });

  it('reads numeric and unreadable point scores', () => {
    const [matchUp] = scored(STANDARD, ['6-3 5-2']);
    const withScore = (side1PointScore: any, side2PointScore: any) => ({
      ...matchUp,
      score: { ...matchUp.score, side1PointScore, side2PointScore },
    });
    let result: any = projectMatchUpsFinish({ matchUps: [withScore(3, 1)] });
    expect(byId(result.projections, matchUp.matchUpId).basis).toEqual('points');
    result = projectMatchUpsFinish({ matchUps: [withScore('x', '15')] });
    expect(byId(result.projections, matchUp.matchUpId).basis).toEqual('games');
    result = projectMatchUpsFinish({ matchUps: [withScore('', '15')] });
    expect(byId(result.projections, matchUp.matchUpId).basis).toEqual('games');
    result = projectMatchUpsFinish({ matchUps: [withScore('A', '40')] });
    expect(byId(result.projections, matchUp.matchUpId).minPointsLeft).toEqual(1);
  });

  it('ends an exactly-N match on its last set, level or not, and an aggregate one with no winner', () => {
    const level = {
      sets: [1, 2].map((setNumber) => ({
        setNumber,
        side1Score: setNumber === 1 ? 6 : 3,
        side2Score: setNumber === 1 ? 3 : 6,
      })),
    };
    const [base] = singlesMatchUps();
    const exactlyTwo = { ...base, matchUpFormat: 'SET2X-S:6/TB7', score: level };
    let result: any = projectMatchUpsFinish({ matchUps: [exactlyTwo] });
    expect(byId(result.projections, base.matchUpId)).toMatchObject({ expectedPointsLeft: 0, endsThisSet: 1 });
    expect(byId(result.projections, base.matchUpId).winProbability).toEqual([0, 0]);
    const aggregate = { ...base, matchUpFormat: 'SET3XA-S:T10' };
    result = projectMatchUpsFinish({ matchUps: [aggregate] });
    expect(byId(result.projections, base.matchUpId).basis).toEqual('clock');
    const outsScored = {
      ...base,
      matchUpFormat: 'SET1-S:O3',
      score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] },
    };
    result = projectMatchUpsFinish({ matchUps: [outsScored] });
    expect(byId(result.projections, base.matchUpId).basis).toEqual('average');
  });

  it('breaks an equal expectation by court, then row, then matchUpId', () => {
    const [a, b, c] = singlesMatchUps().map((matchUp: any) => ({ ...matchUp, matchUpFormat: STANDARD }));
    const placed = [
      { ...a, matchUpId: 'z', schedule: { courtId: 'court-2', courtOrder: 1 } },
      { ...b, matchUpId: 'y', schedule: { courtId: 'court-1', courtOrder: 2 } },
      { ...c, matchUpId: 'x', schedule: { courtId: 'court-1', courtOrder: 1 } },
    ];
    const result: any = projectMatchUpsFinish({ matchUps: placed, assumptions: { averageMinutes: 60 } });
    expect(result.order).toEqual(['x', 'y', 'z']);
  });
});
