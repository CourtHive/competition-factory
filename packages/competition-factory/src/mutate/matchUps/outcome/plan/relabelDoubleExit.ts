import { producedExitStatus, collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { APPLY_VALUES, bareResultRequest, DOUBLE_EXIT, indexed, scoreless } from './planShared';
import { carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { pairedWinnerReceipt } from './directionOps';
import { hasSourceOrigin } from './placementClaims';
import { isDoubleExit } from '@Validators/isExit';
import { reservedFirstMatchBye } from './firstMatchBye';
import { holdsReasons } from '../reasons';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { ABANDONED, BYE, CANCELLED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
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
  return (
    !view.isTeam &&
    (isDoubleExit(indexed(view, view.targets.winnerMatchUpId)?.matchUpStatus) ||
      view.targets.loserMatchUpCarriesSourceExit)
  );
}

// Project both feeds to settle the meeting exits. If the very same
// consolation place comes back as a BYE, leave its original keys intact.
export function retainedReservation(view: PlanArgs['view'], ops: OutcomeOp[], relabel: boolean) {
  const { targets } = view;
  if (
    !relabel ||
    view.isTeam ||
    (!targets.loserTargetSeat?.bye && targets.loserMatchUpCarriesSourceExit) ||
    targets.loserLink?.linkCondition !== FIRST_MATCHUP ||
    targets.source.roundNumber === 1
  )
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
 * loser BYE, updating its receipt if the exit arrived there first. */
export function relabelledAward(args: PlanArgs): OutcomeOp[] | undefined {
  const { view, request, route } = args;
  if (
    (route !== DOUBLE_EXIT && !(view.activeDownstream && route === APPLY_VALUES)) ||
    view.isTeam ||
    !view.drawDefinition ||
    !replacesDoubleExit(args)
  )
    return;
  const { existing, targets } = view;
  if (view.group || !view.draw.storesEdges || existing.hasSideExitProvenance || existing.carriedExit) return;
  const seat = targets.loserTargetSeat;
  const feedsLoser = targets.loserMatchUpId || targets.loserLink;
  if (feedsLoser && (targets.loserMatchUpStatus !== BYE || !seat?.bye)) return;
  const source = indexed(view, request.matchUpId);
  const next = indexed(view, targets.winnerMatchUpId);
  const matches = view.inContextDrawMatchUps;
  if (!source || !matches) return;
  const loser = indexed(view, targets.loserMatchUpId);
  const beyond = loser?.matchUpStatus === BYE && indexed(view, loser.winnerMatchUpId);
  const entered = beyond && isDoubleExit(beyond.matchUpStatus) && !beyond.sideExitProvenance && !beyond.winningSide;
  if (view.activeDownstream && !entered) return;
  // A BYE can carry a double exit into the final. Changing its label
  // does not withdraw the finalist already seated in the rematch.
  if (
    !feedsLoser &&
    next?.matchUpStatus === BYE &&
    !next.winningSide &&
    request.matchUpStatus &&
    !next.loserMatchUpId &&
    !next.sides?.some((s) => s.participantId)
  ) {
    const final = indexed(view, next.winnerMatchUpId);
    if (
      final?.winningSide &&
      final.winnerMatchUpId &&
      final.winnerMatchUpId === final.loserMatchUpId &&
      !hasSourceOrigin(
        matches.filter((m) => m !== next && m !== final),
        source.matchUpId,
      )
    ) {
      const award = relabelFeed(view, source, final, request.matchUpStatus, new Set());
      const held = award && relabelFeed(view, source, next, request.matchUpStatus, new Set(), true);
      if (award && held) return [...held, ...award];
    }
  }
  if (!entered && holdsReasons(source) && !reservedFirstMatchBye(view)) {
    // The same player still advances through the award or the loser
    // BYE. Keep the called-off match on either path.
    const later = next?.winningSide && indexed(view, next.winnerMatchUpId);
    if (
      ![later, beyond].some(
        (m) => m && (m.matchUpStatus === CANCELLED || m.matchUpStatus === ABANDONED) && scoreless(m),
      )
    )
      return;
  }
  const others = matches.filter((m) => m.matchUpId !== next?.matchUpId && m.matchUpId !== loser?.matchUpId);
  if (hasSourceOrigin(others, source.matchUpId)) return;
  const award = relabelWinner(args, source, matches, next);
  if (!award || !loser || !hasSourceOrigin([loser], source.matchUpId)) return award;
  if (seat?.byeFromPropagation || !request.matchUpStatus || loser.matchUpStatus !== BYE) return;
  const held = relabelFeed(view, source, loser, request.matchUpStatus, new Set(), true);
  return held && [...award, ...held];
}

function relabelWinner(
  { view, request }: PlanArgs,
  source: HydratedMatchUp,
  matches: HydratedMatchUp[],
  next?: HydratedMatchUp,
): OutcomeOp[] | undefined {
  const { existing, targets } = view;
  if (!targets.winnerMatchUpId && !targets.winnerLink) return [];
  if (!next || !request.matchUpStatus || !scoreless(next) || holdsReasons(next)) return;
  if (isDoubleExit(next.matchUpStatus) || hasSourceOrigin(matches, next.matchUpId))
    return relabelFeed(view, source, next, request.matchUpStatus, new Set());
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
    if (other?.winningSide || other?.matchUpStatus === BYE) {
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

// A changed exit can meet another one, or award a player who then
// advances. Only a receipt naming the changed result follows it.
export function relabelFeed(
  view: PlanArgs['view'],
  from: HydratedMatchUp,
  match: HydratedMatchUp,
  status: MatchUpStatusUnion,
  seen: Set<string>,
  handBye = false,
): OutcomeOp[] | undefined {
  const { matchUpId, winningSide, sideExitProvenance: marks } = match;
  if (winningSide !== undefined && winningSide !== 1 && winningSide !== 2) return;
  if (seen.has(matchUpId) || !scoreless(match) || holdsReasons(match)) return;
  seen.add(matchUpId);
  const side = [1, 2].find((n) => marks?.[n]?.sourceMatchUpId === from.matchUpId);
  if (side && marks?.[3 - side]?.sourceMatchUpId === from.matchUpId) return;
  const entry = side && marks?.[side];
  if (!side || !entry || entry.previousMatchUpStatus !== from.matchUpStatus) return;
  const key = view.retainedReceiptKey?.(match, side);
  if (!key) return;
  const receipt = { ...entry, previousMatchUpStatus: status };
  const ops: OutcomeOp[] = [
    { op: 'mergeSideExitProvenance', matchUpId, provenance: { [key]: receipt } },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
  if (!entry.matchUpStatus) return winningSide === side && from.winningSide ? ops : undefined;
  if (
    winningSide === side ||
    !isDoubleExit(from.matchUpStatus) ||
    entry.matchUpStatus !== producedExitStatus(from.matchUpStatus)
  )
    return;
  if (marks?.[3 - side] && !view.retainedReceiptKey?.(match, 3 - side)) return;
  receipt.matchUpStatus = producedExitStatus(status);
  if (handBye) return matchUpId === from.loserMatchUpId || matchUpId === from.winnerMatchUpId ? ops : undefined;
  const other = carriedExitStatus(marks?.[3 - side]);
  const previous = other ? collapseDoubleExitStatus([entry.matchUpStatus, other]) : entry.matchUpStatus;
  if (match.matchUpStatus !== previous || (other && winningSide)) return;
  const updated = other ? collapseDoubleExitStatus([receipt.matchUpStatus, other]) : receipt.matchUpStatus;
  if (!updated) return;
  if (updated === previous) return ops;
  ops.unshift({ op: 'setMatchUpResult', matchUpId, matchUpStatus: updated, winningSide, retainedExitPlanned: true });
  const next = indexed(view, match.winnerMatchUpId);
  if (
    hasSourceOrigin(
      (view.inContextDrawMatchUps ?? []).filter((m) => m.matchUpId !== next?.matchUpId),
      matchUpId,
    )
  )
    return;
  if (!next || !hasSourceOrigin([next], matchUpId)) return ops;
  const onward = relabelFeed(view, match, next, updated, seen);
  return onward && [...ops, ...onward];
}
