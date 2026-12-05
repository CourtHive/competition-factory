import { TEMPLATE_RANKING_POINTS_USTA_JUNIOR_2026 } from '@courthive/competition-catalogue';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import scaleEngine from '@Engines/scaleEngine';
import { describe, expect, it } from 'vitest';

// constants
import { CURTIS_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_RANKING_POINTS } from '@Constants/policyConstants';

const allAwards = (result: any) => Object.values(result.personPoints).flat() as any[];

function scoreCurtis64(policyDefinitions: any, level: number) {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: CURTIS_CONSOLATION, drawSize: 64 }],
    policyDefinitions,
    tournamentAttributes: { startDate: '2026-03-01', endDate: '2026-03-08' },
    completeAllMatchUps: true,
    randomWinningSide: true,
    setState: true,
  });
  const result: any = scaleEngine.getTournamentPoints({ level });
  expect(result.success).toEqual(true);
  return result;
}

describe('level-keyed pointsPerWin', () => {
  it('awards finite points from the shipped USTA Junior 2026 template', () => {
    const result = scoreCurtis64(TEMPLATE_RANKING_POINTS_USTA_JUNIOR_2026, 1);
    const awards = allAwards(result);
    expect(awards.length).toBeGreaterThan(0);

    const nonFinite = awards.filter(
      ({ points, perWinPoints }) => !Number.isFinite(points) || Number.isNaN(perWinPoints),
    );
    expect(nonFinite).toEqual([]);

    // level 1 earns 60 for each counted win wherever no finishing position is defined
    const perWinAwards = awards.filter(({ perWinPoints }) => perWinPoints);
    expect(perWinAwards.length).toBeGreaterThan(0);
    perWinAwards.forEach(({ perWinPoints, winCount }) => {
      expect(perWinPoints % 60).toEqual(0);
      expect(perWinPoints).toBeLessThanOrEqual(60 * winCount);
    });
  });

  it('resolves the value for the level scored and earns nothing at a level it does not name', () => {
    const awardProfiles = [
      {
        drawTypes: [CURTIS_CONSOLATION],
        finishingPositionRanges: { 1: { value: 3000 }, 2: { value: 2400 } },
        pointsPerWin: { level: { 1: 60, 2: 54 } },
      },
    ];

    let result = scoreCurtis64({ [POLICY_TYPE_RANKING_POINTS]: { awardProfiles } }, 2);
    let perWinAwards = allAwards(result).filter(({ perWinPoints }) => perWinPoints);
    expect(perWinAwards.length).toBeGreaterThan(0);
    perWinAwards.forEach(({ perWinPoints, winCount, points }) => {
      expect(perWinPoints).toEqual(54 * winCount);
      expect(Number.isFinite(points)).toEqual(true);
    });

    result = scoreCurtis64({ [POLICY_TYPE_RANKING_POINTS]: { awardProfiles } }, 3);
    perWinAwards = allAwards(result).filter(({ perWinPoints }) => perWinPoints !== undefined && perWinPoints !== 0);
    expect(perWinAwards).toEqual([]);
    allAwards(result).forEach(({ points }) => expect(Number.isFinite(points)).toEqual(true));
  });
});

it('reports pctNoRating as 0 for a draw with no placed participants', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4, automated: false }],
    setState: true,
  });

  const { structureReports } = tournamentEngine.getStructureReports();
  expect(structureReports.length).toBeGreaterThan(0);
  structureReports.forEach(({ pctNoRating }) => expect(pctNoRating).toEqual(0));
});
