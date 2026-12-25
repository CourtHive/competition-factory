import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** The two feeds can bring the same players back together in the Main final.
 * Count the opening loss when reading that final, before the Decider is
 * planned. The source result is written once by the enclosing program. */
export function withFirstWin(args: PlanArgs): PlanArgs {
  const { landing, request, write } = args;
  const matchUpId = request.matchUpId;
  const side = write?.winningSide;
  if (!landing || !matchUpId || (side !== 1 && side !== 2) || !write?.matchUpStatus) return args;
  const source: OutcomeOp = {
    op: 'setMatchUpResult',
    matchUpStatus: write.matchUpStatus,
    winningSide: side,
    matchUpId,
  };
  return {
    ...args,
    landing: (ops, id, status) => landing([source, ...ops], id, status),
  };
}
