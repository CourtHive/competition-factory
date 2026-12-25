import { findReservationSeats } from '@Query/drawDefinition/consolationReservations';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { topLevelStructureId } from '@Mutate/notifications/drawNotifications';
import { seatBye } from './planShared';

// constants and types
import type { ReservationSeat } from '@Query/drawDefinition/consolationReservations';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import type { WorkingView } from '../overlay';
import type { OutcomeOp } from '../ops';

/**
 * THE `FIRST_MATCHUP` RESERVATION, SETTLED AS OPS. `reconcileConsolationReservations` asks, once a call has settled,
 * which fed consolation seats disagree with the first round as it now stands, and places or withdraws the propagated
 * BYE there. `findReservationSeats` is that pass's own detector and names each seat and what it should hold, so the
 * same answer is read off the working view the call's ops leave and written as ops after them.
 *
 * Only a seat that moves nobody is written here: the matchUp it is in holds no other occupant, so a BYE placed there
 * advances no one and a BYE withdrawn takes no one back. Any other seat, and the call is left as it was (undefined).
 */
export function reservationSettleOps(working: WorkingView, planned: OutcomeOp[]): OutcomeOp[] | undefined {
  const { inContextDrawMatchUps, drawDefinition, matchUpsMap } = working;
  const seats = findReservationSeats({ inContextDrawMatchUps, drawDefinition, matchUpsMap });
  if (!seats.length) return undefined;
  const ops: OutcomeOp[] = [];
  for (const seat of seats) {
    // a seat the plan itself reserved or released is not written back here: the two would leave the seat as it began,
    // which v1 neither stamps nor announces, and they do not cancel exactly
    if (planned.some((op) => writesSeatBye(op) && op.matchUpId === seat.targetMatchUpId)) return undefined;
    const settled = seatOps(working, seat);
    if (!settled) return undefined;
    ops.push(
      ...settled,
      { op: 'stampUpdatedAt', entity: 'structure', id: seat.targetStructureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    );
  }
  return ops;
}

/**
 * A plan that wrote the reserved seat the other way, without that write. The plan placed a BYE the reservation takes
 * back, or released one it puts back: the old writer leaves such a seat as it began, unstamped and unannounced, so the
 * plan's write is left out where appending its reverse would stamp and announce a seat that did not change.
 * Undefined where the plan wrote no such seat, or more than one seat is owed.
 */
export function withoutOwnSeatWrite(working: WorkingView, planned: OutcomeOp[]): OutcomeOp[] | undefined {
  const { inContextDrawMatchUps, drawDefinition, matchUpsMap } = working;
  const seats = findReservationSeats({ inContextDrawMatchUps, drawDefinition, matchUpsMap });
  if (seats.length !== 1) return undefined;
  const [{ targetMatchUpId: matchUpId, targetStructureId: structureId, targetDrawPosition: drawPosition, expected }] =
    seats;
  if (!matchUpId) return undefined;
  const seatOp = expected === 'OPEN' ? 'assignBye' : 'withdrawBye';
  const matchUpOp = expected === 'OPEN' ? 'setMatchUpBye' : 'clearMatchUpBye';
  const own = (op: OutcomeOp) =>
    (op.op === seatOp && op.structureId === structureId && op.drawPosition === drawPosition) ||
    (op.op === matchUpOp && op.matchUpId === matchUpId);
  if (planned.filter(own).length !== 2) return undefined;
  // a release that went on into the next matchUp is more than the seat's own write: left to v1
  if (planned.filter((op) => op.op === matchUpOp).length !== 1) return undefined;
  const target = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  if (!target) return undefined;
  const nextId = target.winnerMatchUpId;
  const next = nextId ? matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === nextId) : undefined;
  if (
    next &&
    (holdsAdvance(working, structureId, target, next) ||
      planned.some((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === nextId))
  )
    return undefined;
  // the stamp that follows the matchUp's write is the write's own
  const at = planned.findIndex((op) => op.op === matchUpOp && op.matchUpId === matchUpId);
  const stamp = planned[at + 1];
  const stamped = stamp?.op === 'stampUpdatedAt' && stamp.entity === 'matchUp' && stamp.id === matchUpId;
  const kept = planned.filter((op, index) => !own(op) && !(stamped && index === at + 1));
  // the structure's assignments are announced only where another of the plan's writes still changes them, and the
  // structure is stamped only where one of them still writes in it
  const assigns = kept.some((op) => ASSIGNMENT_OPS.has(op.op) && 'structureId' in op && op.structureId === structureId);
  if (assigns) return kept;
  const written = kept.some(
    (op) => 'matchUpId' in op && !!op.matchUpId && topLevelStructureId(drawDefinition, op.matchUpId) === structureId,
  );
  return kept.filter(
    (op) =>
      !(op.op === 'announcePositionAssignments' && op.structureId === structureId) &&
      !(!written && op.op === 'stampUpdatedAt' && op.entity === 'structure' && op.id === structureId),
  );
}

const ASSIGNMENT_OPS = new Set<OutcomeOp['op']>(['assignPosition', 'assignBye', 'withdrawBye', 'clearPosition']);

// A position from the other feeder does not depend on this reservation.
function holdsAdvance(working: WorkingView, structureId: string, target: MatchUp, next: MatchUp) {
  if (!next.drawPositions?.some(Boolean)) return false;
  const local = working.matchUpsMap.mappedMatchUps[structureId]?.matchUps;
  if (
    !local?.some((m) => m.matchUpId === next.matchUpId) ||
    next.winningSide ||
    next.drawPositions.filter(Boolean).length !== 1 ||
    !target.drawPositions?.length
  )
    return true;
  return next.drawPositions.some((position) => position && target.drawPositions?.includes(position));
}

const writesSeatBye = (op: OutcomeOp): op is Extract<OutcomeOp, { op: 'setMatchUpBye' | 'clearMatchUpBye' }> =>
  op.op === 'setMatchUpBye' || op.op === 'clearMatchUpBye';

function seatOps(working: WorkingView, seat: ReservationSeat): OutcomeOp[] | undefined {
  const { targetStructureId: structureId, targetDrawPosition: drawPosition, targetMatchUpId: matchUpId } = seat;
  if (!matchUpId) return undefined;
  const target = working.matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  if (!target || target.winningSide || target.collectionId) return undefined;
  const assignments =
    getPositionAssignments({ drawDefinition: working.drawDefinition, structureId }).positionAssignments ?? [];
  const occupied = (position: number) =>
    assignments.some(
      (assignment) => assignment.drawPosition === position && (assignment.participantId || assignment.bye),
    );
  const others = (target.drawPositions ?? []).filter((position) => position && position !== drawPosition);
  // an occupant beside the seat goes on through a BYE placed there, and comes back when it is withdrawn
  if (others.some(occupied)) return undefined;
  // the matchUp the seat's own feeds is written by v1's BYE service where it holds anything but a result to come (an
  // exit produced there, a BYE): left to v1
  const next = target.winnerMatchUpId
    ? working.matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === target.winnerMatchUpId)
    : undefined;
  if (next && (next.matchUpStatus !== TO_BE_PLAYED || holdsAdvance(working, structureId, target, next)))
    return undefined;
  if (seat.expected === 'BYE') {
    // v1's reservation leaves a score the matchUp still holds (an exit once produced there); `setMatchUpBye` clears it
    if (target.matchUpStatus !== TO_BE_PLAYED || target.score || occupied(drawPosition)) return undefined;
    return seatBye({ structureId, drawPosition, matchUpId });
  }
  if (target.matchUpStatus !== BYE) return undefined;
  return [
    { op: 'withdrawBye', structureId, drawPosition },
    { op: 'clearMatchUpBye', matchUpId, drawPosition },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}
