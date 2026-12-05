import { processPlayoffGroups } from '@Generators/drawDefinitions/drawTypes/processPlayoffGroups';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_CONFIGURATION, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { ITEM, PAGE_PLAYOFF, PLAY_OFF, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

/**
 * Playoff groups built from records or requests that are malformed in one way. A well-formed draw gives the same
 * structures and links as before; these inputs used to give a wrong shape, or NaN, without an error.
 */

function completedEliminationDraw(drawSize: number) {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize }], completeAllMatchUps: true });
  const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.[0];
  return { tournamentRecord, drawDefinition, drawId, structureId: drawDefinition.structures[0].structureId };
}

const playoffAbbreviations = (drawId: string) =>
  tournamentEngine
    .getEvent({ drawId })
    .drawDefinition.structures.filter((structure: any) => structure.stage === PLAY_OFF)
    .map((structure: any) => structure.structureAbbreviation)
    .toSorted((a: string, b: string) => a.localeCompare(b, 'en'));

describe('playoff groups from malformed input', () => {
  it('refuses unsorted finishing positions that are not sequential, as it refuses sorted ones', () => {
    const {
      tournamentRecord,
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType: ROUND_ROBIN, structureOptions: { groupSize: 4 } }],
    });
    const drawDefinition: any = tournamentRecord.events?.[0].drawDefinitions?.find(
      (definition) => definition.drawId === drawId,
    );
    const sourceStructureId = drawDefinition.structures[0].structureId;
    const process = (finishingPositions: number[]) =>
      processPlayoffGroups({
        playoffGroups: [{ finishingPositions }],
        groupCount: 2,
        groupSize: 4,
        sourceStructureId,
        drawDefinition,
        isMock: true,
      });

    let result: any = process([1, 2]);
    expect(result.error).toBeUndefined();
    result = process([2, 1]);
    expect(result.error).toBeUndefined();

    result = process([1, 3]);
    expect(result.error).toEqual(INVALID_VALUES);
    result = process([3, 1]);
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('refuses a remainder group when the source has no group size', () => {
    const { tournamentRecord, drawId, structureId } = completedEliminationDraw(16);
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.addPlayoffStructures({
      playoffGroups: [{ finishingPositions: [3], bestOf: 2 }, { remainder: true }],
      structureId,
      drawId,
    });
    expect(result.error).toEqual(INVALID_CONFIGURATION);
    expect(playoffAbbreviations(drawId)).toEqual([]);
  });

  it('builds the elimination Page playoff for an elimination source tagged ITEM', () => {
    const { tournamentRecord, drawDefinition, drawId, structureId } = completedEliminationDraw(16);
    drawDefinition.structures[0].structureType = ITEM;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.addPlayoffStructures({
      playoffGroups: [{ drawType: PAGE_PLAYOFF, finishingPositions: [1, 2, 3, 4] }],
      structureId,
      drawId,
    });
    expect(result.success).toEqual(true);
    // the elimination final serves as the first qualifier, so three structures are added, as without the tag
    expect(playoffAbbreviations(drawId)).toEqual(['EL', 'F', 'Q2']);
  });

  it('links the Page playoff to the source rounds that have a roundNumber', () => {
    const { drawDefinition, structureId } = completedEliminationDraw(16);
    drawDefinition.structures[0].matchUps.push({ matchUpId: 'unnumbered' });

    let result: any = processPlayoffGroups({
      playoffGroups: [{ drawType: PAGE_PLAYOFF, finishingPositions: [1, 2, 3, 4] }],
      sourceStructureId: structureId,
      requireSequential: false,
      drawDefinition,
      groupCount: 1,
      isMock: true,
    });
    expect(result.error).toBeUndefined();
    const sourceRounds = result.links
      .filter((link: any) => link.source.structureId === structureId)
      .map((link: any) => link.source.roundNumber)
      .toSorted((a: number, b: number) => a - b);
    expect(sourceRounds).toEqual([3, 4, 4]);
  });
});
