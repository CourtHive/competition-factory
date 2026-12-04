// constants and types
import { NO_PARTICIPANT_REMOVED, type ErrorType } from '@Constants/errorConditionConstants';
import type { PositionAssignment } from '@Types/tournamentTypes';

type SeatRemovalRefusalArgs = {
  seat?: Pick<PositionAssignment, 'participantId' | 'bye' | 'qualifier'>;
  /** the status given the removed participant: a withdrawal (WITHDRAWN) or a move to the alternates (ALTERNATE) */
  entryStatus?: string;
};

/** a seat holding no participant, BYE or qualifier placeholder: there is nothing at it to remove */
export function isEmptySeat(seat?: SeatRemovalRefusalArgs['seat']): boolean {
  return !seat?.participantId && !seat?.bye && !seat?.qualifier;
}

/**
 * What a removal at a seat refuses before it writes. A removal that changes an entry status (a withdrawal) needs a
 * participant, or the qualifier a placeholder holds the seat for: a BYE is nobody's entry, and an empty seat holds no
 * entry at all. The single rule behind both `removeDrawPositionAssignment` refusing it and `positionActions` not
 * offering WITHDRAW. A removal with no entry status at an empty seat is not refused: it removes nothing, and writes
 * nothing.
 */
export function seatRemovalRefusal({ seat, entryStatus }: SeatRemovalRefusalArgs): ErrorType | undefined {
  if (entryStatus && !seat?.participantId && !seat?.qualifier) return NO_PARTICIPANT_REMOVED;
  return undefined;
}
