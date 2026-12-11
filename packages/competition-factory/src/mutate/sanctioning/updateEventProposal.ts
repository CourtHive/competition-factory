import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { checkSuppliedUnifiedIds } from '@Mutate/base/unifiedIds';
import { eventTypeRefusal } from '@Validators/eventTypeRefusal';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { nowIso } from '@Tools/clock';

// Constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  EDITABLE_STATUSES,
  MISSING_SANCTIONING_RECORD,
  EVENT_PROPOSAL_NOT_FOUND,
  PROPOSAL_NOT_EDITABLE,
} from '@Constants/sanctioningConstants';

// types
import type { SanctioningRecord, EventProposal } from '@Types/sanctioningTypes';

type UpdateEventProposalArgs = {
  sanctioningRecord: SanctioningRecord;
  eventProposalId: string;
  updates: Partial<EventProposal>;
};

export function updateEventProposal({ sanctioningRecord, eventProposalId, updates }: UpdateEventProposalArgs) {
  if (!sanctioningRecord) return { error: MISSING_SANCTIONING_RECORD };
  if (!eventProposalId) return { error: INVALID_VALUES, context: { message: 'Missing eventProposalId' } };
  if (!updates || typeof updates !== 'object')
    return { error: INVALID_VALUES, context: { message: 'Missing updates' } };

  if (!EDITABLE_STATUSES.includes(sanctioningRecord.status)) {
    return { error: PROPOSAL_NOT_EDITABLE, context: { status: sanctioningRecord.status } };
  }

  const event = sanctioningRecord.proposal.events.find((e) => e.eventProposalId === eventProposalId);
  if (!event) return { error: EVENT_PROPOSAL_NOT_FOUND, context: { eventProposalId } };

  // Prevent overwriting the ID
  const { eventProposalId: _ignored, ...safeUpdates } = updates;
  const typeRefusal = eventTypeRefusal(safeUpdates.eventType);
  if (typeRefusal) return typeRefusal;
  const categoryRefusal = categoryTypeRefusal(safeUpdates.category);
  if (categoryRefusal) return categoryRefusal;
  // judged as the proposal would stand after the update: a tieFormat on a proposal that is not TEAM is refused
  const updated = { ...event, ...safeUpdates };
  const tieFormatRefusal = nonTeamTieFormatRefusal(updated, updated.eventType);
  if (tieFormatRefusal) return tieFormatRefusal;
  // its eventOtherIds become the event's: each names its organisationId, and at most one carries isOrigin
  const otherIdsCheck = checkSuppliedUnifiedIds(safeUpdates.eventOtherIds);
  if (otherIdsCheck?.error) return otherIdsCheck;
  // a copy: the stored proposal does not hold the caller's category, prizeMoney or the like
  Object.assign(event, makeDeepCopy(safeUpdates, false, true));

  sanctioningRecord.updatedAt = nowIso();
  sanctioningRecord.version += 1;

  return { ...SUCCESS };
}
