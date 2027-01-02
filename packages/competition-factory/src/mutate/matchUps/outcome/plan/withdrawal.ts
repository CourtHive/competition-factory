import { carriedExitStatus, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { isUnscoredOutcome } from '@Query/matchUp/getDrawPositionWinCount';
import { liveWinnerAward, type LiveAward } from './awardedWinner';
import { withdrawsEarlierCarry } from './pendingCarry';
import { isDoubleExit } from '@Validators/isExit';
import { doubleExitKeepsFirstMatchBye, firstMatchBye, reservedFirstMatchBye } from './firstMatchBye';
import { holdsReasons } from '../reasons';
import { sharedLoserBye } from '../view';
import {
  claimAssignment,
  earnedPosition,
  unnamedLocalLoser,
  otherLossStands,
  pairedExit,
  closedLoss,
  exitOriginRelays,
  crossStructurePosition,
  holdsPosition,
  winnerClaimEdge,
  type ClaimDraw,
  type Feed,
} from './placementClaims';
import {
  bareResultRequest,
  cleanByeHome,
  indexed,
  openSource,
  positionsOf,
  scoreless,
  sideDrawPosition,
  sideOf,
  unwoundClean,
} from './planShared';

// constants and types
import { DOUBLE_ELIMINATION, FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView, PlanArgs } from '../types';
import { TEAM } from '@Constants/matchUpTypes';
import type { OutcomeOp } from '../ops';
import {
  AWAITING_RESULT,
  CANCELLED,
  ABANDONED,
  BYE,
  DEAD_RUBBER,
  DEFAULTED,
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  INCOMPLETE,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

type Loss = { match: HydratedMatchUp; positions: Set<number>; sources: Set<string> };
type Branch = {
  from: HydratedMatchUp;
  match: HydratedMatchUp;
  position?: number;
  linked?: boolean;
  origin?: string;
  reserved?: boolean;
};
type Withdrawal = {
  draw: ClaimDraw;
  lost: Map<string, Loss>;
  ops: OutcomeOp[];
  queue: Branch[];
  clearing?: boolean;
  clearWinner?: boolean;
  repeatingLoss?: boolean;
  replacedDouble?: string;
  replacedCarry?: string;
  pairedBye?: string;
  linkedRepeat?: Map<string, { position: number; former: number; met?: boolean }>;
  crossed?: Set<string>;
  deferredByes?: { match: HydratedMatchUp; position: number }[];
};

// Reopening a result undoes its direction just like a clear. The source
// keeps its unfinished score and the next match loses the old winner.
export function reopensPlay({ route, request, view, write }: PlanArgs) {
  if (view.isTeam || view.line || !write || write.winningSide) return false;
  if (route !== 'existing-winner-removed' && !(route === 'clear' && isDoubleExit(view.existing.matchUpStatus)))
    return false;
  const { score: _score, ...rest } = request;
  if (!bareResultRequest(rest)) return false;
  const status = write.matchUpStatus;
  return (
    status === request.matchUpStatus &&
    (status === IN_PROGRESS ||
      status === INCOMPLETE ||
      status === AWAITING_RESULT ||
      status === CANCELLED ||
      status === ABANDONED)
  );
}

/** The match holds reasons for no side but the one an exit was carried to from `source`. They leave with that exit. */
function reasonsCameWith(
  source: HydratedMatchUp,
  { sideExitProvenance, sideStatusCodes, matchUpStatusCode }: HydratedMatchUp,
) {
  const sides = Object.keys(sideStatusCodes ?? {});
  return (
    !matchUpStatusCode &&
    sides.length > 0 &&
    sides.every((side) => sideExitProvenance?.[Number(side)]?.sourceMatchUpId === source.matchUpId)
  );
}

const unplayed = (m: HydratedMatchUp, replacingReasons = false) =>
  scoreless(m) && (replacingReasons || !holdsReasons(m)) && !m.collectionId;

function withdrawableReceipt(final: HydratedMatchUp, match: HydratedMatchUp) {
  if (!match.sideExitProvenance) return true;
  const marks = Object.values(match.sideExitProvenance);
  const [receipt] = marks;
  return (
    match.matchUpStatus === DEAD_RUBBER &&
    marks.length === 1 &&
    isDoubleExit(final.matchUpStatus) &&
    receipt?.sourceMatchUpId === final.matchUpId &&
    receipt.previousMatchUpStatus === final.matchUpStatus &&
    !!carriedExitStatus(receipt) &&
    !match.sides?.some((s) => s.bye || s.participantId)
  );
}

// Earlier records can carry a propagated BYE instead of the final's
// receipt. Withdraw it only from an otherwise empty, closed rematch.
function releaseClosedBye(
  draw: ClaimDraw,
  ops: OutcomeOp[],
  final: HydratedMatchUp,
  match: HydratedMatchUp,
  crossed?: Set<string>,
) {
  // The other path can already have sent the automatic winner into
  // the rematch. Its place belongs to the same award as the BYE.
  const awarded =
    crossed &&
    final.winningSide &&
    pendingExitSide(final) === 3 - final.winningSide &&
    !match.tieMatchUps &&
    !match.collectionId &&
    final.sides?.find((s) => s.sideNumber === final.winningSide)?.participantId;
  if (
    !awarded &&
    ((!isDoubleExit(final.matchUpStatus) && !(crossed?.has(final.matchUpId) && pendingExitSide(final))) ||
      (positionsOf(final).length && !(crossed && isDoubleExit(final.matchUpStatus))))
  )
    return false;
  if (match.sides?.some((s) => s.qualifier || (s.participantId && s.participantId !== awarded))) return false;
  const byes = positionsOf(match).filter((p) => claimAssignment(draw, match, p)?.bye);
  const [drawPosition] = byes;
  if (byes.length !== 1 || !drawPosition) return false;
  const { matchUpId, structureId } = match;
  const place = awarded && match.sides?.find((s) => s.participantId === awarded)?.drawPosition;
  if (place) ops.push({ op: 'clearPosition', structureId, drawPosition: place, participantId: awarded });
  // An entered BYE stays when the automatic champion is withdrawn.
  if (!claimAssignment(draw, match, drawPosition)?.byeFromPropagation) {
    if (!place || !awarded) return false;
    ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
    return true;
  }
  ops.push(
    { op: 'withdrawBye', structureId, drawPosition, announcesAssignments: false },
    { op: 'clearMatchUpBye', matchUpId, drawPosition },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  );
  return true;
}

// Both edges of the final point here. Only the old champion and a propagated
// vacancy can be taken back. A scored Decider is never part of a withdrawal.
function releaseDecider(
  { draw, ops, clearing, replacedDouble, crossed }: Withdrawal,
  final: HydratedMatchUp,
  match: HydratedMatchUp,
  seatedPair = false,
) {
  const { matchUpId, structureId, matchUpStatus } = match;
  if (!unplayed(match) || match.winningSide) return false;
  if (!withdrawableReceipt(final, match)) return false;
  if (match.winnerMatchUpId || match.loserMatchUpId) return false;
  const abandoned =
    clearing &&
    matchUpStatus === ABANDONED &&
    !match.tieMatchUps &&
    match.sides?.filter((s) => s.participantId && final.sides?.some((f) => f.participantId === s.participantId))
      .length === 2;
  if (!abandoned && matchUpStatus !== TO_BE_PLAYED && matchUpStatus !== DEAD_RUBBER && matchUpStatus !== BYE)
    return false;
  // A clear has no arrival pass to withdraw a propagated BYE. Do not
  // remove the champion alone and strand the BYE on the other seat.
  // A double exit closed both routes. Its propagated vacancy belongs
  // to that closure, even when the correction comes from further back.
  if (matchUpStatus === BYE && (clearing || replacedDouble || isDoubleExit(final.matchUpStatus)))
    return releaseClosedBye(draw, ops, final, match, crossed);
  const winner = final.winningSide;
  const champion = final.sides?.find((s) => (winner ? s.sideNumber === winner : !!s.participantId))?.participantId;
  for (const drawPosition of positionsOf(match)) {
    const seat = claimAssignment(draw, match, drawPosition);
    if (!seat || seat.qualifier) return false;
    if (seat.participantId) {
      if (
        seat.participantId !== champion &&
        !(
          seatedPair ||
          abandoned ||
          (matchUpStatus === DEAD_RUBBER && final.sides?.some((s) => s.participantId === seat.participantId))
        )
      )
        return false;
      ops.push({ op: 'clearPosition', structureId, drawPosition, participantId: seat.participantId });
    }
    if (seat.bye && (!seat.byeFromPropagation || matchUpStatus !== BYE)) return false;
  }
  if (abandoned || matchUpStatus === DEAD_RUBBER)
    ops.push({ op: 'setMatchUpResult', matchUpId, matchUpStatus: TO_BE_PLAYED, initializesScore: true });
  return true;
}

// A pending exit can advance the opposite empty seat. The seat remains
// in the receiver, but its reservation in the next round must disappear.
function priorAdvance(draw: ClaimDraw, { match, position }: Branch, next: HydratedMatchUp, paired: boolean) {
  if (match.matchUpStatus === BYE) {
    // A carried exit crosses from the Backdraw with no participant.
    if (match.structureId !== next.structureId && position && !claimAssignment(draw, match, position)?.participantId)
      return undefined;
    return position;
  }
  if (match.winningSide) return match.sides?.find((s) => s.sideNumber === match.winningSide)?.drawPosition;
  // A paired double exit proves this seat advanced even on an older
  // record missing both the receipt and the winning side.
  if (paired && position && next.structureId === match.structureId && positionsOf(next).includes(position))
    return position;
  if (isDoubleExit(match.matchUpStatus) || next.structureId !== match.structureId) return;
  return positionsOf(match).find((p) => {
    const seat = claimAssignment(draw, match, p);
    // A place reserved for a qualifier can also have advanced past a pending exit.
    return (
      positionsOf(next).includes(p) &&
      seat &&
      !seat.participantId &&
      !seat.bye &&
      (!seat.qualifier || match.matchUpType !== TEAM)
    );
  });
}

function followAward(state: Withdrawal, feed: Branch, loss: Loss, paired: boolean) {
  const { match, origin, from } = feed;
  const { draw, ops } = state;
  const { matchUpId, matchUpStatus: status } = match;
  const next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
  if (!next) return false;
  if (match.winnerMatchUpId === match.loserMatchUpId) {
    if (status === BYE) {
      const bye = match.sides?.find((s) => s.bye)?.drawPosition;
      if (!bye) return false;
      loss.positions.add(bye);
      ops.push({ op: 'clearMatchUpBye', matchUpId, drawPosition: bye });
    }
    return releaseDecider(state, match, next);
  }
  let position = priorAdvance(draw, feed, next, paired);
  if (position && next.structureId !== match.structureId) {
    const player = claimAssignment(draw, match, position)?.participantId;
    if (!player) return false;
    position = next.sides?.find((s) => s.participantId === player)?.drawPosition;
    if (!position) return false;
  }
  const donor = status === BYE ? (origin ?? from.matchUpId) : matchUpId;
  const carried = Object.values(next.sideExitProvenance ?? {}).some((mark) => mark?.sourceMatchUpId === donor);
  if (!position && !carried) return !match.winningSide;
  if (position && !positionsOf(next).includes(position)) return false;
  // A structural seat facing a BYE stays advanced even when its
  // occupant and the exit they carried are both withdrawn.
  const pending = feed.linked && feed.reserved && feed.position === position && next.matchUpStatus === TO_BE_PLAYED;
  const reserved =
    !!state.linkedRepeat &&
    next.structureId === match.structureId &&
    ((status === BYE && (feed.linked || feed.reserved)) || pending);
  // The position still advances, but its occupant has left. Publish
  // that change on the receiver just as a fresh reservation would.
  if (reserved && pending)
    ops.push({ op: 'setMatchUpDrawPositions', matchUpId: next.matchUpId, drawPositions: positionsOf(next) });
  state.queue.push({ from: match, match: next, position, origin: donor, reserved });
  return true;
}

// An automatic result follows its original winner, even when that winner
// was the opponent of the withdrawn side. An independent result is a stop.
function automatic(match: HydratedMatchUp) {
  const { matchUpStatus: status, sideExitProvenance: marks, winningSide } = match;
  if (status === TO_BE_PLAYED) return !winningSide && !marks;
  if (status === BYE) return !winningSide && match.sides?.some((s) => s.bye);
  if (isDoubleExit(status)) return !winningSide && !!carriedExitStatus(marks?.[1]) && !!carriedExitStatus(marks?.[2]);
  if (status !== WALKOVER && status !== DEFAULTED) return false;
  return winningSide
    ? carriedExitStatus(marks?.[3 - winningSide]) === status
    : Object.values(marks ?? {}).some((r) => carriedExitStatus(r) === status);
}

function followClaim(state: Withdrawal, feed: Branch) {
  const { match, position, origin, from, linked } = feed;
  const id = match.matchUpId;
  const previous = state.lost.get(id);
  const loss = previous ?? { match, positions: new Set<number>(), sources: new Set<string>() };
  // Both BYE withdrawals can reach the same onward seat. Take the position
  // back once, but include the second feeder when removing its receipts.
  const sameBye =
    state.replacedDouble &&
    state.deferredByes &&
    from.matchUpStatus === BYE &&
    position &&
    loss.positions.has(position);
  if (loss.sources.has(from.matchUpId) && !sameBye)
    return !!(
      state.replacedDouble &&
      state.crossed &&
      !match.tieMatchUps &&
      !position &&
      !from.winningSide &&
      from.matchUpStatus === BYE
    );
  loss.sources.add(from.matchUpId);
  if (origin) loss.sources.add(origin);
  // When the arrival makes a pair of BYEs, the position already reserved
  // in the next round becomes the advancing BYE. Remove only the old award.
  if (position && !linked && !feed.reserved) {
    // A BYE can retain the advancing position only inside its own
    // structure. Across a winner link the position belongs to the
    // returning player and must leave with that player.
    if (from.matchUpId !== state.pairedBye || from.structureId !== match.structureId) loss.positions.add(position);
    else if (match.matchUpStatus === BYE) state.pairedBye = id;
  }
  if (previous) return true;
  // Replacing the automatic result also drops its stale reasons on stamp.
  const open = state.linkedRepeat
    ? scoreless(match) && !match.collectionId
    : unplayed(match, reasonsCameWith(from, match));
  const paired =
    state.clearing &&
    !linked &&
    !match.winningSide &&
    position &&
    match.drawPositions?.includes(position) &&
    Object.values(match.sideExitProvenance ?? {}).every(
      (r) => r.sourceMatchUpId === from.matchUpId && !carriedExitStatus(r),
    ) &&
    pairedExit(state.draw, from, match);
  // Withdrawing the award can remove its winner from an unfinished
  // match one round on. A scoreless label belongs to the old pairing.
  const carried = state.replacedCarry && from.winningSide && from.sideExitProvenance;
  const repeated = state.repeatingLoss && feed.reserved && from.matchUpStatus === BYE && from.winnerMatchUpId === id;
  const stopped =
    state.replacedDouble &&
    state.crossed &&
    from.sideExitProvenance &&
    (from.matchUpStatus === WALKOVER || from.matchUpStatus === DEFAULTED);
  if (
    open &&
    (((carried || repeated || (state.linkedRepeat && from.matchUpStatus === BYE)) &&
      match.matchUpStatus === INCOMPLETE) ||
      (stopped && (match.matchUpStatus === CANCELLED || match.matchUpStatus === ABANDONED))) &&
    !match.winningSide &&
    !match.sideExitProvenance &&
    !holdsReasons(match) &&
    position &&
    (loss.positions.has(position) || repeated) &&
    !match.tieMatchUps
  ) {
    state.ops.push({ op: 'setMatchUpResult', matchUpId: id, matchUpStatus: TO_BE_PLAYED, clearsResult: true });
    state.lost.set(id, loss);
    return true;
  }
  if (!open || (!automatic(match) && !paired) || !loserSettled(state, match)) return false;
  if (paired) {
    state.ops.push({ op: 'setSideExitProvenance', matchUpId: id });
    loss.match = { ...match, sideExitProvenance: undefined };
  }
  state.lost.set(id, loss);
  return match.matchUpStatus === TO_BE_PLAYED || !match.winnerMatchUpId || followAward(state, feed, loss, !!paired);
}

// An exit entered against a single player belongs to that player.
function leavesWithPlayer(match: HydratedMatchUp, positions: Set<number>) {
  return (
    !match.winningSide &&
    scoreless(match) &&
    [...positions].some((position) => {
      const side = sideOf(match, position);
      return side && match.sideExitProvenance?.[side]?.sourceMatchUpId === match.matchUpId;
    })
  );
}

// A departing player can take an award with them. An unnamed position
// being exchanged for another on the same feed has no award to take.
// Wait for the replacement plan to prove that the new position arrives.
export function waitingOnSameFeeder(view: OutcomeView, entered: OutcomeOp[], winner?: number) {
  const side = view.existing.winningSide;
  if ((side !== 1 && side !== 2) || (winner !== 1 && winner !== 2)) return;
  const previous = sideDrawPosition(view, side);
  const incoming = sideDrawPosition(view, winner);
  const target = indexed(view, view.targets.winnerMatchUpId);
  if (!previous || !incoming || !target || !leavesWithPlayer(target, new Set([previous]))) return;
  if (
    entered.some(
      (op) =>
        op.op === 'setMatchUpDrawPositions' && op.matchUpId === target.matchUpId && op.drawPositions.includes(incoming),
    )
  )
    return target.matchUpId;
  return undefined;
}

// Withdraw once per receiver, after the two paths have met. The opposite
// receipt stays keyed by its feeder, independently of this request's flags.
export function removeClaims(
  view: OutcomeView,
  { match, positions, sources }: Loss,
  ops: OutcomeOp[],
  clearing: boolean,
) {
  const { matchUpId, matchUpStatus, sideExitProvenance: receipts } = match;
  // Both paths have now been followed. A scoreless abandonment
  // belongs to the pairing until both its players leave.
  if (matchUpStatus === ABANDONED && positions.size !== 2) return false;
  if (positions.size) {
    // When the two arms meet, keep the reservation already restored on the other arm.
    const restored =
      !view.isTeam && !view.line && isDoubleExit(view.existing.matchUpStatus)
        ? ops.findLast((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === matchUpId)
        : undefined;
    const current =
      restored?.op === 'setMatchUpDrawPositions' ? { ...match, drawPositions: restored.drawPositions } : match;
    ops.push(releasePositions(current, positions));
  }
  if (!receipts) return true;
  const departing = !clearing && !view.isTeam && leavesWithPlayer(match, positions);
  const kept = Object.entries(receipts).filter(
    ([, entry]) =>
      carriedExitStatus(entry) &&
      !sources.has(entry.sourceMatchUpId ?? '') &&
      !(departing && entry.sourceMatchUpId === matchUpId),
  );
  if (kept.length > 1) return false;
  const [side, entry] = kept[0] ?? [];
  const key = entry && view.retainedReceiptKey?.(match, Number(side));
  if (entry && !key) return false;
  if (matchUpStatus !== BYE)
    ops.push({
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus: carriedExitStatus(entry) ?? TO_BE_PLAYED,
      withdrawsCarry: true,
      initializesScore: true,
      retainedExitPlanned: true,
    });
  if (key) {
    // The dropped exit takes its reason with it. Keep the reason on the surviving receipt.
    const opposite = side === '1' ? 2 : 1;
    const dropped = receipts[opposite]?.sourceMatchUpId;
    const blankExitSide = clearing && dropped && sources.has(dropped) ? opposite : undefined;
    ops.push({ op: 'setSideExitProvenance', matchUpId, provenance: { [key]: entry }, blankExitSide });
  } else if (matchUpStatus === BYE) {
    // The receipt rederived by clearing this BYE can itself be
    // withdrawn on the other path in the same call.
    const clear = !view.isTeam && ops.find((op) => op.op === 'clearMatchUpBye' && op.matchUpId === matchUpId);
    if (clear && clear.op === 'clearMatchUpBye') delete clear.rederived;
    ops.push({ op: 'setSideExitProvenance', matchUpId });
  }
  ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
  return true;
}

// A hand BYE can close the place marked by a double exit. The first
// player on the other side then owns the only route through this BYE.
function displacedPosition(
  draw: ClaimDraw,
  landing: HydratedMatchUp,
  match: HydratedMatchUp,
  position: number,
  target?: number,
) {
  return (
    target === position ||
    (target &&
      landing.matchUpId === match.matchUpId &&
      landing.drawPositions?.includes(target) &&
      handPlacedBye(landing, claimAssignment(draw, landing, target)))
  );
}

// Two loser links can share a position in the same or successive rounds. Once an
// actual loser takes that place, the earlier double exit no longer
// passes through it. Withdraw only that exit, keeping each BYE.
export function displacedLoss(draw: ClaimDraw, view: OutcomeView, { match, feeder, claim, position, linked }: Feed) {
  if (
    !linked ||
    !position ||
    view.isTeam ||
    view.line ||
    (claim.kind !== 'entrant' && !(claim.kind === 'exit' && claim.participantId)) ||
    match.matchUpStatus !== BYE ||
    !match.sideExitProvenance ||
    feeder.loserMatchUpId !== match.matchUpId
  )
    return;
  const [mark] = Object.values(match.sideExitProvenance);
  if (!mark?.sourceMatchUpId || !isDoubleExit(mark.previousMatchUpStatus)) return;
  const donor = indexed(view, mark.sourceMatchUpId);
  if (
    !donor ||
    donor.winningSide ||
    donor.matchUpStatus !== mark.previousMatchUpStatus ||
    donor.matchUpId === feeder.matchUpId
  )
    return;
  const edges = winnerClaimEdge(draw, donor)?.targetMatchUps;
  const landing = edges?.loserMatchUp;
  if (!landing || landing.matchUpId !== donor.loserMatchUpId) return;
  const targetPosition = edges.loserTargetDrawPosition;
  if (!displacedPosition(draw, landing, match, position, targetPosition)) return;
  let next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
  const seen = new Set([match.matchUpId]);
  // A position change can leave the exit waiting at an earlier BYE.
  // Follow only the receipts already sent, however far they got.
  while (next?.matchUpStatus === BYE && next.sideExitProvenance) {
    if (seen.has(next.matchUpId)) return;
    seen.add(next.matchUpId);
    next = winnerClaimEdge(draw, next)?.targetMatchUps.winnerMatchUp;
  }
  if (
    !next ||
    (next.winningSide && (next.winnerMatchUpId || next.loserMatchUpId)) ||
    !automatic(next) ||
    (next.matchUpStatus !== BYE &&
      next.matchUpStatus !== TO_BE_PLAYED &&
      next.matchUpStatus !== carriedExitStatus(mark)) ||
    next.structureId !== match.structureId
  )
    return;
  const relays = exitOriginRelays(draw, { donor, landing, targetPosition, mark }, next);
  if (!relays?.some((r) => r.match.matchUpId === match.matchUpId)) return;
  const ops: OutcomeOp[] = [];
  const receivers = relays.map((r) => r.match);
  if (next.sideExitProvenance) receivers.push(next);
  for (const receiver of receivers) {
    const receipts = Object.values(receiver.sideExitProvenance ?? {});
    if (
      !unplayed(receiver) ||
      receiver.structureId !== match.structureId ||
      !receiver.drawPositions?.includes(position) ||
      receipts.length !== 1 ||
      receipts[0].sourceMatchUpId !== donor.matchUpId ||
      !removeClaims(view, { match: receiver, positions: new Set(), sources: new Set([donor.matchUpId]) }, ops, true)
    )
      return;
  }
  return ops;
}

// Earlier results could leave an obsolete exit waiting opposite an
// arriving player. Reopen only an unawarded seat whose original loss
// is proved all the way from the donor, including any intervening BYE.
export function supersededLoss(draw: ClaimDraw, view: OutcomeView, match: HydratedMatchUp): OutcomeOp[] | undefined {
  if (
    !match.sideExitProvenance ||
    match.winningSide ||
    view.isTeam ||
    view.line ||
    (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED) ||
    !unplayed(match)
  )
    return;
  const entries = Object.entries(match.sideExitProvenance);
  if (entries.length !== 1) return;
  const [[side, mark]] = entries;
  const donor = indexed(view, mark.sourceMatchUpId);
  if (!donor || donor.matchUpStatus === mark.previousMatchUpStatus || carriedExitStatus(mark) !== match.matchUpStatus)
    return;
  const key = view.retainedReceiptKey?.(match, Number(side));
  const edges = winnerClaimEdge(draw, donor)?.targetMatchUps;
  const landing = edges?.loserMatchUp;
  const targetPosition = edges?.loserTargetDrawPosition;
  if (!key || !landing || landing.matchUpId !== donor.loserMatchUpId || !targetPosition) return;

  // Two different double exits meet. Their common result is a double
  // walkover even when the last loss to arrive was a double default.
  if (
    donor.matchUpStatus === DOUBLE_WALKOVER &&
    mark.previousMatchUpStatus === DOUBLE_DEFAULT &&
    match.matchUpStatus === DEFAULTED &&
    landing.matchUpId === match.matchUpId &&
    !donor.winningSide
  ) {
    const origins = Object.values(donor.sideExitProvenance ?? {});
    if (
      !unplayed(donor) ||
      origins.length !== 2 ||
      match.sides?.some((s) => s.sideNumber === Number(side) && s.participantId) ||
      !origins.some((r) => r.previousMatchUpStatus === DOUBLE_DEFAULT && r.matchUpStatus === DEFAULTED) ||
      !origins.some((r) => r.previousMatchUpStatus === DOUBLE_WALKOVER && r.matchUpStatus === WALKOVER) ||
      !origins.every((r) => {
        const source = indexed(view, r.sourceMatchUpId);
        return source && source.matchUpStatus === r.previousMatchUpStatus && source.loserMatchUpId === donor.matchUpId;
      })
    )
      return;
    const { matchUpId } = match;
    return [
      { op: 'setMatchUpResult', matchUpId, matchUpStatus: WALKOVER, retainedExitPlanned: true },
      {
        op: 'setSideExitProvenance',
        matchUpId,
        provenance: { [key]: { ...mark, matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER } },
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ];
  }

  // The old receipt belongs to a first-round seat in the linked structure.
  // A later feed has its own history, which this assignment cannot prove.
  if (
    landing.structureId === donor.structureId ||
    landing.roundNumber !== 1 ||
    donor.matchUpStatus !== COMPLETED ||
    !donor.winningSide ||
    mark.previousMatchUpStatus !== match.matchUpStatus
  )
    return;
  const player = donor.sides?.find((s) => s.sideNumber === 3 - donor.winningSide!)?.participantId;
  if (
    !player ||
    !holdsPosition(match, player, targetPosition) ||
    match.sides?.find((s) => s.sideNumber === Number(side))?.participantId !== player ||
    claimAssignment(draw, landing, targetPosition)?.participantId !== player
  )
    return;
  const relays = exitOriginRelays(draw, { donor, landing, mark, targetPosition }, match, player);
  if (!relays) return;
  const ops: OutcomeOp[] = [];
  for (const entry of [...relays.map((r) => r.match), match]) {
    if (
      !unplayed(entry) ||
      Object.keys(entry.sideExitProvenance ?? {}).length !== 1 ||
      !removeClaims(view, { match: entry, positions: new Set(), sources: new Set([donor.matchUpId]) }, ops, false)
    )
      return;
  }
  return ops;
}

// A linked withdrawal can remove the opposite reservation before
// anyone wins. The produced exit already leaves its own side empty.
function pendingExitSide(match: HydratedMatchUp) {
  if (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED) return;
  return [1, 2].find((side) => {
    const mark = match.sideExitProvenance?.[side];
    return carriedExitStatus(mark) === match.matchUpStatus && isDoubleExit(mark?.previousMatchUpStatus);
  });
}

// A double exit leaves nobody to send, including one produced by two
// single exits. A BYE can pass its receipt on to the next receiver.
function emptyLoser(matches: HydratedMatchUp[], match: HydratedMatchUp, linked = false, state?: Withdrawal) {
  const side = match.winningSide ? 3 - match.winningSide : linked && pendingExitSide(match);
  if (!side || match.sides?.some((s) => s.sideNumber === side && s.participantId)) return false;
  const id = match.sideExitProvenance?.[side]?.sourceMatchUpId;
  const donor = matches.find((m) => m.matchUpId === id);
  if (!donor || !isDoubleExit(donor.matchUpStatus)) return false;
  if (donor.winnerMatchUpId === match.matchUpId || (linked && donor.loserMatchUpId === match.matchUpId)) return donor;
  // Only follow the BYE we just withdrew on the donor's own loser link.
  if (!state?.crossed || !match.winningSide || donor.matchUpId !== state.replacedDouble || !donor.loserMatchUpId)
    return false;
  const relay = state.lost.get(donor.loserMatchUpId);
  return (
    relay?.match.matchUpStatus === BYE &&
    relay.match.winnerMatchUpId === match.matchUpId &&
    relay.sources.has(donor.matchUpId) &&
    donor
  );
}

// Releasing one of two exits leaves the other pending. That feeder
// still supplies no loser, so the BYE on the loser link remains.
function keepsLoserBye(state: Withdrawal, match: HydratedMatchUp) {
  const removed = state.replacedCarry ?? (state.deferredByes && state.replacedDouble);
  if (!removed || !isDoubleExit(match.matchUpStatus)) return false;
  const receipts = Object.values(match.sideExitProvenance ?? {});
  if (state.replacedCarry && !receipts.some((m) => m.sourceMatchUpId === removed)) return false;
  const other = receipts.find(
    (m) => m.sourceMatchUpId && m.sourceMatchUpId !== removed && !state.lost.has(m.sourceMatchUpId),
  );
  const owner = state.draw.inContextDrawMatchUps.find((m) => m.matchUpId === other?.sourceMatchUpId);
  return owner?.winnerMatchUpId === match.matchUpId && isDoubleExit(owner.matchUpStatus);
}

// A double exit carried through a BYE gave its opponent the award.
// Without that opponent the relay is pending, with no loser to send.
function pendingRelay(state: Withdrawal, match: HydratedMatchUp, winner: number) {
  if (!state.clearWinner && ((!state.replacedCarry && !state.deferredByes) || match.tieMatchUps || match.collectionId))
    return false;
  if (match.sides?.some((side) => side.sideNumber !== winner && side.participantId)) return false;
  const donor = match.sideExitProvenance?.[3 - winner]?.sourceMatchUpId;
  const previous = state.draw.inContextDrawMatchUps.find((m) => m.matchUpId === donor);
  if (!previous || !isDoubleExit(previous.matchUpStatus)) return false;
  const relay = state.draw.inContextDrawMatchUps.find((m) => m.matchUpId === previous.loserMatchUpId);
  return (
    relay?.matchUpStatus === BYE &&
    relay.winnerMatchUpId === match.matchUpId &&
    Object.values(relay.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === donor)
  );
}

// A clear takes back the named receipt and leaves the director's BYE.
function withdrawUnderBye(state: Withdrawal, receiver: HydratedMatchUp, source: string) {
  if (
    !state.replacedDouble &&
    !!receiver.winnerMatchUpId &&
    (!state.clearWinner ||
      !state.draw.inContextDrawMatchUps.some(
        (m) => m.winnerMatchUpId === source && m.matchUpStatus === BYE && state.lost.has(m.matchUpId),
      ))
  )
    return false;
  const loss = state.lost.get(receiver.matchUpId) ?? {
    match: receiver,
    positions: new Set<number>(),
    sources: new Set<string>(),
  };
  loss.sources.add(source);
  state.lost.set(receiver.matchUpId, loss);
  return true;
}

// A second loser link can hold the old loser, an exit without a
// participant, or a provisional BYE. Follow only the proven claim.
function loserSettled(state: Withdrawal, match: HydratedMatchUp, removingBye = false): boolean {
  const { draw, linkedRepeat } = state;
  if (!match.loserMatchUpId || match.loserMatchUpId === match.winnerMatchUpId) return true;
  if (match.matchUpStatus === TO_BE_PLAYED || (match.matchUpStatus === BYE && !removingBye)) return true;
  const edges = winnerClaimEdge(draw, match);
  const targets = edges?.targetMatchUps;
  const receiver = targets?.loserMatchUp;
  const position = targets?.loserTargetDrawPosition;
  if (!receiver) return closedLoss(draw, match);
  if (receiver.matchUpId !== match.loserMatchUpId || !position) return false;
  const seat = claimAssignment(draw, receiver, position);
  if (!seat || seat.qualifier) return false;
  const carries = Object.values(receiver.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === match.matchUpId);
  if (seat.bye) {
    if (keepsLoserBye(state, match)) return true;
    if (removingBye && state.replacedDouble && sharedLoserBye(draw, match, edges)) return true;
    // The losing side stays empty until its own double exit dissolves.
    const producer = emptyLoser(draw.inContextDrawMatchUps, match, !!linkedRepeat, state);
    if (
      producer &&
      producer.matchUpId !== state.replacedDouble &&
      (!linkedRepeat || !state.lost.has(producer.matchUpId))
    )
      return true;
    if (!linkedRepeat || seat.participantId) return false;
    if (!seat.byeFromPropagation) return !carries || withdrawUnderBye(state, receiver, match.matchUpId);
    if (!producer && match.winningSide && !pendingRelay(state, match, match.winningSide)) return false;
    // Reopening one of two BYEs leaves the other BYE in place. Its
    // match still has to give back the exit sent by this losing feeder.
    if (carries && !withdrawUnderBye(state, receiver, match.matchUpId)) return false;
    if (!state.deferredByes) return releaseLinkedBye(state, receiver, position, linkedRepeat);
    // Let both primary advances reach their destinations before
    // releasing the dependent BYEs, which may meet the same carrier.
    state.deferredByes.push({ match: receiver, position });
    return true;
  }
  return settleLinkedLoss(state, match, receiver, position, seat, carries);
}

function settleLinkedLoss(
  state: Withdrawal,
  match: HydratedMatchUp,
  receiver: HydratedMatchUp,
  position: number,
  seat: NonNullable<ReturnType<typeof claimAssignment>>,
  carries: boolean,
): boolean {
  const { draw, linkedRepeat } = state;
  if (!carries && (!seat.participantId || (state.crossed && otherLossStands(draw, match, receiver, position))))
    return true;
  if (!linkedRepeat || receiver.structureId === match.structureId) return false;
  if (seat.participantId) {
    const loser = match.winningSide && 3 - match.winningSide;
    if (!loser || match.sides?.find((s) => s.sideNumber === loser)?.participantId !== seat.participantId)
      return !match.tieMatchUps && !match.collectionId && !carries && otherLossStands(draw, match, receiver, position);
    state.ops.push({
      op: 'clearPosition',
      structureId: receiver.structureId,
      drawPosition: position,
      participantId: seat.participantId,
    });
  }
  state.queue.push({ from: match, match: receiver, position, linked: true });
  return true;
}

// At the first withdrawal the open seat takes the place of whichever
// BYE advanced. When the other path arrives the two seats meet here.
// Return undefined only if the caller should continue along the link.
function restoreByeSeat(
  state: Withdrawal,
  current: HydratedMatchUp,
  position: number,
  former: number,
  seen: NonNullable<Withdrawal['linkedRepeat']>,
): boolean | undefined {
  const prior = seen.get(current.matchUpId);
  const held = positionsOf(current);
  if (prior) {
    if (
      !state.crossed ||
      prior.met ||
      former === prior.former ||
      prior.position === position ||
      current.sideExitProvenance ||
      !held.includes(former) ||
      !held.includes(prior.former)
    )
      return false;
    prior.met = true;
    state.ops.push(
      {
        op: 'setMatchUpDrawPositions',
        matchUpId: current.matchUpId,
        drawPositions: [position, prior.position].sort((a, b) => a - b),
        removedDrawPosition: former,
      },
      { op: 'clearMatchUpBye', matchUpId: current.matchUpId, drawPosition: position },
    );
    // Neither open seat advances beyond this match.
    const after = winnerClaimEdge(state.draw, current)?.targetMatchUps.winnerMatchUp;
    if (!after) return !current.winnerMatchUpId;
    if (after.structureId !== current.structureId) return state.crossed.has(after.matchUpId);
    const carried = seen.get(after.matchUpId);
    if (!carried || carried.position !== prior.position || after.matchUpStatus !== BYE) return false;
    const heldHere =
      !current.tieMatchUps &&
      !current.collectionId &&
      !after.winningSide &&
      positionsOf(after).includes(carried.former);
    const withdrawn =
      after.winnerMatchUpId &&
      !after.sideExitProvenance &&
      (state.crossed.has(after.winnerMatchUpId) || state.lost.has(after.winnerMatchUpId));
    if (!heldHere && !withdrawn) return false;
    state.ops.push(releasePositions(after, new Set([carried.former])));
    return true;
  }
  seen.set(current.matchUpId, { position, former });

  if (former !== position) {
    if (held.includes(position) || !held.includes(former)) return false;
    state.ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: current.matchUpId,
      drawPositions: held.map((p) => (p === former ? position : p)).sort((a, b) => a - b),
      removedDrawPosition: former,
    });
  }

  return undefined;
}

// When one of two BYEs goes, the newly open seat still advances.
// If the other BYE had advanced, replace just that reservation.
function releaseLinkedBye(
  state: Withdrawal,
  match: HydratedMatchUp,
  position: number,
  seen: NonNullable<Withdrawal['linkedRepeat']>,
): boolean {
  const { structureId } = match;
  let current = match;
  // Either BYE could have advanced at each level. Follow the stored
  // position while advancing the newly open one through the same link.
  let former = position;
  state.ops.push({ op: 'withdrawBye', structureId, drawPosition: position });
  while (
    current.structureId === structureId &&
    current.matchUpStatus === BYE &&
    (unplayed(current) ||
      (!current.collectionId && !current.tieMatchUps && scoreless(current) && !!current.sideExitProvenance)) &&
    !current.winningSide
  ) {
    const resolved = restoreByeSeat(state, current, position, former, seen);
    if (resolved !== undefined) return resolved;
    const peer = current.sides?.find((s) => s.drawPosition !== former);
    if (!peer?.bye) return reopenBye(state, current, former);
    const next = winnerClaimEdge(state.draw, current)?.targetMatchUps.winnerMatchUp;
    if (!next) return !current.winnerMatchUpId;
    if (
      next.structureId !== structureId &&
      state.crossed &&
      next.winnerMatchUpId &&
      next.winnerMatchUpId === next.loserMatchUpId
    ) {
      // Position numbers stop here. The other route must withdraw the final.
      state.crossed.add(next.matchUpId);
      return true;
    }
    if (!positionsOf(next).includes(former)) {
      // Two BYEs can meet with neither position passed to the next
      // match. There is no advance to take back in that case.
      if (
        state.replacedDouble &&
        next.structureId === structureId &&
        next.matchUpStatus === TO_BE_PLAYED &&
        !next.winningSide &&
        !next.sideExitProvenance &&
        !positionsOf(next).length &&
        unplayed(next)
      )
        return true;
      if (!state.deferredByes || !state.replacedDouble)
        return moveReservation(state, next, position, current, peer.drawPosition);
      if (!peer.drawPosition || !positionsOf(next).includes(peer.drawPosition)) return false;
      former = peer.drawPosition;
    }
    current = next;
  }
  return false;
}

function moveReservation(
  state: Withdrawal,
  next: HydratedMatchUp,
  position: number,
  from: HydratedMatchUp,
  old?: number,
) {
  if (
    !old ||
    next.structureId !== from.structureId ||
    !unplayed(next) ||
    next.winningSide ||
    next.sideExitProvenance ||
    next.matchUpStatus !== BYE ||
    positionsOf(next).length !== 1 ||
    positionsOf(next)[0] !== old
  )
    return false;
  state.ops.push({
    op: 'setMatchUpDrawPositions',
    matchUpId: next.matchUpId,
    drawPositions: [position],
    removedDrawPosition: old,
  });
  return reopenBye(state, next, position);
}

// A seat facing a structural BYE stays advanced when its exit leaves.
// Once that BYE is withdrawn as well, the seat has to win its own match,
// so every place it held beyond the BYE is given back.
function releaseBeyondBye(state: Withdrawal, match: HydratedMatchUp, position: number) {
  const peer = match.sides?.find((s) => s.drawPosition !== position)?.drawPosition;
  let next = winnerClaimEdge(state.draw, match)?.targetMatchUps.winnerMatchUp;
  while (peer && next?.structureId === match.structureId && positionsOf(next).includes(peer)) {
    const loss = state.lost.get(next.matchUpId);
    if (!loss || loss.positions.has(peer)) return;
    loss.positions.add(peer);
    next = winnerClaimEdge(state.draw, next)?.targetMatchUps.winnerMatchUp;
  }
}

// At the first non-BYE opponent the automatic advance and any
// exit carried through it cease. The opponent's own receipt stays.
function reopenBye(state: Withdrawal, match: HydratedMatchUp, position: number) {
  // The other branch already accounts for the award from this match.
  // Take back its BYE once, with any seat that branch kept beyond it.
  if (state.deferredByes && state.lost.has(match.matchUpId)) {
    releaseBeyondBye(state, match, position);
    state.ops.push({ op: 'clearMatchUpBye', matchUpId: match.matchUpId, drawPosition: position });
    return true;
  }
  const marks = Object.values(match.sideExitProvenance ?? {});
  const mark = marks.length > 1 ? marks.find((entry) => carriedExitStatus(entry)) : marks[0];
  const next = winnerClaimEdge(state.draw, match)?.targetMatchUps.winnerMatchUp;
  if (next) {
    const peer = match.sides?.find((s) => s.drawPosition !== position);
    const advanced = positionsOf(next).find((p) => p === peer?.drawPosition);
    const origin = mark?.sourceMatchUpId;
    const sent = origin && Object.values(next.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === origin);
    if (sent || advanced) state.queue.push({ from: match, match: next, position: advanced, origin });
  }
  // A double exit at the opposite feeder still leaves nobody to lose,
  // even after the BYE beside its pending exit is removed.
  const donor =
    state.replacedDouble && state.draw.inContextDrawMatchUps.find((m) => m.matchUpId === mark?.sourceMatchUpId);
  const pending =
    donor &&
    donor.matchUpId !== state.replacedDouble &&
    isDoubleExit(donor.matchUpStatus) &&
    !state.lost.has(donor.matchUpId) &&
    (donor.winnerMatchUpId === match.matchUpId || donor.loserMatchUpId === match.matchUpId);
  if (
    marks.length === 2 &&
    !match.winnerMatchUpId &&
    mark &&
    marks.every((m) => carriedExitStatus(m)) &&
    state.replacedDouble &&
    !match.winningSide &&
    !match.score
  ) {
    state.lost.set(match.matchUpId, {
      match,
      positions: new Set(),
      sources: new Set(marks.flatMap((m) => m.sourceMatchUpId ?? [])),
    });
  } else if (marks.length > 1) {
    // Only the BYE sent along this same seat goes. The double exit
    // on the opposite arm still supplies its own pending receipt.
    const bye = marks.find((entry) => entry.matchUpStatus === BYE)?.sourceMatchUpId;
    const seat = bye && state.linkedRepeat?.get(bye);
    if (
      !pending ||
      mark?.previousMatchUpStatus !== donor.matchUpStatus ||
      marks.length !== 2 ||
      !bye ||
      !seat ||
      (seat.position !== seat.former &&
        (!state.crossed ||
          seat.former !== position ||
          state.linkedRepeat?.get(match.matchUpId)?.position !== seat.position)) ||
      match.tieMatchUps ||
      match.collectionId
    )
      return false;
    state.lost.set(match.matchUpId, { match, sources: new Set([bye]), positions: new Set() });
  }
  if (!pending && !loserSettled(state, match, true)) return false;
  const status = carriedExitStatus(mark);
  state.ops.push({
    op: 'clearMatchUpBye',
    matchUpId: match.matchUpId,
    drawPosition: position,
    ...(status && { rederived: { matchUpStatus: status } }),
  });
  return true;
}

const NONE = new Set<string>();

// The plain winner path has a smaller proof. The same position must
// have won each award and no losing placement can require withdrawal.
function simpleLevel(view: OutcomeView, match: HydratedMatchUp, position: number, donor: string) {
  const { winningSide: side, sideExitProvenance: marks, matchUpStatus: status } = match;
  if (!scoreless(match) || holdsReasons(match)) return;
  if (!side) {
    if (Object.keys(marks ?? {}).length) return;
    const open =
      status === BYE ? match.sides?.some((s) => s.bye && s.drawPosition !== position) : unwoundClean(match, NONE);
    return open ? { waiting: undefined, carrier: false } : undefined;
  }
  const peer = match.sides?.find((s) => s.sideNumber !== side);
  const arrival = marks?.[side];
  const exit = marks?.[3 - side];
  if (sideOf(match, position) !== side || peer?.bye || !exit || carriedExitStatus(exit) !== status) return;
  if (arrival && (arrival.sourceMatchUpId !== donor || (arrival.matchUpStatus && arrival.matchUpStatus !== BYE)))
    return;
  if (match.loserMatchUpId && !emptyLoser(view.inContextDrawMatchUps ?? [], match)) return;
  const key = view.retainedReceiptKey?.(match, 3 - side);
  return key ? { waiting: { [key]: exit }, carrier: !!peer?.participantId } : undefined;
}

export function directedPath(view: OutcomeView, donor?: string) {
  const { targets, existing } = view;
  const position = sideDrawPosition(view, existing.winningSide as 1 | 2);
  if (!position || !donor) return;
  const ops: OutcomeOp[] = [];
  let match = indexed(view, targets.winnerMatchUpId);
  let carrier = false;
  let plain = false;
  const visited = new Set<string>();
  while (match && positionsOf(match).includes(position)) {
    if (match.structureId !== targets.source.structureId) return;
    const level = simpleLevel(view, match, position, donor);
    if (!level) return;
    if (visited.has(match.matchUpId)) return;
    plain = !ops.length && !level.waiting && match.matchUpStatus !== BYE;
    visited.add(match.matchUpId);
    const matchUpId = match.matchUpId;
    carrier ||= !!level.carrier;
    ops.push(releasePositions(match, new Set([position]), !!level.waiting));
    if (level.waiting) ops.push({ op: 'setSideExitProvenance', matchUpId, provenance: level.waiting });
    ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
    donor = matchUpId;
    match = indexed(view, match.winnerMatchUpId);
  }
  if (match && match.structureId !== targets.source.structureId && !unwoundClean(match, NONE)) return;
  return ops.length && !plain ? { ops, carrier } : undefined;
}

function releasePositions(match: HydratedMatchUp, positions: Set<number>, waiting = false): OutcomeOp {
  return {
    op: 'setMatchUpDrawPositions',
    matchUpId: match.matchUpId,
    drawPositions: positionsOf(match).filter((p) => !positions.has(p)),
    removedDrawPosition: [...positions][0],
    ...(waiting && { withdrawsPendingAward: true as const }),
  };
}

// A linked seat may still carry the loser's earlier exit. Check the
// donor and the label before giving the seat back.
function matchesLoserReceipt(
  view: OutcomeView,
  request: PlanArgs['request'],
  from: HydratedMatchUp,
  match: HydratedMatchUp,
  loserOnly: boolean,
) {
  const receipt = Object.values(match.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === from.matchUpId);
  if (!receipt) return true;
  const previous = loserOnly && withdrawsEarlierCarry(view, request) ? request.matchUpStatus : from.matchUpStatus;
  const label = receipt.previousMatchUpStatus;
  const status = carriedExitStatus(receipt);
  if (label === previous) return status === (previous === RETIRED ? WALKOVER : previous);
  // An omitted propagation flag can leave an earlier exit on the same
  // loser's seat. Only release the receipt on that player's actual side.
  const position = view.targets.loserTargetDrawPosition;
  const side = position && sideOf(match, position);
  return !!(
    !view.isTeam &&
    side &&
    match.sideExitProvenance?.[side] === receipt &&
    view.retainedReceiptKey?.(match, side) &&
    (label === RETIRED || label === DEFAULTED || label === WALKOVER) &&
    status === (label === RETIRED ? WALKOVER : label) &&
    (match.matchUpStatus === status || (loserOnly && match.matchUpStatus === BYE)) &&
    match.winningSide !== side
  );
}

// A counted first win can reserve a consolation bye one round on.
// Release that reservation if the new result leaves the winner eligible.
function deferFirstMatchBye(
  state: Withdrawal,
  view: OutcomeView,
  request: PlanArgs['request'],
  from: HydratedMatchUp,
  win: HydratedMatchUp,
) {
  if (
    !view.isTeam &&
    !view.line &&
    state.deferredByes &&
    !from.tieMatchUps &&
    from.roundNumber === 1 &&
    !win.winningSide &&
    win.matchUpStatus === TO_BE_PLAYED &&
    win.loserMatchUpId &&
    (!request.winningSide || isUnscoredOutcome({ matchUpStatus: request.matchUpStatus, score: request.score }))
  ) {
    const onward = winnerClaimEdge(state.draw, win);
    const held = onward?.targetMatchUps?.loserMatchUp;
    const seat = onward?.targetMatchUps?.loserTargetDrawPosition;
    // A simple clear is settled by the ordinary reservation pass.
    // A carried exit beside the advancing seat must be withdrawn with it.
    if (!request.winningSide && !indexed(view, held?.winnerMatchUpId)?.sideExitProvenance) return;
    if (
      onward?.targetLinks?.loserTargetLink?.linkCondition === FIRST_MATCHUP &&
      held &&
      seat &&
      claimAssignment(state.draw, held, seat)?.byeFromPropagation
    )
      state.deferredByes.push({ match: held, position: seat });
  }
}

function releaseFirstMatchBye(
  deferred: NonNullable<Withdrawal['deferredByes']>,
  view: OutcomeView,
  request: PlanArgs['request'],
  match: HydratedMatchUp,
  position: number,
) {
  if (position !== view.targets.loserTargetDrawPosition) return false;
  // The new double exit can use exactly the same bye. Releasing it
  // would temporarily take an award away from the opposite player.
  if (isDoubleExit(request.matchUpStatus) && indexed(view, match.winnerMatchUpId)?.winningSide)
    return doubleExitKeepsFirstMatchBye(view);
  deferred.push({ match, position });
  return true;
}

function releasedSeat(
  state: Withdrawal,
  view: OutcomeView,
  match: HydratedMatchUp,
  loserOnly: boolean,
  assigned: ReturnType<typeof claimAssignment>,
  participantId: string,
  sourceId: string,
) {
  // A declined consolation is already open when its result lapses.
  // There is no occupant or award to withdraw from the released seat.
  return (
    !loserOnly &&
    !view.isTeam &&
    !view.line &&
    assigned &&
    view.targets.loserTargetSeat?.free &&
    !assigned.disableLinks &&
    !assigned.qualifier &&
    !assigned.bye &&
    !assigned.participantId &&
    ((match.matchUpStatus === TO_BE_PLAYED && !match.sideExitProvenance) ||
      (!match.winningSide &&
        Object.values(match.sideExitProvenance ?? {}).some(
          (mark) =>
            mark.sourceMatchUpId &&
            mark.sourceMatchUpId !== sourceId &&
            carriedExitStatus(mark) === match.matchUpStatus,
        ))) &&
    unplayed(match) &&
    !state.draw.inContextDrawMatchUps.some(
      (m) => m.structureId === match.structureId && m.sides?.some((s) => s.participantId === participantId),
    )
  );
}

export function vacantAward(view: OutcomeView) {
  const { loserMatchUpId, loserTargetDrawPosition: position } = view.targets;
  const match = indexed(view, loserMatchUpId);
  if (
    match &&
    position &&
    !view.isTeam &&
    !view.line &&
    !match.winningSide &&
    !match.loserMatchUpId &&
    isRecordedHere(match) &&
    match.sides?.filter((s) => s.participantId).length === 1
  ) {
    const side = sideOf(match, position);
    return (
      !!side &&
      match.sideExitProvenance?.[side]?.sourceMatchUpId === match.matchUpId &&
      !!view.retainedReceiptKey?.(match, side)
    );
  }
  return (
    !!match?.winningSide &&
    !!position &&
    !match.loserMatchUpId &&
    unopposedAward(view, match) &&
    sideOf(match, position) === 3 - match.winningSide
  );
}

export function unopposedAward(view: OutcomeView, match: HydratedMatchUp, allowReasons = false) {
  const side = match.winningSide;
  if (
    !side ||
    view.isTeam ||
    view.line ||
    !unplayed(match, allowReasons) ||
    !match.sides?.some((s) => s.sideNumber !== side && s.participantId) ||
    match.sideExitProvenance ||
    (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED)
  )
    return false;
  const empty = match.sides?.find((s) => s.sideNumber === side);
  if (!empty || empty.participantId || empty.bye || empty.qualifier) return false;
  const next = indexed(view, match.winnerMatchUpId);
  return (
    !match.winnerMatchUpId ||
    (!!next &&
      !positionsOf(next).some((p) => match.drawPositions?.includes(p)) &&
      !Object.values(next.sideExitProvenance ?? {}).some((entry) => entry.sourceMatchUpId === match.matchUpId))
  );
}

function handPlacedBye(match: HydratedMatchUp, seat: ReturnType<typeof claimAssignment>) {
  return (
    match.matchUpStatus === BYE &&
    scoreless(match) &&
    !match.winningSide &&
    !!seat?.bye &&
    !seat.byeFromPropagation &&
    !seat.participantId &&
    !seat.disableLinks &&
    !seat.qualifier &&
    !seat.declinedMatchUpId &&
    !seat.declinedParticipantId
  );
}

// Position numbers identify the winner inside one structure. On a return through a
// link, the original position must also belong to the returning player.
function holdsPriorWinner(from: HydratedMatchUp, win: HydratedMatchUp, pos?: number, player?: string) {
  if (win.structureId !== from.structureId) return holdsPosition(win, player, pos);
  return !!pos && positionsOf(win).includes(pos);
}

function priorWinner(
  state: Withdrawal,
  { view, request }: Pick<PlanArgs, 'view' | 'request'>,
  from: HydratedMatchUp,
  loserOnly: boolean,
) {
  const { targets, existing } = view;
  const side = existing.winningSide as 1 | 2;
  const edges = winnerClaimEdge(state.draw, from)?.targetMatchUps;
  // An award for the empty side directs no winner. The single player
  // who lost here may still need withdrawing down the other link.
  const vacant = state.clearing && !!state.deferredByes && unopposedAward(view, from, true);
  const win = !loserOnly && !vacant && edges?.winnerMatchUp;
  let pos = sideDrawPosition(view, side);
  if (!edges) return false;
  // A played final sent both entrants to the same rematch. Take
  // them back together, provided the rematch is still unplayed.
  if (win && win.matchUpId === edges.loserMatchUp?.matchUpId && view.drawType === DOUBLE_ELIMINATION) {
    const players = win.sides?.map((s) => s.participantId) ?? [];
    if (
      players.length !== 2 ||
      !players[0] ||
      !players[1] ||
      players[0] === players[1] ||
      !players.every((id) => from.sides?.some((s) => s.participantId === id))
    )
      return false;
    return releaseDecider(state, from, win, true);
  }
  const player = targets.sideParticipantIds[side];
  if (win && win.structureId !== from.structureId) {
    // The winner already played here. Take back only the advance into this match.
    if (
      !player ||
      view.isTeam ||
      view.line ||
      !targets.winnerLink ||
      from.winnerMatchUpId !== win.matchUpId ||
      win.matchUpStatus !== TO_BE_PLAYED
    )
      return false;
    pos = crossStructurePosition(state.draw, from, win, player, {
      requirePriorMatch: true,
      allowEarned: !view.participants.requireForScoring,
    });
  }
  if (win) {
    // A walkover awarded to a qualifying place is held here until
    // the player arrives. There is no advance to take back yet.
    if (
      !player &&
      pos &&
      !view.line &&
      !view.isTeam &&
      !edges.loserMatchUp &&
      claimAssignment(state.draw, from, pos)?.qualifier &&
      !positionsOf(win).includes(pos)
    )
      return !isRecordedHere(win) && win.matchUpStatus === TO_BE_PLAYED;
    if (!holdsPriorWinner(from, win, pos, player)) return false;
    state.queue.push({ from, match: win, position: pos });
    deferFirstMatchBye(state, view, request, from, win);
  } else if (!vacant && !loserOnly && (from.winnerMatchUpId || targets.winnerLink)) return false;
  const match = edges.loserMatchUp;
  if (!match) return !from.loserMatchUpId;
  const position = edges.loserTargetDrawPosition;
  const participantId = targets.sideParticipantIds[side === 1 ? 2 : 1];
  // A BYE from a prior win can belong to the losing position alone.
  if (!loserOnly && state.deferredByes && firstMatchBye(view))
    return (
      !!position &&
      match.matchUpId === from.loserMatchUpId &&
      releaseFirstMatchBye(state.deferredByes, view, request, match, position)
    );
  if (!participantId) return unnamedLocalLoser(view);
  if (!position || match.matchUpId !== from.loserMatchUpId) return false;
  // When neither player can still lose a first match the reservation
  // belongs to the link. A different winner does not release it.
  if (
    !loserOnly &&
    !view.isTeam &&
    targets.loserLink?.linkCondition === FIRST_MATCHUP &&
    targets.priorWinsBefore[1] > 0 &&
    targets.priorWinsBefore[2] > 0 &&
    targets.loserTargetSeat?.bye &&
    targets.loserTargetSeat.byeFromPropagation &&
    position === targets.loserTargetDrawPosition
  )
    return true;
  return withdrawSeatedLoser(state, { view, request }, { from, match, position }, participantId, loserOnly);
}

function withdrawSeatedLoser(
  state: Withdrawal,
  { view, request }: Pick<PlanArgs, 'view' | 'request'>,
  { from, match, position }: Branch & { position: number },
  participantId: string,
  loserOnly: boolean,
) {
  const assigned = claimAssignment(state.draw, match, position);
  if (releasedSeat(state, view, match, loserOnly, assigned, participantId, from.matchUpId)) return true;
  // A hand-placed BYE can occupy the linked position. The losing player
  // then arrived opposite it. Only that player's assignment can leave.
  let held = position;
  if (assigned?.participantId !== participantId) {
    if (!state.deferredByes || view.isTeam || view.line || !handPlacedBye(match, assigned)) return false;
    const other = match.sides?.find((s) => s.participantId === participantId)?.drawPosition;
    if (!other)
      return (
        !match.sideExitProvenance &&
        (match.sides?.filter((s) => s.bye).length === 2 ||
          (state.clearing &&
            match.sides?.some((s) => s.participantId) &&
            !state.draw.inContextDrawMatchUps.some(
              (m) => m.structureId === match.structureId && m.sides?.some((s) => s.participantId === participantId),
            )) ||
          (view.targets.loserLink?.linkCondition === FIRST_MATCHUP &&
            !state.draw.inContextDrawMatchUps.some(
              (m) => m.structureId === match.structureId && m.sides?.some((s) => s.participantId === participantId),
            )))
      );
    if (claimAssignment(state.draw, match, other)?.participantId !== participantId) return false;
    held = other;
  }
  if (!matchesLoserReceipt(view, request, from, match, loserOnly)) return false;
  state.ops.push({ op: 'clearPosition', structureId: match.structureId, drawPosition: held, participantId });
  return releaseLoser(state, view, request, { from, match, position: held, linked: true });
}

function releaseLoser(
  state: Withdrawal,
  view: OutcomeView,
  request: PlanArgs['request'],
  feed: Branch & { position: number },
) {
  const { match } = feed;
  // A loss that arrived while the match was called off never sent
  // anyone on. Its withdrawal takes only its own pending receipt.
  if (
    state.clearing &&
    !match.winningSide &&
    (match.matchUpStatus === ABANDONED || match.matchUpStatus === CANCELLED)
  ) {
    const receipts = Object.values(match.sideExitProvenance ?? {});
    if (
      receipts.length === 1 &&
      receipts[0].sourceMatchUpId === feed.from.matchUpId &&
      carriedExitStatus(receipts[0])
    ) {
      state.ops.push(
        { op: 'setSideExitProvenance', matchUpId: match.matchUpId },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: match.matchUpId },
      );
      return true;
    }
  }
  // An unfinished, scoreless receiver has no winner to withdraw.
  if (
    !view.isTeam &&
    !view.line &&
    request.winningSide &&
    !match.winningSide &&
    !match.sideExitProvenance &&
    scoreless(match) &&
    (match.matchUpStatus === CANCELLED || match.matchUpStatus === INCOMPLETE || match.matchUpStatus === ABANDONED)
  )
    return true;
  // A BYE advanced the only player and their pending exit together.
  // Keep the seat advanced, but withdraw its receipt here and onward.
  if (
    state.clearWinner &&
    view.participants.requireForScoring &&
    match.matchUpStatus === BYE &&
    leavesWithPlayer(match, new Set([feed.position]))
  ) {
    state.queue.push({ ...feed, origin: match.matchUpId });
    return true;
  }
  // If the only player lost here to the vacant seat, the award ends
  // with that player. A replacement arrives in an open match.
  if (state.deferredByes && request.winningSide !== view.existing.winningSide && vacantAward(view)) {
    if (isRecordedHere(match)) state.ops.push({ op: 'setSideExitProvenance', matchUpId: match.matchUpId });
    state.ops.push({
      op: 'setMatchUpResult',
      matchUpId: match.matchUpId,
      matchUpStatus: TO_BE_PLAYED,
      removesWinningSide: true,
    });
    return true;
  }
  // Withdrawing the player who received an automatic award leaves a
  // pending exit opposite the same seat. That seat is still advanced.
  const reserved =
    !view.isTeam &&
    !view.line &&
    !!state.deferredByes &&
    request.matchUpStatus === TO_BE_PLAYED &&
    !!match.winningSide &&
    positionsOf(match).length === 1 &&
    !!emptyLoser(state.draw.inContextDrawMatchUps, match, true);
  state.queue.push({ ...feed, reserved });
  return true;
}

// A double exit supplied two loser BYEs, one directly and one through its
// award. Remove the advances from their meeting back to the final. The
// same arrival resolver will route the new loser through the open seats.
function priorByes(state: Withdrawal, view: OutcomeView, from: HydratedMatchUp, { own, indirect, award }: LiveAward) {
  if (!indirect) return false;
  const home = indexed(view, own.matchUpId);
  const other = indexed(view, indirect.matchUpId);
  const next = indexed(view, home?.winnerMatchUpId);
  const meeting = indexed(view, next?.winnerMatchUpId);
  const last = indexed(view, meeting?.winnerMatchUpId);
  if (!cleanByeHome(home) || !cleanByeHome(next) || !cleanByeHome(other) || !cleanByeHome(meeting) || !last)
    return false;
  const held = last.structureId === home.structureId;
  const final = held ? indexed(view, last.winnerMatchUpId) : last;
  if (!final || final.matchUpStatus !== BYE || !final.winnerMatchUpId || final.winnerMatchUpId !== final.loserMatchUpId)
    return false;
  if (held ? !cleanByeHome(last) || other.winnerMatchUpId !== meeting.matchUpId : other !== meeting) return false;
  state.queue.push({ from, match: award });
  for (const { structureId, drawPosition } of [own, indirect])
    state.ops.push({ op: 'withdrawBye', structureId, drawPosition });
  for (const [source, target] of [[home, next], [next, meeting], ...(held ? [[meeting, last]] : [])]) {
    const old = positionsOf(target);
    const keep = old.filter((p) => !positionsOf(source).includes(p));
    if (old.length !== 2 || keep.length !== 1 || !target.sides?.every((s) => s.bye)) return false;
    state.ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: target.matchUpId,
      drawPositions: keep,
      removedDrawPosition: old.find((p) => !keep.includes(p)),
    });
  }
  state.ops.push({ op: 'clearMatchUpBye', matchUpId: meeting.matchUpId, drawPosition: indirect.drawPosition });
  return final.matchUpId;
}

