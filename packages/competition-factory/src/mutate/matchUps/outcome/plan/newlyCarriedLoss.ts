import { bareResultRequest, propagatesSingleExit, reentersWinner } from './planShared';
import { refreshWinnerReceipts } from './directionOps';

// constants and types
import { COMPLETED } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';

/** A played win is changed to an exit. The same two players own the
 * same seats, but the loser can no longer play the linked match. */
export function newlyCarriedLoss(args: PlanArgs) {
  const { request, view, route, write } = args;
  if (view.isTeam || view.matchUpTieId || !reentersWinner(view, route, write)) return;
  if (view.group || view.draw.tallied || view.draw.winRatio || !view.draw.storesEdges) return;
  if (view.existing.matchUpStatus !== COMPLETED || view.existing.hasSideExitProvenance || view.existing.carriedExit)
    return;
  if (!view.targets.loserTargetSeat?.participantId || !propagatesSingleExit(request) || !bareResultRequest(request))
    return;
  return refreshWinnerReceipts(args);
}
