import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { SINGLE_EXITS, indexed, reentersWinner } from './planShared';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { refreshWinnerReceipts } from './directionOps';

import type { PlanArgs } from '../types';

// Both players stay in their seats. Only the direct carry belongs to
// this change. An exit that already met another has a second origin.
export function changedCarriedExit(args: PlanArgs) {
  const { request, view, write } = args;
  const { existing, targets } = view;
  if (view.isTeam || !reentersWinner(view, args.route, write) || !view.draw.storesEdges) return;
  if (!targets.loserTargetSeat?.participantId || targets.byeTarget || view.activeDownstream) return;
  if (view.group || view.draw.tallied || view.draw.winRatio) return;
  if (existing.hasSideExitProvenance || existing.carriedExit || request.flags.enableAutoCalc) return;
  if (args.drawDefinition?.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return;
  if (view.matchUpTieId || request.statusReasons?.input.submitted || !SINGLE_EXITS.has(write?.matchUpStatus)) return;
  if (existing.matchUpStatus === write?.matchUpStatus || !SINGLE_EXITS.has(existing.matchUpStatus)) return;
  const receiver = indexed(view, targets.loserMatchUpId);
  if (!receiver || receiver.matchUpStatus !== existing.matchUpStatus) return;
  const direct = Object.values(receiver.sideExitProvenance ?? {}).some(
    (mark) => mark.sourceMatchUpId === request.matchUpId && carriedExitStatus(mark) === existing.matchUpStatus,
  );
  return direct ? refreshWinnerReceipts(args) : undefined;
}
