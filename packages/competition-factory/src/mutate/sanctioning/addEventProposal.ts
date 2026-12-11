import { eventProposalRefusal } from '@Mutate/sanctioning/eventProposalRefusal';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EDITABLE_STATUSES,
  MISSING_SANCTIONING_RECORD,
  MISSING_EVENT_PROPOSAL,
  PROPOSAL_NOT_EDITABLE,
} from '@Constants/sanctioningConstants';

// types
import type { SanctioningRecord, EventProposal } from '@Types/sanctioningTypes';

type AddEventProposalArgs = {
  sanctioningRecord: SanctioningRecord;
  eventProposal: EventProposal;
};

export function addEventProposal({ sanctioningRecord, eventProposal }: AddEventProposalArgs) {
  if (!sanctioningRecord) return { error: MISSING_SANCTIONING_RECORD };
  if (!eventProposal) return { error: MISSING_EVENT_PROPOSAL };
  if (!eventProposal.eventName) return { error: INVALID_VALUES, context: { message: 'Missing eventName' } };
  if (!eventProposal.eventType) return { error: INVALID_VALUES, context: { message: 'Missing eventType' } };
  // the proposal becomes an event on activation, so it is held to what addEvent enforces (`eventProposalRefusal`)
  const refusal = eventProposalRefusal(eventProposal);
  if (refusal) return refusal;

  if (!EDITABLE_STATUSES.includes(sanctioningRecord.status)) {
    return { error: PROPOSAL_NOT_EDITABLE, context: { status: sanctioningRecord.status } };
  }

  // a copy: the stored proposal does not hold the caller's category, prizeMoney or the like
  const newEvent: EventProposal = {
    ...makeDeepCopy(eventProposal, false, true),
    eventProposalId: eventProposal.eventProposalId || UUID(),
  };

  sanctioningRecord.proposal.events.push(newEvent);
  sanctioningRecord.updatedAt = nowIso();
  sanctioningRecord.version += 1;

  return { ...SUCCESS, eventProposalId: newEvent.eventProposalId };
}
