import { findOwedByeAdvance } from '@Mutate/matchUps/matchUpStatus/reconcileByeAdvancements';
import { projectArrivals } from './directionOps';
import { indexed } from './planShared';

// constants and types
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { Claim, Feed } from './placementClaims';
import type { WorkingView } from '../overlay';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

// A BYE that stays after a withdrawal advances the opposite position,
// even when the player who will take it has not yet been decided.
export function advanceAfterBye(working: WorkingView, original: OutcomeView): OutcomeOp[] | undefined {
  const { drawDefinition, inContextDrawMatchUps } = working;
  // A prior gap in the input needs reconciliation of its own.
  if (!original.inContextDrawMatchUps || findOwedByeAdvance(original.inContextDrawMatchUps)) return;
  const owed = findOwedByeAdvance(inContextDrawMatchUps);
  if (!owed) return;
  const view = { ...original, drawDefinition, inContextDrawMatchUps };
  const feeder = indexed(view, owed.matchUpId);
  const match = indexed(view, feeder?.winnerMatchUpId);
  const position = owed.drawPosition;
  const seat = feeder?.sides?.find((side) => side.drawPosition === position);
  if (
    !feeder ||
    !match ||
    !seat ||
    feeder.matchUpStatus !== BYE ||
    feeder.structureId !== match.structureId ||
    match.matchUpStatus !== TO_BE_PLAYED ||
    // A BYE still present in a reopened match can be the previous
    // advance of this feeder. Adding a position cannot withdraw it.
    match.sides?.some((side) => side.bye) ||
    match.winningSide
  )
    return;
  const claim: Claim = seat.participantId ? { kind: 'entrant', participantId: seat.participantId } : { kind: 'open' };
  return advanceSeat(working, view, { feeder, match, position, previous: BYE, claim });
}

export function advanceSeat(working: WorkingView, view: OutcomeView, feed: Feed): OutcomeOp[] | undefined {
  const arrival = projectArrivals({ view }, working, [feed]);
  if (!arrival?.length) return;
  return [
    ...arrival,
    { op: 'stampUpdatedAt', entity: 'structure', id: feed.match.structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: working.drawDefinition.drawId },
  ];
}
