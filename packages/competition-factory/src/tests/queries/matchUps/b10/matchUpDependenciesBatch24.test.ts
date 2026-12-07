import { reduceGroupedOrder } from '@Query/matchUps/reduceGroupedOrder';
import { getIndividualParticipantIds } from '@Query/matchUp/getIndividualParticipantIds';
import { getDrawPositionsRanges } from '@Query/matchUps/getDrawPositionsRanges';
import { getTargetMatchUps } from '@Query/matchUps/getTargetMatchUps';
import { getRoundMatchUps } from '@Query/matchUps/getRoundMatchUps';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN_WITH_PLAYOFF,
  ROUND_ROBIN,
  PLAY_OFF,
  MAIN,
} from '@Constants/drawDefinitionConstants';
import { SINGLES } from '@Constants/matchUpTypes';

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

  it('counts the matchUps of a round stored as a numeric string', () => {
    const matchUps: any[] = [
      { matchUpId: 'a', roundNumber: '1', roundPosition: 1 },
      { matchUpId: 'b', roundNumber: '1', roundPosition: 2 },
      { matchUpId: 'c', roundNumber: 2, roundPosition: 1 },
    ];
    const { roundMatchUps }: any = getRoundMatchUps({ matchUps });
    expect(roundMatchUps[1].map(({ matchUpId }) => matchUpId)).toEqual(['a', 'b']);
  });

  it('interpolates the rounds that follow an eight-matchUp round down to a single final', () => {
    const matchUps: any[] = [1, 2, 3, 4, 5, 6, 7, 8].map((roundPosition) => ({
      matchUpId: `m${roundPosition}`,
      roundNumber: 1,
      roundPosition,
    }));
    const { roundMatchUps }: any = getRoundMatchUps({ matchUps, interpolate: true });
    const sizes = Object.keys(roundMatchUps).map((roundNumber) => roundMatchUps[roundNumber].length);
    expect(sizes).toEqual([8, 4, 2, 1]);
  });

  it('finds target matchUps inside the groups of a round-robin container', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN }],
      setState: true,
    });
    const { drawDefinition }: any = tournamentEngine.getEvent({ drawId });
    const structure = drawDefinition.structures[0];
    const { matchUps: inContextDrawMatchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
    const assignments = [{ drawPosition: 1 }] as any;
    const { targetMatchUps }: any = getTargetMatchUps({
      inContextDrawMatchUps,
      drawDefinition,
      assignments,
      structure,
    });
    expect(targetMatchUps.length).toEqual(3);
  });

  it('lists no undefined individual participant for a placeholder in singles', () => {
    const matchUp = { matchUpType: SINGLES, sides: [], potentialParticipants: [[{ participantId: 'p1' }, {}]] };
    const { individualParticipantIds } = getIndividualParticipantIds(matchUp);
    expect(individualParticipantIds).toEqual(['p1']);
  });
});
