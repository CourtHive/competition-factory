import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';

test('an object seeding scale value seeds with its numeric value, not the object', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 16 },
    setState: true,
  });
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'seeded', eventType: SINGLES_EVENT } });
  const participantIds = (tournamentRecord.participants ?? []).map(({ participantId }) => participantId);
  tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds });

  const scaleName = 'OBJ';
  const scaleValues = [3, 1, 4, 2];
  const result: any = tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds: scaleValues.map((seedRating, index) => ({
      participantId: participantIds[index],
      scaleItems: [{ scaleType: SEEDING, eventType: SINGLES_EVENT, scaleName, scaleValue: { seedRating } }],
    })),
  });
  expect(result.success).toBe(true);

  const { drawDefinition } = tournamentEngine.generateDrawDefinition({
    eventId: event.eventId,
    seedingScaleName: scaleName,
    seedsCount: 4,
  });
  const seedAssignments = drawDefinition.structures[0].seedAssignments;
  expect(seedAssignments.map(({ seedNumber, seedValue }) => ({ seedNumber, seedValue }))).toEqual([
    { seedNumber: 1, seedValue: 1 },
    { seedNumber: 2, seedValue: 2 },
    { seedNumber: 3, seedValue: 3 },
    { seedNumber: 4, seedValue: 4 },
  ]);
  expect(seedAssignments.map(({ participantId }) => participantId)).toEqual([
    participantIds[1],
    participantIds[3],
    participantIds[0],
    participantIds[2],
  ]);
});
