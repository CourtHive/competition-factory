import { getSanctioningRecord } from '@Assemblies/engines/sanctioning/sanctioningState';
import { sanctioningEngine } from '@Assemblies/engines/sanctioning';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { SINGLES_EVENT } from '@Constants/eventConstants';

// Each sanctioning writer below stores an object or array its caller passed. The record must hold its own copy:
// holding the caller's object, every later write to the record is made to the caller's object too, and anything the
// caller goes on to do with it (send it, apply it again) carries those writes. The stored record is read from the
// engine's state as it is held, so it can be compared with the caller's objects by identity and written to in place.

const copy = (value: any) => makeDeepCopy(value, false, true);

const futureDate = (weeksFromNow: number) => {
  const date = new Date();
  date.setDate(date.getDate() + weeksFromNow * 7);
  return date.toISOString().slice(0, 10);
};

const proposalEvent = () => ({
  eventName: 'Singles',
  eventType: SINGLES_EVENT,
  drawSize: 32,
  drawType: SINGLE_ELIMINATION,
});

function createRecord(sanctioningId: string): any {
  const result: any = sanctioningEngine.createSanctioningRecord({
    applicant: { organisationName: 'Club', contactName: 'Contact' },
    proposal: {
      tournamentName: 'Open',
      proposedStartDate: futureDate(20),
      proposedEndDate: futureDate(21),
      events: [proposalEvent()],
    },
    governingBodyId: 'gov-001',
    sanctioningId,
  });
  expect(result.success).toEqual(true);
  return getSanctioningRecord(sanctioningId);
}

