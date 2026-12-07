import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// constants
import { INVALID_DATE, INVALID_ENTRIES } from '@Constants/errorConditionConstants';
import { DIRECT_ACCEPTANCE, WITHDRAWN } from '@Constants/entryStatusConstants';
import { DOUBLES_EVENT, SINGLES_EVENT } from '@Constants/eventConstants';
import { ROUND_ROBIN } from '@Constants/drawDefinitionConstants';
import { RANKING, RATING } from '@Constants/scaleConstants';

const ORIGINAL_TZ = process.env.TZ;

// date comparisons read the runtime's zone; pin it so calendar days land on known instants
beforeEach(() => {
  process.env.TZ = 'UTC';
});

afterEach(() => {
  // assigning undefined would store the string 'undefined'
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

describe('getEvents with drawIds', () => {
  function twoDrawEvent() {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventName: 'E', drawProfiles: [{ drawSize: 8 }, { drawSize: 8 }] }],
    });
    tournamentEngine.setState(tournamentRecord);
    const drawIds = tournamentRecord.events[0].drawDefinitions.map(({ drawId }) => drawId);
    return { eventId, drawIds };
  }

  it('returns only the selected draw definition on the event', () => {
    const { drawIds } = twoDrawEvent();
    expect(drawIds.length).toEqual(2);

    let result: any = tournamentEngine.getEvents({ drawIds: [drawIds[0]] });
    expect(result.events.length).toEqual(1);
    expect(result.events[0].drawDefinitions.map(({ drawId }) => drawId)).toEqual([drawIds[0]]);

    // no selection keeps every draw
    result = tournamentEngine.getEvents({});
    expect(result.events[0].drawDefinitions.length).toEqual(2);
  });

  it('reports scale values for the selected draw, not the others', () => {
    const { eventId, drawIds } = twoDrawEvent();
    let result: any = tournamentEngine.getEvents({ drawIds: [drawIds[0]], withScaleValues: true });
    expect(Object.keys(result.eventScaleValues[eventId].draws)).toEqual([drawIds[0]]);

    result = tournamentEngine.getEvents({ withScaleValues: true });
    expect(Object.keys(result.eventScaleValues[eventId].draws).sort()).toEqual([...drawIds].sort());
  });
});

describe('getEvents scale values', () => {
  it('accumulates a ranking of 0 with the other rankings', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    const participantIds = tournamentRecord.events[0].entries.map(({ participantId }) => participantId);
    const scaleAttributes = { eventType: SINGLES_EVENT, scaleType: RANKING, scaleName: 'POINTS' };
    const scaleValues = [0, 5, 3, 1];
    const scaleItemsWithParticipantIds = participantIds.map((participantId, i) => ({
      participantId,
      scaleItems: [{ ...scaleAttributes, scaleValue: scaleValues[i], scaleDate: '2026-01-01' }],
    }));
    let result: any = tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
    expect(result.success).toEqual(true);

    result = tournamentEngine.getEvents({ withScaleValues: true });
    expect([...result.eventScaleValues[eventId].ranking.POINTS].sort()).toEqual([0, 1, 3, 5]);
  });
});

describe('getEntryStatusReports', () => {
  it('reports every round-robin entrant, as it does for single elimination', () => {
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16, drawType: ROUND_ROBIN }],
      setState: true,
    });
    let result: any = tournamentEngine.getEntryStatusReports();
    expect(result.participantEntryReports.length).toEqual(16);
    expect(result.eventReports[0].entries.length).toEqual(16);

    mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 16 }], setState: true });
    result = tournamentEngine.getEntryStatusReports();
    expect(result.participantEntryReports.length).toEqual(16);
  });

  it('lists a withdrawn entrant in withDrawnParticipantIds', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
    const entry = tournamentRecord.events[0].drawDefinitions[0].entries[0];
    entry.entryStatus = WITHDRAWN;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.getEntryStatusReports();
    expect(result.eventReports[0].entryStatuses[WITHDRAWN].count).toEqual(1);
    expect(result.withDrawnParticipantIds).toEqual([entry.participantId]);
  });

  it('does not count an entry without a status under an "undefined" key', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }] });
    delete tournamentRecord.events[0].drawDefinitions[0].entries[0].entryStatus;
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.getEntryStatusReports();
    const { entryStatuses } = result.eventReports[0];
    expect(Object.keys(entryStatuses)).not.toContain('undefined');
    expect(entryStatuses[DIRECT_ACCEPTANCE].count).toEqual(7);
    expect(entryStatuses[DIRECT_ACCEPTANCE].pct).toEqual(100);
  });

  it.each([SINGLES_EVENT, DOUBLES_EVENT])(
    'reports a %s draw with no entries list as having no entries',
    (eventType) => {
      const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawSize: 4, eventType }],
      });
      delete tournamentRecord.events[0].drawDefinitions[0].entries;
      tournamentEngine.setState(tournamentRecord);

      let result: any = tournamentEngine.getEntryStatusReports({});
      expect(result.error).toBeUndefined();
      expect(result.eventReports[0].entries).toEqual([]);
    },
  );
});

