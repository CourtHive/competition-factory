import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and fixtures
import { CLUSTER, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import POLICY_SEEDING_DEFAULT from '@Fixtures/policies/POLICY_SEEDING_DEFAULT';
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';

function seedPositions(seedingProfile) {
  const policyDefinitions = {
    [POLICY_TYPE_SEEDING]: { ...POLICY_SEEDING_DEFAULT[POLICY_TYPE_SEEDING], seedingProfile },
  };
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawType: SINGLE_ELIMINATION, drawSize: 32, seedsCount: 8 }],
    policyDefinitions,
    setState: true,
  });

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structure = drawDefinition.structures[0];
  return structure.seedAssignments
    .slice()
    .sort((a, b) => a.seedNumber - b.seedNumber)
    .map(
      ({ participantId }) => structure.positionAssignments.find((a) => a.participantId === participantId).drawPosition,
    );
}

it('places elimination seeds at the same positions on every run with seedingProfile.nonRandom', () => {
  for (const positioning of [undefined, CLUSTER]) {
    const first = seedPositions({ positioning, nonRandom: true });
    expect(first.length).toEqual(8);
    for (let run = 0; run < 8; run++) {
      expect(seedPositions({ positioning, nonRandom: true })).toEqual(first);
    }
  }
});

it('places the lower seed number at the lower position of its block with seedingProfile.nonRandom', () => {
  // seed blocks for a 32 draw: [1] [32] [9, 24] [5, 13, 20, 28]; CLUSTER: [1] [32] [9, 24] [8, 16, 17, 25]
  expect(seedPositions({ nonRandom: true })).toEqual([1, 32, 9, 24, 5, 13, 20, 28]);
  expect(seedPositions({ positioning: CLUSTER, nonRandom: true })).toEqual([1, 32, 9, 24, 8, 16, 17, 25]);
});

it('still varies elimination seed positions within their blocks without nonRandom', () => {
  const runs = new Set<string>();
  for (let run = 0; run < 12; run++) runs.add(seedPositions({}).join(','));
  expect(runs.size).toBeGreaterThan(1);
});
