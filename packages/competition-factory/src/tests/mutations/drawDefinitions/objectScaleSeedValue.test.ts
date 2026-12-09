import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, test } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';
import { WTN } from '@Constants/ratingConstants';

function seedWithObjectValues(scaleName: string, scaleValues: Record<string, number>[]) {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 16 },
    setState: true,
  });
  const { event } = tournamentEngine.addEvent({ event: { eventName: 'seeded', eventType: SINGLES_EVENT } });
  const participantIds = (tournamentRecord.participants ?? []).map(({ participantId }) => participantId);
  tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds });
  const result: any = tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds: scaleValues.map((scaleValue, index) => ({
      participantId: participantIds[index],
      scaleItems: [{ scaleType: SEEDING, eventType: SINGLES_EVENT, scaleName, scaleValue }],
    })),
  });
  expect(result.success).toBe(true);
  const { drawDefinition } = tournamentEngine.generateDrawDefinition({
    eventId: event.eventId,
    seedingScaleName: scaleName,
    seedsCount: 4,
  });
  return { participantIds, seedAssignments: drawDefinition.structures[0].seedAssignments };
}

test('an object seeding scale value seeds with the number at its accessor, not the object', () => {
  const { participantIds, seedAssignments } = seedWithObjectValues(
    WTN,
    [3, 1, 4, 2].map((wtnRating) => ({ wtnRating, confidence: 90 })),
  );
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

test('an object seeding scale value with no number at its accessor seeds no one', () => {
  // a custom scale has no accessor to read, and a WTN value without a wtnRating holds only its confidence: neither is
  // read as a seeding value
  const cases: [string, Record<string, number>[]][] = [
    ['OBJ', [3, 1, 4, 2].map((seedRating) => ({ seedRating }))],
    [WTN, [70, 80, 90, 95].map((confidence) => ({ confidence }))],
  ];
  for (const [scaleName, scaleValues] of cases) {
    const { seedAssignments } = seedWithObjectValues(scaleName, scaleValues);
    expect(seedAssignments.filter(({ participantId }) => participantId)).toEqual([]);
  }
});