function canWithdrawWinner(
  source: HydratedMatchUp,
  winner: HydratedMatchUp,
  view: OutcomeView,
  reopening: boolean,
  bye: boolean,
) {
  const side = winner.winningSide;
  const award = side ? winner.sideExitProvenance?.[3 - side] : undefined;
  const ownAward =
    reopening &&
    // the reasons of the match itself leave with what it held
    (unplayed(source, true) || (!view.isTeam && source.matchUpStatus === DOUBLE_DEFAULT)) &&
    unplayed(winner, !view.isTeam) &&
    award?.sourceMatchUpId === source.matchUpId &&
    award.previousMatchUpStatus === source.matchUpStatus &&
    carriedExitStatus(award) === winner.matchUpStatus;
  return ownAward || (winner.structureId === source.structureId && !(bye && side));
}

// The two empty feeds of a double exit can meet again downstream.
// Only the exit issued by this match and its dependent advances leave.
function priorDouble(
  state: Withdrawal,
  source: HydratedMatchUp,
  { view, request }: Pick<PlanArgs, 'view' | 'request'>,
) {
  const ordinary = state.deferredByes && !view.line;
  // Relabelling retains the original award time and the seats it reserved.
  const reopening = ordinary && !isDoubleExit(request.matchUpStatus);
  if (reopening) state.crossed = new Set();
  const bye = !!view.draw.propagatesByeOnDoubleExit;
  const edges = winnerClaimEdge(state.draw, source)?.targetMatchUps;
  const winner = edges?.winnerMatchUp;
  const loser = edges?.loserMatchUp;
  const position = edges?.loserTargetDrawPosition;
  // A final can send only a loser. The opposite feeder's double exit
  // stays on the receiving match when that reservation is released.
  if (!winner) {
    if (
      !reopening ||
      view.isTeam ||
      source.winnerMatchUpId ||
      !loser ||
      !position ||
      loser.matchUpId !== source.loserMatchUpId ||
      !state.linkedRepeat ||
      !claimAssignment(state.draw, loser, position)?.byeFromPropagation
    )
      return false;
    state.replacedDouble = source.matchUpId;
    return releaseLinkedBye(state, loser, position, state.linkedRepeat);
  }
  const received = (target: HydratedMatchUp) =>
    Object.values(target.sideExitProvenance ?? {}).some(
      (entry) =>
        entry.sourceMatchUpId === source.matchUpId &&
        entry.previousMatchUpStatus === source.matchUpStatus &&
        carriedExitStatus(entry),
    );
  if (reopening && bye && winner.matchUpId === loser?.matchUpId && winner.matchUpStatus === BYE) {
    state.replacedDouble = source.matchUpId;
    return releaseDecider(state, source, winner);
  }
  if (!received(winner)) return false;
  state.replacedDouble = source.matchUpId;
  // With no loser seat there is only one advance to take back.
  // Its origin must be on the side opposite the awarded player.
  if (
    !loser &&
    !source.loserMatchUpId &&
    state.deferredByes &&
    canWithdrawWinner(source, winner, view, !!reopening, bye)
  ) {
    state.queue.push({ from: source, match: winner });
    return true;
  }
  // An exit from the last Backdraw round can have passed a BYE
  // into the closed final without any loser link of its own.
  if (!bye && !loser && !source.loserMatchUpId && winner.matchUpStatus === BYE) {
    const final = winnerClaimEdge(state.draw, winner)?.targetMatchUps.winnerMatchUp;
    if (
      !final?.winnerMatchUpId ||
      final.winnerMatchUpId !== final.loserMatchUpId ||
      !isDoubleExit(final.matchUpStatus) ||
      !received(final)
    )
      return false;
    state.queue.push({ from: source, match: winner });
    return true;
  }
  if (!loser || !position || loser.matchUpId !== source.loserMatchUpId) return false;
  if (winner.matchUpId === loser.matchUpId) return !bye && releaseDecider(state, source, winner);
  const fed = ordinary && (!!request.winningSide || (!view.isTeam && reopening)) && loser.hasFedDrawPosition;
  return withdrawDoubleFeeds(state, source, view, winner, loser, position, {
    // An unfinished result without points replaces the old source reasons
    // just as a clear does. Nothing was entered on the award itself.
    replacesDetails:
      request.matchUpStatus === TO_BE_PLAYED ||
      (!view.isTeam && !!request.winningSide) ||
      // A second award has its own advances. Leave that chain to the full unwind.
      (!view.isTeam &&
        (request.matchUpStatus === CANCELLED ||
          request.matchUpStatus === ABANDONED ||
          request.matchUpStatus === INCOMPLETE) &&
        !indexed(view, winner.winnerMatchUpId)?.winningSide &&
        scoreless(source)) ||
      (scoreless(source) && !!request.statusReasons?.input.submitted),
    openReplacement: !!reopening && !!request.winningSide && openSource(view),
    carries: received(loser),
    reopening: !!reopening,
    fed: !!fed,
  });
}

