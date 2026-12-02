import { analyzeDraws } from '@Query/tournaments/analyzeDraws';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, it } from 'vitest';

// types
import type { Tournament } from '@Types/tournamentTypes';

it('analyzes a draw with no MAIN stageSequence 1 structure without its main-structure analysis', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
  const drawDefinition = tournamentRecord.events![0].drawDefinitions![0];
  drawDefinition.structures = [];

  const result = analyzeDraws({ tournamentRecord: tournamentRecord as Tournament });
  expect(result.success).toEqual(true);
  const { drawsAnalysis } = result;
  expect(drawsAnalysis?.drawAnalysis[drawId]).toMatchObject({ structuresData: [], isMatchPlay: false, drawId });
  expect(drawsAnalysis?.canBePruned).toEqual([]);
  expect(drawsAnalysis?.matchPlay).toEqual([]);
});
