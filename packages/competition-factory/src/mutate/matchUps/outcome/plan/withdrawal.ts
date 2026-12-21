import { claimAssignment, holdsPosition, winnerClaimEdge, type ClaimDraw } from './placementClaims';
import { cleanByeHome, indexed, positionsOf, scoreless, sideDrawPosition } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { liveWinnerAward, type LiveAward } from './awardedWinner';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import { BYE, DEAD_RUBBER, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeView, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

type Loss = { match: HydratedMatchUp; positions: Set<number>; sources: Set<string> };
type Branch = { from: HydratedMatchUp; match: HydratedMatchUp; position?: number; linked?: boolean; origin?: string };
type Withdrawal = { draw: ClaimDraw; lost: Map<string, Loss>; ops: OutcomeOp[]; queue: Branch[] };

const unplayed = (m: HydratedMatchUp) => scoreless(m) && !holdsReasons(m) && !m.collectionId;

// Both edges of the final point here. Only the old champion and a propagated
// vacancy can be taken back. A scored Decider is never part of a withdrawal.
function releaseDecider({ draw, ops }: Withdrawal, final: HydratedMatchUp, match: HydratedMatchUp) {
  const { matchUpId, structureId, matchUpStatus } = match;
  if (!unplayed(match) || match.winningSide || match.sideExitProvenance) return false;
  if (match.winnerMatchUpId || match.loserMatchUpId) return false;
  if (matchUpStatus !== TO_BE_PLAYED && matchUpStatus !== DEAD_RUBBER && matchUpStatus !== BYE) return false;
  const winner = final.winningSide;
  const champion = final.sides?.find((s) => (winner ? s.sideNumber === winner : !!s.participantId))?.participantId;
  for (const drawPosition of positionsOf(match)) {
    const seat = claimAssignment(draw, match, drawPosition);
    if (!seat || seat.qualifier) return false;
    if (seat.participantId) {
      if (
        seat.participantId !== champion &&
        !(matchUpStatus === DEAD_RUBBER && final.sides?.some((s) => s.participantId === seat.participantId))
      )
        return false;
      ops.push({ op: 'clearPosition', structureId, drawPosition, participantId: seat.participantId });
    }
    if (seat.bye && (!seat.byeFromPropagation || matchUpStatus !== BYE)) return false;
  }
  if (matchUpStatus === DEAD_RUBBER)
    ops.push({ op: 'setMatchUpResult', matchUpId, matchUpStatus: TO_BE_PLAYED, initializesScore: true });
  return true;
}

// A pending exit can advance the opposite empty seat. The seat remains
// in the receiver, but its reservation in the next round must disappear.
function priorAdvance(draw: ClaimDraw, { match, position }: Branch, next: HydratedMatchUp) {
  if (match.matchUpStatus === BYE) return position;
  if (match.winningSide) return match.sides?.find((s) => s.sideNumber === match.winningSide)?.drawPosition;
  if (isDoubleExit(match.matchUpStatus) || next.structureId !== match.structureId) return;
  return positionsOf(match).find((p) => {
    const seat = claimAssignment(draw, match, p);
    return positionsOf(next).includes(p) && seat && !seat.participantId && !seat.bye && !seat.qualifier;
  });
}

function followAward(state: Withdrawal, feed: Branch, loss: Loss) {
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
  let position = priorAdvance(draw, feed, next);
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
  state.queue.push({ from: match, match: next, position, origin: donor });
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
  if (loss.sources.has(from.matchUpId)) return false;
  loss.sources.add(from.matchUpId);
  if (origin) loss.sources.add(origin);
  if (position && !linked) loss.positions.add(position);
  if (previous) return true;
  if (!unplayed(match) || !automatic(match)) return false;
  state.lost.set(id, loss);
  return match.matchUpStatus === TO_BE_PLAYED || !match.winnerMatchUpId || followAward(state, feed, loss);
}

// Withdraw once per receiver, after the two paths have met. The opposite
// receipt stays keyed by its feeder, independently of this request's flags.
function removeClaims(view: OutcomeView, { match, positions, sources }: Loss, ops: OutcomeOp[]) {
  const { matchUpId, matchUpStatus, sideExitProvenance: receipts } = match;
  if (positions.size) {
    const drawPositions = positionsOf(match).filter((p) => !positions.has(p));
    ops.push({ op: 'setMatchUpDrawPositions', matchUpId, drawPositions, removedDrawPosition: [...positions][0] });
  }
  if (!receipts) return true;
  const kept = Object.entries(receipts).filter(
    ([, entry]) => carriedExitStatus(entry) && !sources.has(entry.sourceMatchUpId ?? ''),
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
  if (key) ops.push({ op: 'setSideExitProvenance', matchUpId, provenance: { [key]: entry } });
  else if (matchUpStatus === BYE) ops.push({ op: 'setSideExitProvenance', matchUpId });
  ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
  return true;
}

function priorWinner(state: Withdrawal, view: OutcomeView, from: HydratedMatchUp, loserOnly: boolean) {
  const { targets, existing } = view;
  const side = existing.winningSide as 1 | 2;
  const edges = winnerClaimEdge(state.draw, from)?.targetMatchUps;
  const win = edges?.winnerMatchUp;
  const pos = sideDrawPosition(view, side);
  if (!loserOnly) {
    if (!win || win.structureId !== from.structureId || !holdsPosition(win, targets.sideParticipantIds[side], pos))
      return false;
    state.queue.push({ from, match: win, position: pos });
  }
  const match = edges?.loserMatchUp;
  if (!match) return !from.loserMatchUpId;
  const position = edges.loserTargetDrawPosition;
  const participantId = targets.sideParticipantIds[side === 1 ? 2 : 1];
  if (!position || !participantId || match.matchUpId !== from.loserMatchUpId) return false;
  if (claimAssignment(state.draw, match, position)?.participantId !== participantId) return false;
  // The linked seat can carry the old loser's exit. Its status belongs
  // to the old result, independently of the new propagation request.
  const receipt = Object.values(match.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === from.matchUpId);
  const status = from.matchUpStatus === RETIRED ? WALKOVER : from.matchUpStatus;
  if (receipt && (receipt.previousMatchUpStatus !== from.matchUpStatus || carriedExitStatus(receipt) !== status))
    return false;
  state.ops.push({ op: 'clearPosition', structureId: match.structureId, drawPosition: position, participantId });
  state.queue.push({ from, match, position, linked: true });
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

export function withdrawnClaims({ view, request, drawDefinition }: PlanArgs, loserOnly = false) {
  const { inContextDrawMatchUps, existing } = view;
  const source = indexed(view, request.matchUpId);
  if (!inContextDrawMatchUps || !drawDefinition || !source || existing.hasSideExitProvenance) return undefined;
  const state: Withdrawal = { draw: { drawDefinition, inContextDrawMatchUps }, lost: new Map(), ops: [], queue: [] };
  let final;
  if (existing.winningSide) {
    if (!priorWinner(state, view, source, loserOnly)) return undefined;
  } else {
    const award = liveWinnerAward(view, source, drawDefinition);
    final = award && priorByes(state, view, source, award);
    if (!final) return undefined;
  }
  while (state.queue.length) if (!followClaim(state, state.queue.shift()!)) return undefined;
  if (final && !state.lost.has(final)) return undefined;
  for (const loss of state.lost.values()) if (!removeClaims(view, loss, state.ops)) return undefined;
  return state.ops;
}