// The loser link still supplies the same bye when a double exit
// changes label. Two byes may exchange places, but once a player
// has come through, taking them back can undo a later award.
function advancesPlayer(view: OutcomeView, loser: HydratedMatchUp) {
  const visited = new Set<string>();
  let match: HydratedMatchUp | undefined = loser;
  while (match?.matchUpStatus === BYE && match.structureId === loser.structureId && !visited.has(match.matchUpId)) {
    visited.add(match.matchUpId);
    if (match.sides?.some((side) => side.participantId)) return true;
    if (match.sides?.filter((side) => side.bye).length !== 2) return false;
    match = indexed(view, match.winnerMatchUpId);
  }
  return false;
}

// A hand BYE can hold the source's receipt, or sit opposite a player
// supplied by the other feeder. The placement itself belongs to neither exit.
function independentBye(
  draw: ClaimDraw,
  source: HydratedMatchUp,
  loser: HydratedMatchUp,
  position: number,
  { view, carries, fed, player }: { view: OutcomeView; carries: boolean; fed: boolean; player?: string },
) {
  if (loser.matchUpStatus !== BYE) return false;
  if (view.isTeam) return handPlacedBye(loser, claimAssignment(draw, loser, position));
  // Clearing the other feeder can already have freed this position.
  // Only the advance on the winner link then belongs to the old result.
  if (!carries && !player)
    return openBesideBye(view, loser, fed) || handPlacedBye(loser, claimAssignment(draw, loser, position));
  if (!carries && source.sides?.some((s) => s.participantId === player)) return false;
  return positionsOf(loser).some((p) => {
    if ((p === position) !== carries) return false;
    const seat = claimAssignment(draw, loser, p);
    return seat?.bye && !seat.byeFromPropagation;
  });
}

