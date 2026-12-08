import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { PLAY_OFF } from '@Constants/drawDefinitionConstants';

// A stored draw can omit its links list (an imported record of a single elimination draw has none to keep). Attaching
// playoff structures to it attaches their links too: the structures without them would never be fed.
it('attaches the links of playoff structures to a draw that stores no links list', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16 }],
    setState: true,
  });

  const { tournamentRecord } = tournamentEngine.getTournament();
  const storedDraw = tournamentRecord.events[0].drawDefinitions[0];
  expect(storedDraw.links).toEqual([]);
  delete storedDraw.links;
  tournamentEngine.setState(tournamentRecord);

  const mainStructureId = storedDraw.structures[0].structureId;
  const generated = tournamentEngine.generateAndPopulatePlayoffStructures({
    roundProfiles: [{ 2: 1 }],
    structureId: mainStructureId,
    drawId,
  });
  expect(generated.success).toEqual(true);
  expect(generated.links.length).toEqual(1);

  const result: any = tournamentEngine.attachPlayoffStructures({ drawId, ...generated });
  expect(result.success).toEqual(true);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const playoff = drawDefinition.structures.find(({ stage }) => stage === PLAY_OFF);
  expect(drawDefinition.links).toEqual(generated.links);
  expect(drawDefinition.links[0].target.structureId).toEqual(playoff.structureId);
});
