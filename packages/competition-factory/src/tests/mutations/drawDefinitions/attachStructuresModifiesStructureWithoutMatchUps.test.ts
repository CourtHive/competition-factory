import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { PLAY_OFF, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';

// Attaching playoff structures with matchUp modifications walks the draw's existing structures to merge each
// modification into its stored matchUp. A stored item structure can omit its matchUps list (an imported record's
// empty consolation): it has no matchUp to modify, and the attachment is not interrupted after it has been written.
it('attaches playoff structures beside a structure that stores no matchUps list', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, voluntaryConsolation: {} }],
    setState: true,
  });

  const { tournamentRecord } = tournamentEngine.getTournament();
  const storedDraw = tournamentRecord.events[0].drawDefinitions[0];
  const storedConsolation = storedDraw.structures.find(({ stage }) => stage === VOLUNTARY_CONSOLATION);
  expect(storedConsolation.matchUps).toEqual([]);
  delete storedConsolation.matchUps;
  tournamentEngine.setState(tournamentRecord);

  const mainStructureId = storedDraw.structures[0].structureId;
  const generated = tournamentEngine.generateAndPopulatePlayoffStructures({
    roundProfiles: [{ 2: 1 }],
    structureId: mainStructureId,
    drawId,
  });
  expect(generated.success).toEqual(true);
  expect(generated.matchUpModifications.length).toBeGreaterThan(0);

  let result: any;
  try {
    result = tournamentEngine.attachPlayoffStructures({ drawId, ...generated });
  } catch (error) {
    result = { error };
  }
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(drawDefinition.structures.filter(({ stage }) => stage === PLAY_OFF).length).toEqual(1);
  // each modification reached its stored matchUp
  const mainMatchUps = drawDefinition.structures[0].matchUps;
  for (const { matchUp } of generated.matchUpModifications) {
    const stored = mainMatchUps.find(({ matchUpId }) => matchUpId === matchUp.matchUpId);
    expect(stored.loserMatchUpId).toEqual(matchUp.loserMatchUpId);
  }
});
