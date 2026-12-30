import { setDeepCopy } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import tournamentRecord from './unflaggedParticipants.fixture.json';

/**
 * Without `usePublishState`, `getParticipants` returns everything, published or not, and what it returns does not
 * change when the published view does. The fixture is a stored record: a first match loser consolation draw with only
 * its main structure published, a doubles draw whose seeding alone is published, and a round robin with a playoff that
 * is not published. Each digest is of one key of the result, as it was before the published view was added.
 */

const everyOption = {
  withPotentialMatchUps: true,
  withRankingProfile: true,
  withScheduleItems: true,
  scheduleAnalysis: true,
  withScaleValues: true,
  withStatistics: true,
  withOpponents: true,
  withMatchUps: true,
  withSeeding: true,
  withEvents: true,
  withDraws: true,
};

const calls: Record<string, Record<string, unknown>> = {
  bare: {},
  everyOption,
  converted: { ...everyOption, convertExtensions: true, withIndividualParticipants: true },
  filtered: {
    participantFilters: { drawEntryStatuses: ['DIRECT_ACCEPTANCE'], positionedParticipants: true },
    returnParticipantMap: false,
    withEvents: true,
  },
  eventFiltered: { ...everyOption, participantFilters: { eventIds: ['singles'] } },
};

const digest = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(value) ?? '')
    .digest('hex')
    .slice(0, 16);
const digests = (result: Record<string, unknown>) =>
  Object.fromEntries(
    Object.keys(result)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => [key, digest(result[key])]),
  );

const expected: Record<string, Record<string, string>> = {
  bare: {
    derivedDrawInfo: '44136fa355b3678a',
    derivedEventInfo: '44136fa355b3678a',
    eventsPublishStatuses: '2a843e695c4b73ae',
    mappedMatchUps: '44136fa355b3678a',
    matchUps: '4f53cda18c2baa0c',
    missingParticipantIds: '4f53cda18c2baa0c',
    participantIdsWithConflicts: '4f53cda18c2baa0c',
    participantMap: 'dd8663c66f5dabdf',
    participants: 'bacb23d690641f9a',
    success: 'b5bea41b6c623f7c',
  },
  everyOption: {
    derivedDrawInfo: '995bb9be36682a4a',
    derivedEventInfo: 'd383a53fd3aa3df6',
    eventsPublishStatuses: '2a843e695c4b73ae',
    mappedMatchUps: 'e6468758b11decf6',
    matchUps: 'bfe674364e56d430',
    missingParticipantIds: '4f53cda18c2baa0c',
    participantIdsWithConflicts: '6e0ad354251840ea',
    participantMap: '8f7c5b1e4da7da22',
    participants: 'b5fc3a639cc6351b',
    success: 'b5bea41b6c623f7c',
  },
  converted: {
    derivedDrawInfo: '995bb9be36682a4a',
    derivedEventInfo: 'd383a53fd3aa3df6',
    eventsPublishStatuses: '2a843e695c4b73ae',
    mappedMatchUps: '69c4c3f9bfa115ce',
    matchUps: '6bb0c86b5eebb3b8',
    missingParticipantIds: '4f53cda18c2baa0c',
    participantIdsWithConflicts: '6e0ad354251840ea',
    participantMap: 'c72f87e5bf7948fd',
    participants: '820bb15ca570b4a2',
    success: 'b5bea41b6c623f7c',
  },
  filtered: {
    derivedDrawInfo: '44136fa355b3678a',
    derivedEventInfo: 'd383a53fd3aa3df6',
    eventsPublishStatuses: '2a843e695c4b73ae',
    mappedMatchUps: '44136fa355b3678a',
    matchUps: '4f53cda18c2baa0c',
    missingParticipantIds: '4f53cda18c2baa0c',
    participantIdsWithConflicts: '4f53cda18c2baa0c',
    participantMap: 'e3b0c44298fc1c14',
    participants: '6b166c83224c1489',
    success: 'b5bea41b6c623f7c',
  },
  eventFiltered: {
    derivedDrawInfo: '22800bb558aba314',
    derivedEventInfo: '97a40ca069bcf40e',
    eventsPublishStatuses: 'fc87a30c4a89c183',
    mappedMatchUps: '5527578d9ea9c555',
    matchUps: 'ba09df29cd63e5e1',
    missingParticipantIds: '4f53cda18c2baa0c',
    participantIdsWithConflicts: '4f53cda18c2baa0c',
    participantMap: '60968566b5ec37cb',
    participants: 'f744b28c42dc331e',
    success: 'b5bea41b6c623f7c',
  },
};

describe('getParticipants without usePublishState', () => {
  it.each(Object.keys(calls))('returns what it returned before the published view, with %s', (name) => {
    tournamentEngine.setState(structuredClone(tournamentRecord) as any);
    const result = tournamentEngine.getParticipants(calls[name]);
    expect(result.success).toEqual(true);
    expect(result.participants.length).toBeGreaterThan(0);
    expect(digests(result)).toEqual(expected[name]);
  });
});

describe('getParticipants without usePublishState and without deep copies', () => {
  it('returns the stored objects of a participant, so a change to them is a change to the record', () => {
    const record: any = structuredClone(tournamentRecord);
    // deepCopy off: the engine holds this record itself, and a query hands out its objects
    tournamentEngine.setState(record, false);
    try {
      const stored = record.participants.find((participant: any) => participant.timeItems?.length);
      const { participants, participantMap } = tournamentEngine.getParticipants(calls.everyOption);
      const returned = participants.find((p: any) => p.participantId === stored.participantId);
      expect(returned.person).toBe(stored.person);
      expect(returned.timeItems).toBe(stored.timeItems);
      expect(participantMap[stored.participantId].participant.person).toBe(stored.person);

      returned.person.standardGivenName = 'Changed';
      expect(record.participants.find((p: any) => p.participantId === stored.participantId).person).toEqual(
        expect.objectContaining({ standardGivenName: 'Changed' }),
      );
    } finally {
      setDeepCopy(true);
    }
  });
});

describe('getParticipants with usePublishState, once everything is published', () => {
  it.each(Object.keys(calls))('returns what it returns without it, with %s', (name) => {
    tournamentEngine.setState(structuredClone(tournamentRecord) as any);
    for (const eventId of ['singles', 'doubles', 'groups']) {
      // the fixture's own publish state is put aside: every draw and structure is then published
      tournamentEngine.unPublishEvent({ eventId });
      expect(tournamentEngine.publishEvent({ eventId }).success).toEqual(true);
      expect(tournamentEngine.publishEventSeeding({ eventId }).success).toEqual(true);
    }
    const whole = structuredClone(tournamentEngine.getParticipants(calls[name]));
    const view = structuredClone(tournamentEngine.getParticipants({ ...calls[name], usePublishState: true }));
    expect(view.matchUps.length).toEqual(whole.matchUps.length);
    expect(view).toEqual(whole);
    expect(digests(view)).toEqual(digests(whole));
  });
});
