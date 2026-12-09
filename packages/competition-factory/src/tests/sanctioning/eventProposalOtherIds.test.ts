import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import { beforeEach, describe, expect, it } from 'vitest';

// types
import type { Applicant, EventProposal, TournamentProposal } from '@Types/sanctioningTypes';

// constants
import { INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

// An event proposal's eventOtherIds become the activated event's, so every writer of a proposal holds them to the
// Unified*ID rule modifyEvent and addEvent enforce: each entry names its organisationId, at most one carries isOrigin.
// A malformed array is refused where it is first stored, writing nothing.
const applicant: Applicant = { organisationId: 'org-001', organisationName: 'Club' };
const singles: EventProposal = { eventName: 'Singles', eventType: SINGLES_EVENT };
const proposal: TournamentProposal = {
  tournamentName: 'Proposal Open',
  proposedStartDate: '2027-06-01',
  proposedEndDate: '2027-06-07',
  events: [singles],
};

const malformed = [
  {
    eventOtherIds: [
      { organisationId: 'A', isOrigin: true },
      { organisationId: 'B', isOrigin: true },
    ],
    error: INVALID_VALUES,
  },
  { eventOtherIds: [{ tournamentId: 'x' }], error: MISSING_VALUE },
  { eventOtherIds: { organisationId: 'A' }, error: INVALID_VALUES },
];

const getRecord = (): any => (sanctioningEngine.getSanctioningRecord() as any).sanctioningRecord;

const createRecord = () => {
  const result: any = sanctioningEngine.createSanctioningRecord({ governingBodyId: 'gov-001', applicant, proposal });
  expect(result.success).toEqual(true);
  return getRecord();
};

describe('event proposal eventOtherIds', () => {
  beforeEach(() => {
    sanctioningEngine.reset();
  });

  it.each(malformed)('createSanctioningRecord refuses $error.code and stores no record', ({ eventOtherIds, error }) => {
    const result: any = sanctioningEngine.createSanctioningRecord({
      proposal: { ...proposal, events: [{ ...singles, eventOtherIds: eventOtherIds as any }] },
      governingBodyId: 'gov-001',
      applicant,
    });
    expect(result.error).toEqual(error);
    const { sanctioningRecords }: any = sanctioningEngine.getState();
    expect(Object.keys(sanctioningRecords)).toHaveLength(0);
  });

  it.each(malformed)(
    'addEventProposal refuses $error.code and leaves the proposal unchanged',
    ({ eventOtherIds, error }) => {
      const before = createRecord();
      const result: any = sanctioningEngine.addEventProposal({
        eventProposal: { eventName: 'Doubles', eventType: SINGLES_EVENT, eventOtherIds: eventOtherIds as any },
      });
      expect(result.error).toEqual(error);
      expect(getRecord()).toEqual(before);
    },
  );

  it.each(malformed)(
    'updateEventProposal refuses $error.code and leaves the proposal unchanged',
    ({ eventOtherIds, error }) => {
      const before = createRecord();
      const result: any = sanctioningEngine.updateEventProposal({
        eventProposalId: before.proposal.events[0].eventProposalId,
        updates: { eventName: 'Renamed', eventOtherIds: eventOtherIds as any },
      });
      expect(result.error).toEqual(error);
      expect(getRecord()).toEqual(before);
    },
  );

  it('stores a well-formed array on every writer', () => {
    const origin = { organisationId: 'ITA', tournamentId: 'ita-4471', isOrigin: true };
    const result: any = sanctioningEngine.createSanctioningRecord({
      proposal: { ...proposal, events: [{ ...singles, eventOtherIds: [origin] }] },
      governingBodyId: 'gov-001',
      applicant,
    });
    expect(result.success).toEqual(true);
    const added: any = sanctioningEngine.addEventProposal({
      eventProposal: { eventName: 'Doubles', eventType: SINGLES_EVENT, eventOtherIds: [origin] },
    });
    expect(added.success).toEqual(true);
    const updated: any = sanctioningEngine.updateEventProposal({
      eventProposalId: added.eventProposalId,
      updates: { eventOtherIds: [{ organisationId: 'USTA', tournamentId: 'usta-88' }] },
    });
    expect(updated.success).toEqual(true);
    const events = getRecord().proposal.events;
    expect(events[0].eventOtherIds).toEqual([origin]);
    expect(events[1].eventOtherIds).toEqual([{ organisationId: 'USTA', tournamentId: 'usta-88' }]);
  });
});
