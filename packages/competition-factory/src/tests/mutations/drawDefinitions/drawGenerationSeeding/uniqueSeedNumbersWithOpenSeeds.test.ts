import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { POLICY_TYPE_SEEDING } from '@Constants/policyConstants';

// four seed numbers, only the first two given a participant
function positionWithOpenSeeds(duplicateSeedNumbers: boolean) {
  const policyDefinitions = {
    [POLICY_TYPE_SEEDING]: {
      seedsCountThresholds: [{ drawSize: 16, minimumParticipantCount: 8, seedsCount: 4 }],
      duplicateSeedNumbers,
    },
  };
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 16 } }],
    setState: true,
  });

  const participantIds = tournamentEngine.getParticipants().participants.map((p) => p.participantId);
  let result: any = tournamentEngine.addEventEntries({ eventId, participantIds });
  expect(result.success).toEqual(true);

  const { drawDefinition } = tournamentEngine.generateDrawDefinition({
    automated: false,
    policyDefinitions,
    seedsCount: 4,
    drawSize: 16,
    eventId,
  });
  result = tournamentEngine.addDrawDefinition({ eventId, drawDefinition });
  expect(result.success).toEqual(true);

  const { drawId } = drawDefinition;
  const structureId = drawDefinition.structures[0].structureId;
  result = tournamentEngine.assignSeedPositions({
    assignments: [
      { seedNumber: 1, participantId: participantIds[0] },
      { seedNumber: 2, participantId: participantIds[1] },
    ],
    structureId,
    eventId,
    drawId,
  });
  expect(result.success).toEqual(true);

  result = tournamentEngine.automatedPositioning({ drawId, structureId });
  const { positionAssignments } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];
  const seededPositions = positionAssignments
    .filter((assignment) => participantIds.slice(0, 2).includes(assignment.participantId))
    .map((assignment) => assignment.drawPosition);

  return { result, positionAssignments, seededPositions };
}

it('positions a draw whose unique seed numbers are not all assigned a participant', () => {
  // control: with duplicate seed numbers allowed the open seed numbers are skipped
  const control = positionWithOpenSeeds(true);
  expect(control.result.success).toEqual(true);
  expect(control.seededPositions.toSorted((a, b) => a - b)).toEqual([1, 16]);

  // an open seed number has no participant to place, so it is skipped the same way
  const { result, positionAssignments, seededPositions } = positionWithOpenSeeds(false);
  expect(result.error).toBeUndefined();
  expect(result.success).toEqual(true);
  expect(seededPositions.toSorted((a, b) => a - b)).toEqual([1, 16]);
  expect(positionAssignments.every((assignment) => assignment.participantId)).toEqual(true);
});
