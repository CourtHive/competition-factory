import { isUnscoredOutcome } from '@Query/matchUp/getDrawPositionWinCount';
import { claimAssignment, winnerClaimEdge } from './placementClaims';
import { indexed, propagatesSingleExit } from './planShared';
import { projectArrivals } from './directionOps';
import { withdrawnClaims } from './withdrawal';

import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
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
  if (route !== 'swap' || view.isTeam || view.line || view.targets.loserTargetSeat?.opponentBye) return;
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

function laterLoss({ view, drawDefinition }: PlanArgs) {
  const { targets, inContextDrawMatchUps } = view;
  const change = targets.swap?.changedFeed;
  if (!change || !drawDefinition || !inContextDrawMatchUps || view.line || view.isTeam) return;
  const feeder = indexed(view, change.feederId);
  if (!feeder?.winningSide || !feeder.matchUpStatus || targets.winnerMatchUpId !== feeder.matchUpId) return;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const edge = winnerClaimEdge(draw, feeder);
  if (edge?.targetLinks.loserTargetLink?.linkCondition !== FIRST_MATCHUP) return;
  const match = edge.targetMatchUps?.loserMatchUp;
  const position = edge.targetMatchUps?.loserTargetDrawPosition;
  if (!match || !position || match.winningSide || Object.keys(match.sideExitProvenance ?? {}).length) return;
  const seat = claimAssignment(draw, match, position);
  if (!seat || seat.qualifier || seat.disableLinks || seat.declinedMatchUpId || seat.declinedParticipantId) return;
  return { change, feeder, previous: feeder.matchUpStatus, match, position, seat };
}

type Loss = NonNullable<ReturnType<typeof laterLoss>>;

// Take back the free pass before the player arrives. A result beyond it
// must not be displaced by a relabel.
function admitLoss({ view }: PlanArgs, loss: Loss, participantId: string) {
  const { match, seat, position: drawPosition } = loss;
  if (!seat.bye || !seat.byeFromPropagation || seat.participantId || match.matchUpStatus !== BYE) return;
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
  ops.push(
    { op: 'withdrawBye', structureId, drawPosition },
    { op: 'clearMatchUpBye', matchUpId, drawPosition },
    { op: 'assignPosition', structureId, drawPosition, participantId },
  );
  return ops;
}

function reserveLoss(args: PlanArgs, loss: Loss, participantId: string) {
  const { match, seat, position, feeder, previous } = loss;
  if (seat.participantId !== participantId || match.matchUpStatus !== TO_BE_PLAYED) return;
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
  // A loser arriving with an exit from that later match needs its own receipt.
  if (change.eligibleAfter && propagatesSingleExit({ ...request, matchUpStatus: loss.previous })) return;
  const oldWinner = write.winningSide === 1 ? 2 : 1;
  const side = change.eligibleAfter ? write.winningSide : oldWinner;
  const participantId = view.targets.sideParticipantIds[side];
  if (!participantId) return;
  // An exchange of sides alone can leave the old unscored status in force.
  const unchanged =
    !request.matchUpStatus &&
    !request.score &&
    isUnscoredOutcome({ matchUpStatus: write.matchUpStatus, score: view.existing.score });
  const act = change.eligibleAfter ? admitLoss : reserveAfterSwap;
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
  return args.settles?.(ops) ? undefined : { ops, shape: result.shape };
}
