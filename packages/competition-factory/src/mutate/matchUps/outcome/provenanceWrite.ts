import type { BuildViewArgs, DirectionPlan, MatchUpWrite, OutcomeView } from './types';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import type { MatchUp, SideExitProvenance } from '@Types/tournamentTypes';
import { BYE, INCOMPLETE, IN_PROGRESS, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DRAW_POSITION_OCCUPIED, DRAW_POSITION_ASSIGNED, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { indexed, propagatesSingleExit } from './plan/planShared';
import { claimAssignment, claimEdges, otherLossStands } from './plan/placementClaims';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { isDoubleExit } from '@Validators/isExit';
import type { OutcomeOp } from './ops';

export function unmigratedProvenanceRefusal(matchUp?: MatchUp) {
  if (hasPositionalReceipts(matchUp)) {
    return {
      error: INVALID_VALUES,
      info: 'The matchUp has unmigrated sideExitProvenance. Migrate it or pass force: true.',
    };
  }
  return undefined;
}

// With a hand bye beside the destination, the other feeder can
// already occupy the only place, or have advanced through it.
export function occupiedFeed(view: OutcomeView, request: BuildViewArgs['request'], direction?: DirectionPlan) {
  const { targets, existing, drawDefinition, inContextDrawMatchUps } = view;
  const { loserTargetSeat: seat, loserTargetDrawPosition: position } = targets;
  const own = indexed(view, request.matchUpId);
  const match = indexed(view, targets.loserMatchUpId);
  const side = request.winningSide;
  if (
    !side ||
    existing.winningSide ||
    !seat?.opponentBye ||
    !position ||
    !direction?.loser?.arrives ||
    !own ||
    !match ||
    !drawDefinition ||
    !inContextDrawMatchUps ||
    match.matchUpStatus !== BYE ||
    !match.sides?.some(
      (s) =>
        s.bye &&
        s.drawPosition &&
        !claimAssignment({ drawDefinition, inContextDrawMatchUps }, match, s.drawPosition)?.byeFromPropagation,
    )
  )
    return;
  if (
    (seat.participantId && seat.participantId !== direction.loser.participantId) ||
    (seat.bye && isDoubleExit(existing.matchUpStatus) && match.matchUpId === targets.winnerMatchUpId)
  ) {
    const loserTargetLink = claimEdges({ drawDefinition, inContextDrawMatchUps }, own).targetLinks?.loserTargetLink;
    if (!loserTargetLink) return;
    const loserDrawPosition = own.sides?.find((s) => s.sideNumber === 3 - side)?.drawPosition;
    return {
      error: DRAW_POSITION_OCCUPIED,
      context: { loserDrawPosition, loserTargetLink, targetDrawPositionIsUnfilled: false },
    };
  }
  const next = indexed(view, match.winnerMatchUpId);
  if (
    seat.free &&
    !propagatesSingleExit(request) &&
    next?.winningSide &&
    next.sideExitProvenance &&
    next.drawPositions?.includes(position) &&
    // Withdrawing our own exit releases the claim. Only a different
    // feeder's double exit can keep the position in the next match.
    Object.values(match.sideExitProvenance ?? {}).some(
      (r) =>
        r.sourceMatchUpId !== own.matchUpId &&
        isDoubleExit(r.previousMatchUpStatus) &&
        Object.values(next.sideExitProvenance ?? {}).some((entry) => entry.sourceMatchUpId === r.sourceMatchUpId),
    )
  )
    return { error: DRAW_POSITION_ASSIGNED, context: { drawPosition: position } };
  return undefined;
}

export function closedFeederRefusal(args: BuildViewArgs, view: OutcomeView, direction?: DirectionPlan) {
  const { existing, targets } = view;
  // A carry cannot be attributed to the opposite seat when its own
  // linked position is a hand-placed BYE. Use the stored feeder list.
  const seat = targets.loserTargetSeat;
  if (
    (existing.matchUpStatus === TO_BE_PLAYED ||
      (view.isTeam
        ? existing.matchUpStatus === IN_PROGRESS || isDoubleExit(existing.matchUpStatus)
        : existing.matchUpStatus === INCOMPLETE)) &&
    direction?.loser?.exit &&
    seat?.bye &&
    !seat.byeFromPropagation &&
    !targets.loserLink?.linkCondition &&
    (!seat.opponentHeld || seat.opponentBye) &&
    args.matchUpsMap
  )
    return feederConflict(direction.loser.matchUpId, args.matchUpsMap.drawMatchUps);
  return undefined;
}

function handByeConflict(
  args: BuildViewArgs,
  view: OutcomeView,
  direction: DirectionPlan | undefined,
  write: MatchUpWrite,
) {
  const conflict = closedFeederRefusal(args, view, direction);
  if (conflict) return conflict;
  const { existing, targets } = view;
  // Withdrawing one of two carried exits awards the match to that
  // player. The other loss cannot pass into a seat closed by hand.
  if (
    args.drawDefinition &&
    view.inContextDrawMatchUps &&
    args.matchUpsMap &&
    existing.winningSide &&
    write.winningSide === existing.winningSide &&
    !propagatesSingleExit(args.request) &&
    targets.loserMatchUpCarriesSourceExit
  ) {
    const meeting = indexed(view, targets.loserMatchUpId);
    const receiver = indexed(view, meeting?.loserMatchUpId);
    if (
      meeting &&
      isDoubleExit(meeting.matchUpStatus) &&
      receiver?.matchUpStatus === BYE &&
      Object.values(meeting.sideExitProvenance ?? {}).filter((r) => carriedExitStatus(r)).length === 2 &&
      Object.values(receiver.sideExitProvenance ?? {}).some(
        (r) => r.sourceMatchUpId === meeting.matchUpId && r.previousMatchUpStatus === meeting.matchUpStatus,
      )
    ) {
      const draw = { drawDefinition: args.drawDefinition, inContextDrawMatchUps: view.inContextDrawMatchUps };
      const edge = claimEdges(draw, meeting).targetMatchUps;
      const seat = edge?.loserTargetDrawPosition && claimAssignment(draw, receiver, edge.loserTargetDrawPosition);
      if (seat && seat.bye && !seat.byeFromPropagation && edge?.loserMatchUp?.matchUpId === receiver.matchUpId)
        return {
          ...feederConflict(receiver.matchUpId, args.matchUpsMap.drawMatchUps),
          context: { progressExitStatus: true },
        };
    }
  }
  // Changing the award can send its loser link to a place already
  // used by the other feeder. That player crossed a hand BYE, so a
  // new receipt on this side cannot be attributed to the award.
  if (
    direction?.produced &&
    isDoubleExit(existing.matchUpStatus) &&
    isDoubleExit(write.matchUpStatus) &&
    existing.matchUpStatus !== write.matchUpStatus &&
    args.matchUpsMap &&
    args.drawDefinition &&
    view.inContextDrawMatchUps
  ) {
    const award = indexed(view, direction.produced.matchUpId);
    const receiver = indexed(view, award?.loserMatchUpId);
    if (award?.winningSide && receiver?.matchUpStatus === BYE) {
      const draw = { drawDefinition: args.drawDefinition, inContextDrawMatchUps: view.inContextDrawMatchUps };
      const position = claimEdges(draw, award).targetMatchUps?.loserTargetDrawPosition;
      if (otherLossStands(draw, award, receiver, position))
        return feederConflict(receiver.matchUpId, args.matchUpsMap.drawMatchUps);
    }
  }
  return undefined;
}

function incomingReceiptRefusal(
  args: BuildViewArgs,
  view: OutcomeView,
  direction: DirectionPlan | undefined,
  write: MatchUpWrite,
) {
  const { existing, targets } = view;
  const conflict = handByeConflict(args, view, direction, write);
  if (conflict) return conflict;
  // A first double exit replaces the waiting loser's receipt as it
  // closes the other seat. Its side alone cannot identify that feeder.
  if (
    direction?.produced &&
    existing.matchUpStatus === TO_BE_PLAYED &&
    isDoubleExit(write.matchUpStatus) &&
    targets.loserLink &&
    targets.loserTargetSeat?.free &&
    targets.loserMatchUpCarriesExit
  ) {
    const receiver = args.matchUpsMap?.drawMatchUps.find((m) => m.matchUpId === targets.loserMatchUpId);
    return unmigratedProvenanceRefusal(receiver);
  }
  return undefined;
}

// A changed result withdraws the loser's old exit and refreshes its
// arrival on the next winner edge. Check stored keys, not projected sides.
export function changedReceiptRefusal(
  args: BuildViewArgs,
  view: OutcomeView,
  direction?: DirectionPlan,
  write?: MatchUpWrite,
) {
  if (args.force || view.isTeam || view.line || !write) return;
  return incomingReceiptRefusal(args, view, direction, write) ?? replacedReceiptRefusal(args, view, direction, write);
}

function replacedReceiptRefusal(
  args: BuildViewArgs,
  view: OutcomeView,
  direction: DirectionPlan | undefined,
  write: MatchUpWrite,
) {
  const { existing, targets } = view;
  const correction =
    direction?.loser?.arrives &&
    existing.winningSide &&
    existing.winningSide === write.winningSide &&
    existing.matchUpStatus !== write.matchUpStatus &&
    !propagatesSingleExit(args.request);
  const produced = direction?.produced && existing.matchUpStatus === TO_BE_PLAYED;
  if (!correction && !produced) return;
  const source = args.request.matchUpId;
  for (const match of args.matchUpsMap?.drawMatchUps ?? []) {
    if (!hasPositionalReceipts(match)) continue;

    const marks = match.sideExitProvenance;
    for (const mark of [marks?.[1], marks?.[2]]) {
      if (!mark?.sourceMatchUpId) continue;
      const id = match.matchUpId;
      if (correction) {
        const loser = indexed(view, targets.loserMatchUpId);
        if (mark.sourceMatchUpId === source && (id === loser?.matchUpId || id === loser?.winnerMatchUpId))
          return unmigratedProvenanceRefusal(match);
        // An exit from the loser link cannot also arrive at the winner's
        // match when both of its outgoing edges lead elsewhere.
        if (
          loser &&
          mark.sourceMatchUpId === loser.matchUpId &&
          isDoubleExit(loser.matchUpStatus) &&
          isDoubleExit(mark.previousMatchUpStatus) &&
          id === targets.winnerMatchUpId &&
          [loser.winnerMatchUpId, loser.loserMatchUpId].every(
            (edge) => !edge || (edge !== id && indexed(view, edge)?.matchUpStatus !== BYE),
          )
        )
          return unmigratedProvenanceRefusal(match);
      }
      // Settlement retracts a standing award whose donor has no result.
      if (
        produced &&
        isDoubleExit(mark.previousMatchUpStatus) &&
        mark.sourceMatchUpId !== source &&
        match.winningSide &&
        indexed(view, mark.sourceMatchUpId)?.matchUpStatus === TO_BE_PLAYED
      )
        return unmigratedProvenanceRefusal(match);
    }
  }
  return undefined;
}

export function unverifiedFeederRefusal(
  receipts: SideExitProvenance | undefined,
  receiverId: string,
  matchUps: () => Iterable<MatchUp>,
) {
  if (!receipts || (!Object.hasOwn(receipts, '1') && !Object.hasOwn(receipts, '2'))) return undefined;
  return feederConflict(receiverId, matchUps());
}

export function feederConflict(receiverId: string, matches: Iterable<MatchUp>) {
  const feeders: string[] = [];
  for (const matchUp of matches) {
    if (matchUp.winnerMatchUpId === receiverId || matchUp.loserMatchUpId === receiverId)
      feeders.push(matchUp.matchUpId);
  }
  const conflict = feeders.length ? ` Incoming feeders: ${feeders.sort().join(', ')}.` : '';
  return {
    error: INVALID_VALUES,
    info: `The receiving feeder for matchUp ${receiverId} cannot be verified.${conflict}`,
  };
}

export function changedProvenanceRefusal(
  changedMatchUps: Iterable<MatchUp>,
  originals: ReadonlyMap<string, MatchUp> | undefined,
  matchUps: () => Iterable<MatchUp>,
) {
  let unverified: MatchUp | undefined;
  for (const changed of changedMatchUps) {
    const refusal = unmigratedProvenanceRefusal(originals?.get(changed.matchUpId));
    if (refusal) return refusal;
    if (!unverified && hasPositionalReceipts(changed)) unverified = changed;
  }
  return unverified && unverifiedFeederRefusal(unverified.sideExitProvenance, unverified.matchUpId, matchUps);
}

/** Only writes carrying a new or replaced receipt need an edge. Clearing a receipt never creates one. */
function writtenReceipts(op: OutcomeOp) {
  switch (op.op) {
    case 'replaceMatchUp':
      return op.matchUp.sideExitProvenance;
    case 'setMatchUpDrawPositions':
      return op.placementOrigin;
    case 'mergeSideExitProvenance':
    case 'setSideExitProvenance':
      return op.provenance;
    default:
      return undefined;
  }
}

function* writtenMatchUps(op: OutcomeOp) {
  if (op.op === 'withdrawBye') {
    yield* op.clearedWinnerIds ?? [];
  } else if (op.op === 'stampUpdatedAt') {
    if (op.entity === 'matchUp') yield op.id;
  } else if ('matchUpId' in op && op.matchUpId && (op.op !== 'assignBye' || op.clearsDisplacedPosition)) {
    yield op.matchUpId;
  }
}

export function plannedProvenanceRefusal(
  ops: OutcomeOp[],
  stored: ReadonlyMap<string, MatchUp>,
  refuseUnmigrated: boolean,
) {
  const matchUps = () => stored.values();
  if (refuseUnmigrated) {
    for (const op of ops) {
      for (const id of writtenMatchUps(op)) {
        const refusal = unmigratedProvenanceRefusal(stored.get(id));
        if (refusal) return refusal;
      }
    }
  }
  for (const op of ops) {
    if ('matchUpId' in op && op.matchUpId) {
      const unverified = unverifiedFeederRefusal(writtenReceipts(op), op.matchUpId, matchUps);
      if (unverified) return unverified;
    }
  }
  return undefined;
}
