import { projectMatchUpsFinish } from '@Query/matchUps/finishProjection/projectMatchUpsFinish';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { COMPLETED, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

/** one matchUp's projection, or the value of one line in a keyed list, by matchUpId */
const byId = (list: any[] | undefined, matchUpId: string) => list?.find((item: any) => item.matchUpId === matchUpId);

const SINGLES_FORMAT = 'SET3-S:6/TB7';
const DOUBLES_FORMAT = 'SET1-S:6/TB7';

/** a college dual: three doubles sharing one point, six singles a point each, first to four */
const collegeTieFormat = (aggregateValue = false) => ({
  winCriteria: aggregateValue ? { aggregateValue: true, valueGoal: 0 } : { valueGoal: 4 },
  collectionDefinitions: [
    {
      collectionId: 'doubles',
      matchUpFormat: DOUBLES_FORMAT,
      collectionName: 'Doubles',
      matchUpType: DOUBLES,
      collectionValue: 1,
      matchUpCount: 3,
    },
    {
      collectionId: 'singles',
      matchUpFormat: SINGLES_FORMAT,
      collectionName: 'Singles',
      matchUpType: SINGLES,
      matchUpCount: 6,
      matchUpValue: 1,
    },
  ],
});

function teamMatchUp(aggregateValue = false) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 2, eventType: TEAM, tieFormat: collegeTieFormat(aggregateValue) as any }],
    setState: true,
  });
  const {
    matchUps: [matchUp],
  }: any = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpTypes: [TEAM] } });
  return matchUp;
}

const scoreOf = (matchUpFormat: string, scoreString: string) =>
  (mocksEngine.generateOutcomeFromScoreString({ matchUpFormat, scoreString }) as any).outcome.score;

/** a score in progress, read as side 1 – side 2 (the outcome helper writes scorelines from the winner's side) */
const liveScore = (scoreString: string) => ({
  sets: scoreString.split(' ').map((set, index) => {
    const [side1Score, side2Score] = set.split('-').map(Number);
    return { setNumber: index + 1, side1Score, side2Score };
  }),
});

/** the tie's lines, scored: a doubles winner list and a singles scoreline per position */
function withLines(matchUp: any, doubles: (1 | 2 | undefined)[], singles: (string | 1 | 2)[]) {
  const byCollection = (collectionId: string) =>
    matchUp.tieMatchUps
      .filter((line: any) => line.collectionId === collectionId)
      .sort((a: any, b: any) => a.collectionPosition - b.collectionPosition);
  const done = (line: any, winningSide: number, format: string) => ({
    ...line,
    winningSide,
    matchUpStatus: COMPLETED,
    score: scoreOf(format, winningSide === 1 ? '6-3 6-3' : '3-6 3-6'),
  });
  const doublesLines = byCollection('doubles').map((line: any, index: number) =>
    doubles[index] ? done(line, doubles[index]!, DOUBLES_FORMAT) : line,
  );
  const singlesLines = byCollection('singles').map((line: any, index: number) => {
    const entry = singles[index];
    if (typeof entry === 'number') return done(line, entry, SINGLES_FORMAT);
    return {
      ...line,
      matchUpStatus: entry ? IN_PROGRESS : line.matchUpStatus,
      score: entry ? liveScore(entry) : undefined,
    };
  });
  return { ...matchUp, tieMatchUps: [...doublesLines, ...singlesLines] };
}

const LIVE_SINGLES = ['6-3 4-2', '3-6 2-3', '6-4 1-0', '2-6 1-1', '6-1 5-1', '4-6 4-4'];

