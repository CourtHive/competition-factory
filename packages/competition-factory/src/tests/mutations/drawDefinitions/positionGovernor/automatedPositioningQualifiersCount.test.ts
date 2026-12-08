import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// `qualifiersCount` places qualifier positions in a structure whose qualifying links record none: here a MAIN with no
// qualifying at all, positioned after it was generated
it('places the qualifier positions automatedPositioning is given', () => {
  const qualifierSeats = (qualifiersCount?: number) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, participantsCount: 12, automated: false }],
      setState: true,
    });
    const { structureId } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
    const result = tournamentEngine.automatedPositioning({ qualifiersCount, structureId, drawId });
    expect(result.success).toEqual(true);
    const { positionAssignments } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
    return {
      qualifiers: positionAssignments.filter(({ qualifier }) => qualifier).length,
      byes: positionAssignments.filter(({ bye }) => bye).length,
    };
  };

  expect(qualifierSeats()).toEqual({ qualifiers: 0, byes: 4 });
  expect(qualifierSeats(4)).toEqual({ qualifiers: 4, byes: 0 });
});
