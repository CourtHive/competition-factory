import { producedExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { bareResultRequest, DOUBLE_EXIT, indexed, scoreless } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { pairedWinnerReceipt } from './directionOps';
import { hasSourceOrigin } from './placementClaims';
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
  if (!replacesDoubleExit(args)) return false;
  // A single award beside a reserved consolation place can change
  // directly. Two exits meeting need the ordinary replacement path.
  if (view.targets.loserLink?.linkCondition !== FIRST_MATCHUP || view.targets.source.roundNumber === 1) return true;
  return !view.isTeam && isDoubleExit(indexed(view, view.targets.winnerMatchUpId)?.matchUpStatus);
}

// Project both feeds to settle the meeting exits. If the very same
// consolation place comes back as a BYE, leave its original keys intact.
export function retainedReservation(view: PlanArgs['view'], ops: OutcomeOp[], relabel: boolean) {
  const { targets } = view;
  if (!relabel || view.isTeam || targets.loserLink?.linkCondition !== FIRST_MATCHUP || targets.source.roundNumber === 1)
    return ops;
  const structureId = indexed(view, targets.loserMatchUpId)?.structureId;
  const place = (op: OutcomeOp) =>
    (op.op === 'withdrawBye' || op.op === 'assignBye') &&
    op.structureId === structureId &&
    op.drawPosition === targets.loserTargetDrawPosition;
  const pair = ops.filter(place);
  if (pair.length !== 2 || pair[0].op !== 'withdrawBye' || pair[1].op !== 'assignBye') return;
  return ops.filter((op) => !place(op));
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
  if (!source || holdsReasons(source)) return;
  // The linked BYE and any earned places stay. A further receipt naming
  // this source or the award would need a change of its own.
  const matches = view.inContextDrawMatchUps;
  if (
    !matches ||
    hasSourceOrigin(
      matches.filter((m) => m.matchUpId !== next?.matchUpId),
      source.matchUpId,
    )
  )
    return;
  if (!targets.winnerMatchUpId && !targets.winnerLink) return [];
  if (!next || !scoreless(next) || holdsReasons(next) || hasSourceOrigin(matches, next.matchUpId)) return;
  const previous = producedExitStatus(existing.matchUpStatus);
  const matchUpStatus = producedExitStatus(request.matchUpStatus);
  if (!matchUpStatus || !previous || next.matchUpStatus !== previous) return;
  const side = [1, 2].find((n) => next.sideExitProvenance?.[n]?.sourceMatchUpId === source.matchUpId);
  if (!side || next.winningSide === side) return;
  const receipt = next.sideExitProvenance?.[side];
  if (receipt?.matchUpStatus !== previous || receipt.previousMatchUpStatus !== existing.matchUpStatus) return;
  const peer = next.sideExitProvenance?.[3 - side];
  if (carriedExitStatus(peer) || (peer && !next.winningSide)) return;
  if (next.winningSide && !next.sides?.some((s) => s.sideNumber === next.winningSide && s.participantId)) return;
  if (peer && !view.retainedReceiptKey?.(next, 3 - side)) return;
  const key = view.retainedReceiptKey?.(next, side);
  if (!key) return;
  const { matchUpId, winningSide } = next;
  if (winningSide !== undefined && winningSide !== 1 && winningSide !== 2) return;
  // The other finalist may have advanced after the original exit.
  // Record its standing result just as a first double exit would.
  const provenance = { [key]: { ...receipt, matchUpStatus, previousMatchUpStatus: request.matchUpStatus } };
  if (winningSide && !peer) {
    const others = matches.filter((m) => m.winnerMatchUpId === matchUpId && m.matchUpId !== source.matchUpId);
    const [other] = others;
    if (other?.winningSide) {
      const paired = pairedWinnerReceipt(view, next, other, winningSide);
      if (others.length !== 1 || !paired) return;
      Object.assign(provenance, paired);
    }
  }
  return [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus, winningSide, retainedExitPlanned: true },
    {
      op: 'mergeSideExitProvenance',
      matchUpId,
      provenance,
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
}
