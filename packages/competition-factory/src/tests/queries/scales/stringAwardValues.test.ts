import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// constants and types
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';
import type { PointAward } from '@Types/rankingTypes';

// A policy written by hand or read from a form can carry its awards as text ("40"). An award is a number wherever it
// is read, so a total built by adding awards adds and does not concatenate.
describe('an award value written as a numeric string', () => {
  it('is a number in every form a position value takes', () => {
    const forms: [unknown, Record<string, unknown>?][] = [
      ['40'],
      [{ value: '40' }],
      [{ v: '40' }],
      [{ level: { 1: '40' } }, { level: 1 }],
      [{ level: ['40'] }, { level: 1 }],
      [{ level: { 1: { flights: ['40'] } } }, { level: 1, flightNumber: 1 }],
      [{ level: { 1: [{ flight: 1, value: '40' }] } }, { level: 1, flightNumber: 1 }],
      [[{ drawSize: 8, value: '40' }, { value: '10' }], { drawSize: 8 }],
      [{ won: '40', lost: '10' }, { participantWon: true }],
      [' 40 '],
    ];
    for (const [valueObj, params] of forms) {
      const result = tools.rankings.getAwardPoints({ valueObj, ...params });
      expect([valueObj, result.awardPoints]).toEqual([valueObj, 40]);
      expect(result.awardDefined).toEqual(true);
    }
  });

  it('reads a string as the number it names, as it reads the number', () => {
    expect(tools.rankings.getAwardPoints({ valueObj: '12.5' }).awardPoints).toEqual(12.5);
    expect(tools.rankings.getAwardPoints({ valueObj: { value: '12.5' } }).awardPoints).toEqual(12.5);
    expect(tools.rankings.getAwardPoints({ valueObj: { value: 12.5 } }).awardPoints).toEqual(12.5);
    expect(tools.rankings.getAwardPoints({ valueObj: 12.5 }).awardPoints).toEqual(12.5);
    expect(tools.rankings.getAwardPoints({ valueObj: '0' })).toEqual({ awardPoints: 0, awardDefined: true });
  });

  it('totals as the same policy written with numbers does', () => {
    mocksEngine.generateTournamentRecord({
      tournamentAttributes: { startDate: '2026-03-01', endDate: '2026-03-08' },
      drawProfiles: [{ drawSize: 8 }],
      completeAllMatchUps: true,
      setState: true,
    });

    const pointsFor = (finishingPositionRanges: Record<number, unknown>) => {
      const policyDefinitions = { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles: [{ finishingPositionRanges }] } };
      // a string award is what the policy type does not declare: this test passes one as a stored policy can hold it
      const result = tournamentEngine.getTournamentPoints({ policyDefinitions, level: 1 } as never);
      expect(result.success).toEqual(true);
      return result.personPoints as Record<string, PointAward[]>;
    };

    const written = pointsFor({ 1: '40', 2: { value: '20' }, 4: { level: { 1: '10' } }, 8: '5' });
    const numbered = pointsFor({ 1: 40, 2: { value: 20 }, 4: { level: { 1: 10 } }, 8: 5 });
    expect(written).toEqual(numbered);

    const awards = Object.values(written).flat();
    expect(awards.map((award) => award.points).sort((a, b) => a - b)).toEqual([5, 5, 5, 5, 10, 10, 20, 40]);
    awards.forEach((award) => expect(typeof award.positionPoints).toEqual('number'));

    // two tournaments' worth of the same awards: each person's total is the sum, not the two written side by side
    const pointAwards = Object.entries(written).flatMap(([personId, personAwards]) =>
      [...personAwards, ...personAwards].map((award) => ({ ...award, personId })),
    );
    const rankingList = tournamentEngine.generateRankingList({ pointAwards });
    expect(rankingList.map((entry) => entry.totalPoints)).toEqual([80, 40, 20, 20, 10, 10, 10, 10]);
    const champion = rankingList[0].personId;
    expect(tools.rankings.getParticipantPoints({ pointAwards, personId: champion }).totalPoints).toEqual(80);
  });
});
