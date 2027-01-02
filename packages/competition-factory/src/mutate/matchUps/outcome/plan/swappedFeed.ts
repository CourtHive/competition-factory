import { isUnscoredOutcome } from '@Query/matchUp/getDrawPositionWinCount';
import { claimAssignment, winnerClaimEdge } from './placementClaims';
import { indexed, propagatesSingleExit } from './planShared';
import { clearReservation, projectArrivals } from './directionOps';
import { removeClaims, withdrawnClaims } from './withdrawal';

import { COMPLETED, BYE, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { OutcomePlan, PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

// With no played dependency we can withdraw and re-enter the result.
// A BYE opposite the loser may already have carried their exit beyond that seat.
export function openSwap(
  args: PlanArgs,
  replace: (input: PlanArgs) => OutcomePlan | undefined,
  effect: (input: PlanArgs) => 'direction' | 'local' | 'held',
): OutcomePlan | undefined {
  const { view, route, direction } = args;
  if (
    route !== 'swap' ||
    view.isTeam ||
    view.line ||
    (view.targets.loserTargetSeat?.opponentBye && !view.targets.loserMatchUpCarriesSourceExit)
  )
    return;
  const replaced = replace({ ...args, route: 'winner' });
  if (!replaced?.ops) return;
  // Only a carry returns a direction context on the original swap.
  const carries = direction?.loser?.arrives && effect(args) === 'direction';
  return { ops: replaced.ops, shape: carries ? 'direction' : 'local' };
}

function projected(args: PlanArgs, prefix: OutcomeOp[]): PlanArgs | undefined {
  const after = args.rebuild?.(prefix, 'swap');
  if (!after?.view.drawDefinition) return;
  return {
    ...args,
    ...after,
    drawDefinition: after.view.drawDefinition,
    rebuild: (tail, route) => args.rebuild?.([...prefix, ...tail], route),
    project: (tail) => args.project?.([...prefix, ...tail]),
    landing: (tail, id, status) => args.landing?.([...prefix, ...tail], id, status),
    settles: (tail) => args.settles?.([...prefix, ...tail]) ?? false,
  };
}

function laterLoss({ view, drawDefinition, request }: PlanArgs) {
  const { targets, inContextDrawMatchUps } = view;
  const change = targets.swap?.changedFeed;
  if (!change || !drawDefinition || !inContextDrawMatchUps || view.line || view.isTeam) return;
  const feeder = indexed(view, change.feederId);
  const direct = change.feederId === request.matchUpId;
  if (!feeder?.winningSide || !feeder.matchUpStatus || (!direct && targets.winnerMatchUpId !== feeder.matchUpId))
    return;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const edge = winnerClaimEdge(draw, feeder);
  if (edge?.targetLinks.loserTargetLink?.linkCondition !== FIRST_MATCHUP) return;
  const match = edge.targetMatchUps?.loserMatchUp;
  const position = edge.targetMatchUps?.loserTargetDrawPosition;
  if (!match || !position || match.winningSide) return;
  if (
    Object.values(match.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId !== feeder.matchUpId) &&
    !change.eligibleAfter
  )
    return;
  const seat = claimAssignment(draw, match, position);
  if (!seat || seat.qualifier || seat.disableLinks || seat.declinedMatchUpId || seat.declinedParticipantId) return;
  return { change, feeder, previous: feeder.matchUpStatus, match, position, seat, direct };
}

type Loss = NonNullable<ReturnType<typeof laterLoss>>;

// Take back the free pass before the player arrives. A result beyond it
// must not be displaced by a relabel.
function admitLoss({ view }: PlanArgs, loss: Loss, participantId: string) {
  const { match, seat, position: drawPosition } = loss;
  if (!seat.bye || !seat.byeFromPropagation || seat.participantId || match.matchUpStatus !== BYE) return;
  const withdrawn = withdrawFreePass(view, match, drawPosition);
  if (!withdrawn) return;
  return [...withdrawn, { op: 'assignPosition' as const, structureId: match.structureId, drawPosition, participantId }];
}

export function withdrawFreePass(view: PlanArgs['view'], match: Loss['match'], drawPosition: number) {
  const { structureId, matchUpId } = match;
  const ops: OutcomeOp[] = [];
  const next = indexed(view, match.winnerMatchUpId);
  const peer = match.drawPositions?.find((p) => p && p !== drawPosition);
  if (peer && next?.drawPositions?.includes(peer)) {
    if (next.matchUpStatus !== TO_BE_PLAYED || next.winningSide || next.score || next.schedule?.scoredTime) return;
    ops.push({
      op: 'setMatchUpDrawPositions',
      matchUpId: next.matchUpId,
      drawPositions: next.drawPositions.filter((p): p is number => !!p && p !== peer),
      removedDrawPosition: peer,
    });
  }
  ops.push({ op: 'withdrawBye', structureId, drawPosition }, { op: 'clearMatchUpBye', matchUpId, drawPosition });
  return ops;
}

// If the direct loser goes through a BYE to meet the later loser,
// first take back the old advance and open the reserved seat. The
// new exit belongs only to the result being entered.
export function firstLossAfterSwap(args: PlanArgs) {
  const { view, request, write } = args;
  const change = view.targets.swap?.changedFeed;
  if (
    args.route !== 'swap' ||
    !change?.eligibleAfter ||
    (write?.winningSide !== 1 && write?.winningSide !== 2) ||
    view.isTeam ||
    view.line ||
    !request.flags.allowChangePropagation ||
    !propagatesSingleExit(request) ||
    !view.targets.loserTargetSeat?.opponentBye
  )
    return;
  const loss = laterLoss(args);
  const prior = indexed(view, view.targets.loserMatchUpId);
  const incoming = view.targets.sideParticipantIds[write.winningSide];
  if (
    !loss ||
    !incoming ||
    loss.direct ||
    !prior ||
    prior.winnerMatchUpId !== loss.match.matchUpId ||
    prior.sideExitProvenance ||
    loss.match.sideExitProvenance ||
    loss.feeder.sideExitProvenance
  )
    return;
  const removed = withdrawnClaims(args, 'loser-only');
  const next = removed && projected(args, removed);
  if (!next?.drawDefinition || !next.view.inContextDrawMatchUps || !removed) return;
  const draw = { drawDefinition: next.drawDefinition, inContextDrawMatchUps: next.view.inContextDrawMatchUps };
  const match = indexed(next.view, loss.match.matchUpId);
  const drawPosition = loss.position;
  if (!match || !loss.seat.byeFromPropagation || match.matchUpStatus !== BYE) return;
  const structureId = match.structureId;
  const ops: OutcomeOp[] = [...removed, { op: 'withdrawBye', structureId, drawPosition }];
  if (!clearReservation(draw, match, drawPosition, ops, next.view)) return;
  ops.push({ op: 'assignPosition', structureId, drawPosition, participantId: incoming });
  return ops;
}

// The later loss must be entered against the freed position.
// Its own exit may be carried, and another feeder can already be waiting.
function arrivingLoss(args: PlanArgs, loss: Loss, participantId: string) {
  const { match, position, seat, feeder } = loss;
  const previous = loss.direct ? args.write?.matchUpStatus : loss.previous;
  if (!previous) return;
  const carry = propagatesSingleExit({ ...args.request, matchUpStatus: previous });
  if (!carry && !match.sideExitProvenance) return admitLoss(args, loss, participantId);
  if (!seat.bye || !seat.byeFromPropagation || seat.participantId || match.matchUpStatus !== BYE) return;
  const mark = Object.values(match.sideExitProvenance ?? {});
  if (mark.length > 1 || (mark.length && !mark[0]?.matchUpStatus)) return;
  const prefix: OutcomeOp[] = [
    { op: 'withdrawBye', structureId: match.structureId, drawPosition: position },
    {
      op: 'clearMatchUpBye',
      matchUpId: match.matchUpId,
      drawPosition: position,
      ...(mark[0]?.matchUpStatus && { rederived: { matchUpStatus: mark[0].matchUpStatus } }),
    },
  ];
  // The award waited past this BYE. It now lands here instead.
  const onward = indexed(args.view, match.winnerMatchUpId);
  const source = mark[0]?.sourceMatchUpId;
  const passed =
    source && onward && Object.values(onward.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === source);
  if (
    passed &&
    (onward.winningSide ||
      onward.score ||
      onward.matchUpStatus !== mark[0].matchUpStatus ||
      !removeClaims(args.view, { match: onward, positions: new Set(), sources: new Set([source]) }, prefix, true))
  )
    return;
  // The winner still occupies the original loser's seat until the
  // swap. Project the exchange for the duplicate-seat check.
  const relabels = loss.change.relabels.map((r): OutcomeOp => ({ op: 'relabelPosition', ...r }));
  const open = projected(args, [...prefix, ...relabels]);
  if (!open?.drawDefinition || !open.view.inContextDrawMatchUps) return;
  const receiver = indexed(open.view, match.matchUpId);
  if (!receiver) return;
  const draw = { drawDefinition: open.drawDefinition, inContextDrawMatchUps: open.view.inContextDrawMatchUps };
  const arrivals = projectArrivals(
    open,
    draw,
    [
      {
        feeder,
        match: receiver,
        linked: true,
        position,
        previous,
        claim: carry
          ? { kind: 'exit', participantId, status: previous === DEFAULTED ? DEFAULTED : WALKOVER }
          : { kind: 'entrant', participantId },
      },
    ],
    args.request.flags.propagateExitStatus,
    args.view,
  );
  return arrivals && [...prefix, ...arrivals];
}

function reserveLoss(args: PlanArgs, loss: Loss, participantId: string) {
  const { match, seat, position, feeder, previous } = loss;
  if (seat.participantId !== participantId) return;
  const marks = Object.values(match.sideExitProvenance ?? {});
  if (marks.length === 1 && marks[0].sourceMatchUpId === feeder.matchUpId && !match.winningSide && !match.score) {
    return [
      { op: 'clearPosition', structureId: match.structureId, drawPosition: position, participantId },
      { op: 'assignBye', structureId: match.structureId, drawPosition: position, byeFromPropagation: true },
      { op: 'setMatchUpBye', matchUpId: match.matchUpId },
      { op: 'setSideExitProvenance', matchUpId: match.matchUpId },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: match.matchUpId },
    ] satisfies OutcomeOp[];
  }
  if (match.matchUpStatus !== TO_BE_PLAYED) return;
  const prefix: OutcomeOp[] = [
    { op: 'clearPosition', structureId: match.structureId, drawPosition: position, participantId },
  ];
  const open = projected(args, prefix);
  if (!open?.drawDefinition || !open.view.inContextDrawMatchUps) return;
  const target = indexed(open.view, match.matchUpId);
  if (!target) return;
  const byes = projectArrivals(
    open,
    { drawDefinition: open.drawDefinition, inContextDrawMatchUps: open.view.inContextDrawMatchUps },
    [{ feeder, match: target, position, linked: true, previous, claim: { kind: 'bye' } }],
    args.request.flags.propagateExitStatus,
    args.view,
  );
  return byes && [...prefix, ...byes];
}

// The player in the direct consolation seat changes in the swap. If a
// carried exit no longer applies, withdraw what it awarded first.
function reserveAfterSwap(args: PlanArgs, loss: Loss, participantId: string) {
  const { view, request } = args;
  const direct = indexed(view, view.targets.loserMatchUpId);
  const held = Object.values(direct?.sideExitProvenance ?? {}).some((r) => r.sourceMatchUpId === request.matchUpId);
  if (!held || propagatesSingleExit(request)) return reserveLoss(args, loss, participantId);
  const removal = withdrawnClaims(args, 'loser-only');
  if (!removal) return;
  const undo = removal.filter(
    (op) =>
      op.op !== 'clearPosition' ||
      op.structureId !== direct?.structureId ||
      op.drawPosition !== view.targets.loserTargetDrawPosition,
  );
  const open = projected(args, undo);
  const byes = open && reserveLoss(open, loss, participantId);
  return byes && [...undo, ...byes];
}

// A new winner inherits a later loss. The first win can change whether
// that loss sends a player or reserves the position with a BYE.
export function swappedFeed(args: PlanArgs, plan: (next: PlanArgs) => OutcomePlan): OutcomePlan | undefined {
  const { view, request, write } = args;
  if (args.route !== 'swap' || (write?.winningSide !== 1 && write?.winningSide !== 2)) return;
  const loss = laterLoss(args);
  if (!loss) return;
  const { change, match, position } = loss;
  const oldWinner = write.winningSide === 1 ? 2 : 1;
  // The direct loser was the old winner. At a later loss the new
  // winner is the one inheriting that result.
  const side = change.eligibleAfter !== loss.direct ? write.winningSide : oldWinner;
  const participantId = view.targets.sideParticipantIds[side];
  if (!participantId) return;
  // An exchange of sides alone can leave the old unscored status in force.
  const unchanged =
    !request.matchUpStatus &&
    !request.score &&
    isUnscoredOutcome({ matchUpStatus: write.matchUpStatus, score: view.existing.score });
  const act = change.eligibleAfter ? arrivingLoss : reserveAfterSwap;
  const prefix = unchanged ? [] : act(args, loss, participantId);
  if (!prefix) return;
  const next = projected(args, prefix);
  if (!next?.view.targets.swap) return;
  next.view.targets.swap.relabels = change.relabels.filter(
    (r) => unchanged || r.structureId !== match.structureId || r.drawPosition !== position,
  );
  const result = plan(next);
  if (!result.ops) return;
  // A position released for projection can be replaced in the same call.
  // Publish just the final placement on that open match.
  const published = change.eligibleAfter
    ? prefix.filter(
        (op) =>
          op.op !== 'setMatchUpDrawPositions' ||
          !result.ops.some((written) => written.op === 'setMatchUpDrawPositions' && written.matchUpId === op.matchUpId),
      )
    : prefix;
  const ops = [...published, ...result.ops];
  return args.settles?.(ops)
    ? undefined
    : {
        ops,
        shape:
          request.flags.propagateExitStatus && write.matchUpStatus === COMPLETED && !change.eligibleAfter
            ? 'direction'
            : result.shape,
      };
}