function openBesideBye(view: OutcomeView, loser: HydratedMatchUp, fed: boolean) {
  const seat = view.targets.loserTargetSeat;
  return !fed && !view.isTeam && loser.matchUpStatus === BYE && !!seat?.free && seat.opponentBye;
}

// A team double exit may have passed straight through an independent
// BYE. Withdraw the receipt at the match that actually holds it.
function withdrawAtBye(
  state: Withdrawal,
  view: OutcomeView,
  source: HydratedMatchUp,
  winner: HydratedMatchUp,
  loser: HydratedMatchUp,
  carries: boolean,
) {
  state.queue.push({ from: source, match: winner });
  if (carries) {
    state.queue.push({ from: source, match: loser, linked: true });
    return;
  }
  const next = indexed(view, loser.winnerMatchUpId);
  if (
    next?.tieMatchUps &&
    Object.values(next.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === source.matchUpId)
  )
    state.queue.push({ from: source, match: next, linked: true });
}

// An unnamed winner can reach the last feed arm. Its number cannot
// cross into another structure. Both links still close the same rematch.
function unnamedReturn(
  draw: ClaimDraw,
  source: HydratedMatchUp,
  final: HydratedMatchUp,
  feeder: HydratedMatchUp,
  position: number,
) {
  if (final.winningSide || positionsOf(final).length) return false;
  const side = pendingExitSide(final);
  const peer = feeder.sides?.find((s) => s.drawPosition !== position);
  return (
    side &&
    final.sideExitProvenance?.[side]?.sourceMatchUpId === source.matchUpId &&
    peer?.drawPosition &&
    !peer.bye &&
    !peer.participantId &&
    earnedPosition(draw, feeder, peer.drawPosition)
  );
}

