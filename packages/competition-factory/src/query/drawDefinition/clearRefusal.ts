import { NO_VALID_ACTIONS, PROPAGATED_EXITS_DOWNSTREAM, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { isDoubleExit } from '@Validators/isExit';

// types
import type { MatchUp } from '@Types/tournamentTypes';
import type { ErrorType } from '@Constants/errorConditionConstants';

export type ClearRefusal = { context?: { blockingMatchUpId: string }; error: ErrorType };

/**
 * WHY A RESULT CANNOT BE CLEARED, asked by `matchUpActions` before it offers CLEAR_SCORE and by `setMatchUpStatus`
 * before it writes. This checks dependency on the winning path. When the winner stays, withdrawing
 * an award on the loser path can still be blocked by a result played on from that award. The action
 * checks that path in advance and the mutation checks the withdrawal on its projected draw.
 *
 * An entered result further on holds the clear, and is named. An exit that another match sent on, standing where this
 * match's loser goes, holds it with nothing to name. A match that decided nobody has sent nothing on, so nothing further
 * on depends on it.
 */
export function clearRefusal({
  remainingWinner,
  blockingMatchUpId,
  activeDownstream,
  propagatedExit,
  matchUp,
}: {
  remainingWinner?: number;
  matchUp: Pick<MatchUp, 'matchUpStatus' | 'winningSide'>;
  /** the answer of the walk made for a clear (`getTargetsDownstream`, `clearing`) */
  activeDownstream?: boolean;
  blockingMatchUpId?: string;
  /** `hasPropagatedExitDownstream` */
  propagatedExit?: boolean;
}): ClearRefusal | undefined {
  if (remainingWinner && remainingWinner === matchUp.winningSide) return;
  const decided = !!matchUp.winningSide || isDoubleExit(matchUp.matchUpStatus);
  if (!decided || (!activeDownstream && !propagatedExit)) return undefined;
  if (blockingMatchUpId) return { error: RESULTS_DOWNSTREAM, context: { blockingMatchUpId } };
  return { error: propagatedExit ? PROPAGATED_EXITS_DOWNSTREAM : NO_VALID_ACTIONS };
}
