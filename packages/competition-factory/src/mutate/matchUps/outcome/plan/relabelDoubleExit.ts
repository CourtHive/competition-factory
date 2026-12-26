import { producedExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { bareResultRequest, DOUBLE_EXIT, indexed, scoreless } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { holdsReasons } from '../reasons';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

/** A double exit has no winning side to withdraw. Both of its feeds
 * still depend on the old status and must be released before re-entry. */
export function relabelsDoubleExit(args: PlanArgs) {
  const { view } = args;
  // An earlier winner may already have reserved the consolation BYE.
  // Re-entering a later round cannot take ownership of that reservation.
  if (view.targets.loserLink?.linkCondition === FIRST_MATCHUP && view.targets.source.roundNumber !== 1) return false;
  return replacesDoubleExit(args);
}

function replacesDoubleExit({ view, request, write }: PlanArgs) {
  return (
    !view.line &&
    !view.existing.winningSide &&
    isDoubleExit(view.existing.matchUpStatus) &&
    isDoubleExit(request.matchUpStatus) &&
    write?.matchUpStatus === request.matchUpStatus &&
    request.matchUpStatus !== view.existing.matchUpStatus &&
    // a double default can bring the points that were played
    bareResultRequest({ ...request, score: undefined })
  );
}

/** A relabel sends no new player along either link. Keep any existing
 * loser BYE and change only the exit or award owed by the winner link. */
export function relabelledAward(args: PlanArgs): OutcomeOp[] | undefined {
  const { view, request, route } = args;
  if (route !== DOUBLE_EXIT || view.isTeam || !view.drawDefinition || !replacesDoubleExit(args)) return;
  const { existing, targets } = view;
  if (
    view.activeDownstream ||
    view.group ||
    !view.draw.storesEdges ||
    existing.hasSideExitProvenance ||
    existing.carriedExit
  )
    return;
  const seat = targets.loserTargetSeat;
  const feedsLoser = targets.loserMatchUpId || targets.loserLink;
  if (feedsLoser && (targets.loserMatchUpStatus !== BYE || !seat?.bye || !seat.byeFromPropagation)) return;
  const source = indexed(view, request.matchUpId);
  const next = indexed(view, targets.winnerMatchUpId);
  if (!source || !scoreless(source) || holdsReasons(source)) return;
  if (!targets.winnerMatchUpId && !targets.winnerLink && !feedsLoser) return [];
  if (!next || !scoreless(next) || holdsReasons(next)) return;
  // A second award may itself hold a receipt naming the old result.
  if (next.winningSide && seat?.opponentBye) return;
  if (!feedsLoser && (next.loserMatchUpId || indexed(view, next.winnerMatchUpId)?.sideExitProvenance)) return;
  const previous = producedExitStatus(existing.matchUpStatus);
  const matchUpStatus = producedExitStatus(request.matchUpStatus);
  if (!matchUpStatus || !previous || next.matchUpStatus !== previous) return;
  const side = [1, 2].find((n) => next.sideExitProvenance?.[n]?.sourceMatchUpId === source.matchUpId);
  if (!side || next.winningSide === side) return;
  const receipt = next.sideExitProvenance?.[side];
  if (receipt?.matchUpStatus !== previous || receipt.previousMatchUpStatus !== existing.matchUpStatus) return;
  const peer = next.sideExitProvenance?.[3 - side];
  if (peer?.matchUpStatus || !!peer !== !!next.winningSide) return;
  if (peer && !view.retainedReceiptKey?.(next, 3 - side)) return;
  const key = view.retainedReceiptKey?.(next, side);
  if (!key) return;
  const { matchUpId, winningSide } = next;
  if (winningSide !== undefined && winningSide !== 1 && winningSide !== 2) return;
  return [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus, winningSide, retainedExitPlanned: true },
    {
      op: 'mergeSideExitProvenance',
      matchUpId,
      provenance: { [key]: { ...receipt, matchUpStatus, previousMatchUpStatus: request.matchUpStatus } },
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}
