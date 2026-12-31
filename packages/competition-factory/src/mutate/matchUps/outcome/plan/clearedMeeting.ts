import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE, indexed, positionsOf } from './planShared';
import { publishedRemoval } from './dissolvedConvergence';
import { clearedLoserByes } from './directionOps';
import { isDoubleExit } from '@Validators/isExit';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

export function afterClear(args: PlanArgs, removed: OutcomeOp[]) {
  const { view, request } = args;
  if (view.line || (!isDoubleExit(view.existing.matchUpStatus) && !view.existing.winningSide) || !request.matchUpId)
    return;
  const prefix: OutcomeOp[] = [
    ...removed,
    {
      op: 'setMatchUpResult',
      matchUpId: request.matchUpId,
      matchUpStatus: TO_BE_PLAYED,
      removesWinningSide: true,
      initializesScore: true,
    },
  ];
  const after = args.rebuild?.(prefix, CLEAR_SCORE);
  if (!after?.view.drawDefinition) return;
  const rebuilt: PlanArgs = {
    ...args,
    ...after,
    drawDefinition: after.view.drawDefinition,
    project: (ops) => args.project?.([...prefix, ...ops]),
    landing: (ops, id, status) => args.landing?.([...prefix, ...ops], id, status),
  };
  return rebuilt;
}

// The meeting sent a BYE to the loser's seat. After a clear the
// unfilled seat still advances through every opposite BYE. It can
// stop at an ordinary match, even where that match has its own links.
function passesByes(
  after: PlanArgs,
  seats: HydratedMatchUp[],
  pending: HydratedMatchUp,
  position: number,
  removed: OutcomeOp[],
) {
  if (pending.winningSide || !isRecordedHere(pending)) return false;
  let id = pending.loserMatchUpId;
  const remaining = new Map(seats.map((m) => [m.matchUpId, m]));
  while (remaining.size) {
    if (!id) return false;
    const prior = remaining.get(id);
    remaining.delete(id);
    const now = indexed(after.view, id);
    if (
      !prior ||
      !now ||
      now.winningSide ||
      now.sideExitProvenance ||
      !now.sides?.some((s) => s.drawPosition === position && !s.bye && !s.participantId && !s.qualifier)
    )
      return false;
    if (now.matchUpStatus === TO_BE_PLAYED) {
      if (
        remaining.size ||
        prior.matchUpId === pending.loserMatchUpId ||
        !removed.some((op) => op.op === 'clearMatchUpBye' && op.matchUpId === id && op.drawPosition === position)
      )
        return false;
      return !now.winnerMatchUpId || stopsHere(after, now);
    }
    if (
      now.matchUpStatus !== BYE ||
      !prior.sides?.every((s) => s.bye) ||
      !now.sides.some((s) => s.drawPosition !== position && s.bye)
    )
      return false;
    if (!now.winnerMatchUpId) return !now.loserMatchUpId && !remaining.size;
    id = now.winnerMatchUpId;
  }
  return false;
}

function stopsHere(after: PlanArgs, open: HydratedMatchUp) {
  const next = indexed(after.view, open.winnerMatchUpId);
  return (
    !!next &&
    next.structureId === open.structureId &&
    next.matchUpStatus === TO_BE_PLAYED &&
    !next.winningSide &&
    !positionsOf(next).some((p) => positionsOf(open).includes(p))
  );
}