describe('checkValidEntries', () => {
  it('refuses an entry for an unknown participant', () => {
    const { tournamentRecord }: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    const event = tournamentRecord.events[0];
    event.entries.push({ participantId: 'unknownParticipantId', entryStatus: DIRECT_ACCEPTANCE } as any);
    tournamentEngine.setState(tournamentRecord);

    const storedEvent = tournamentEngine.getEvent({ eventId: event.eventId }).event;
    let result: any = tournamentEngine.checkValidEntries({ event: storedEvent });
    expect(result.valid).toBeUndefined();
    expect(result.error).toEqual(INVALID_ENTRIES);
    expect(result.invalidParticipantIds).toEqual(['unknownParticipantId']);
  });
});

describe('getScaledEntries with a custom comparator', () => {
  it('keeps a participant whose rating is zero', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }] });
    tournamentEngine.setState(tournamentRecord);
    const participantIds = tournamentRecord.events[0].entries.map(({ participantId }) => participantId);
    const scaleAttributes = { eventType: SINGLES_EVENT, scaleType: RATING, scaleName: 'POINTS' };
    const scaleValues = [0, 5, 3, 1];
    const scaleItemsWithParticipantIds = participantIds.map((participantId, i) => ({
      participantId,
      scaleItems: [{ ...scaleAttributes, scaleValue: scaleValues[i], scaleDate: '2026-01-01' }],
    }));
    let result: any = tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
    expect(result.success).toEqual(true);

    const scaleSortMethod = (a: any, b: any) => a.scaleValue - b.scaleValue;
    result = tournamentEngine.getScaledEntries({ scaleAttributes, scaleSortMethod, eventId });
    expect(result.scaledEntries.map(({ scaleValue }) => scaleValue)).toEqual([0, 1, 3, 5]);
  });
});

describe('modifyEntriesStatus extension values', () => {
  it.each([0, false])('stores %s as the extension value rather than removing it', (value) => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
    });
    tournamentEngine.setState(tournamentRecord);
    const participantId = tournamentRecord.events[0].entries[0].participantId;
    const name = 'entryNote';

    let result: any = tournamentEngine.modifyEntriesStatus({
      extension: { name, value: 'set' },
      participantIds: [participantId],
      eventId,
    });
    expect(result.success).toEqual(true);

    result = tournamentEngine.modifyEntriesStatus({
      extension: { name, value },
      participantIds: [participantId],
      eventId,
    });
    expect(result.success).toEqual(true);
    let entry = tournamentEngine.getEvent({ eventId }).event.entries.find((e) => e.participantId === participantId);
    expect(entry.extensions.find((x) => x.name === name)?.value).toEqual(value);

    // an absent value still removes the extension
    result = tournamentEngine.modifyEntriesStatus({
      extension: { name, value: undefined },
      participantIds: [participantId],
      eventId,
    });
    expect(result.success).toEqual(true);
    entry = tournamentEngine.getEvent({ eventId }).event.entries.find((e) => e.participantId === participantId);
    expect((entry.extensions ?? []).find((x) => x.name === name)).toBeUndefined();
  });
});

describe('setEventDates', () => {
  it('accepts event dates within a tournament that starts on 1970-01-01', () => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
      startDate: '1970-01-01',
      endDate: '1970-01-07',
    });
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.setEventDates({ eventId, startDate: '1970-01-01', endDate: '1970-01-03' });
    expect(result.error).toBeUndefined();
    expect(result.success).toEqual(true);
    let event = tournamentEngine.getEvent({ eventId }).event;
    expect(event.startDate).toEqual('1970-01-01');
    expect(event.endDate).toEqual('1970-01-03');

    // an existing end date of 1970-01-01 is still moved forward when the start date passes it
    result = tournamentEngine.setEventDates({ eventId, startDate: '1970-01-01', endDate: '1970-01-01' });
    expect(result.success).toEqual(true);
    result = tournamentEngine.setEventStartDate({ eventId, startDate: '1970-01-02' });
    expect(result.success).toEqual(true);
    event = tournamentEngine.getEvent({ eventId }).event;
    expect(event.endDate).toEqual('1970-01-02');

    // dates outside the tournament are still refused
    result = tournamentEngine.setEventDates({ eventId, startDate: '1969-12-31' });
    expect(result.error).toEqual(INVALID_DATE);
  });

  it.each(['2026-01-01', { date: '2026-01-01' }, 7])('refuses a non-array activeDates value %j', (activeDates) => {
    const {
      tournamentRecord,
      eventIds: [eventId],
    }: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ participantsProfile: { participantsCount: 4 } }],
    });
    tournamentEngine.setState(tournamentRecord);

    let result: any = tournamentEngine.setEventDates({ eventId, activeDates });
    expect(result.error).toEqual(INVALID_DATE);
  });
});
