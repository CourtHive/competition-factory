import { findReservationSeats } from '@Query/drawDefinition/consolationReservations';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { topLevelStructureId } from '@Mutate/notifications/drawNotifications';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { cleanByeHome, indexed, positionsOf, seatBye, unwoundClean } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { claimAssignment, earnedPosition, winnerClaimEdge } from './placementClaims';
import { projectArrivals } from './directionOps';

// constants and types
import type { ReservationSeat } from '@Query/drawDefinition/consolationReservations';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';
import type { WorkingView } from '../overlay';
import type { OutcomeView } from '../types';
import type { OutcomeOp } from '../ops';

/**
 * THE `FIRST_MATCHUP` RESERVATION, SETTLED AS OPS. `reconcileConsolationReservations` asks, once a call has settled,
 * which fed consolation seats disagree with the first round as it now stands, and places or withdraws the propagated
 * BYE there. `findReservationSeats` is that pass's own detector and names each seat and what it should hold, so the
 * same answer is read off the working view the call's ops leave and written as ops after them.
 *
 * The player opposite the reserved seat follows its BYE into the next unplayed match. Releasing the seat
 * takes that position back, leaving the other feeder's position in place.
 */
export function reservationSettleOps(
  working: WorkingView,
  planned: OutcomeOp[],
  original: OutcomeView,
): OutcomeOp[] | undefined {
  const seats = findReservationSeats(working);
  if (!seats.length) return undefined;
  const ops: OutcomeOp[] = [];
  for (const seat of seats) {
    // a seat the plan itself reserved or released is not written back here: the two would leave the seat as it began,
    // which v1 neither stamps nor announces, and they do not cancel exactly
    if (planned.some((op) => writesSeatBye(op) && op.matchUpId === seat.targetMatchUpId)) return undefined;
    const relay = seats.length === 1 && reservationBesideExit(working, seat, original);
    if (relay) return relay;
    const settled = seatOps(working, seat, original);
    if (!settled || (seats.length > 1 && settled.onward)) return;
    ops.push(...settled.reservation);
    if (settled.onward)
      ops.push(settled.onward, { op: 'stampUpdatedAt', entity: 'matchUp', id: settled.onward.matchUpId });
  }
  return ops;
}

// Drop a write and its own match stamp together.
function withoutStampedWrite(ops: OutcomeOp[], write: OutcomeOp, matchUpId: string) {
  const stamp = ops.indexOf(write) + 1;
  return ops.filter(
    (op, i) =>
      op !== write && !(i === stamp && op.op === 'stampUpdatedAt' && op.entity === 'matchUp' && op.id === matchUpId),
  );
}