// Give back only advances that depend on the old result.
function withdrawDoubleFeeds(
  state: Withdrawal,
  source: HydratedMatchUp,
  view: OutcomeView,
  winner: HydratedMatchUp,
  loser: HydratedMatchUp,
  position: number,
  {
    carries,
    reopening,
    fed,
    replacesDetails,
    openReplacement,
  }: { openReplacement: boolean; carries: boolean; reopening: boolean; fed: boolean; replacesDetails: boolean },
) {
  const bye = view.draw.propagatesByeOnDoubleExit;
  const seat = claimAssignment(state.draw, loser, position);
  if (!seat || seat.qualifier || seat.disableLinks) return false;
  if (
    reopening &&
    independentBye(state.draw, source, loser, position, { view, carries, fed, player: seat.participantId })
  ) {
    withdrawAtBye(state, view, source, winner, loser, carries);
    return true;
  }
  if (seat.participantId) return false;
  state.linkedRepeat = new Map();
  // The last Backdraw feed arm can hold a propagated BYE beside a
  // pending exit even when ordinary loser seats take the exit itself.
  const returnsToFinal =
    loser.hasFedDrawPosition &&
    loser.winnerMatchUpId === winner.matchUpId &&
    winner.winnerMatchUpId &&
    winner.winnerMatchUpId === winner.loserMatchUpId;
  // The loser BYE can send the other player back to win the award.
  // On withdrawal the final loses that advance as well as the exit.
  let returned: number | undefined;
  if (
    (bye || (seat.bye && returnsToFinal && reopening)) &&
    winner.winningSide &&
    !liveWinnerAward(view, source, state.draw.drawDefinition, reopening && replacesDetails)
  ) {
    const receipt = winner.sideExitProvenance?.[3 - winner.winningSide];
    if (
      !reopening ||
      !returnsToFinal ||
      !cleanByeHome(loser) ||
      !unplayed(source, !view.isTeam) ||
      !unplayed(winner) ||
      positionsOf(winner).length !== 1 ||
      receipt?.sourceMatchUpId !== source.matchUpId ||
      receipt.previousMatchUpStatus !== source.matchUpStatus ||
      carriedExitStatus(receipt) !== winner.matchUpStatus
    )
      return false;
    const player = winner.sides?.find((s) => s.sideNumber === winner.winningSide)?.participantId;
    if (!player || !loser.sides?.some((s) => s.participantId === player)) return false;
    returned = crossStructurePosition(state.draw, loser, winner, player, { requirePriorMatch: true });
    if (!holdsPosition(winner, player, returned)) return false;
  }
  if (
    reopening &&
    returnsToFinal &&
    seat.bye &&
    !winner.winningSide &&
    isDoubleExit(winner.matchUpStatus) &&
    positionsOf(winner).length === 1
  ) {
    const [old] = positionsOf(winner);
    const peer = claimAssignment(state.draw, winner, old)?.participantId;
    if (
      !peer ||
      !loser.sides?.some((s) => s.participantId === peer) ||
      !Object.values(loser.sideExitProvenance ?? {}).some(
        (mark) =>
          mark.sourceMatchUpId &&
          carriedExitStatus(mark) &&
          Object.values(winner.sideExitProvenance ?? {}).some(
            (m) => m.sourceMatchUpId === mark.sourceMatchUpId && m.matchUpStatus === mark.matchUpStatus,
          ),
      )
    )
      return false;
    returned = old;
  }
  if (reopening && returnsToFinal && seat.bye && unnamedReturn(state.draw, source, winner, loser, position))
    state.crossed?.add(winner.matchUpId);
  state.queue.push({ from: source, match: winner, position: returned });
  if (reservedFirstMatchBye(view) && !carries) return true;
  if (
    !view.isTeam &&
    !view.line &&
    seat.bye &&
    seat.byeFromPropagation &&
    state.pairedBye === loser.matchUpId &&
    advancesPlayer(view, loser)
  )
    return true;
  // A feed arm takes a BYE even with propagation off. Re-enter
  // the winner and loser only after releasing that same seat.
  const firstMatchReservation = view.targets.loserLink?.linkCondition === FIRST_MATCHUP && reopening && !carries;
  if (bye || (seat.bye && (returnsToFinal || firstMatchReservation || (fed && !carries))))
    return !!seat.bye && !!seat.byeFromPropagation && releaseLinkedBye(state, loser, position, state.linkedRepeat);
  if (seat.bye || !carries) return openBesideBye(view, loser, fed);
  return withdrawLoserReceipt(state, { from: source, match: loser, position, linked: true }, openReplacement);
}