describe('a caller-supplied object is stored as a copy by the sanctioning writers', () => {
  beforeEach(() => {
    sanctioningEngine.reset();
  });

  it('createSanctioningRecord', () => {
    const params: any = {
      applicant: { organisationName: 'Club', credentials: [{ credentialType: 'LICENSE' }] },
      proposal: {
        tournamentName: 'Open',
        proposedStartDate: futureDate(20),
        proposedEndDate: futureDate(21),
        venues: [{ venueName: 'Venue', courtsCount: 4 }],
        events: [{ ...proposalEvent(), category: { categoryName: 'Open' } }],
      },
      sanctioningTier: { system: 'GENERIC', value: 'Level 2' },
      extensions: [{ name: 'note', value: { a: 1 } }],
      governingBodyId: 'gov-001',
      sanctioningId: 's1',
    };
    const snapshot = copy(params);
    const result: any = sanctioningEngine.createSanctioningRecord(params);
    expect(result.success).toEqual(true);

    const stored: any = getSanctioningRecord('s1');
    expect(stored.applicant).not.toBe(params.applicant);
    expect(stored.proposal.venues).toEqual(params.proposal.venues);
    expect(stored.proposal.venues).not.toBe(params.proposal.venues);
    expect(stored.proposal.events[0].category).not.toBe(params.proposal.events[0].category);
    expect(stored.sanctioningTier).not.toBe(params.sanctioningTier);
    expect(stored.extensions).not.toBe(params.extensions);

    stored.applicant.credentials[0].verified = true;
    stored.proposal.venues[0].courtsCount = 6;
    stored.proposal.events[0].category.categoryName = 'Changed';
    stored.sanctioningTier.value = 'Level 1';
    stored.extensions[0].value.a = 2;
    expect(params).toEqual(snapshot);
  });

  it('updateProposal, addEventProposal and updateEventProposal', () => {
    const stored = createRecord('s1');
    const proposalUpdates: any = { venues: [{ venueName: 'Venue', courtsCount: 4 }] };
    const eventProposal: any = { ...proposalEvent(), eventName: 'Second', category: { categoryName: 'Open' } };
    const eventUpdates: any = { category: { categoryName: 'Updated' }, prizeMoney: [{ amount: 100 }] };
    const snapshot = copy({ proposalUpdates, eventProposal, eventUpdates });

    let result: any = sanctioningEngine.updateProposal({ updates: proposalUpdates });
    expect(result.success).toEqual(true);
    result = sanctioningEngine.addEventProposal({ eventProposal });
    expect(result.success).toEqual(true);
    const added = stored.proposal.events.find(({ eventProposalId }) => eventProposalId === result.eventProposalId);
    const updated = stored.proposal.events[0];
    result = sanctioningEngine.updateEventProposal({
      eventProposalId: updated.eventProposalId,
      updates: eventUpdates,
    });
    expect(result.success).toEqual(true);

    expect(stored.proposal.venues).toEqual(proposalUpdates.venues);
    expect(stored.proposal.venues).not.toBe(proposalUpdates.venues);
    expect(added.category).not.toBe(eventProposal.category);
    expect(updated.category).not.toBe(eventUpdates.category);
    expect(updated.prizeMoney).not.toBe(eventUpdates.prizeMoney);

    stored.proposal.venues[0].courtsCount = 6;
    added.category.categoryName = 'Changed';
    updated.category.categoryName = 'Changed';
    updated.prizeMoney[0].amount = 200;
    expect({ proposalUpdates, eventProposal, eventUpdates }).toEqual(snapshot);
  });

  it('openProposalRegistration', () => {
    const stored = createRecord('s1');
    const registrationProfile: any = { entryFees: [{ amount: 10, currencyCode: 'USD' }] };
    const snapshot = copy(registrationProfile);

    const result: any = sanctioningEngine.openProposalRegistration({ registrationProfile });
    expect(result.success).toEqual(true);

    const storedProfile = stored.proposal.registrationProfile;
    expect(storedProfile.entryFees).toEqual(registrationProfile.entryFees);
    expect(storedProfile.entryFees).not.toBe(registrationProfile.entryFees);
    storedProfile.entryFees[0].amount = 20;
    expect(registrationProfile).toEqual(snapshot);
  });

  it('requestEndorsement and endorseApplication', () => {
    const stored = createRecord('s1');
    const endorserContact: any = { personName: 'Endorser', email: 'endorser@example.com' };
    const conditions = ['first condition'];
    const snapshot = copy({ endorserContact, conditions });

    let result: any = sanctioningEngine.requestEndorsement({ endorserId: 'e1', endorserContact });
    expect(result.success).toEqual(true);
    result = sanctioningEngine.endorseApplication({ endorserId: 'e1', conditions });
    expect(result.success).toEqual(true);

    const endorsement = stored.endorsements[0];
    expect(endorsement.endorserContact).toEqual(endorserContact);
    expect(endorsement.endorserContact).not.toBe(endorserContact);
    expect(endorsement.conditions).not.toBe(conditions);

    endorsement.endorserContact.email = 'changed@example.com';
    endorsement.conditions.push('second condition');
    expect({ endorserContact, conditions }).toEqual(snapshot);
  });

  it('proposeAmendment: the changes, and the value an approval writes', () => {
    const stored = createRecord('s1');
    const queue: any = sanctioningEngine.executionQueue([
      { method: 'submitApplication', params: {} },
      { method: 'reviewApplication', params: {} },
      { method: 'approveApplication', params: {} },
    ]);
    expect(queue.success).toEqual(true);

    const proposedValue = [{ venueName: 'Venue', courtsCount: 4 }];
    const changes: any = [{ field: 'venues', previousValue: undefined, proposedValue, changeType: 'ADDED' }];
    const snapshot = copy(changes);
    const result: any = sanctioningEngine.proposeAmendment({ changes });
    expect(result.success).toEqual(true);
    expect(result.autoApproved).toEqual(true);

    const amendment = stored.amendments.find(({ amendmentId }) => amendmentId === result.amendmentId);
    expect(amendment.changes).not.toBe(changes);
    expect(amendment.changes[0]).not.toBe(changes[0]);
    expect(stored.proposal.venues).toEqual(proposedValue);
    expect(stored.proposal.venues).not.toBe(proposedValue);
    // the applied value is the record's own, not the one the amendment holds
    expect(stored.proposal.venues).not.toBe(amendment.changes[0].proposedValue);

    stored.proposal.venues[0].courtsCount = 6;
    amendment.changes[0].changeType = 'MODIFIED';
    expect(changes).toEqual(snapshot);
    expect(amendment.changes[0].proposedValue).toEqual(proposedValue);
  });

  it('submitComplianceItem', () => {
    const stored = createRecord('s1');
    stored.compliance = {
      status: 'PENDING',
      items: [{ itemId: 'i1', itemType: 'CUSTOM', description: 'Report', required: true, status: 'PENDING' }],
    };
    const value: any = { documents: [{ url: 'https://example.com/report.pdf' }] };
    const snapshot = copy(value);

    const result: any = sanctioningEngine.submitComplianceItem({ itemId: 'i1', value });
    expect(result.success).toEqual(true);

    const storedValue = stored.compliance.items[0].value;
    expect(storedValue).toEqual(value);
    expect(storedValue).not.toBe(value);
    storedValue.documents.push({ url: 'https://example.com/other.pdf' });
    expect(value).toEqual(snapshot);
  });
});