export function clearedMeeting(args: PlanArgs, removed: OutcomeOp[]) {
  const after = afterClear(args, removed);
  if (!after) return;
  const { view } = args;
  const byes = clearedLoserByes(after, view);
  if (!byes) return;
  const pending =
    !view.isTeam &&
    !view.line &&
    !view.teamsAsPlayers &&
    view.participants.requireForScoring &&
    view.existing.winningSide &&
    indexed(after.view, view.targets.loserMatchUpId);
  // A lone terminal BYE releases no advance. Where two BYEs met,
  // the freed seat can pass the other BYE and stop at the next match.
  const released =
    byes.length > 0 ||
    removed.every((op) => {
      if (op.op !== 'withdrawBye') return true;
      const seats = view.inContextDrawMatchUps?.filter(
        (m) => m.structureId === op.structureId && positionsOf(m).includes(op.drawPosition),
      );
      if (!seats?.length || seats.some((m) => m.matchUpStatus !== BYE)) return false;
      // When a winner is cleared the same seat can remain advanced
      // through another BYE. The last match must have released it.
      if (!view.isTeam && view.existing.winningSide) {
        const end = seats.find(
          (m) =>
            !m.loserMatchUpId &&
            removed.some(
              (step) =>
                step.op === 'clearMatchUpBye' &&
                step.matchUpId === m.matchUpId &&
                step.drawPosition === op.drawPosition,
            ),
        );
        if (
          end &&
          seats.every(
            (m) =>
              m === end ||
              (m.winnerMatchUpId === end.matchUpId && indexed(after.view, m.matchUpId)?.matchUpStatus === BYE),
          )
        )
          return true;
      }
      // The other feeder can have left a pending exit behind this
      // BYE. Its player now waits here, with no award or advance.
      const waiting = seats.map((m) => indexed(after.view, m.matchUpId)).find((m) => m?.matchUpStatus !== BYE);
      if (
        waiting &&
        !view.isTeam &&
        !view.line &&
        !waiting.winningSide &&
        waiting.sideExitProvenance &&
        seats.every(
          (m) =>
            m.matchUpId === waiting.matchUpId ||
            (m.winnerMatchUpId === waiting.matchUpId && indexed(after.view, m.matchUpId)?.matchUpStatus === BYE),
        ) &&
        Object.keys(waiting.sideExitProvenance).length === 1 &&
        (waiting.sides?.some((s) => s.participantId && s.drawPosition !== op.drawPosition) ||
          isDoubleExit(Object.values(waiting.sideExitProvenance)[0].previousMatchUpStatus)) &&
        removed.some(
          (step) =>
            step.op === 'clearMatchUpBye' &&
            step.matchUpId === waiting.matchUpId &&
            step.drawPosition === op.drawPosition &&
            step.rederived?.matchUpStatus === waiting.matchUpStatus,
        )
      )
        return true;
      if (pending && passesByes(after, seats, pending, op.drawPosition, removed)) return true;
      // A withdrawn reservation can itself have reserved the empty
      // loser seat on the next link. Both must have been released.
      if (
        seats.some(
          (m) =>
            m.loserMatchUpId &&
            (view.isTeam ||
              view.line ||
              !removed.some((step) => step.op === 'clearMatchUpBye' && step.matchUpId === m.loserMatchUpId)),
        )
      )
        return false;
      if (seats.length === 1 && positionsOf(seats[0]).length === 1 && !seats[0].winnerMatchUpId) return true;
      if (view.isTeam) return false;
      const held = after.view.inContextDrawMatchUps?.filter(
        (m) => m.structureId === op.structureId && positionsOf(m).includes(op.drawPosition),
      );
      if (
        held?.length === 1 &&
        held[0].matchUpStatus === TO_BE_PLAYED &&
        !held[0].winningSide &&
        !held[0].sideExitProvenance &&
        seats.length === 1 &&
        removed.some(
          (step) =>
            step.op === 'clearMatchUpBye' &&
            step.matchUpId === held[0].matchUpId &&
            step.drawPosition === op.drawPosition,
        )
      )
        return true;
      // One of two terminal BYEs is now an open seat. The opposite
      // BYE still stands and there is no further seat to withdraw.
      if (
        seats.length === 1 &&
        held?.length === 1 &&
        !held[0].winnerMatchUpId &&
        held[0].matchUpStatus === BYE &&
        !held[0].winningSide &&
        held[0].sides?.some((side) => side.bye && side.drawPosition !== op.drawPosition)
      )
        return true;
      if (held?.length !== 2) return false;
      const bye = held.find((m) => m.matchUpStatus === BYE);
      const open = held.find((m) => m.matchUpStatus === TO_BE_PLAYED);
      if (!bye || !open || bye.winnerMatchUpId !== open.matchUpId || open.winningSide || open.loserMatchUpId)
        return false;
      return stopsHere(after, open);
    });
  if (!released) return;
  // Two BYEs can already have reserved either position in their next match.
  // Reapplying the BYE does not authorize swapping that reservation.
  const restored = new Set(byes.flatMap((op) => (op.op === 'setMatchUpBye' ? [op.matchUpId] : [])));
  const changes = removed.filter(
    (op) => op.op !== 'setMatchUpDrawPositions' || !op.removedDrawPosition || !restored.has(op.matchUpId),
  );
  if (changes.length !== removed.length && view.isTeam) return;
  return [...publishedRemoval(view, changes, byes), ...byes];
}
