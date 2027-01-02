import { reservedForArrival } from './placementClaims';
import { SINGLE_EXITS } from './planShared';

// constants and types
import { BYE, COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { Claim } from './placementClaims';
import type { OutcomeView } from '../types';

// A number carried through a win or a bye has earned its place even before
// assignment. Feed-round and qualifier reservations are still waiting.
export function eligiblePeer(
  view: OutcomeView,
  unnamedMayWin: boolean,
  entry: HydratedMatchUp,
  paired?: HydratedMatchUp,
  other?: { participantId?: string; drawPosition?: number; qualifier?: boolean },
): Claim | undefined {
  if (entry.feedRound) return !other?.participantId && other?.drawPosition ? { kind: 'open' } : undefined;
  if (!other?.drawPosition)
    return !other?.participantId && paired?.matchUpStatus === TO_BE_PLAYED ? { kind: 'open' } : undefined;
  if (
    paired?.matchUpStatus !== BYE &&
    !(paired?.winningSide && (paired.matchUpStatus === COMPLETED || SINGLE_EXITS.has(paired.matchUpStatus)))
  )
    return undefined;
  if (other.participantId) return { kind: 'entrant', participantId: other.participantId };
  if (!unnamedMayWin || other.qualifier || reservedForArrival(view, entry, other.drawPosition)) return undefined;
  return { kind: 'position' };
}
