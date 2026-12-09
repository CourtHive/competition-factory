import { nonTeamTieFormatRefusal, type TieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { eventTypeRefusal, type EventTypeRefusal } from '@Validators/eventTypeRefusal';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { checkSuppliedUnifiedIds } from '@Mutate/base/unifiedIds';

// constants and types
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import type { EventProposal } from '@Types/sanctioningTypes';

/** Each refusal an event proposal can meet: its shape, eventType, category type, tieFormat or eventOtherIds */
export type EventProposalRefusal =
  | { error: ErrorType; context: { message: string } }
  | EventTypeRefusal
  | NonNullable<ReturnType<typeof categoryTypeRefusal>>
  | TieFormatRefusal
  | { error: ErrorType; info?: string };

/**
 * The refusal for an event proposal that could not become an event, or undefined. Each proposal becomes an event on
 * activation, so it is held to what addEvent enforces: its eventType must be an EventTypeEnum member (absent takes the
 * SINGLES default), its category's type one a category can have, a tieFormat only on a TEAM proposal, and its
 * eventOtherIds the Unified*ID rule (each names its organisationId, at most one isOrigin). Every writer that stores an
 * event proposal (createSanctioningRecord, addEventProposal, and an amendment through the events it leaves) asks this,
 * so activation never meets a proposal it must refuse.
 */
export function eventProposalRefusal(eventProposal: EventProposal): EventProposalRefusal | undefined {
  if (!eventProposal || typeof eventProposal !== 'object' || Array.isArray(eventProposal))
    return { error: INVALID_VALUES, context: { message: 'An event proposal must be an object' } };
  const typeRefusal = eventTypeRefusal(eventProposal.eventType);
  if (typeRefusal) return typeRefusal;
  const categoryRefusal = categoryTypeRefusal(eventProposal.category);
  if (categoryRefusal) return categoryRefusal;
  const tieFormatRefusal = nonTeamTieFormatRefusal(eventProposal, eventProposal.eventType);
  if (tieFormatRefusal) return tieFormatRefusal;
  const otherIdsCheck = checkSuppliedUnifiedIds(eventProposal.eventOtherIds);
  if (otherIdsCheck?.error) return { error: otherIdsCheck.error, info: otherIdsCheck.info };
  return undefined;
}
