import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { publishedRemoval } from './dissolvedConvergence';
import { clearedLoserByes } from './directionOps';
import { isDoubleExit } from '@Validators/isExit';
import { CLEAR_SCORE, indexed, positionsOf } from './planShared';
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

export function clearedMeeting(args: PlanArgs, removed: OutcomeOp[]) {
  const after = afterClear(args, removed);
  if (!after) return;
  const { view } = args;
  const byes = clearedLoserByes(after, view);
  if (!byes) return;
  // A lone terminal BYE releases no advance. Where two BYEs met,
  // the freed seat can pass the other BYE and stop at the next match.
  if (!byes.length) {
    for (const op of removed) {
      if (op.op !== 'withdrawBye') continue;
      const seats = view.inContextDrawMatchUps?.filter(
        (m) => m.structureId === op.structureId && positionsOf(m).includes(op.drawPosition),
      );
      if (!seats?.length || seats.some((m) => m.matchUpStatus !== BYE || m.loserMatchUpId)) return;
      if (seats.length === 1 && positionsOf(seats[0]).length === 1 && !seats[0].winnerMatchUpId) continue;
      if (view.isTeam) return;
      const held = after.view.inContextDrawMatchUps?.filter(
        (m) => m.structureId === op.structureId && positionsOf(m).includes(op.drawPosition),
      );
      if (held?.length !== 2) return;
      const bye = held.find((m) => m.matchUpStatus === BYE);
      const open = held.find((m) => m.matchUpStatus === TO_BE_PLAYED);
      if (!bye || !open || bye.winnerMatchUpId !== open.matchUpId || open.winningSide || open.loserMatchUpId) return;
      const next = indexed(after.view, open.winnerMatchUpId);
      if (
        !next ||
        next.structureId !== op.structureId ||
        next.matchUpStatus !== TO_BE_PLAYED ||
        next.winningSide ||
        positionsOf(next).some((p) => positionsOf(open).includes(p))
      )
        return;
    }
  }
  // Two BYEs can already have reserved either position in their next match.
  // Reapplying the BYE does not authorize swapping that reservation.
  const restored = new Set(byes.flatMap((op) => (op.op === 'setMatchUpBye' ? [op.matchUpId] : [])));
  if (removed.some((op) => op.op === 'setMatchUpDrawPositions' && op.removedDrawPosition && restored.has(op.matchUpId)))
    return;
  return [...publishedRemoval(view, removed, byes), ...byes];
}
