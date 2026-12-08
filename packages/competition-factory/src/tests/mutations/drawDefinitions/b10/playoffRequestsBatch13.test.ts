import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';

function eliminationDraw() {
  const {
    tournamentRecord,
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }] });
  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  return { drawId, structureId: drawDefinition.structures[0].structureId };
}

const structuresCount = (drawId: string) => tournamentEngine.getEvent({ drawId }).drawDefinition.structures.length;

describe('playoff requests', () => {
  it('refuses a request with any unavailable finishing position, building nothing', () => {
    const { drawId, structureId } = eliminationDraw();
    const before = structuresCount(drawId);
    const result: any = tournamentEngine.addPlayoffStructures({ drawId, structureId, playoffPositions: [3, 99] });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(result.context).toEqual({ finishingPosition: 99 });
    expect(structuresCount(drawId)).toEqual(before);
  });

  it('refuses a request with an unavailable or repeated source round, building nothing', () => {
    const { drawId, structureId } = eliminationDraw();
    const before = structuresCount(drawId);
    for (const roundNumbers of [
      [2, 99],
      [2, 2],
    ]) {
      const result: any = tournamentEngine.addPlayoffStructures({ drawId, structureId, roundNumbers });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(structuresCount(drawId)).toEqual(before);
    }
  });

  it('adds a playoff to a draw stored without a links array', () => {
    const { drawId, structureId } = eliminationDraw();
    const { tournamentRecord } = tournamentEngine.getTournament();
    delete tournamentRecord.events[0].drawDefinitions[0].links;
    tournamentEngine.setState(tournamentRecord);
    const result: any = tournamentEngine.addPlayoffStructures({ drawId, structureId, roundNumbers: [2] });
    expect(result.success).toEqual(true);
  });

  it('refuses an unknown structureId when looking up available playoffs', () => {
    const { drawId } = eliminationDraw();
    const result: any = tournamentEngine.getAvailablePlayoffProfiles({ drawId, structureId: 'unknown' });
    expect(result.error).toEqual(STRUCTURE_NOT_FOUND);
  });
});
