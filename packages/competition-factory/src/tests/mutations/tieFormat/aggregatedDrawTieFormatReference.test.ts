import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { TEAM } from '@Constants/eventConstants';
import type { TieFormat } from '@Types/tournamentTypes';

const { COLLEGE_D3 } = tieFormatConstants;

/** a tieFormat as a matchUp is scored by it: its registration id is not part of the format */
const format = ({ tieFormatId: _tieFormatId, ...tieFormat }: TieFormat) => tieFormat;

it('resolves a draw whose own tieFormat was aggregated to a reference held by the event', () => {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 8,
        eventType: TEAM,
        drawType: FIRST_MATCH_LOSER_CONSOLATION,
        tieFormat: resolveTieFormat(COLLEGE_D3),
      },
    ],
    setState: true,
  });

  const { event } = tournamentEngine.getEvent({ drawId });
  const collectionId = event.tieFormat.collectionDefinitions[0].collectionId;

  // the draw takes a tieFormat of its own; its structures inherit it
  const modified = tournamentEngine.modifyCollectionDefinition({
    collectionName: 'Draw Doubles',
    collectionId,
    drawId,
  });
  expect(modified.success).toEqual(true);

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  expect(drawDefinition.tieFormat.collectionDefinitions[0].collectionName).toEqual('Draw Doubles');
  const structureIds: string[] = drawDefinition.structures.map(({ structureId }) => structureId);
  expect(drawDefinition.structures.every((structure) => !structure.tieFormat && !structure.tieFormatId)).toBe(true);

  const drawFormat = () => format(tournamentEngine.getTieFormat({ drawId }).tieFormat);
  const structureFormat = (structureId: string) =>
    format(tournamentEngine.getTieFormat({ drawId, structureId }).tieFormat);

  const before = drawFormat();
  expect(before.collectionDefinitions[0].collectionName).toEqual('Draw Doubles');
  for (const structureId of structureIds) expect(structureFormat(structureId)).toEqual(before);

  const result = tournamentEngine.aggregateTieFormats();
  expect(result.success).toEqual(true);

  // the draw now names a format registered on the event, not on the draw
  const { drawDefinition: aggregated, event: aggregatedEvent } = tournamentEngine.getEvent({ drawId });
  expect(aggregated.tieFormat).toBeUndefined();
  expect(aggregated.tieFormats).toBeUndefined();
  expect(
    aggregatedEvent.tieFormats.some((tieFormat: TieFormat) => tieFormat.tieFormatId === aggregated.tieFormatId),
  ).toBe(true);

  // reading the draw, or a structure that inherits from it, still resolves the draw's format, not the event's
  expect(drawFormat()).toEqual(before);
  for (const structureId of structureIds) expect(structureFormat(structureId)).toEqual(before);
});
