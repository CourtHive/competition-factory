import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

const INVALID_ATTRIBUTES = [
  { category: { ageCategoryCode: 'U12', type: 'BOGUS' } },
  { surfaceCategory: 'BOGUS' },
  { eventLevel: 'BOGUS' },
];

describe('an event attribute outside its vocabulary', () => {
  it.each(INVALID_ATTRIBUTES)('is refused by addEvent: %o', (attributes) => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const result = tournamentEngine.addEvent({ event: { eventName: 'Event', ...attributes } as never });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(tournamentEngine.getEvents().events ?? []).toHaveLength(0);
  });

  it.each(INVALID_ATTRIBUTES)('is refused by mocksEngine for an eventProfile: %o', (attributes) => {
    const result = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ ...attributes, drawProfiles: [{ drawSize: 4 }] }],
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('a category type outside its vocabulary is refused by mocksEngine for a drawProfile', () => {
    const result = mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 4, category: { ageCategoryCode: 'U12', type: 'BOGUS' } }],
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('is refused by modifyEvent for a category', () => {
    const { eventIds } = mocksEngine.generateTournamentRecord({ eventProfiles: [{}], setState: true });
    const result = tournamentEngine.modifyEvent({
      eventUpdates: { category: { ageCategoryCode: 'U12', type: 'BOGUS' } } as never,
      eventId: eventIds?.[0],
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it('valid values are accepted', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const event = {
      eventName: 'E',
      surfaceCategory: 'CLAY',
      eventLevel: 'NATIONAL',
      category: { type: 'AGE', ageCategoryCode: 'U12' },
    } as const;
    expect(tournamentEngine.addEvent({ event }).success).toEqual(true);
  });
});
