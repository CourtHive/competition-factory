import { awardProfileLevelLines } from './awardProfileExamples';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import { POLICY_TYPE_RANKING_POINTS, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { PolicyDefinitions } from '@Types/factoryTypes';
import { TEAM_EVENT } from '@Constants/eventConstants';
import type { PointAward } from '@Types/rankingTypes';
import { RANKING } from '@Constants/scaleConstants';

// the members of a ranking policy that name who or what a value applies to, not a number of points
const SELECTORS = new Set(['finishingPositions', 'rankRange', 'participationOrders', 'levels', 'drawSizes']);

/** The policy with every number it awards written as text, as a policy stored from a form can hold it. */
function asText(value: unknown, key?: string): unknown {
  if (key && SELECTORS.has(key)) return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map((member) => asText(member));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([name, member]) => [name, asText(member, name)]));
  return value;
}

// the policy type declares numbers: a policy with text in their place is the shape a stored record can hold
const asPolicy = (rankingPolicy: unknown) =>
  ({ policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: rankingPolicy } }) as { policyDefinitions: PolicyDefinitions };

const pointsOf = (rankingPolicy: unknown, level = 1) => {
  const result = tournamentEngine.getTournamentPoints({ ...asPolicy(rankingPolicy), level });
  expect(result.error).toBeUndefined();
  return result;
};

const singlesPolicy = {
  awardProfiles: [
    {
      finishingPositionRanges: { 1: 100, 2: 60 },
      pointsPerWin: { level: { 1: 10 } },
      maxCountableMatches: 1,
      bonusPoints: [{ finishingPositions: [1], value: { level: { 1: 25 } } }],
      perWinPoints: [{ participationOrders: [1], value: 3 }],
    },
  ],
  qualityWinProfiles: [
    {
      rankingScaleName: 'TEST_RANKING',
      rankingSnapshot: 'latestAvailable',
      rankingRanges: [
        { rankRange: [1, 4], value: 40 },
        { rankRange: [5, 8], value: { level: { 1: 15 } } },
      ],
    },
  ],
};

describe('a ranking policy number written as text', () => {
  it('scores as the number it names: per-win, capped, bonus and quality-win points', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    for (const [index, { participantId }] of tournamentEngine.getParticipants().participants.entries()) {
      const scaleItem = { scaleName: 'TEST_RANKING', scaleType: RANKING, eventType: 'SINGLES', scaleValue: index + 1 };
      expect(tournamentEngine.setParticipantScaleItem({ participantId, scaleItem }).success).toEqual(true);
    }

    const numbered = pointsOf(singlesPolicy);
    const written = pointsOf(asText(singlesPolicy));
    expect(written.personPoints).toEqual(numbered.personPoints);

    // the awards of every person, as the result lists them
    const awards = Object.values(numbered.personPoints ?? {}).flat() as Partial<PointAward>[];
    // the policy reaches every kind of point it holds, so the comparison above compares each of them
    expect(awards.some((award) => award.perWinPoints === 13)).toEqual(true);
    expect(awards.some((award) => award.bonusPoints === 25)).toEqual(true);
    expect(awards.some((award) => (award.qualityWinPoints ?? 0) > 0)).toEqual(true);
    awards.forEach((award) => {
      for (const points of [award.points, award.perWinPoints, award.bonusPoints, award.positionPoints])
        expect(typeof points).toEqual('number');
    });
  });

  it('scores team line and tie-win points as the numbers they name', () => {
    mocksEngine.generateTournamentRecord({
      policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } },
      eventProfiles: [{ drawProfiles: [{ drawSize: 8 }], eventType: TEAM_EVENT }],
      completeAllMatchUps: true,
      setState: true,
    });
    const teamPolicy = {
      awardProfiles: [
        {
          ...awardProfileLevelLines,
          tieWinPoints: { rounds: { 2: { singles: [30, 20], doubles: [10] }, '3-4': { singles: [15, 10] } } },
        },
      ],
    };
    const numbered = pointsOf(teamPolicy, 3);
    const written = pointsOf(asText(teamPolicy), 3);
    expect(written.personPoints).toEqual(numbered.personPoints);

    // the awards of every person, as the result lists them
    const awards = Object.values(numbered.personPoints ?? {}).flat() as Partial<PointAward>[];
    expect(awards.some((award) => typeof award.linePoints === 'number' && award.linePoints > 0)).toEqual(true);
    // a tie win is a line award whose rangeAccessor is the round it was won in
    const tieWins = awards.filter((award) => ['2', '3-4'].includes(String(award.rangeAccessor)));
    expect(tieWins.length).toBeGreaterThan(0);
    tieWins.forEach((award) => expect(typeof award.linePoints).toEqual('number'));
  });

  it('is refused where it names no number, and says where', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });
    const profile = (awardProfile: Record<string, unknown>) => ({ awardProfiles: [awardProfile] });
    const cases: [unknown, string][] = [
      [profile({ pointsPerWin: 'ten' }), 'awardProfiles[0].pointsPerWin'],
      [profile({ pointsPerWin: { level: { 1: 10, 2: 'x' } } }), 'awardProfiles[0].pointsPerWin.level.2'],
      [profile({ maxCountableMatches: [2, ''] }), 'awardProfiles[0].maxCountableMatches[1]'],
      [profile({ perWinPoints: { value: 'x' } }), 'awardProfiles[0].perWinPoints.value'],
      [
        profile({ perWinPoints: [{ level: { 3: { line: [5, 'x'] } } }] }),
        'awardProfiles[0].perWinPoints[0].level.3.line[1]',
      ],
      [profile({ perWinPoints: { line: [5], limit: 'x' } }), 'awardProfiles[0].perWinPoints.limit'],
      [profile({ bonusPoints: [{ finishingPositions: [1], value: 'x' }] }), 'awardProfiles[0].bonusPoints[0].value'],
      [
        profile({ tieWinPoints: { rounds: { 2: { doubles: ['x'] } } } }),
        'awardProfiles[0].tieWinPoints.rounds.2.doubles[0]',
      ],
      [
        { awardProfiles: [], qualityWinProfiles: [{ rankingRanges: [{ rankRange: [1, 4], value: 'x' }] }] },
        'qualityWinProfiles[0].rankingRanges[0].value',
      ],
    ];
    for (const [rankingPolicy, path] of cases) {
      const result = tournamentEngine.getTournamentPoints({ ...asPolicy(rankingPolicy), level: 1 });
      expect([path, result.error]).toEqual([path, INVALID_VALUES]);
      // the param is the policy member the path starts in
      const param = path.split('[')[0];
      expect(result.info).toEqual({ param, path, value: path.includes('maxCountable') ? '' : expect.any(String) });
    }
  });
});
