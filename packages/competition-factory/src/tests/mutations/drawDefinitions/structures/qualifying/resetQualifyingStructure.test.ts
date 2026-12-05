import { positionAssignmentsOf, matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getStructureMatchUps } from '@Query/structure/getStructureMatchUps';
import { QUALIFYING } from '@Constants/drawDefinitionConstants';
import { tournamentEngine } from '@Engines/syncEngine';
import type { ResultType } from '@Types/factoryTypes';
import mocksEngine from '@Assemblies/engines/mock';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

describe('resetQualifyingStructure()', () => {
  it('should reset only qualifying structure', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      drawProfiles: [
        {
          drawSize: 16,
          qualifyingProfiles: [
            {
              roundTarget: 1,
              structureProfiles: [{ stageSequence: 1, drawSize: 16, qualifyingPositions: 2 }],
            },
          ],
        },
      ],
    });

    tournamentEngine.setState(tournamentRecord);
    const events = defined(tournamentEngine.getEvents().events, 'events');

    const drawDefinition = defined(events[0].drawDefinitions?.[0], 'drawDefinition');
    expect(drawDefinition).toBeDefined();

    const qualifyingStructure = defined(
      drawDefinition.structures?.find((structure) => structure.stage === QUALIFYING),
      'qualifyingStructure',
    );

    const result: ResultType = tournamentEngine.resetQualifyingStructure({
      drawDefinition,
      structureId: qualifyingStructure.structureId,
    });
    expect(result.success).toEqual(true);

    // the reset is written to the draw in state, not to the copy getEvents returned
    const stored = defined(tournamentEngine.getEvent({ drawId: drawDefinition.drawId }).drawDefinition, 'stored');
    const storedQualifying = defined(stored.structures, 'structures').find(
      ({ structureId }) => structureId === qualifyingStructure.structureId,
    );
    const { structure } = getStructureMatchUps({ structure: storedQualifying });
    expect(structure).toBeDefined();
    expect(structure?.stage).toEqual(QUALIFYING);
    expect(structure?.seedAssignments?.length).toEqual(0);
    expect(positionAssignmentsOf(structure)?.length).toEqual(0);
    expect(matchUpsOf(structure)?.length).toEqual(0);
  });
});
