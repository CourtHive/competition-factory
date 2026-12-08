import { findMatchUp } from '@Acquire/findMatchUp';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/** With `nextMatchUps`, the structure is the draw's structure that holds the matchUp, in context or not. */
describe('findMatchUp with nextMatchUps returns the structure holding the matchUp', () => {
  for (const drawType of [SINGLE_ELIMINATION, ROUND_ROBIN]) {
    for (const inContext of [true, false]) {
      it(`${drawType}, inContext ${inContext}`, () => {
        const { tournamentRecord } = mocksEngine.generateTournamentRecord({
          drawProfiles: [{ drawSize: 8, drawType }],
        });
        const drawDefinition = tournamentRecord.events![0].drawDefinitions![0];
        const structureId = drawDefinition.structures![0].structureId;
        const result = findMatchUp({
          matchUpId: firstMatchUpId(drawDefinition),
          nextMatchUps: true,
          tournamentRecord,
          inContext,
        });
        expect(result.matchUp?.matchUpId).toEqual(firstMatchUpId(drawDefinition));
        expect(result.structure?.structureId).toEqual(structureId);
      });
    }
  }
});

function firstMatchUpId(drawDefinition: any): string {
  const structure = drawDefinition.structures[0];
  return (structure.matchUps ?? structure.structures[0].matchUps)[0].matchUpId;
}
