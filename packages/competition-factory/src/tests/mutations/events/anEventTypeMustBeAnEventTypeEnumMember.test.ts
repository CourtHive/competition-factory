import { captureNotices } from '../notifications/noticeConformance/harness';
import { expectRefusalLeavesRecord } from '../atomicity/refusalGate';
import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { defined } from '@Tests/helpers/defined';
import { describe, expect, it } from 'vitest';

// constants and types
import { DOUBLES, HYBRID, SINGLES, TEAM } from '@Constants/eventConstants';
import { INVALID_EVENT_TYPE } from '@Constants/errorConditionConstants';
import { APPROVED } from '@Constants/sanctioningConstants';
import { EventTypeEnum } from '@Types/tournamentTypes';
import { ADD_EVENT } from '@Constants/topicConstants';

/**
 * An event's eventType is one of the EventTypeEnum members. Before 8.0.0 `addEvent` stored any value it was given:
 * `{ eventType: 'NOT_A_TYPE' }` returned success and the event joined the record as a type no reader recognises. It is
 * now refused with INVALID_EVENT_TYPE, before anything is written or announced. An absent eventType still takes the
 * SINGLES default. An event proposal in a sanctioning record becomes an event on activation, so the same rule applies to
 * the proposal at every point it is written or activated.
 */

const INVALID = ['NOT_A_TYPE', 'singles', 'MIXED', '', null, 3] as const;

function initialRecord() {
  return mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 8 } }).tournamentRecord;
}

describe('addEvent refuses an eventType outside EventTypeEnum', () => {
  it.each(INVALID)('refuses %j: record unchanged, nothing announced', (eventType) => {
    const initial = initialRecord();
    expectRefusalLeavesRecord(
      {
        directive: { method: 'addEvent', params: { event: { eventId: 'e1', eventName: 'E', eventType } } },
        code: INVALID_EVENT_TYPE.code,
        initial,
      },
      false,
    );

    tournamentEngine.reset();
    tournamentEngine.setState(structuredClone(initial));
    const before = structuredClone(tournamentEngine.getTournament().tournamentRecord);
    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.addEvent({ event: { eventId: 'e1', eventName: 'E', eventType: eventType as any } });
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(result.context).toEqual({ eventType, validEventTypes: [SINGLES, DOUBLES, TEAM, HYBRID] });
    expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
    expect(notices).toEqual([]);
  });
});

describe('addEvent accepts every EventTypeEnum member', () => {
  it.each(Object.values(EventTypeEnum))('stores and announces %s', (eventType) => {
    tournamentEngine.reset();
    tournamentEngine.setState(initialRecord());
    let result: any;
    const notices = captureNotices(() => {
      result = tournamentEngine.addEvent({ event: { eventId: 'e1', eventName: 'E', eventType } });
    });
    expect(result.success).toBe(true);
    expect(tournamentEngine.getEvent({ eventId: 'e1' }).event.eventType).toEqual(eventType);
    expect(notices.filter(({ topic }) => topic === ADD_EVENT)).toHaveLength(1);
  });

  it('defaults an absent eventType to SINGLES', () => {
    tournamentEngine.reset();
    tournamentEngine.setState(initialRecord());
    const result = tournamentEngine.addEvent({ event: { eventId: 'e1', eventName: 'E' } });
    expect(result.success).toBe(true);
    expect(tournamentEngine.getEvent({ eventId: 'e1' }).event.eventType).toEqual(SINGLES);
  });

  it('builds a draw for an event added with each valid type', () => {
    for (const eventType of [SINGLES, DOUBLES]) {
      const { tournamentRecord } = mocksEngine.generateTournamentRecord({
        drawProfiles: [{ eventType, drawSize: 4 }],
        participantsProfile: { participantsCount: 8 },
      });
      expect(defined(tournamentRecord.events, 'events')[0].eventType).toEqual(eventType);
    }
  });
});

