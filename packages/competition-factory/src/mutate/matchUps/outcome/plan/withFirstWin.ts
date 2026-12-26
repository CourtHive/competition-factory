import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** The two feeds can bring the same players back together in the Main final.
 * Read the opening winner both when identifying the returning player's
 * receipt and when deciding whether another match is due. The enclosing
 * program writes the source result once. */
export function withFirstWin(args: PlanArgs): PlanArgs {
  const { project, landing, request, write } = args;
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
    project: project && ((ops) => project([source, ...ops])),
    landing: (ops, id, status) => landing([source, ...ops], id, status),
  };
}