describe('projectMatchUpsFinish: team matchUps on the clock', () => {
  it('projects a college dual with every singles line on court together', () => {
    const tie = withLines(teamMatchUp(), [1, 1, undefined], LIVE_SINGLES);
    const result: any = projectMatchUpsFinish({ matchUps: [tie], assumptions: { averageMinutes: 110 } });
    const projection = byId(result.projections, tie.matchUpId);
    expect(projection.basis).toEqual('tie');
    expect(projection.tie.valueGoal).toEqual(4);
    expect(projection.tie.banked).toEqual([1, 0]);

    const singlesIds = tie.tieMatchUps
      .filter((line: any) => line.collectionId === 'singles')
      .map((l: any) => l.matchUpId);
    const slowest = Math.max(...singlesIds.map((id: string) => byId(projection.tie.lines, id).expectedMinutesLeft));
    expect(projection.expectedMinutesLeft).toBeGreaterThan(0);
    // the tie is decided before its slowest line ends
    expect(projection.expectedMinutesLeft).toBeLessThan(slowest);
    expect(projection.winProbability[0]).toBeGreaterThan(0.75);
    expect(projection.range[0]).toBeLessThanOrEqual(projection.expectedMinutesLeft);
    expect(projection.range[1]).toBeGreaterThanOrEqual(projection.expectedMinutesLeft);

    const curve = projection.tie.decidedBy.map(({ probability }: any) => probability);
    expect(curve).toEqual([...curve].sort((a, b) => a - b));
    expect(curve[curve.length - 1]).toBeGreaterThan(0.99);

    // the doubles point is decided, so the third doubles line can no longer change the tie
    const openDoubles = tie.tieMatchUps.find((line: any) => line.collectionId === 'doubles' && !line.winningSide);
    expect(projection.tie.deadMatchUpIds).toEqual([openDoubles.matchUpId]);
    const deciding: number[] = projection.tie.decidingProbability.map(({ probability }: any) => probability);
    const total = deciding.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(0.9);
    expect(total).toBeLessThan(1.1);
    expect(byId(projection.tie.decidingProbability, openDoubles.matchUpId)?.probability).toBeUndefined();
  });

  it('values a doubles collection still in play by the side that wins most of it', () => {
    const tie = withLines(teamMatchUp(), [1, undefined, undefined], [1, 1, 2, 2, '', '']);
    const result: any = projectMatchUpsFinish({ matchUps: [tie] });
    const projection = byId(result.projections, tie.matchUpId);
    expect(projection.tie.banked).toEqual([2, 2]);
    expect(projection.tie.deadMatchUpIds).toEqual([]);
    const doublesIds = tie.tieMatchUps
      .filter((line: any) => line.collectionId === 'doubles' && !line.winningSide)
      .map((line: any) => line.matchUpId);
    for (const id of doublesIds) expect(byId(projection.tie.decidingProbability, id)?.probability).toBeGreaterThan(0);
  });

  it('marks every line still to play as dead once a side has clinched', () => {
    const tie = withLines(teamMatchUp(), [1, 1, undefined], [1, 1, 1, '6-3 2-1', '', '']);
    const result: any = projectMatchUpsFinish({ matchUps: [tie] });
    const projection = byId(result.projections, tie.matchUpId);
    expect(projection.expectedMinutesLeft).toEqual(0);
    expect(projection.winProbability).toEqual([1, 0]);
    expect(projection.tie.deadMatchUpIds.length).toEqual(4);
    expect(projection.tie.decidedBy).toEqual([{ minutes: 0, probability: 1 }]);
  });

  it('waits for every line under aggregate value', () => {
    const goal = withLines(teamMatchUp(), [1, 1, undefined], LIVE_SINGLES);
    const aggregate = withLines(teamMatchUp(true), [1, 1, undefined], LIVE_SINGLES);
    const result: any = projectMatchUpsFinish({ matchUps: [goal, aggregate] });
    const byGoal = byId(result.projections, goal.matchUpId);
    const byTotal = byId(result.projections, aggregate.matchUpId);
    expect(byTotal.tie.aggregateValue).toEqual(true);
    expect(byTotal.tie.valueGoal).toBeUndefined();
    expect(byTotal.expectedMinutesLeft).toBeGreaterThan(byGoal.expectedMinutesLeft);
  });

  it('starts lines that have not begun at their scheduled time', () => {
    const now = Date.parse('2026-12-26T14:00:00Z');
    const tie = withLines(teamMatchUp(), [1, 1, undefined], ['', '', '', '', '', '']);
    const later = {
      ...tie,
      tieMatchUps: tie.tieMatchUps.map((line: any) => ({
        ...line,
        schedule: { ...line.schedule, isoDateString: '2026-12-26T14:30:00Z' },
      })),
    };
    const result: any = projectMatchUpsFinish({ matchUps: [tie, { ...later, matchUpId: 'later' }], now });
    const atOnce = byId(result.projections, tie.matchUpId);
    const delayed = byId(result.projections, 'later');
    expect(delayed.expectedMinutesLeft - atOnce.expectedMinutesLeft).toBeCloseTo(30, 0);
    expect(Date.parse(delayed.expectedEnd)).toBeGreaterThan(Date.parse(atOnce.expectedEnd));
    expect(result.order[0]).toEqual(tie.matchUpId);
  });

  it('falls back to the average for a team matchUp with no tieFormat', () => {
    const tie = { ...teamMatchUp(), tieFormat: undefined };
    const result: any = projectMatchUpsFinish({ matchUps: [tie] });
    expect(byId(result.projections, tie.matchUpId).basis).toEqual('average');
  });

  it('is deterministic', () => {
    const tie = withLines(teamMatchUp(), [1, undefined, undefined], LIVE_SINGLES);
    expect(projectMatchUpsFinish({ matchUps: [tie] })).toEqual(projectMatchUpsFinish({ matchUps: [tie] }));
  });
});
