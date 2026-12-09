import { findTournamentParticipant } from '@Acquire/findTournamentParticipant';

// constants and types
import type { DrawDefinition, Event, TimeItem, Tournament } from '@Types/tournamentTypes';
import { MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

/** any record element that carries timeItems: a participant, draw, event, tournament, or one a caller names */
export type TimeItemsElement = { timeItems?: TimeItem[] };

type DeriveElementArgs = {
  tournamentRecord?: Tournament | null;
  drawDefinition?: DrawDefinition | null;
  element?: TimeItemsElement | null;
  participantId?: string;
  event?: Event | null;
};

// the participant named by participantId, else the first element given; an absent one is an error
export function deriveElement(params: DeriveElementArgs): TimeItemsElement & ResultType {
  const { tournamentRecord, participantId } = params;
  if (participantId) {
    const result = findTournamentParticipant({ tournamentRecord: tournamentRecord ?? undefined, participantId });
    return result.participant ?? result;
  }
  const element = params.element ?? params.drawDefinition ?? params.event ?? params.tournamentRecord;
  if (element) return element;

  return { error: MISSING_VALUE };
}
