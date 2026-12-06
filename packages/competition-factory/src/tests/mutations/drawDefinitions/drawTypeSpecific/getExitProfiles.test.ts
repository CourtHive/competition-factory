import { getExitProfiles } from '@Query/drawDefinition/getExitProfile';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { BOTTOM_UP, COMPASS, CURTIS_CONSOLATION, LOSER } from '@Constants/drawDefinitionConstants';

test('can recreate an exitProfile for a COMPASS draw', () => {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 32, drawType: COMPASS }],
  });

  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const exitProfiles = getExitProfiles({ drawDefinition }).exitProfiles ?? {};
  expect(Object.values(exitProfiles)).toEqual([
    ['0'],
    ['0-1'],
    ['0-1-1'],
    ['0-1-1-1'],
    ['0-1-2'],
    ['0-2'],
    ['0-2-1'],
    ['0-3'],
  ]);
});

test('can recreate an exitProfile for a CURTIS_CONSOLATION draw', () => {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 64, drawType: CURTIS_CONSOLATION }],
  });

  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const exitProfiles = getExitProfiles({ drawDefinition }).exitProfiles ?? {};
  expect(Object.values(exitProfiles)).toEqual([['0'], ['0-1', '0-2'], ['0-3', '0-4'], ['0-5']]);
});

/**
 * A structure fed from two sources is reached twice. The second visit found its link already followed and returned,
 * so the links listed after it in that structure were never followed and the structures they lead to had no exit
 * profile (and their matchUps no roundOfPlay).
 */
test('a structure fed from two sources does not hide the links that follow it', () => {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 32 }] });
  tournamentEngine.setState(tournamentRecord);

  const getDrawDefinition = () => tournamentEngine.getEvent({ drawId }).drawDefinition;
  const mainStructureId = getDrawDefinition().structures[0].structureId;
  let result: any = tournamentEngine.addPlayoffStructures({
    drawId,
    structureId: mainStructureId,
    roundNumbers: [1, 2],
  });
  expect(result.success).toBe(true);

  const structureIds = Object.fromEntries(
    getDrawDefinition().structures.map(({ structureName, structureId }) => [structureName, structureId]),
  );
  // the 19-20 playoff (reached through main round 1) also feeds the 13-16 playoff, which 9-16 round 1 feeds; the
  // 9-16 links are visited after it, and the link to 11-12 is listed after the one to 13-16
  result = tournamentEngine.attachPlayoffStructures({
    links: [
      {
        source: { structureId: structureIds['19-20'], roundNumber: 1 },
        target: { structureId: structureIds['13-16'], roundNumber: 1, feedProfile: BOTTOM_UP },
        linkType: LOSER,
      },
    ],
    structures: [],
    drawId,
  });
  expect(result.success).toBe(true);

  const exitProfiles = getExitProfiles({ drawDefinition: getDrawDefinition() }).exitProfiles ?? {};
  expect(exitProfiles[structureIds['9-16']]).toEqual(['0-2']);
  expect(exitProfiles[structureIds['11-12']]).toEqual(['0-2-2']);

  const { matchUps } = tournamentEngine.allTournamentMatchUps({
    matchUpFilters: { structureIds: [structureIds['11-12']] },
  });
  expect(matchUps.map(({ roundOfPlay }) => roundOfPlay)).toEqual([5]);
});
