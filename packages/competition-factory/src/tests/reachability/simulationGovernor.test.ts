import { describe, expect, test } from 'vitest';

import * as governors from '@Assemblies/governors';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';

// constants
import { COMPLETED } from '@Constants/matchUpStatusConstants';

// Clients dispatch these names through the engine, including completeDrawMatchUps from the draw control bar.
const MOVED = ['completeDrawMatchUps', 'generateOutcome', 'generateOutcomeFromScoreString'];

describe('simulationGovernor', () => {
  test('the simulation methods are public only on their supported governor', () => {
    for (const method of MOVED) {
      expect(typeof governors.simulationGovernor[method]).toEqual('function');
      expect(governors.mocksGovernor).not.toHaveProperty(method);
      expect(governors.mocksGovernor.generate).not.toHaveProperty(method);
      expect(governors.mocksGovernor.mutate).not.toHaveProperty(method);
    }
  });

  test('completeDrawMatchUps completes a draw through the engine by drawId', () => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });

    let result: any = tournamentEngine.completeDrawMatchUps({ drawId, completeAllMatchUps: true });
    expect(result.success).toEqual(true);
    expect(result.completedCount).toEqual(7);

    result = tournamentEngine.allDrawMatchUps({ drawId });
    expect(result.matchUps.every(({ matchUpStatus }) => matchUpStatus === COMPLETED)).toEqual(true);
  });

  test('the outcome generators are reachable on the engine', () => {
    let result: any = tournamentEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 });
    expect(result.outcome.winningSide).toEqual(1);
    expect(result.outcome.score.scoreStringSide1).toEqual('6-3 6-4');

    result = tournamentEngine.generateOutcome({ matchUpFormat: 'SET3-S:6/TB7', winningSide: 2 });
    expect(result.outcome.winningSide).toEqual(2);
  });
});
