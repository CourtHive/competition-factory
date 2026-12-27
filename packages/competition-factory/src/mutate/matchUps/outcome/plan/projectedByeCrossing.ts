import { getByeOnlyCrossing } from '@Query/drawDefinition/getByeCrossings';

import type { Feed, Receiver } from './placementClaims';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** Two BYEs can meet after both branches of the same result have arrived.
 * Only send the BYE across the winner link if every feeder is closed and
 * a lone finalist is waiting. The target supplies its own BYE position. */
export function projectedByeCrossing(
  { view, project, ops }: Pick<PlanArgs, 'view' | 'project'> & { ops: OutcomeOp[] },
  { feed, peer }: Receiver,
): Feed | undefined {
  if (view.isTeam || view.line || feed.claim.kind !== 'bye' || peer.kind !== 'bye') return;
  const working = project?.(ops);
  const matchUp = working?.inContextDrawMatchUps.find((m) => m.matchUpId === feed.match.matchUpId);
  if (!working || !matchUp) return;
  const crossing = getByeOnlyCrossing({
    drawDefinition: working.drawDefinition,
    inContextDrawMatchUps: working.inContextDrawMatchUps,
    matchUp,
  });
  if (!crossing) return;

  for (const op of ops) {
    if (
      op.op === 'assignBye' &&
      op.structureId === matchUp.structureId &&
      matchUp.drawPositions?.includes(op.drawPosition)
    )
      op.omitsParticipant = true;
  }
  return {
    feeder: matchUp,
    match: crossing.target,
    position: crossing.drawPosition,
    claim: { kind: 'bye' },
    previous: BYE,
  };
}