/** A provisional BYE or advance that the reservation reverses leaves no change to announce. */
export function withoutOwnSeatWrite(
  working: WorkingView,
  planned: OutcomeOp[],
  original: OutcomeView,
): OutcomeOp[] | undefined {
  const { drawDefinition, matchUpsMap } = working;
  const seats = findReservationSeats(working);
  if (seats.length !== 1) return undefined;
  const [{ targetMatchUpId: matchUpId, targetStructureId: structureId, targetDrawPosition: drawPosition, expected }] =
    seats;
  if (!matchUpId) return undefined;
  const seatOp = expected === 'OPEN' ? 'assignBye' : 'withdrawBye';
  const matchUpOp = expected === 'OPEN' ? 'setMatchUpBye' : 'clearMatchUpBye';
  const own = (op: OutcomeOp) =>
    (op.op === seatOp && op.structureId === structureId && op.drawPosition === drawPosition) ||
    (op.op === matchUpOp && op.matchUpId === matchUpId);
  const writes = planned.filter(own).length;
  const target = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId);
  if (!target) return undefined;
  const nextId = target.winnerMatchUpId;
  const next = nextId ? matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === nextId) : undefined;
  const moves = planned.filter((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === nextId);
  if (moves.length) {
    // The projected change of the BYE can also send its opponent on or take them back.
    // Cancel the provisional move only when the reservation restores the original positions.
    const before = indexed(original, nextId);
    if (
      !before ||
      moves.length !== 1 ||
      before.winningSide ||
      before.matchUpStatus !== TO_BE_PLAYED ||
      !unwoundClean(before, new Set())
    )
      return;
    const correction = seatOps(working, seats[0], original);
    const onward = correction?.onward;
    if (!onward || onward.matchUpId !== before.matchUpId || positionsOf(before).join() !== onward.drawPositions.join())
      return;
    planned = withoutStampedWrite(planned, moves[0], before.matchUpId);
    if (!writes) return [...planned, ...correction.reservation];
  } else if (next && holdsAdvance(working, structureId, target, next)) return;
  // A team correction can also open its own loser's place. Keep
  // that write when cancelling the change to this reservation.
  const [change, extra] = planned.filter(
    (op) => op.op === matchUpOp && (!original.isTeam || op.matchUpId === matchUpId),
  );
  if (writes !== 2 || !change || extra) return;
  // The unwind can reset the same match again after clearing its BYE.
  // A reservation that never moved had no result to reset.
  if (expected === 'BYE' && cleanByeHome(indexed(original, matchUpId))) {
    const reset = planned.find(
      (op) =>
        op.op === 'setMatchUpResult' &&
        op.matchUpId === matchUpId &&
        op.resetsScore &&
        op.matchUpStatus === TO_BE_PLAYED,
    );
    if (reset) planned = withoutStampedWrite(planned, reset, matchUpId);
  }
  const kept = withoutStampedWrite(planned, change, matchUpId).filter((op) => !own(op));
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

type Move = Extract<OutcomeOp, { op: 'setMatchUpDrawPositions' }>;
type Seat = Pick<ReservationSeat, 'targetStructureId' | 'targetDrawPosition' | 'targetMatchUpId' | 'expected'>;

// When the loser goes to a playoff, a separate link fills the vacated
// feed with a BYE. The opposite position follows the same path as it
// would beside a first-match reservation.
export function linkedByeOps(working: WorkingView, original: OutcomeView, sourceId: string, placing: boolean) {
  const source = indexed(original, sourceId);
  const edges = source && winnerClaimEdge(working, source);
  const target = edges?.targetMatchUps.byeMatchUp;
  const structureId = edges?.targetLinks.byeTargetLink?.target.structureId;
  if (!target || !structureId || target.structureId !== structureId || !target.drawPositions?.length) return;
  const position = Math.min(...target.drawPositions.filter(Boolean));
  const seat = getPositionAssignments({
    drawDefinition: working.drawDefinition,
    structureId,
  }).positionAssignments?.find((a) => a.drawPosition === position);
  if (!position || !seat || (placing ? seat.bye : !seat.bye || seat.byeFromPropagation)) return;
  const settled = seatOps(
    working,
    {
      targetStructureId: structureId,
      targetDrawPosition: position,
      targetMatchUpId: target.matchUpId,
      expected: placing ? 'BYE' : 'OPEN',
    },
    original,
  );
  if (!settled) return;
  const { reservation, onward } = settled;
  // This is the link's own BYE. Reconciliation must not withdraw it
  // as a propagated reservation.
  for (const op of reservation)
    if (op.op === 'assignBye') {
      op.byeFromPropagation = false;
      op.omitsParticipant = true;
    }
  if (onward) reservation.push(onward, { op: 'stampUpdatedAt', entity: 'matchUp', id: onward.matchUpId });
  return reservation;
}

function canAdvanceThrough(receiver: ReturnType<typeof indexed>, original: OutcomeView) {
  return (
    cleanByeHome(receiver) && (!original.isTeam || !receiver.winnerMatchUpId) && receiver.sides?.some((s) => s.bye)
  );
}

function reservationHeld(working: WorkingView, structureId: string, target: MatchUp, next?: MatchUp) {
  return (
    next &&
    ((next.matchUpStatus !== TO_BE_PLAYED && next.matchUpStatus !== BYE) ||
      holdsAdvance(working, structureId, target, next))
  );
}

// A winning position can pass through the reserved BYE before it
// has a name. Withdraw only the advance proved by its feeder.
function advancedUnnamed(working: WorkingView, seat: Seat, original: OutcomeView, position?: number) {
  if (seat.expected !== 'OPEN' || original.participants.requireForScoring || !position) return false;
  const home = working.inContextDrawMatchUps.find((m) => m.matchUpId === seat.targetMatchUpId);
  if (!home) return false;
  const assignment = claimAssignment(working, home, position);
  return (
    !!assignment &&
    !assignment.bye &&
    !assignment.participantId &&
    !assignment.qualifier &&
    earnedPosition(working, home, position)
  );
}

function seatOps(working: WorkingView, seat: Seat, original: OutcomeView) {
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
  const next = target.winnerMatchUpId
    ? working.matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === target.winnerMatchUpId)
    : undefined;
  let onward: Move | undefined;
  const earned = advancedUnnamed(working, seat, original, others[0]);
  if (earned || others.some(occupied)) {
    // A prior carry may have awarded this position. Its withdrawal must be
    // planned before a new reservation can send the player on.
    if (original.targets.loserMatchUpCarriesSourceExit && !original.isTeam) return;
    const [position, extra] = others;
    const player = assignments.some((a) => a.drawPosition === position && a.participantId && !a.bye && !a.qualifier);
    const receiver = next && working.inContextDrawMatchUps.find((m) => m.matchUpId === next.matchUpId);
    // A newly placed reservation can itself feed another BYE.
    const lastBye = seat.expected === 'BYE' && canAdvanceThrough(receiver, original);
    if (
      !position ||
      extra ||
      !target.drawPositions?.includes(drawPosition) ||
      target.score ||
      target.sideExitProvenance ||
      !(earned || player) ||
      !receiver ||
      receiver.structureId !== structureId ||
      receiver.winningSide ||
      (!lastBye && (receiver.matchUpStatus !== TO_BE_PLAYED || !unwoundClean(receiver, new Set())))
    )
      return;
    const held = positionsOf(receiver);
    const placing = seat.expected === 'BYE';
    if (placing ? held.includes(position) || held.length > 1 : !held.includes(position)) return;
    const drawPositions = placing ? [...held, position].sort((a, b) => a - b) : held.filter((p) => p !== position);
    onward = {
      op: 'setMatchUpDrawPositions',
      matchUpId: receiver.matchUpId,
      drawPositions,
      ...(placing ? { advancesThroughBye: true as const } : { withdrawnByePosition: drawPosition }),
    };
  } else if (reservationHeld(working, structureId, target, next)) return;
  const reservation: OutcomeOp[] = [];
  if (seat.expected === 'BYE') {
    if (target.score || occupied(drawPosition)) return;
    // A missing assignment still changes the sides in context when
    // the target already holds its BYE. Announce that match as well.
    if (target.matchUpStatus !== TO_BE_PLAYED && (original.isTeam || target.matchUpStatus !== BYE || others.length))
      return;
    reservation.push(...seatBye({ structureId, drawPosition, matchUpId }));
  } else {
    if (target.matchUpStatus !== BYE) return;
    reservation.push(
      { op: 'withdrawBye', structureId, drawPosition },
      { op: 'clearMatchUpBye', matchUpId, drawPosition },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
  }
  reservation.push(
    { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: working.drawDefinition.drawId },
  );
  return { reservation, onward };
}

// A change of winner can open or close a first-match reservation.
// A double exit beside it stays decided. Only the copy beyond the BYE
// depends on that reservation.
function reservationBesideExit(
  working: WorkingView,
  seat: ReservationSeat,
  original: OutcomeView,
): OutcomeOp[] | undefined {
  if (original.line || original.isTeam) return;
  const { targetStructureId: structureId, targetDrawPosition: position, targetMatchUpId: matchUpId } = seat;
  const view = {
    ...original,
    drawDefinition: working.drawDefinition,
    inContextDrawMatchUps: working.inContextDrawMatchUps,
  };
  const match = indexed(view, matchUpId);
  if (
    !match ||
    match.winningSide ||
    !matchUpId ||
    match.structureId !== structureId ||
    positionsOf(match).length !== 1 ||
    !positionsOf(match).includes(position)
  )
    return;
  const [mark, extra] = Object.values(match.sideExitProvenance ?? {});
  const status = carriedExitStatus(mark);
  const donor = indexed(view, mark?.sourceMatchUpId);
  if (
    !status ||
    extra ||
    !donor ||
    !isDoubleExit(donor.matchUpStatus) ||
    donor.winnerMatchUpId !== matchUpId ||
    donor.matchUpStatus !== mark.previousMatchUpStatus
  )
    return;
  const next = indexed(view, match.winnerMatchUpId);
  if (!next || next.structureId !== structureId) return;
  const awarded = !!next.winningSide;
  if (
    awarded &&
    (seat.expected !== 'OPEN' ||
      next.winnerMatchUpId ||
      next.sideStatusCodes ||
      !next.sides?.some((s) => s.sideNumber === next.winningSide && s.participantId))
  )
    return;
  if (seat.expected === 'BYE') {
    const feeder = indexed(view, original.targets.winnerMatchUpId);
    if (!feeder || feeder.loserMatchUpId !== matchUpId || match.matchUpStatus !== status) return;
    return projectArrivals({ view }, working, [
      { feeder, match, position, linked: true, claim: { kind: 'bye' }, previous: TO_BE_PLAYED },
    ]);
  }
  const [copy, other] = Object.values(next.sideExitProvenance ?? {});
  if (
    match.matchUpStatus !== BYE ||
    other ||
    copy?.sourceMatchUpId !== donor.matchUpId ||
    carriedExitStatus(copy) !== status ||
    copy.previousMatchUpStatus !== donor.matchUpStatus ||
    next.matchUpStatus !== status ||
    positionsOf(next).length > 1 ||
    positionsOf(next).includes(position) ||
    next.sides?.some((s) => (s.participantId && !awarded) || s.qualifier) ||
    next.score ||
    next.loserMatchUpId
  )
    return;
  return [
    { op: 'withdrawBye', structureId, drawPosition: position },
    { op: 'clearMatchUpBye', matchUpId, drawPosition: position, rederived: { matchUpStatus: status } },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    {
      op: 'setMatchUpDrawPositions',
      matchUpId: next.matchUpId,
      drawPositions: [...positionsOf(next), position].sort((a, b) => a - b),
      clearsPendingExit: true,
      ...(awarded && { withdrawsPendingAward: true }),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
    { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: working.drawDefinition.drawId },
  ];
}
