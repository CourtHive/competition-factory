import { getAwardPoints } from '@Query/scales/getAwardPoints';
import mocksEngine from '@Assemblies/engines/mock';
import scaleEngine from '@Engines/scaleEngine';
import { describe, expect, it } from 'vitest';

// constants
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';

// An elimination draw of 16 with no byes in which side 1 always wins: the QF losers (accessor 8) each won one match,
// the SF losers (accessor 4) two, and the R16 losers (accessor 16) none.
function scoreDraw16(awardProfile: Record<string, unknown>, level = 1) {
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_RANKING_POINTS]: { awardProfiles: [awardProfile] } },
    tournamentAttributes: { startDate: '2026-03-01', endDate: '2026-03-08' },
    drawProfiles: [{ drawSize: 16 }],
    completeAllMatchUps: true,
    setState: true,
  });
  const result: any = scaleEngine.getTournamentPoints({ level });
  expect(result.success).toEqual(true);
  const awards = Object.values(result.personPoints).flat() as any[];
  return (winCount: number) => awards.filter((award) => award.winCount === winCount);
}

describe('an explicit 0 position award awards nothing', () => {
  it('earns no per-win points for a finishing position whose award is 0', () => {
    const awardsWith = scoreDraw16({ finishingPositionRanges: { 1: 100, 2: 60, 8: 0 }, pointsPerWin: 10 });

    // QF losers: the award for their position is 0, so their win earns nothing either
    expect(awardsWith(1)).toEqual([]);

    // SF losers: no award names their position, so each win earns per-win points
    const sfLosers = awardsWith(2);
    expect(sfLosers.length).toEqual(2);
    sfLosers.forEach((award) => {
      expect(award.positionPoints).toEqual(0);
      expect(award.perWinPoints).toEqual(20);
      expect(award.points).toEqual(20);
    });
  });

  it('earns no perWinPoints for a finishing position whose award is 0', () => {
    const awardsWith = scoreDraw16({ finishingPositionRanges: { 1: 100, 2: 60, 8: 0 }, perWinPoints: { value: 10 } });

    expect(awardsWith(1)).toEqual([]);
    awardsWith(2).forEach((award) => expect(award.points).toEqual(20));
    expect(awardsWith(2).length).toEqual(2);
  });

  it('treats a 0 for the level scored as the award and a level not named as no award', () => {
    const awardProfile = {
      finishingPositionRanges: { 1: 100, 2: 60, 8: { level: { 1: 0, 2: 40 } } },
      pointsPerWin: 10,
    };

    // level 1 names 0: nothing for the position, nothing per win
    expect(scoreDraw16(awardProfile, 1)(1)).toEqual([]);

    // level 2 names 40: the position award, with no per-win points on top
    let qfLosers = scoreDraw16(awardProfile, 2)(1);
    expect(qfLosers.length).toEqual(4);
    qfLosers.forEach((award) => expect(award.points).toEqual(40));

    // level 3 is not named: no position award, so the win earns per-win points
    qfLosers = scoreDraw16(awardProfile, 3)(1);
    expect(qfLosers.length).toEqual(4);
    qfLosers.forEach((award) => {
      expect(award.positionPoints).toEqual(0);
      expect(award.points).toEqual(10);
    });
  });

  it('earns no per-win points when the award for the draw size is 0', () => {
    const awardsWith = scoreDraw16({
      finishingPositionRanges: { 1: 100, 2: 60, 8: [{ drawSize: 16, value: 0 }, { value: 35 }] },
      pointsPerWin: 10,
    });

    expect(awardsWith(1)).toEqual([]);
  });

  it('reports whether a definition set the award', () => {
    expect(getAwardPoints({ valueObj: 0 })).toMatchObject({ awardPoints: 0, awardDefined: true });
    expect(getAwardPoints({ valueObj: { level: { 1: 0 } }, level: 1 })).toMatchObject({
      awardPoints: 0,
      awardDefined: true,
    });
    expect(getAwardPoints({ valueObj: { level: { 1: 0 } }, level: 2 })).toMatchObject({
      awardPoints: 0,
      awardDefined: false,
    });
    expect(getAwardPoints({ valueObj: [{ drawSize: 32, value: 50 }], drawSize: 16 })).toMatchObject({
      awardPoints: 0,
      awardDefined: false,
    });
  });
});
