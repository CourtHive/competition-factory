import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and fixtures
import POLICY_SEEDING_DEFAULT from '@Fixtures/policies/POLICY_SEEDING_DEFAULT';
import POLICY_SEEDING_BYES from '@Fixtures/policies/POLICY_SEEDING_BYES';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

function seedsWithByes(policyDefinitions) {
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 32, participantsCount: 20, seedsCount: 4 }],
    policyDefinitions,
    setState: true,
  });

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures[0];
  const byePositions = new Set(
    structure.positionAssignments.filter(({ bye }) => bye).map(({ drawPosition }) => drawPosition),
  );
  const seededPositions = structure.seedAssignments
    .filter(({ participantId }) => participantId)
    .map(({ participantId }) => {
      const assignment = structure.positionAssignments.find((a) => a.participantId === participantId);
      return assignment.drawPosition;
    });
  // a seed has a BYE when the other position of its first round pair holds one
  const pairedPosition = (drawPosition: number) => (drawPosition % 2 ? drawPosition + 1 : drawPosition - 1);
  return {
    seedsCount: seededPositions.length,
    seedsWithByes: seededPositions.filter((dp) => byePositions.has(pairedPosition(dp))).length,
  };
}

// containerByesIgnoreSeeding is a round robin (container) setting; an elimination draw still gives its seeds the BYEs
it('gives every seed a BYE in an elimination draw whatever containerByesIgnoreSeeding says', () => {
  const byDefault = seedsWithByes(POLICY_SEEDING_DEFAULT);
  expect(byDefault.seedsCount).toEqual(4);
  expect(byDefault.seedsWithByes).toEqual(4);

  const withByesPolicy = seedsWithByes(POLICY_SEEDING_BYES);
  expect(withByesPolicy.seedsCount).toEqual(4);
  expect(withByesPolicy.seedsWithByes).toEqual(4);
});
