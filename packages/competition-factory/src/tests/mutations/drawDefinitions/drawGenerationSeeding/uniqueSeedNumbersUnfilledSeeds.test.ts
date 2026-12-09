import { mocksEngine } from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and fixtures
import { FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';

// A seeding policy that does not allow duplicate seed numbers must still position every entry when fewer participants
// are seeded than the draw has seed positions: the unseeded participants fill the unfilled seed positions as they would
// any other position.
it.each([SINGLE_ELIMINATION, FEED_IN_CHAMPIONSHIP])(
  '%s: duplicateSeedNumbers false with no seeded participants positions every entry',
  (drawType) => {
    for (const duplicateSeedNumbers of [true, false]) {
      const {
        eventIds: [eventId],
      } = mocksEngine.generateTournamentRecord({
        eventProfiles: [{ participantsProfile: { participantsCount: 28 } }],
        setState: true,
      });
      const policyDefinitions = {
        [POLICY_TYPE_SEEDING]: {
          seedingProfile: { positioning: 'CLUSTER' },
          validSeedPositions: { ignore: true },
          drawSizeProgression: true,
          seedsCountThresholds: [{ drawSize: 32, minimumParticipantCount: 24, seedsCount: 8 }],
          duplicateSeedNumbers,
        },
      };
      const result = tournamentEngine.generateDrawDefinition({
        policyDefinitions,
        seedsCount: 8,
        drawSize: 32,
        drawType,
        eventId,
      });
      expect(result.error).toBeUndefined();
      expect(result.success).toEqual(true);

      const assigned = result.drawDefinition.structures[0].positionAssignments.filter(
        ({ participantId, bye }) => participantId || bye,
      );
      expect(assigned.length).toEqual(32);
      const participantIds = assigned.map(({ participantId }) => participantId).filter(Boolean);
      expect(new Set(participantIds).size).toEqual(28);
    }
  },
);
