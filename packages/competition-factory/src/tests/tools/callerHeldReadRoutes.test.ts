import { asyncEngine as createAsyncEngine } from '@Assemblies/engines/async';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import * as governors from '@Assemblies/governors';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';
import * as tools from '@Assemblies/tools';

// constants and types
import { METHOD_REMOVED } from '@Constants/errorConditionConstants';
import { MALE } from '@Constants/genderConstants';

/**
 * Reads of data the caller holds:
 *
 * - `tools.matchUps.getMatchUpContextIds` and `tools.matchUps.getMatchUpsToSchedule` (also `matchUpGovernor` and
 *   `scheduleGovernor` queries);
 * - `tools.entries.getEffectiveRegistrationProfile` and `tools.entries.getEventEntryFees` (also `entriesGovernor`
 *   queries);
 * - `getEligibleEvents`, an `eventGovernor` query with no tool home (it would double the `tools.entries` subpath); it
 *   is still checked to leave its inputs unchanged.
 *
 * A tool is called on what the caller holds, so it must leave that untouched: each call below is checked against a
 * structuredClone of its inputs taken before it. `cleanExpiredMutationLocks` writes, so it is a `tournamentGovernor`
 * mutation and not on `queryGovernor`.
 */

const ENTRY_FEES = [
  { amount: 30, currencyCode: 'USD' },
  { amount: 45, currencyCode: 'USD', eventType: 'DOUBLES' },
];

function loadRecord() {
  const {
    tournamentRecord,
    eventIds: [eventId],
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, gender: MALE }],
    participantsProfile: { sex: MALE },
    nonRandom: 1,
  });
  tournamentRecord.registrationProfile = { entryUrl: 'https://entries.example', entryFees: ENTRY_FEES } as any;
  const event = defined(tournamentRecord.events?.find((candidate) => candidate.eventId === eventId));
  event.registrationProfile = { entriesClose: '2030-01-01' } as any;
  tournamentEngine.setState(tournamentRecord);
  return { tournamentRecord, event, eventId };
}

function expectPure(call: (params: any) => any, params: any) {
  const before = structuredClone(params);
  const result = call(params);
  expect(params).toEqual(before);
  return result;
}

describe('tools.matchUps: getMatchUpContextIds and getMatchUpsToSchedule', () => {
  it('are the governor functions, and read caller-held matchUps without changing them', () => {
    expect(tools.matchUps.getMatchUpContextIds).toBe(governors.matchUpGovernor.getMatchUpContextIds);
    expect(tools.matchUps.getMatchUpContextIds).toBe(governors.matchUpGovernor.query.getMatchUpContextIds);
    expect(tools.matchUps.getMatchUpsToSchedule).toBe(governors.scheduleGovernor.getMatchUpsToSchedule);
    expect(tools.matchUps.getMatchUpsToSchedule).toBe(governors.scheduleGovernor.query.getMatchUpsToSchedule);

    const { tournamentRecord } = loadRecord();
    const matchUps = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
    const [matchUp] = matchUps;

    const contextIds = expectPure(tools.matchUps.getMatchUpContextIds, { matchUps, matchUpId: matchUp.matchUpId });
    expect(contextIds).toEqual({
      matchUpId: matchUp.matchUpId,
      tournamentId: tournamentRecord.tournamentId,
      structureId: matchUp.structureId,
      eventId: matchUp.eventId,
      drawId: matchUp.drawId,
    });

    const firstRound = matchUps.filter(({ roundNumber }) => roundNumber === 1);
    const secondRound = matchUps.filter(({ roundNumber }) => roundNumber === 2);
    const matchUpNotBeforeTimes = { [secondRound[0].matchUpId]: '10:00' };
    const params = {
      orderedMatchUpIds: [...firstRound, ...secondRound].map(({ matchUpId }) => matchUpId),
      matchUpScheduleTimes: { [firstRound[0].matchUpId]: '09:00' },
      dateScheduledMatchUpIds: [firstRound[1].matchUpId],
      matchUpNotBeforeTimes,
      matchUps,
    };
    const selected = expectPure(tools.matchUps.getMatchUpsToSchedule, params);
    // the matchUp already given a time stays where it is; the rest keep their requested order
    expect(selected.matchUpsToSchedule.map(({ matchUpId }) => matchUpId)).toEqual(
      params.orderedMatchUpIds.filter((matchUpId) => matchUpId !== firstRound[0].matchUpId),
    );
    const drawMatchUps = selected.matchUpMap[tournamentRecord.tournamentId][matchUp.drawId];
    expect(drawMatchUps).toHaveLength(selected.matchUpsToSchedule.length);
    expect(matchUpNotBeforeTimes).toEqual({ [secondRound[0].matchUpId]: '10:00' });
  });

  it('answer through the engine routes', () => {
    loadRecord();
    const matchUps = tournamentEngine.allTournamentMatchUps({ inContext: true }).matchUps;
    const [matchUp] = matchUps;
    const contextIds = tournamentEngine.getMatchUpContextIds({ matchUps, matchUpId: matchUp.matchUpId });
    expect(contextIds.error).toBeUndefined();
    expect(contextIds.drawId).toEqual(matchUp.drawId);

    const orderedMatchUpIds = matchUps.map(({ matchUpId }) => matchUpId);
    const selected = tournamentEngine.getMatchUpsToSchedule({ matchUps, orderedMatchUpIds });
    expect(selected.error).toBeUndefined();
    expect(selected.matchUpsToSchedule).toHaveLength(orderedMatchUpIds.length);
  });
});

