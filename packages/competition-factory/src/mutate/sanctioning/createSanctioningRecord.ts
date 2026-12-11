import { eventProposalRefusal } from '@Mutate/sanctioning/eventProposalRefusal';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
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

  // each proposal becomes an event on activation, so it is held to what addEvent enforces (`eventProposalRefusal`)
  for (const eventProposal of proposal.events) {
    const refusal = eventProposalRefusal(eventProposal);
    if (refusal) return refusal as any;
  }

  const now = nowIso();
  // copies: the record does not hold the caller's applicant, proposal, tier or extensions
  const given = makeDeepCopy({ applicant, proposal, sanctioningTier, extensions }, false, true);

  const sanctioningRecord: SanctioningRecord = {
    sanctioningId: sanctioningId || UUID(),
    status: DRAFT,
    version: 1,
    createdAt: now,
    updatedAt: now,
    applicant: given.applicant,
    proposal: {
      ...given.proposal,
      events: given.proposal.events.map((e) => ({
        ...e,
        eventProposalId: e.eventProposalId || UUID(),
      })),
    },
    governingBodyId,
    applicantProviderId,
    sanctioningTier: given.sanctioningTier,
    sanctioningPolicy,
    statusHistory: [
      {
        fromStatus: DRAFT,
        toStatus: DRAFT,
        transitionedAt: now,
        reason: 'Record created',
      },
    ],
    extensions: given.extensions ?? [],
    timeItems: [],
  };

  return { ...SUCCESS, sanctioningRecord };
}
