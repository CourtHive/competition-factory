import { getNumericSeedValue } from '@Query/drawDefinition/getNumericSeedValue';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { SINGLES_EVENT } from '@Constants/eventConstants';
import { SEEDING } from '@Constants/scaleConstants';

/**
 * A seed takes its seedValue from the seeding scale value, so a rating such as 2.5 becomes a fractional number.
 * Ordering seeds read it as a string range ('5-8') and threw on `split` while the draw was generated.
 */
it('generates a seeded draw from fractional seeding scale values', () => {
  const {
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    eventProfiles: [{ participantsProfile: { participantsCount: 20 } }],
    setState: true,
  });
  const { event } = tournamentEngine.getEvent({ eventId });
  const scaleName = 'RATING';
  let result: any = tournamentEngine.setParticipantScaleItems({
    scaleItemsWithParticipantIds: event.entries.slice(0, 8).map(({ participantId }, index) => ({
      participantId,
      scaleItems: [{ scaleValue: index + 1.5, scaleType: SEEDING, eventType: SINGLES_EVENT, scaleName }],
    })),
  });
  expect(result.success).toBe(true);

  result = tournamentEngine.generateDrawDefinition({
    seedingScaleName: scaleName,
    seedsCount: 4,
    drawSize: 32,
    eventId,
  });
  expect(result.success).toBe(true);
  const { seedAssignments, positionAssignments } = result.drawDefinition.structures[0];
  expect(seedAssignments.map(({ seedValue }) => seedValue)).toEqual([1.5, 2.5, 3.5, 4.5]);
  const positioned = new Set(positionAssignments.map(({ participantId }) => participantId).filter(Boolean));
  expect(seedAssignments.every(({ participantId }) => positioned.has(participantId))).toBe(true);
});

it('reads a fractional seed value as its number and anything unreadable as unranked', () => {
  expect(getNumericSeedValue(2.5)).toEqual(2.5);
  expect(getNumericSeedValue(3)).toEqual(3);
  expect(getNumericSeedValue('5-8')).toEqual(5);
  expect(getNumericSeedValue('5')).toEqual(5);
  expect(getNumericSeedValue(Number.NaN)).toEqual(Infinity);
  expect(getNumericSeedValue({ value: 1 })).toEqual(Infinity);
  expect(getNumericSeedValue(undefined)).toEqual(Infinity);
});
