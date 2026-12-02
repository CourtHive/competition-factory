import { structuresOf, matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { generateDrawTypeAndModifyDrawDefinition } from '@Assemblies/generators/drawDefinitions/generateDrawTypeAndModifyDrawDefinition';
import { newDrawDefinition } from '@Assemblies/generators/drawDefinitions/newDrawDefinition';
import { expect, it } from 'vitest';

// constants and types
import { ITEM, CONTAINER, WIN_RATIO, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { DrawDefinition } from '@Types/tournamentTypes';

it('can generate Round Robin Main Draws', () => {
  let drawDefinition: DrawDefinition = newDrawDefinition();
  const drawType = ROUND_ROBIN;
  let structure = generateDrawTypeAndModifyDrawDefinition({
    drawDefinition,
    drawSize: 16,
    drawType,
  }).structures?.[0];
  expect(structure?.structureType).toEqual(CONTAINER);
  expect(structure?.finishingPosition).toEqual(WIN_RATIO);
  expect(structuresOf(structure)?.length).toEqual(4);
  expect(structuresOf(structure)?.[0].structureType).toEqual(ITEM);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.length).toEqual(6);

  drawDefinition = newDrawDefinition();
  structure = generateDrawTypeAndModifyDrawDefinition({
    drawDefinition,
    drawSize: 32,
    drawType,
  }).structures?.[0];
  expect(structuresOf(structure)?.length).toEqual(8);
});

it('can generate Round Robins with varying group sizes', () => {
  let drawDefinition: DrawDefinition = newDrawDefinition();
  let structureOptions = { groupSize: 5 };
  let structure = generateDrawTypeAndModifyDrawDefinition({
    drawType: ROUND_ROBIN,
    structureOptions,
    drawDefinition,
    drawSize: 30,
  }).structures?.[0];
  expect(structuresOf(structure)?.length).toEqual(6);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.length).toEqual(10);

  drawDefinition = newDrawDefinition();
  structureOptions = { groupSize: 3 };
  structure = generateDrawTypeAndModifyDrawDefinition({
    drawType: ROUND_ROBIN,
    structureOptions,
    drawDefinition,
    drawSize: 30,
  }).structures?.[0];
  expect(structuresOf(structure)?.length).toEqual(10);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.length).toEqual(3);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.[0].roundNumber).toEqual(1);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.[1].roundNumber).toEqual(2);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.[0].drawPositions).toMatchObject([1, 2]);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.[1].drawPositions).toMatchObject([1, 3]);
  expect(matchUpsOf(structuresOf(structure)?.[0])?.[2].drawPositions).toMatchObject([2, 3]);
});
