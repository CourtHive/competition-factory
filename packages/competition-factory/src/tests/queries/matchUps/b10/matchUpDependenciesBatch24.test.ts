import { reduceGroupedOrder } from '@Query/matchUps/reduceGroupedOrder';
import { getDrawPositionsRanges } from '@Query/matchUps/getDrawPositionsRanges';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  PLAY_OFF,
  MAIN,
} from '@Constants/drawDefinitionConstants';

describe('round structure', () => {
  it('reduces a grouped order with equal chunk sums to distinct positions', () => {
    expect(reduceGroupedOrder({ groupedOrder: [1, 4, 2, 3], roundPositionsCount: 2 })).toEqual([1, 2]);
    expect(reduceGroupedOrder({ groupedOrder: [2, 3, 1, 4], roundPositionsCount: 2 })).toEqual([2, 1]);
  });

  it('compares round numbers as numbers when building draw-position ranges (ten rounds)', () => {
    // a position only round 10 holds must not reach round 2's range: '10' < '2' as strings
    const roundProfile: any = { 1: { matchUpsCount: 2, drawPositions: [1, 2, 3, 4] } };
    for (let roundNumber = 2; roundNumber <= 10; roundNumber++)
      roundProfile[roundNumber] = { matchUpsCount: 1, drawPositions: roundNumber === 10 ? [9] : [] };
    const result: any = getDrawPositionsRanges({
      drawDefinition: { drawId: 'synthetic' },
      structureId: 'synthetic',
      roundProfile,
    } as any);
    expect(result.drawPositionsRanges[2][1].drawPositionsRange).toEqual('1-4');
    expect(result.drawPositionsRanges[10][1].drawPositionsRange).toEqual('1-4, 9');
  });

  it('records a round-robin group as a source of its playoff, not the reverse', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, drawType: ROUND_ROBIN_WITH_PLAYOFF }],
      setState: true,
    });
    const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
    const { matchUpDependencies }: any = tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] });
    const groupIds = new Set<string>(matchUps.filter(({ stage }) => stage === MAIN).map(({ matchUpId }) => matchUpId));
    const playoffIds = new Set<string>(
      matchUps.filter(({ stage }) => stage === PLAY_OFF).map(({ matchUpId }) => matchUpId),
    );
    const sourcesOf = (id: string) => new Set<string>(matchUpDependencies[id].sources.flat(Infinity));

    const groupId = [...groupIds][0];
    expect([...sourcesOf(groupId)].some((id) => playoffIds.has(id))).toEqual(false);
    const playoffId = matchUps.find(({ stage, roundNumber }) => stage === PLAY_OFF && roundNumber === 1)!.matchUpId;
    expect([...sourcesOf(playoffId)].some((id) => groupIds.has(id))).toEqual(true);
  });

  it('lists each dependency once where winner and loser paths converge', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, drawType: FIRST_MATCH_LOSER_CONSOLATION }],
      setState: true,
    });
    const { matchUpDependencies }: any = tournamentEngine.getMatchUpDependencies({ drawIds: [drawId] });
    for (const { matchUpIds } of Object.values(matchUpDependencies) as any[]) {
      expect(matchUpIds.length).toEqual(new Set(matchUpIds).size);
    }
  });
});
