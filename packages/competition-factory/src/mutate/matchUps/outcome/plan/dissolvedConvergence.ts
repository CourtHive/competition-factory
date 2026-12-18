import { unwoundOps, unwoundPath } from './unwindPath';
import { indexed, isSettleWrite } from './planShared';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/**
 * A double exit given a winner, where its produced exit had met another double exit's and made a double exit of their
 * next matchUp. The unwind leaves the other exit waiting there, and the winner is awarded it as they arrive, as a first
 * result's winner is. So the call is the unwind, then the result as a first entry on the draw the unwind leaves.
 *
 * Returns that draw read again, the unwind's ops, the matchUp written undecided (read for the entry, never written), and
 * the writes v1 makes after the entry. Undefined where the unwind dissolves no convergence, or its path ends at a third
 * double exit's waiting exit instead of the structure's last round: v1's.
 */
export function dissolvedConvergence(args: PlanArgs) {
  const { view, request, route, drawDefinition, rebuild, write } = args;
  if (route !== 'winner' || !write?.winningSide || !request.matchUpId || !rebuild) return undefined;
  if (!isDoubleExit(view.existing.matchUpStatus)) return undefined;
  const levels = unwoundPath(view, request.matchUpId, drawDefinition);
  if (!levels?.some(({ rederived }) => rederived)) return undefined;
  if (indexed(view, levels[levels.length - 1].matchUpId)?.winnerMatchUpId) return undefined;

  const { ops, reannounced, seatPrograms } = unwoundOps(view, request, route, drawDefinition);
  const released: OutcomeOp[] = reannounced.filter((op) => isSettleWrite(op));
  // the call's own loser seat freed beside a BYE sends its empty position on past it. The loser now arrives on that seat
  // and goes that way themselves, so the places ahead are left open for them
  const own = new Set(seatPrograms[0]);
  const ahead = reannounced.flatMap((op) =>
    own.has(op) && op.op === 'setMatchUpDrawPositions' && op.advancesThroughBye ? [op] : [],
  );
  const opened = ahead.map((op): OutcomeOp => ({
    ...op,
    drawPositions: op.drawPositions.filter((position) => position !== view.targets.loserTargetDrawPosition),
    advancesThroughBye: undefined,
  }));
  const handled = new Set<OutcomeOp>([...released, ...ahead]);

  const undecided: OutcomeOp = { op: 'setMatchUpResult', matchUpId: request.matchUpId, matchUpStatus: TO_BE_PLAYED };
  const removal = [...ops, ...released, ...opened];
  const after = rebuild([...removal, undecided], route);
  return after && { after, removal, undecided, deferred: reannounced.filter((op) => !handled.has(op)) };
}

/**
 * The entry's ops and what the unwind writes after them. v1's settle pass writes each dissolved convergence again as it
 * stands. One the entry awarded is left to the award: the winner may have changed sides as they were seated.
 */
export function enteredPastConvergence(entered: OutcomeOp[], deferred: OutcomeOp[]): OutcomeOp[] {
  const dissolved = new Set(deferred.flatMap((op) => (op.op === 'setMatchUpResult' ? [op.matchUpId] : [])));
  const written = new Set(entered.flatMap((op) => ('matchUpId' in op ? [op.matchUpId] : [])));
  return [
    ...entered.map((op): OutcomeOp =>
      op.op === 'setMatchUpResult' && dissolved.has(op.matchUpId) ? { ...op, retainedExitPlanned: true } : op,
    ),
    ...deferred.filter((op) => op.op !== 'setMatchUpResult' || !written.has(op.matchUpId)),
  ];
}
