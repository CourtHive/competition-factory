import { BYE } from '@Constants/matchUpStatusConstants';
import type { Feed, Receiver } from './placementClaims';
import type { OutcomeView } from '../types';

// An arrival at a feeder replaces only its provisional BYE. A standing
// reservation belongs to its seat until its own producer is withdrawn.
export function scheduleArrivals(
  pending: Feed[],
  receiver: Receiver,
  next: Feed[],
  view: OutcomeView,
  decider: boolean,
) {
  const final = receiver.feed.match;
  if (!view.isTeam && !view.line && receiver.feed.claim.kind === 'bye' && receiver.result.status === BYE) {
    // A BYE opposite an empty position sends that position to the next BYE.
    // Wait for the other path of this result before publishing that reservation.
    if (
      pending.length === 1 &&
      pending[0].claim.kind === 'bye' &&
      next.length === 1 &&
      next[0].claim.kind === 'open' &&
      next[0].match.matchUpStatus === BYE
    ) {
      pending.push({ ...next[0], provisional: true });
      return;
    }
    // Two BYEs met instead. The first one goes forward, as it would
    // if both BYEs were already there when the receiver was read.
    if (!next.length && receiver.peer.kind === 'bye') {
      const waiting = pending.find(
        (f) =>
          f.provisional &&
          f.claim.kind === 'open' &&
          f.feeder.matchUpId === final.matchUpId &&
          f.position === receiver.feed.position,
      );
      const opposite = receiver.positions.find((p) => p !== receiver.feed.position);
      if (waiting && opposite) {
        waiting.position = opposite;
        waiting.claim = { kind: 'bye' };
        waiting.feeder = final;
        return;
      }
    }
  }
  const provisional = pending.findIndex(
    (f) => (decider || f.provisional) && f.feeder.matchUpId === final.matchUpId && f.claim.kind === 'bye',
  );
  if (provisional >= 0) pending.splice(provisional, 1);
  if (decider && receiver.peer.kind === 'open' && next.length === 1 && next[0].claim.kind === 'bye') {
    pending.push(...next);
    return;
  }
  pending.unshift(...next);
}
