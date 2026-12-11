import { makeDeepCopy } from '@Tools/makeDeepCopy';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants
import { MAIN } from '@Constants/drawDefinitionConstants';

// Each mutator below stores an object or array its caller passed. The record must hold its own copy: holding the
// caller's object, every later write to the record (in the same executionQueue, or after it) is made to the caller's
// object too, and anything the caller goes on to do with it (send it, apply it again) carries those writes.
//
// The engine is given the record without a copy (`setState(record, false)`), so the stored objects can be compared
// with the caller's by identity, and written to in place as a later mutation would.

const copy = (value: any) => makeDeepCopy(value, false, true);

function stateFor(params: any = {}): any {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord(params);
  tournamentEngine.setState(tournamentRecord, false);
  return tournamentRecord;
}

describe('a caller-supplied object is stored as a copy', () => {
  it('addEvent', () => {
    const record = stateFor({ participantsProfile: { participantsCount: 8 } });
    const event: any = {
      eventId: 'e1',
      eventName: 'Event',
      category: { ageCategoryCode: 'U18' },
      entries: [],
      drawDefinitions: [],
      extensions: [{ name: 'note', value: { a: 1 } }],
    };
    const snapshot = copy(event);
    let result: any = tournamentEngine.addEvent({ event });
    expect(result.success).toEqual(true);

    const stored = record.events.find((e) => e.eventId === 'e1');
    expect(stored).not.toBe(event);
    expect(stored.category).not.toBe(event.category);
    expect(stored.entries).not.toBe(event.entries);
    expect(stored.extensions[0].value).not.toBe(event.extensions[0].value);

    result = tournamentEngine.addEventEntries({
      participantIds: record.participants.slice(0, 2).map(({ participantId }) => participantId),
      eventId: 'e1',
    });
    expect(result.success).toEqual(true);
    expect(stored.entries.length).toEqual(2);
    expect(event).toEqual(snapshot);
  });

  it('attachQualifyingStructure', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 32, drawId: 'd1' }] });
    const mainStructure = record.events[0].drawDefinitions[0].structures.find(({ stage }) => stage === MAIN);
    let result: any = tournamentEngine.generateQualifyingStructure({
      targetStructureId: mainStructure.structureId,
      qualifyingRoundNumber: 2,
      drawSize: 32,
      drawId: 'd1',
    });
    expect(result.success).toEqual(true);
    const { structure, link } = result;
    const snapshot = copy({ structure, link });

    result = tournamentEngine.attachQualifyingStructure({ drawId: 'd1', structure, link });
    expect(result.success).toEqual(true);

    const drawDefinition = record.events[0].drawDefinitions[0];
    const stored = drawDefinition.structures.find(({ structureId }) => structureId === structure.structureId);
    expect(stored).not.toBe(structure);
    expect(drawDefinition.links.includes(link)).toEqual(false);
    expect({ structure, link }).toEqual(snapshot);
  });

  it('attachPlayoffStructures', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 16, drawId: 'd1' }] });
    const structureId = record.events[0].drawDefinitions[0].structures[0].structureId;
    const generated = tournamentEngine.generateAndPopulatePlayoffStructures({
      roundProfiles: [{ 2: 1 }],
      drawId: 'd1',
      structureId,
    });
    expect(generated.success).toEqual(true);
    const { structures, links, matchUpModifications } = generated;
    const snapshot = copy({ structures, links, matchUpModifications });

    let result: any = tournamentEngine.attachPlayoffStructures({
      drawId: 'd1',
      structures,
      links,
      matchUpModifications,
    });
    expect(result.success).toEqual(true);

    const drawDefinition = record.events[0].drawDefinitions[0];
    expect(drawDefinition.structures.some((stored) => structures.includes(stored))).toEqual(false);
    expect(drawDefinition.links.some((stored) => links.includes(stored))).toEqual(false);
    expect({ structures, links, matchUpModifications }).toEqual(snapshot);
  });

  it('addAdHocMatchUps', () => {
    const record = stateFor({
      drawProfiles: [{ drawType: 'AD_HOC', drawSize: 8, drawId: 'd1', automated: true, roundsCount: 1 }],
    });
    let result: any = tournamentEngine.generateAdHocMatchUps({ drawId: 'd1', newRound: true, addToStructure: false });
    expect(result.success).toEqual(true);
    const { matchUps } = result;
    expect(matchUps.length).toBeGreaterThan(0);
    const snapshot = copy(matchUps);

    result = tournamentEngine.addAdHocMatchUps({ drawId: 'd1', matchUps });
    expect(result.success).toEqual(true);

    const structure = record.events[0].drawDefinitions[0].structures[0];
    const stored = structure.matchUps.find(({ matchUpId }) => matchUpId === matchUps[0].matchUpId);
    expect(stored).not.toBe(matchUps[0]);
    stored.sides[0].participantId = 'written-later';
    expect(matchUps).toEqual(snapshot);
  });

  it('addTimeItem, addEventTimeItem and addDrawDefinitionTimeItem', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, drawId: 'd1', eventId: 'e1' }] });

    const tournamentItem: any = { itemType: 'TEST.TOURNAMENT', itemValue: { a: 1 }, itemSubTypes: [] };
    const eventItem: any = { itemType: 'TEST.EVENT', itemValue: { b: 2 } };
    const drawItem: any = { itemType: 'TEST.DRAW', itemValue: { c: 3 } };
    const snapshot = copy({ tournamentItem, eventItem, drawItem });

    let result: any = tournamentEngine.addTournamentTimeItem({ timeItem: tournamentItem });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addEventTimeItem({ eventId: 'e1', timeItem: eventItem });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addDrawDefinitionTimeItem({ drawId: 'd1', timeItem: drawItem });
    expect(result.success).toEqual(true);

    // the createdAt stamp and the emptied itemSubTypes are the stored item's, not the caller's
    expect({ tournamentItem, eventItem, drawItem }).toEqual(snapshot);
    const storedTournamentItem = record.timeItems.find(({ itemType }) => itemType === 'TEST.TOURNAMENT');
    const storedEventItem = record.events[0].timeItems.find(({ itemType }) => itemType === 'TEST.EVENT');
    const storedDrawItem = record.events[0].drawDefinitions[0].timeItems.find(
      ({ itemType }) => itemType === 'TEST.DRAW',
    );
    expect(storedTournamentItem.itemValue).not.toBe(tournamentItem.itemValue);
    expect(storedEventItem.itemValue).not.toBe(eventItem.itemValue);
    expect(storedDrawItem).not.toBe(drawItem);
    expect(storedDrawItem.createdAt).toBeDefined();
  });

  it('addExtension: the value is copied, and each record holds its own', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, drawId: 'd1', eventId: 'e1' }] });
    const extension = { name: 'testExtension', value: { nested: { a: 1 } } };
    const snapshot = copy(extension);

    let result: any = tournamentEngine.addEventExtension({ eventId: 'e1', extension });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addTournamentExtension({ extension });
    expect(result.success).toEqual(true);

    const storedOnEvent = record.events[0].extensions.find(({ name }) => name === 'testExtension');
    const storedOnRecord = record.extensions.find(({ name }) => name === 'testExtension');
    expect(storedOnEvent.value).not.toBe(extension.value);
    expect(storedOnRecord.value).not.toBe(extension.value);
    expect(storedOnEvent.value).not.toBe(storedOnRecord.value);
    storedOnEvent.value.nested.a = 2;
    expect(extension).toEqual(snapshot);
  });

  it('addFlight', () => {
    const record = stateFor({ participantsProfile: { participantsCount: 8 } });
    tournamentEngine.addEvent({ event: { eventId: 'e1', eventName: 'Event' } });
    const drawEntries = record.participants
      .slice(0, 4)
      .map(({ participantId }) => ({ participantId, entryStatus: 'DIRECT_ACCEPTANCE', entryStage: MAIN }));
    let result: any = tournamentEngine.addEventEntries({
      participantIds: drawEntries.map(({ participantId }) => participantId),
      eventId: 'e1',
    });
    expect(result.success).toEqual(true);
    const snapshot = copy(drawEntries);

    result = tournamentEngine.addFlight({ eventId: 'e1', drawId: 'f1', drawName: 'Flight', drawEntries });
    expect(result.success).toEqual(true);

    const { flightProfile } = tournamentEngine.getFlightProfile({ eventId: 'e1' });
    expect(flightProfile.flights[0].drawEntries).toEqual(snapshot);
    const event = record.events[0];
    const flights =
      event.flightProfile?.flights ?? event.extensions?.find(({ name }) => name === 'flightProfile')?.value.flights;
    expect(flights[0].drawEntries).not.toBe(drawEntries);
    expect(drawEntries).toEqual(snapshot);
  });

  it('addCourt: nested court attributes', () => {
    const record = stateFor();
    let result: any = tournamentEngine.addVenue({ venue: { venueId: 'v1', venueName: 'Venue' } });
    expect(result.success).toEqual(true);
    const court: any = {
      courtName: 'Court 1',
      onlineResources: [{ identifier: 'https://example.com/stream', resourceType: 'URL', resourceSubType: 'VIDEO' }],
    };
    const snapshot = copy(court);
    result = tournamentEngine.addCourt({ venueId: 'v1', court });
    expect(result.success).toEqual(true);

    const stored = record.venues[0].courts[0];
    expect(stored.onlineResources).toEqual(court.onlineResources);
    expect(stored.onlineResources).not.toBe(court.onlineResources);
    expect(court).toEqual(snapshot);
  });

  it('modifyEvent: category and eventOtherIds', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, eventId: 'e1' }] });
    const eventUpdates: any = {
      category: { categoryName: 'Open' },
      eventOtherIds: [{ organisationId: 'ORG', otherEventId: 'x1' }],
    };
    const snapshot = copy(eventUpdates);
    let result: any = tournamentEngine.modifyEvent({ eventId: 'e1', eventUpdates });
    expect(result.success).toEqual(true);

    const stored = record.events[0];
    expect(stored.category).toEqual(eventUpdates.category);
    expect(stored.category).not.toBe(eventUpdates.category);
    expect(stored.eventOtherIds).not.toBe(eventUpdates.eventOtherIds);
    expect(eventUpdates).toEqual(snapshot);
  });

  it('setTournamentOtherIds, setTournamentCategories and setRegistrationProfile', () => {
    const record = stateFor();
    const tournamentOtherIds = [{ organisationId: 'ORG', otherTournamentId: 't1' }];
    const categories = [{ categoryName: 'Open', type: 'AGE' }];
    const registrationProfile = { entryFees: [{ amount: 10, currencyCode: 'USD', unit: 'PER_PARTICIPANT' }] };
    const snapshot = copy({ tournamentOtherIds, categories, registrationProfile });

    let result: any = tournamentEngine.setTournamentOtherIds({ tournamentOtherIds });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setTournamentCategories({ categories });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setRegistrationProfile({ registrationProfile });
    expect(result.success).toEqual(true);

    expect(record.tournamentOtherIds).not.toBe(tournamentOtherIds);
    expect(record.tournamentCategories[0]).not.toBe(categories[0]);
    expect(record.registrationProfile.entryFees).not.toBe(registrationProfile.entryFees);
    expect({ tournamentOtherIds, categories, registrationProfile }).toEqual(snapshot);
  });

  it('setSchedulingProfile and setMatchUpDailyLimits', () => {
    const record = stateFor({
      venueProfiles: [{ venueId: 'v1', courtsCount: 2 }],
      drawProfiles: [{ drawSize: 4, drawId: 'd1', eventId: 'e1' }],
    });
    const structureId = record.events[0].drawDefinitions[0].structures[0].structureId;
    const tournamentId = record.tournamentId;
    const schedulingProfile = [
      {
        scheduleDate: record.startDate,
        venues: [
          { venueId: 'v1', rounds: [{ tournamentId, eventId: 'e1', drawId: 'd1', structureId, roundNumber: 1 }] },
        ],
      },
    ];
    const dailyLimits = { SINGLES: 2, total: 3 };
    const snapshot = copy({ schedulingProfile, dailyLimits });

    let result: any = tournamentEngine.setSchedulingProfile({ schedulingProfile });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setMatchUpDailyLimits({ dailyLimits });
    expect(result.success).toEqual(true);

    const scheduling = record.scheduling ?? {};
    const profileExtension = record.extensions?.find(({ name }) => name === 'schedulingProfile');
    const storedProfile = scheduling.profile ?? profileExtension?.value;
    expect(storedProfile).toEqual(schedulingProfile);
    expect(storedProfile).not.toBe(schedulingProfile);
    const limitsExtension = record.extensions?.find(({ name }) => name === 'scheduleLimits');
    const storedLimits = scheduling.dailyLimits ?? limitsExtension?.value;
    expect(storedLimits.dailyLimits).not.toBe(dailyLimits);

    storedProfile[0].venues[0].rounds.push({ ...storedProfile[0].venues[0].rounds[0], roundNumber: 2 });
    expect({ schedulingProfile, dailyLimits }).toEqual(snapshot);
  });
});
