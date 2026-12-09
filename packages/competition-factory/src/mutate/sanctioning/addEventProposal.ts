import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { checkSuppliedUnifiedIds } from '@Mutate/base/unifiedIds';
import { eventTypeRefusal } from '@Validators/eventTypeRefusal';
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
  // the proposal becomes an event on activation: its eventType must be one an event can have
  const typeRefusal = eventTypeRefusal(eventProposal.eventType);
  if (typeRefusal) return typeRefusal;
  // and its category is stored on the event: its type must be one a category can have
  const categoryRefusal = categoryTypeRefusal(eventProposal.category);
  if (categoryRefusal) return categoryRefusal;
  // a tieFormat describes a TEAM tie: an event proposal of another type that carries one is refused
  const tieFormatRefusal = nonTeamTieFormatRefusal(eventProposal, eventProposal.eventType);
  if (tieFormatRefusal) return tieFormatRefusal;
  // its eventOtherIds become the event's: each names its organisationId, and at most one carries isOrigin
  const otherIdsCheck = checkSuppliedUnifiedIds(eventProposal.eventOtherIds);
  if (otherIdsCheck?.error) return otherIdsCheck;

  if (!EDITABLE_STATUSES.includes(sanctioningRecord.status)) {
    return { error: PROPOSAL_NOT_EDITABLE, context: { status: sanctioningRecord.status } };
  }

  const newEvent: EventProposal = {
    ...eventProposal,
    eventProposalId: eventProposal.eventProposalId || UUID(),
  };

  sanctioningRecord.proposal.events.push(newEvent);
  sanctioningRecord.updatedAt = nowIso();
  sanctioningRecord.version += 1;

  return { ...SUCCESS, eventProposalId: newEvent.eventProposalId };
}