describe('the registration helpers: engine queries and tools.entries', () => {
  it('are the governor query functions', () => {
    const { entriesGovernor, eventGovernor, queryGovernor } = governors;
    for (const name of ['getEffectiveRegistrationProfile', 'getEventEntryFees'] as const) {
      expect(tools.entries[name]).toBe(entriesGovernor[name]);
      expect(tools.entries[name]).toBe(entriesGovernor.query[name]);
      expect(tools.entries[name]).toBe(queryGovernor[name]);
    }
    expect(eventGovernor.query.getEligibleEvents).toBe(eventGovernor.getEligibleEvents);
    expect(queryGovernor.getEligibleEvents).toBe(eventGovernor.getEligibleEvents);
    expect(tools.entries).not.toHaveProperty('getEligibleEvents');
  });

  it('read a caller-held record without changing it', () => {
    const { tournamentRecord, event } = loadRecord();

    const profile = expectPure(tools.entries.getEffectiveRegistrationProfile, { event, tournamentRecord });
    expect(profile).toMatchObject({ entriesClose: '2030-01-01', entryUrl: 'https://entries.example' });

    const fees = expectPure(tools.entries.getEventEntryFees, { event, tournamentRecord });
    expect(fees).toEqual([ENTRY_FEES[0]]);

    const participant = defined(tournamentRecord.participants?.[0]);
    const eligibility = expectPure(governors.eventGovernor.getEligibleEvents, {
      events: tournamentRecord.events,
      tournamentRecord,
      participant,
    });
    expect(eligibility.error).toBeUndefined();
    expect(eligibility.eventEligibility.map(({ eventId }) => eventId)).toEqual([event.eventId]);
  });

  it('answer through the engine, resolving the event and record from state', () => {
    const { tournamentRecord, eventId } = loadRecord();

    const profile = tournamentEngine.getEffectiveRegistrationProfile({ eventId });
    expect(profile.error).toBeUndefined();
    expect(profile).toMatchObject({ entriesClose: '2030-01-01', entryUrl: 'https://entries.example' });

    const fees = tournamentEngine.getEventEntryFees({ eventId });
    expect(fees.error).not.toEqual(METHOD_REMOVED);
    expect(fees).toEqual([ENTRY_FEES[0]]);

    const participant = defined(tournamentRecord.participants?.[0]);
    const { events } = tournamentEngine.getEvents();
    const eligibility = tournamentEngine.getEligibleEvents({ participant, events });
    expect(eligibility.error).toBeUndefined();
    expect(eligibility.eventEligibility).toHaveLength(1);
    expect(eligibility.eventEligibility[0]).toMatchObject({ eventId, eligible: true });
  });

  it('are mounted by an engine that imports only the query governor', async () => {
    const { eventId } = loadRecord();
    const engine = createAsyncEngine(true);
    engine.importMethods(governors.queryGovernor);
    engine.setState(tournamentEngine.getTournament().tournamentRecord);
    const profile = await engine.getEffectiveRegistrationProfile({ eventId });
    expect(profile.error).toBeUndefined();
    expect(profile.entryUrl).toEqual('https://entries.example');
    expect(await engine.getEventEntryFees({ eventId })).toEqual([ENTRY_FEES[0]]);
  });
});

describe('cleanExpiredMutationLocks is a tournamentGovernor mutation only', () => {
  it('is not on queryGovernor', () => {
    expect(governors.queryGovernor).not.toHaveProperty('cleanExpiredMutationLocks');
    expect(governors.tournamentGovernor.query).not.toHaveProperty('cleanExpiredMutationLocks');
    expect(typeof governors.tournamentGovernor.mutate.cleanExpiredMutationLocks).toEqual('function');
    expect(typeof governors.tournamentGovernor.cleanExpiredMutationLocks).toEqual('function');
  });

  it('is absent from an engine that imports only the query governor, present with the tournament governor', () => {
    const queryOnly = createAsyncEngine(true);
    queryOnly.importMethods(governors.queryGovernor);
    expect(Object.hasOwn(queryOnly, 'cleanExpiredMutationLocks')).toEqual(false);

    const withMutations = createAsyncEngine(true);
    withMutations.importMethods(governors.tournamentGovernor.mutate);
    expect(Object.hasOwn(withMutations, 'cleanExpiredMutationLocks')).toEqual(true);

    loadRecord();
    expect(tournamentEngine.cleanExpiredMutationLocks()).toMatchObject({ success: true });
  });
});
