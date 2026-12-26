import { noScoreSubmitted } from '../noScoreSubmitted';
import { indexed, DOUBLE_EXIT } from './planShared';
import { isDoubleExit } from '@Validators/isExit';

import { DEAD_RUBBER, TO_BE_PLAYED, WALKOVER, DEFAULTED } from '@Constants/matchUpStatusConstants';
import type { OutcomePlan, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

function supportsNotes({ view, request, route }: PlanArgs): boolean {
  return (
    route === DOUBLE_EXIT &&
    !view.isTeam &&
    !view.line &&
    !view.matchUpTieId &&
    isDoubleExit(request.matchUpStatus) &&
    noScoreSubmitted(request.score) &&
    noScoreSubmitted(view.existing.score) &&
    !request.statusReasons?.input.submitted &&
    !request.carries?.schedule &&
    !request.matchUpFormat
  );
}

// A first double exit can write one pending exit. A closed final has
// two incoming paths but only one rematch. The BYE that carries an
// exit between them gets a receipt, never the operator's note.
export function notedDoubleExit(args: PlanArgs, plan: (args: PlanArgs) => OutcomePlan): OutcomePlan | undefined {
  const { view, request } = args;
  const notes = request.carries?.notes;
  if (!notes || typeof notes !== 'string' || !request.matchUpId || !supportsNotes(args)) return;
  const next = indexed(view, view.targets.winnerMatchUpId);
  const rematch =
    next?.winnerMatchUpId && next.winnerMatchUpId === next.loserMatchUpId
      ? indexed(view, next.winnerMatchUpId)
      : undefined;
  const relabel = isDoubleExit(view.existing.matchUpStatus);
  if (relabel) {
    if (
      view.existing.matchUpStatus === request.matchUpStatus ||
      !isDoubleExit(next?.matchUpStatus) ||
      rematch?.matchUpStatus !== DEAD_RUBBER
    )
      return;
  } else if (view.existing.matchUpStatus !== TO_BE_PLAYED || view.targets.loserMatchUpId || view.targets.loserLink)
    return;
  const result = plan({
    ...args,
    request: { ...request, score: undefined, carries: undefined },
    recordWhole: undefined,
  });
  if (!result.ops) return;
  const ops: OutcomeOp[] = [];
  const written = new Set<string>();
  for (const op of result.ops) {
    if (op.op !== 'setMatchUpResult') {
      ops.push(op);
      continue;
    }
    const { matchUpId, matchUpStatus } = op;
    if (matchUpId === next?.matchUpId) {
      if (
        !relabel &&
        (next.matchUpStatus !== TO_BE_PLAYED ||
          op.winningSide ||
          (matchUpStatus !== WALKOVER && matchUpStatus !== DEFAULTED))
      )
        return;
      // Relabelling never reopened the final. Withdraw the old
      // receipts under the standing status to preserve its score time.
      if (relabel && matchUpStatus === TO_BE_PLAYED) {
        if (!next.matchUpStatus || !op.withdrawsCarry) return;
        ops.push({ ...op, matchUpStatus: next.matchUpStatus });
        continue;
      }
    } else if (matchUpId !== request.matchUpId && (!relabel || matchUpId !== rematch?.matchUpId)) return;
    written.add(matchUpId);
    ops.push({ ...op, notes });
  }
  if (!written.has(request.matchUpId) || (relabel && written.size !== 3) || args.settles?.(ops)) return;
  return { ...result, ops };
}
