import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { publishedRemoval } from './dissolvedConvergence';
import { clearedLoserByes } from './directionOps';
import { isDoubleExit } from '@Validators/isExit';
import { CLEAR_SCORE, positionsOf } from './planShared';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

export function afterClear(args: PlanArgs, removed: OutcomeOp[]) {
  const { view, request } = args;
  if (
    view.isTeam ||
    view.line ||
    (!isDoubleExit(view.existing.matchUpStatus) && !view.existing.winningSide) ||
    !request.matchUpId
  )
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
  // A lone BYE at the end of a path has no advance to take back.
  // A further link can still have a reservation or a notice of its own.
  if (!byes.length) {
    for (const op of removed) {
      if (op.op !== 'withdrawBye') continue;
      const seats = view.inContextDrawMatchUps?.filter(
        (m) => m.structureId === op.structureId && positionsOf(m).includes(op.drawPosition),
      );
      if (seats?.length !== 1) return;
      const [seat] = seats;
      if (seat.matchUpStatus !== BYE || positionsOf(seat).length !== 1 || seat.winnerMatchUpId || seat.loserMatchUpId)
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
