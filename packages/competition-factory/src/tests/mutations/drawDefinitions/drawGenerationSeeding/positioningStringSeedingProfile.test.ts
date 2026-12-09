import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and types
import type { DrawDefinition, SeedingProfileUnion, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';
import type { SeedingProfile } from '@Types/factoryTypes';
import {
  ADJACENT,
  CLUSTER,
  ROUND_ROBIN,
  SEPARATE,
  SINGLE_ELIMINATION,
  WATERFALL,
} from '@Constants/drawDefinitionConstants';

// A SEEDING policy may hold its profile as a bare positioning string ('WATERFALL') or as an object
// ({ positioning: 'WATERFALL' }). Both forms reach seeding, BYE placement and positioning, and position alike.

const seedsCountThresholds = [{ drawSize: 16, minimumParticipantCount: 12, seedsCount: 8 }];

function seatsOf(structure: Structure) {
  const seedNumbers = new Map((structure.seedAssignments ?? []).map((a) => [a.participantId, a.seedNumber]));
  const assignments =
    positionAssignmentsOf(structure) ?? structuresOf(structure)?.flatMap((s) => positionAssignmentsOf(s) ?? []) ?? [];
  return assignments.map(({ drawPosition, participantId, bye }) => ({
    seedNumber: participantId ? seedNumbers.get(participantId) : undefined,
    drawPosition,
    bye: !!bye,
  }));
}

function generatedSeats(params: { seedingProfile: SeedingProfile | SeedingProfileUnion; drawType: string }) {
  const policyDefinitions = {
    [POLICY_TYPE_SEEDING]: { seedingProfile: params.seedingProfile, seedsCountThresholds },
  };
  const {
    drawIds: [drawId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      { drawSize: 16, participantsCount: 13, seedsCount: 8, drawType: params.drawType, policyDefinitions },
    ],
    nonRandom: 7,
    setState: true,
  });
  const drawDefinition: DrawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
  return seatsOf(drawDefinition.structures?.[0] as Structure);
}

describe('a seeding profile given as a positioning string', () => {
  it.each([
    [ROUND_ROBIN, WATERFALL],
    [ROUND_ROBIN, CLUSTER],
    [ROUND_ROBIN, SEPARATE],
    [SINGLE_ELIMINATION, ADJACENT],
    [SINGLE_ELIMINATION, CLUSTER],
    [SINGLE_ELIMINATION, SEPARATE],
  ] as const)('generates a %s draw as the object form of %s does', (drawType, positioning) => {
    const fromString = generatedSeats({ seedingProfile: positioning, drawType });
    const fromObject = generatedSeats({ seedingProfile: { positioning }, drawType });

    expect(fromString.filter(({ seedNumber }) => seedNumber).length).toEqual(8);
    expect(fromString).toEqual(fromObject);
  });

  it('is accepted by automatedPositioning and positions as the object form does', () => {
    const seats = (seedingProfile: SeedingProfile | SeedingProfileUnion) => {
      const {
        drawIds: [drawId],
      } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 16, seedsCount: 4, drawType: ROUND_ROBIN, automated: false }],
        nonRandom: 7,
        setState: true,
      });
      const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0].structureId;
      const result = tournamentEngine.automatedPositioning({ nonRandom: 11, seedingProfile, structureId, drawId });
      expect(result.success).toEqual(true);
      const drawDefinition: DrawDefinition = tournamentEngine.getEvent({ drawId }).drawDefinition;
      return seatsOf(drawDefinition.structures?.[0] as Structure);
    };

    const fromString = seats(WATERFALL);
    expect(fromString).toEqual(seats({ positioning: WATERFALL }));

    // WATERFALL: the four seeds the default policy allows take the four groups in order, one each
    const groupOf = (seedNumber: number) => {
      const seat = fromString.find((s) => s.seedNumber === seedNumber);
      return seat && Math.ceil(seat.drawPosition / 4);
    };
    expect([1, 2, 3, 4].map(groupOf)).toEqual([1, 2, 3, 4]);
  });
});
