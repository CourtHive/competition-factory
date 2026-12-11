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

describe('a caller-supplied object is stored as a copy on an edit', () => {
  it('modifyParticipant: participant lists and person attributes', () => {
    const record = stateFor({ participantsProfile: { participantsCount: 4 } });
    const { participantId } = record.participants[0];
    const participant: any = {
      participantId,
      contacts: [{ emailAddress: 'participant@example.com' }],
      onlineResources: [{ identifier: 'https://example.com/participant', resourceType: 'URL' }],
      timeItems: [{ itemType: 'SCALE.RATING.SINGLES.WTN', itemValue: { wtnRating: 20.5, confidence: 50 } }],
      person: {
        contacts: [{ emailAddress: 'person@example.com' }],
        addresses: [{ city: 'Paris', countryCode: 'FRA' }],
        onlineResources: [{ identifier: 'https://example.com/person', resourceType: 'URL' }],
        biographicalInformation: { placeOfResidence: 'Paris' },
        otherNames: ['Alias'],
      },
    };
    const snapshot = copy(participant);
    const result: any = tournamentEngine.modifyParticipant({ participant });
    expect(result.success).toEqual(true);

    const stored = record.participants.find((candidate) => candidate.participantId === participantId);
    expect(stored.contacts).toEqual(participant.contacts);
    expect(stored.contacts).not.toBe(participant.contacts);
    expect(stored.onlineResources).not.toBe(participant.onlineResources);
    for (const key of ['contacts', 'addresses', 'onlineResources', 'biographicalInformation', 'otherNames']) {
      expect(stored.person[key]).toEqual(participant.person[key]);
      expect(stored.person[key]).not.toBe(participant.person[key]);
    }

    const storedRating = stored.timeItems.find(({ itemType }) => itemType === 'SCALE.RATING.SINGLES.WTN');
    expect(storedRating.itemValue).toEqual(participant.timeItems[0].itemValue);
    expect(storedRating.itemValue).not.toBe(participant.timeItems[0].itemValue);

    storedRating.itemValue.confidence = 80;
    stored.contacts[0].emailAddress = 'written-later@example.com';
    stored.person.addresses[0].city = 'Lyon';
    stored.person.otherNames.push('Another');
    expect(participant).toEqual(snapshot);
  });

  it('modifyVenue and modifyCourt: nested attributes', () => {
    const record = stateFor();
    let result: any = tournamentEngine.addVenue({ venue: { venueId: 'v1', venueName: 'Venue' } });
    expect(result.success).toEqual(true);
    result = tournamentEngine.addCourt({ venueId: 'v1', court: { courtId: 'c1', courtName: 'Court 1' } });
    expect(result.success).toEqual(true);

    const venueModifications: any = {
      addresses: [{ city: 'Paris' }],
      dateAvailability: [
        { startTime: '08:00', endTime: '20:00', bookings: [{ startTime: '08:00', endTime: '09:00' }] },
      ],
      courts: [
        { courtId: 'c1', courtName: 'Centre', courtDimensions: { length: 23.77 } },
        { courtId: 'c2', courtName: 'Court 2' },
        { courtId: 'c2', onlineResources: [{ identifier: 'https://example.com/c2', resourceType: 'URL' }] },
      ],
    };
    const courtModifications: any = {
      onlineResources: [{ identifier: 'https://example.com/c1', resourceType: 'URL' }],
      dateAvailability: [
        { startTime: '09:00', endTime: '18:00', bookings: [{ startTime: '09:00', endTime: '10:00' }] },
      ],
    };
    const snapshot = copy({ venueModifications, courtModifications });

    result = tournamentEngine.modifyVenue({ venueId: 'v1', modifications: venueModifications });
    expect(result.success).toEqual(true);
    result = tournamentEngine.modifyCourt({ courtId: 'c1', modifications: courtModifications });
    expect(result.success).toEqual(true);

    const venue = record.venues[0];
    const [c1, c2] = ['c1', 'c2'].map((courtId) => venue.courts.find((court) => court.courtId === courtId));
    expect(venue.addresses).toEqual(venueModifications.addresses);
    expect(venue.addresses).not.toBe(venueModifications.addresses);
    expect(venue.dateAvailability[0].bookings).not.toBe(venueModifications.dateAvailability[0].bookings);
    expect(c1.courtDimensions).not.toBe(venueModifications.courts[0].courtDimensions);
    expect(c2.onlineResources).toEqual(venueModifications.courts[2].onlineResources);
    expect(c2.onlineResources).not.toBe(venueModifications.courts[2].onlineResources);
    expect(c1.onlineResources).not.toBe(courtModifications.onlineResources);
    expect(c1.dateAvailability[0].bookings).not.toBe(courtModifications.dateAvailability[0].bookings);

    venue.addresses[0].city = 'Lyon';
    venue.dateAvailability[0].bookings.push({ startTime: '10:00', endTime: '11:00' });
    c1.courtDimensions.length = 24;
    c1.onlineResources[0].identifier = 'https://example.com/written-later';
    c1.dateAvailability[0].bookings[0].endTime = '11:00';
    c2.onlineResources[0].identifier = 'https://example.com/written-later';
    expect({ venueModifications, courtModifications }).toEqual(snapshot);
  });

  it('setDelegatedOutcome: the outcome and its score.sets', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, drawId: 'd1' }] });
    const [first, second] = record.events[0].drawDefinitions[0].structures[0].matchUps;
    const set = { setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 };
    // with only sets, the side strings are derived; with side strings, the outcome is stored as it is given
    const derivedOutcome: any = { winningSide: 1, score: { sets: [{ ...set }] } };
    const givenOutcome: any = {
      winningSide: 1,
      score: { scoreStringSide1: '6-1', scoreStringSide2: '1-6', sets: [{ ...set }] },
    };
    const snapshot = copy({ derivedOutcome, givenOutcome });

    let result: any = tournamentEngine.setDelegatedOutcome({
      matchUpId: first.matchUpId,
      outcome: derivedOutcome,
      drawId: 'd1',
    });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setDelegatedOutcome({ matchUpId: second.matchUpId, outcome: givenOutcome, drawId: 'd1' });
    expect(result.success).toEqual(true);

    expect(first.delegatedOutcome.score.sets).toEqual(derivedOutcome.score.sets);
    expect(first.delegatedOutcome.score.sets).not.toBe(derivedOutcome.score.sets);
    expect(second.delegatedOutcome).not.toBe(givenOutcome);
    expect(second.delegatedOutcome.score).not.toBe(givenOutcome.score);

    first.delegatedOutcome.score.sets[0].side1Score = 7;
    second.delegatedOutcome.score.sets[0].side1Score = 7;
    second.delegatedOutcome.winningSide = 2;
    expect({ derivedOutcome, givenOutcome }).toEqual(snapshot);
  });

  it('modifyMatchUpFormatTiming: averageTimes and recoveryTimes entries', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, eventId: 'e1' }] });
    const matchUpFormat = 'SET3-S:6/TB7';
    const averageTimes = [{ categoryNames: ['U18'], minutes: { default: 90 } }];
    const recoveryTimes = [{ categoryNames: ['U18'], minutes: { default: 60 } }];
    const snapshot = copy({ averageTimes, recoveryTimes });

    let result: any = tournamentEngine.modifyMatchUpFormatTiming({ matchUpFormat, averageTimes, recoveryTimes });
    expect(result.success).toEqual(true);
    result = tournamentEngine.modifyMatchUpFormatTiming({ eventId: 'e1', matchUpFormat, averageTimes, recoveryTimes });
    expect(result.success).toEqual(true);

    const timingExtension = (element) => element.extensions?.find(({ name }) => name === 'scheduleTiming')?.value;
    const tournamentTiming = record.scheduling?.timing ?? timingExtension(record);
    const eventTiming = timingExtension(record.events[0]);
    for (const timing of [tournamentTiming, eventTiming]) {
      const storedAverage = timing.matchUpAverageTimes.at(-1).averageTimes;
      const storedRecovery = timing.matchUpRecoveryTimes.at(-1).recoveryTimes;
      expect(storedAverage).toEqual(averageTimes);
      expect(storedAverage[0]).not.toBe(averageTimes[0]);
      expect(storedRecovery[0]).not.toBe(recoveryTimes[0]);
      storedAverage[0].minutes.default = 100;
      storedRecovery[0].categoryNames.push('U16');
    }
    expect({ averageTimes, recoveryTimes }).toEqual(snapshot);
  });

  it('setTournamentDates and setEventDates: weekdays', () => {
    const record = stateFor({ drawProfiles: [{ drawSize: 4, eventId: 'e1' }] });
    const tournamentWeekdays = ['MON', 'TUE'];
    const eventWeekdays = ['MON'];
    const snapshot = copy({ tournamentWeekdays, eventWeekdays });

    let result: any = tournamentEngine.setTournamentDates({ weekdays: tournamentWeekdays });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setEventDates({ eventId: 'e1', weekdays: eventWeekdays });
    expect(result.success).toEqual(true);

    const event = record.events[0];
    expect(record.weekdays).toEqual(tournamentWeekdays);
    expect(record.weekdays).not.toBe(tournamentWeekdays);
    expect(event.weekdays).toEqual(eventWeekdays);
    expect(event.weekdays).not.toBe(eventWeekdays);

    record.weekdays.push('WED');
    event.weekdays.push('TUE');
    expect({ tournamentWeekdays, eventWeekdays }).toEqual(snapshot);
  });
});