// On an open replacement, only the proved double-exit receipt leaves
// the called-off match. The incoming loser can already have a name.
function withdrawLoserReceipt(state: Withdrawal, feed: Branch, openReplacement: boolean) {
  const { match } = feed;
  if (
    openReplacement &&
    (match.matchUpStatus === ABANDONED || match.matchUpStatus === CANCELLED) &&
    !match.winningSide &&
    scoreless(match) &&
    Object.keys(match.sideExitProvenance ?? {}).length === 1
  ) {
    // The waiting exit can itself have reserved a BYE on the next loser link.
    if (!loserSettled(state, match)) return false;
    state.ops.push(
      { op: 'setSideExitProvenance', matchUpId: match.matchUpId },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: match.matchUpId },
    );
  } else state.queue.push(feed);
  return true;
}

function followWithdrawals(state: Withdrawal, final?: string) {
  while (state.queue.length || state.deferredByes?.length) {
    const feed = state.queue.shift();
    if (feed) {
      if (!followClaim(state, feed)) return false;
    } else {
      const bye = state.deferredByes?.shift();
      if (!bye || !state.linkedRepeat || !releaseLinkedBye(state, bye.match, bye.position, state.linkedRepeat))
        return false;
    }
  }
  if (final && !state.lost.has(final)) return false;
  return !state.crossed || [...state.crossed].every((id) => state.lost.has(id));
}