describe('modifyEvent refuses an eventType outside EventTypeEnum', () => {
  it.each(['NOT_A_TYPE', 'singles'])('refuses %j: record unchanged, nothing announced', (eventType) => {
    const initial = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ eventId: 'e1', eventType: SINGLES }],
      participantsProfile: { participantsCount: 8 },
    }).tournamentRecord;
    expectRefusalLeavesRecord(
      {
        directive: { method: 'modifyEvent', params: { eventId: 'e1', eventUpdates: { eventType } } },
        code: INVALID_EVENT_TYPE.code,
        initial,
      },
      false,
    );
  });
});

const applicant = { organisationId: 'org', organisationName: 'Club', contactName: 'A', contactEmail: 'a@b.test' };
const proposal = (events: any[]) => ({
  tournamentName: 'Open',
  proposedStartDate: '2028-06-01',
  proposedEndDate: '2028-06-07',
  events,
});
const proposed = (eventType: unknown) => ({ eventName: 'E', eventType });
const records = () => sanctioningEngine.getState().sanctioningRecords;

// a DRAFT record holding one SINGLES proposal, through the engine; returns its id
function createWith(events: any[]) {
  sanctioningEngine.reset();
  const result: any = sanctioningEngine.createSanctioningRecord({
    governingBodyId: 'gov',
    proposal: proposal(events),
    applicant,
  });
  expect(result.success).toBe(true);
  return result.sanctioningId;
}

describe('sanctioning refuses an event proposal whose eventType is outside EventTypeEnum', () => {
  it.each(['NOT_A_TYPE', 'singles'])('%j: createSanctioningRecord stores nothing', (eventType) => {
    sanctioningEngine.reset();
    const result: any = sanctioningEngine.createSanctioningRecord({
      proposal: proposal([proposed(eventType)]),
      governingBodyId: 'gov',
      applicant,
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(records()).toEqual({});
  });

  it.each(['NOT_A_TYPE', 'singles'])('%j: addEventProposal, record unchanged', (eventType) => {
    const sanctioningId = createWith([proposed(SINGLES)]);
    const before = structuredClone(records());
    const result: any = sanctioningEngine.addEventProposal({ sanctioningId, eventProposal: proposed(eventType) });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(records()).toEqual(before);
  });

  it.each(['NOT_A_TYPE', 'singles', null])('%j: updateEventProposal, record unchanged', (eventType) => {
    const sanctioningId = createWith([proposed(SINGLES)]);
    const before = structuredClone(records());
    const { eventProposalId } = before[sanctioningId].proposal.events[0];
    const result: any = sanctioningEngine.updateEventProposal({
      updates: { eventType },
      eventProposalId,
      sanctioningId,
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(records()).toEqual(before);
  });

  it('activateFromSanctioning (a proposal set by amendment), record unchanged', () => {
    const sanctioningId = createWith([proposed(SINGLES)]);
    const record = records()[sanctioningId];
    record.status = APPROVED;
    (record.proposal.events[0] as any).eventType = 'NOT_A_TYPE';
    sanctioningEngine.setState({ [sanctioningId]: record });
    const before = structuredClone(records());
    const result: any = sanctioningEngine.activateFromSanctioning({ sanctioningId });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(result.tournamentRecord).toBeUndefined();
    expect(records()).toEqual(before);
  });

  it.each(Object.values(EventTypeEnum))('accepts %s and activates it as an event of that type', (eventType) => {
    const sanctioningId = createWith([proposed(eventType)]);
    const added: any = sanctioningEngine.addEventProposal({ sanctioningId, eventProposal: proposed(eventType) });
    expect(added.success).toBe(true);
    const record = records()[sanctioningId];
    record.status = APPROVED;
    sanctioningEngine.setState({ [sanctioningId]: record });
    const result: any = sanctioningEngine.activateFromSanctioning({ sanctioningId });
    expect(result.success).toBe(true);
    expect(result.tournamentRecord.events.map((event) => event.eventType)).toEqual([eventType, eventType]);
  });
});
