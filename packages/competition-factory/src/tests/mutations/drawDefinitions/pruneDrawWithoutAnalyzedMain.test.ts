import { pruneDrawDefinition } from '@Mutate/drawDefinitions/pruneDrawDefinition';
import { analyzeDraws } from '@Query/tournaments/analyzeDraws';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// constants and types
import type { DrawDefinition, Tournament } from '@Types/tournamentTypes';

it('prunes nothing, without throwing, when the drawDefinition holds no MAIN structure the analysis profiled', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 8, outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }] },
    ],
  });
  expect(analyzeDraws({ tournamentRecord: tournamentRecord as Tournament }).drawsAnalysis?.canBePruned).toEqual([
    drawId,
  ]);

  const storedDrawDefinition = tournamentRecord.events![0].drawDefinitions![0];
  const drawDefinition: DrawDefinition = { ...storedDrawDefinition, structures: [] };

  const result: any = pruneDrawDefinition({ tournamentRecord: tournamentRecord as Tournament, drawDefinition, drawId });
  expect(result.success).toEqual(true);
  expect(result.matchUps).toEqual([]);
});
