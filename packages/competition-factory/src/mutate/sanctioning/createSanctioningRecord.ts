import { nonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { categoryTypeRefusal } from '@Validators/categoryTypeRefusal';
import { checkSuppliedUnifiedIds } from '@Mutate/base/unifiedIds';
import { eventTypeRefusal } from '@Validators/eventTypeRefusal';
import { nowIso } from '@Tools/clock';
import { UUID } from '@Tools/UUID';

// constants
import { INVALID_VALUES, type ErrorType } from '@Constants/errorConditionConstants';
import { DRAFT } from '@Constants/sanctioningConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { SanctioningRecord, TournamentProposal, Applicant } from '@Types/sanctioningTypes';
import type { Extension, TierClassification } from '@Types/tournamentTypes';

type CreateSanctioningRecordArgs = {
  sanctioningId?: string;
  governingBodyId: string;
  applicantProviderId?: string;
  applicant: Applicant;
  proposal: TournamentProposal;
  sanctioningTier?: TierClassification;
  sanctioningPolicy?: string;
  extensions?: Extension[];
};

export function createSanctioningRecord({
  sanctioningId,
  governingBodyId,
  applicantProviderId,
  applicant,
  proposal,
  sanctioningTier,
  sanctioningPolicy,
  extensions,
}: CreateSanctioningRecordArgs): {
  sanctioningRecord?: SanctioningRecord;
  success?: boolean;
  error?: ErrorType;
  info?: string;
} {
  if (!governingBodyId) return { error: INVALID_VALUES, context: { message: 'Missing governingBodyId' } } as any;
  if (!applicant) return { error: INVALID_VALUES, context: { message: 'Missing applicant' } } as any;
  if (!proposal) return { error: INVALID_VALUES, context: { message: 'Missing proposal' } } as any;
  if (!proposal.tournamentName)
    return { error: INVALID_VALUES, context: { message: 'Missing proposal.tournamentName' } } as any;
  if (!proposal.proposedStartDate)
    return { error: INVALID_VALUES, context: { message: 'Missing proposal.proposedStartDate' } } as any;
  if (!proposal.proposedEndDate)
    return { error: INVALID_VALUES, context: { message: 'Missing proposal.proposedEndDate' } } as any;
  if (!Array.isArray(proposal.events) || proposal.events.length === 0)
    return { error: INVALID_VALUES, context: { message: 'Proposal must include at least one event' } } as any;

  // each proposal becomes an event on activation, so its eventType must be an EventTypeEnum member; a tieFormat
  // describes a TEAM tie, so an event proposal of another type that carries one is refused; and its eventOtherIds
  // become the event's, so they are held to the Unified*ID rule (each names its organisationId, at most one isOrigin)
  for (const eventProposal of proposal.events) {
    const typeRefusal = eventTypeRefusal(eventProposal.eventType);
    if (typeRefusal) return typeRefusal;
    const categoryRefusal = categoryTypeRefusal(eventProposal.category);
    if (categoryRefusal) return categoryRefusal;
    const tieFormatRefusal = nonTeamTieFormatRefusal(eventProposal, eventProposal.eventType);
    if (tieFormatRefusal) return tieFormatRefusal as any;
    const otherIdsCheck = checkSuppliedUnifiedIds(eventProposal.eventOtherIds);
    if (otherIdsCheck?.error) return otherIdsCheck;
  }

  const now = nowIso();

  const sanctioningRecord: SanctioningRecord = {
    sanctioningId: sanctioningId || UUID(),
    status: DRAFT,
    version: 1,
    createdAt: now,
    updatedAt: now,
    applicant,
    proposal: {
      ...proposal,
      events: proposal.events.map((e) => ({
        ...e,
        eventProposalId: e.eventProposalId || UUID(),
      })),
    },
    governingBodyId,
    applicantProviderId,
    sanctioningTier,
    sanctioningPolicy,
    statusHistory: [
      {
        fromStatus: DRAFT,
        toStatus: DRAFT,
        transitionedAt: now,
        reason: 'Record created',
      },
    ],
    extensions: extensions ?? [],
    timeItems: [],
  };

  return { ...SUCCESS, sanctioningRecord };
}
