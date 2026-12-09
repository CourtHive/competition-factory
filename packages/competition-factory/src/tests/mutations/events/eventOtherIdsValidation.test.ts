import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';

// eventOtherIds is validated on write exactly as tournamentOtherIds and drawOtherIds are: every entry carries an
// organisationId (the upsert key) and at most one carries isOrigin. A malformed array is refused before anything
// is written, so a refused modifyEvent leaves the rest of the update unapplied too.
const origin = { organisationId: 'ITA', tournamentId: 'ita-4471', isOrigin: true };
const twoOrigins = [
  { organisationId: 'A', isOrigin: true },
  { organisationId: 'B', isOrigin: true },
];
const noOrganisation = [{ tournamentId: 'x' }];

describe('modifyEvent eventOtherIds', () => {
  const setup = () => {
    const eventId = 'other-ids-event';
    mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventId, eventName: 'Original' }],
      participantsProfile: { participantsCount: 4 },
      setState: true,
    });
    const result = tournamentEngine.modifyEvent({ eventUpdates: { eventOtherIds: [origin] }, eventId });
    expect(result.success).toEqual(true);
    return eventId;
  };

  it('refuses two isOrigin entries before any write', () => {
    const eventId = setup();
    const result = tournamentEngine.modifyEvent({
      eventUpdates: { eventOtherIds: twoOrigins, eventName: 'Renamed' },
      eventId,
    });
    expect(result.error).toEqual(INVALID_VALUES);
    const { event } = tournamentEngine.getEvent({ eventId });
    expect(event.eventOtherIds).toEqual([origin]);
    expect(event.eventName).toEqual('Original');
  });

  it('refuses an entry with no organisationId', () => {
    const eventId = setup();
    const result = tournamentEngine.modifyEvent({ eventUpdates: { eventOtherIds: noOrganisation }, eventId });
    expect(result.error).toEqual(MISSING_VALUE);
    expect(tournamentEngine.getEvent({ eventId }).event.eventOtherIds).toEqual([origin]);
  });

  it('refuses a non-array', () => {
    const eventId = setup();
    const result = tournamentEngine.modifyEvent({ eventUpdates: { eventOtherIds: origin as any }, eventId });
    expect(result.error).toEqual(INVALID_VALUES);
    expect(tournamentEngine.getEvent({ eventId }).event.eventOtherIds).toEqual([origin]);
  });

  it('still clears with null and accepts an empty array', () => {
    const eventId = setup();
    let result: any = tournamentEngine.modifyEvent({ eventUpdates: { eventOtherIds: [] }, eventId });
    expect(result.success).toEqual(true);
    expect(tournamentEngine.getEvent({ eventId }).event.eventOtherIds).toEqual([]);
    result = tournamentEngine.modifyEvent({ eventUpdates: { eventOtherIds: null }, eventId });
    expect(result.success).toEqual(true);
    expect(tournamentEngine.getEvent({ eventId }).event.eventOtherIds).toBeUndefined();
  });
});

describe('addEvent eventOtherIds', () => {
  const addEvent = (eventOtherIds: any) => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const eventId = 'added-event';
    const result = tournamentEngine.addEvent({ event: { eventId, eventName: 'Added', eventOtherIds } });
    const { events } = tournamentEngine.getEvents();
    return { result, added: events?.find((event) => event.eventId === eventId) };
  };

  it('refuses two isOrigin entries', () => {
    const { result, added } = addEvent(twoOrigins);
    expect(result.error).toEqual(INVALID_VALUES);
    expect(added).toBeUndefined();
  });

  it('refuses an entry with no organisationId', () => {
    const { result, added } = addEvent(noOrganisation);
    expect(result.error).toEqual(MISSING_VALUE);
    expect(added).toBeUndefined();
  });

  it('stores a well-formed array', () => {
    const { result, added } = addEvent([origin]);
    expect(result.success).toEqual(true);
    expect(added?.eventOtherIds).toEqual([origin]);
  });
});
