import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import { beforeEach, describe, expect, it } from 'vitest';

// Fixtures
import { POLICY_SANCTIONING_GENERIC } from '@Fixtures/policies/POLICY_SANCTIONING_GENERIC';

// constants and types
import { INVALID_EVENT_TYPE, INVALID_TIE_FORMAT, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { Applicant, ProposalChange, SanctioningPolicy, TournamentProposal } from '@Types/sanctioningTypes';
import { DOUBLES_EVENT, SINGLES_EVENT } from '@Constants/eventConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

/**
 * `events` is amendable, and an approved amendment writes its changes into the proposal. Every other proposal writer
 * refuses an event proposal that could not become an event (an eventType outside EventTypeEnum, a tieFormat on a
 * non-TEAM proposal, ...), and activation refuses a record that holds one. An amendment is held to the same checks,
 * when it is proposed and again when it is approved, so no amendment can leave a record activation must refuse.
 */

const applicant: Applicant = {
  organisationId: 'org-001',
  organisationName: 'Test Club',
  contactName: 'Jane',
  contactEmail: 'jane@test.com',
};

const proposal: TournamentProposal = {
  tournamentName: 'Test Open',
  proposedStartDate: '2028-06-01',
  proposedEndDate: '2028-06-07',
  events: [{ eventName: 'Singles', eventType: SINGLES_EVENT, drawSize: 32, drawType: SINGLE_ELIMINATION }],
};

const policy: SanctioningPolicy = { ...POLICY_SANCTIONING_GENERIC, requireEndorsement: false };

function createApprovedRecord() {
  const result: any = sanctioningEngine.executionQueue([
    {
      method: 'createSanctioningRecord',
      params: {
        governingBodyId: 'gov-001',
        sanctioningTier: { system: 'GENERIC', value: 'Level 2' },
        proposal,
        applicant,
      },
    },
    { method: 'submitApplication', params: { sanctioningPolicy: policy } },
    { method: 'reviewApplication', params: {} },
    { method: 'approveApplication', params: {} },
  ]);
  expect(result.success).toBe(true);
}

const record = () => (sanctioningEngine.getSanctioningRecord() as any).sanctioningRecord;

const change = (field: string, proposedValue: unknown, previousValue?: unknown): ProposalChange => ({
  changeType: 'MODIFIED',
  previousValue,
  proposedValue,
  field,
});

describe('an amendment is held to the event proposal checks', () => {
  beforeEach(() => {
    sanctioningEngine.reset();
    createApprovedRecord();
  });

  it('refuses a minor amendment that sets an eventType no event can have, storing nothing', () => {
    const before = structuredClone(record());

    let result: any = sanctioningEngine.proposeAmendment({
      changes: [change('events[0].eventType', 'MIXED', 'SINGLES')],
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(result.context.eventType).toEqual('MIXED');
    expect(record()).toEqual(before);
  });

  it('refuses a substantial amendment at proposal, before it waits for review', () => {
    const before = structuredClone(record());

    let result: any = sanctioningEngine.proposeAmendment({
      changes: [change('events[0].drawSize', 64, 32), change('events[0].eventType', 'MIXED', 'SINGLES')],
    });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(record()).toEqual(before);
  });

  it('refuses a tieFormat set on a proposal that is not TEAM', () => {
    let result: any = sanctioningEngine.proposeAmendment({
      changes: [change('events[0].tieFormatName', 'COLLEGE_D3')],
    });
    expect(result.error).toEqual(INVALID_TIE_FORMAT);
    expect(record().proposal.events[0].tieFormatName).toBeUndefined();
  });

  it('judges a replaced events list entry by entry, and refuses a list that is not one', () => {
    const before = structuredClone(record());
    const replaced = [{ eventName: 'Mixed', eventType: 'MIXED' }];
    let result: any = sanctioningEngine.proposeAmendment({ changes: [change('events', replaced)] });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);

    result = sanctioningEngine.proposeAmendment({ changes: [change('events', { eventName: 'Mixed' })] });
    expect(result.error).toEqual(INVALID_VALUES);

    result = sanctioningEngine.proposeAmendment({ changes: [change('events', ['Mixed'])] });
    expect(result.error).toEqual(INVALID_VALUES);

    expect(record()).toEqual(before);
  });

  it('accepts a valid eventType change, which a minor amendment applies at once', () => {
    let result: any = sanctioningEngine.proposeAmendment({
      changes: [change('events[0].eventType', DOUBLES_EVENT, SINGLES_EVENT)],
    });
    expect(result.success).toBe(true);
    expect(result.autoApproved).toBe(true);
    expect(record().proposal.events[0].eventType).toEqual(DOUBLES_EVENT);
  });

  it('does not judge an amendment that leaves the events alone', () => {
    let result: any = sanctioningEngine.proposeAmendment({ changes: [change('tournamentName', 'Test Open II')] });
    expect(result.success).toBe(true);
    expect(record().proposal.tournamentName).toEqual('Test Open II');
  });

  it('refuses to approve a stored amendment that would set a bad eventType, leaving it PROPOSED', () => {
    // an amendment stored before 8.0.0 judged its events at neither step: it reaches review as it was proposed
    const stored = structuredClone(record());
    stored.amendments = [
      {
        amendmentId: 'amendment-1',
        status: 'PROPOSED',
        proposedAt: '2028-01-01T00:00:00.000Z',
        changes: [change('events[0].eventType', 'MIXED', 'SINGLES')],
        severity: 'SUBSTANTIAL',
        withinTimeline: true,
      },
    ];
    sanctioningEngine.setState({ [stored.sanctioningId]: stored });
    sanctioningEngine.setActiveSanctioningId(stored.sanctioningId);
    const before = structuredClone(record());

    let result: any = sanctioningEngine.reviewAmendment({ amendmentId: 'amendment-1', approved: true });
    expect(result.error).toEqual(INVALID_EVENT_TYPE);
    expect(record()).toEqual(before);
    expect(record().amendments[0].status).toEqual('PROPOSED');

    // rejecting it is still open
    result = sanctioningEngine.reviewAmendment({ amendmentId: 'amendment-1', approved: false });
    expect(result.success).toBe(true);
    expect(record().amendments[0].status).toEqual('REJECTED');
    expect(record().proposal.events[0].eventType).toEqual(SINGLES_EVENT);
  });
});