export function withdrawnClaims(
  { view, request, drawDefinition, write }: PlanArgs,
  mode?: 'loser-only' | 'held-loser' | 'linked-clear',
) {
  const loserOnly = mode === 'loser-only' || mode === 'held-loser';
  const linkedClear = mode === 'linked-clear';
  const { inContextDrawMatchUps, existing } = view;
  const source = indexed(view, request.matchUpId);
  const linkedOnly = loserOnly && view.drawType !== DOUBLE_ELIMINATION;
  if (!inContextDrawMatchUps || !drawDefinition || !source || (existing.hasSideExitProvenance && !linkedOnly))
    return undefined;
  const state: Withdrawal = { draw: { drawDefinition, inContextDrawMatchUps }, lost: new Map(), ops: [], queue: [] };
  state.clearing = write?.matchUpStatus === TO_BE_PLAYED && !write.winningSide;
  // A held winner does not hold the loser's exit. The linked
  // withdrawal keeps reservations and releases only automatic awards.
  const individualLoss = loserOnly && !view.isTeam && !view.line;
  if (linkedOnly || linkedClear || individualLoss) state.linkedRepeat = new Map();
  if (linkedClear) state.deferredByes = [];
  state.clearWinner =
    linkedClear && !view.isTeam && !view.line && !!existing.winningSide && request.matchUpStatus === TO_BE_PLAYED;
  if (mode === 'held-loser') state.replacedCarry = source.matchUpId;
  if (
    individualLoss &&
    (view.repeatedCarry?.next || (existing.matchUpStatus === RETIRED && view.targets.loserTargetSeat?.opponentBye))
  )
    state.repeatingLoss = true;
  if (
    view.draw.propagatesByeOnDoubleExit &&
    isDoubleExit(request.matchUpStatus) &&
    view.targets.loserMatchUpStatus === BYE
  )
    state.pairedBye = view.targets.loserMatchUpId;
  let final;
  if (existing.winningSide) {
    if (!priorWinner(state, { view, request }, source, loserOnly)) return undefined;
  } else if (
    isDoubleExit(existing.matchUpStatus) &&
    (linkedClear || view.drawType !== DOUBLE_ELIMINATION || !view.draw.propagatesByeOnDoubleExit)
  ) {
    if (!priorDouble(state, source, { view, request })) return undefined;
  } else {
    const award = liveWinnerAward(view, source, drawDefinition);
    final = award && priorByes(state, view, source, award);
    if (!final) return undefined;
  }
  if (!followWithdrawals(state, final)) return undefined;
  // During a replacement the surviving reasons must remain available to the new decision.
  const clearing =
    state.clearWinner ||
    (!view.isTeam && isDoubleExit(existing.matchUpStatus) && request.matchUpStatus === TO_BE_PLAYED);
  for (const loss of state.lost.values()) if (!removeClaims(view, loss, state.ops, clearing)) return undefined;
  return state.ops;
}
