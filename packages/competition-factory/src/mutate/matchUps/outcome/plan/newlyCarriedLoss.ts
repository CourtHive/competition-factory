import {
  SINGLE_EXITS,
  bareResultRequest,
  propagatesSingleExit,
  reentersWinner,
  relabelsWhereWinnerStands,
} from './planShared';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { refreshWinnerReceipts } from './directionOps';

// constants and types
import { COMPLETED, RETIRED } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';

/** A played win is changed to an exit. The same two players own the
 * same seats, but the loser can no longer play the linked match. */
export function newlyCarriedLoss(args: PlanArgs) {
  const { request, view, route, write } = args;
  // only where the winner has played on: the winner's path stays, the loser's exit goes on
  const playedOn = view.isTeam && relabelsWhereWinnerStands(view, route, write);
  if (view.matchUpTieId || !(playedOn || (!view.isTeam && reentersWinner(view, route, write)))) return;
  if (view.group || view.draw.tallied || view.draw.winRatio || !view.draw.storesEdges) return;
  const { matchUpStatus, hasSideExitProvenance, carriedExit } = view.existing;
  // A retirement can leave the loser in play, just like a completed
  // result. A later exit can be the first one sent down this link.
  const uncarried = (view.isTeam ? SINGLE_EXITS.has(matchUpStatus) : matchUpStatus === RETIRED) && !carriesFrom(args);
  if ((matchUpStatus !== COMPLETED && !uncarried) || hasSideExitProvenance || carriedExit) return;
  if (!view.targets.loserTargetSeat?.participantId || !propagatesSingleExit(request) || !bareResultRequest(request))
    return;
  return refreshWinnerReceipts(args);
}

const carriesFrom = ({ view, request }: PlanArgs) =>
  !!view.inContextDrawMatchUps?.some((matchUp) => exitCarriedFrom({ sourceMatchUpId: request.matchUpId, matchUp }));
