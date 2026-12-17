import { releaseWalk } from '../unwindWalk';
import { indexed } from './planShared';

// constants and types
import type { DirectionPlan, OutcomePlan, PlanArgs } from '../types';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

type Plan = (args: PlanArgs) => OutcomePlan;

/**
 * Two exits meeting make a double exit of the matchUp they meet in: a loser's carried exit beside a pending one, or the
 * exit a double exit produces beside one produced there before. v1 enters that double exit there as a call of its own
 * (`progressExitStatus` RULE 4 calls `setMatchUpState` again, `advanceConvergedWinner` the double exit's advancement),
 * so what it sends on is planned as that call: in the next matchUp, past a BYE standing there, to a participant waiting
 * there, or meeting another exit.
 *
 * In order: the call with nothing sent on, the positions the pending exit had sent ahead taken back, then the landing's
 * own call on the draw they leave. `plan` is the planner itself (`planOps`). Stays v1's: the landing's call where it is
 * not planned, `doubleExitPropagateBye: false`, a TEAM draw, and a record whose feeders both claim a seat (v1 refuses it).
 */
export function convergedOnward(args: PlanArgs, plan: Plan): OutcomePlan | undefined {
  const { direction, route } = args;
  const loser = direction?.loser;
  if (route === 'winner' && loser?.converged)
    return metIn(args, plan, { matchUpId: loser.matchUpId, matchUpStatus: loser.converged }, (onward) => ({
      ...direction,
      loser: { ...loser, onward },
    }));
  const converged = direction?.converged;
  if (route === 'double-exit' && converged)
    return metIn(args, plan, converged, (onward) => ({ ...direction, converged: { ...converged, onward } }));
  return undefined;
}

function metIn(
  args: PlanArgs,
  plan: Plan,
  met: { matchUpId: string; matchUpStatus: MatchUpStatusUnion },
  sendingOn: (onward: OutcomeOp[]) => DirectionPlan,
): OutcomePlan | undefined {
  const { view, request, nested } = args;
  const landing = indexed(view, met.matchUpId);
  if (!landing || !nested || view.isTeam || !view.draw.propagatesByeOnDoubleExit) return undefined;
  const target = indexed(view, landing.winnerMatchUpId);
  if (target && seatClaimedTwice(view, target)) return undefined;

  const sending = (onward: OutcomeOp[]) => plan({ ...args, direction: sendingOn(onward) });
  const placed = sending([]);
  const withdrawn = placed.ops && aheadWithdrawn(args, landing, target);
  if (!placed.ops || !withdrawn) return undefined;

  const { matchUpId } = landing;
  const undecided: OutcomeOp[] = [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus: TO_BE_PLAYED, removesWinningSide: true },
    { op: 'setSideExitProvenance', matchUpId },
  ];
  const call = nested([...placed.ops, ...withdrawn, ...undecided], {
    matchUpStatus: met.matchUpStatus,
    flags: request.flags,
    matchUpId,
  });
  const sent = call && plan(call);
  // the landing's own result and stamps are the convergence's, written by the call itself
  return sent?.ops && sending([...withdrawn, ...sent.ops.filter((op) => !writesOwnResult(op, matchUpId))]);
}

const writesOwnResult = (op: OutcomeOp, matchUpId: string): boolean =>
  (op.op === 'setMatchUpResult' && op.matchUpId === matchUpId) ||
  (op.op === 'stampUpdatedAt' && (op.entity !== 'matchUp' || op.id === matchUpId));

/** the landing's positions the pending exit sent ahead into the next matchUp, taken back; undefined where v1's */
function aheadWithdrawn({ view, drawDefinition }: PlanArgs, landing: HydratedMatchUp, target?: HydratedMatchUp) {
  const drawPositions = (target?.drawPositions ?? []).filter(
    (position): position is number => !!position && !!landing.drawPositions?.includes(position),
  );
  if (!target || !drawPositions.length) return [];
  if (!drawDefinition || !target.roundNumber) return undefined;
  return releaseWalk({
    inContextDrawMatchUps: view.inContextDrawMatchUps ?? [],
    propagatesBye: !!view.draw.propagatesByeOnDoubleExit,
    fromRoundNumber: target.roundNumber,
    structureId: target.structureId,
    drawDefinition,
    drawPositions,
  });
}

/** a position standing in the matchUp that more than one of its structure's feeders holds */
function seatClaimedTwice(view: PlanArgs['view'], target: HydratedMatchUp): boolean {
  const feeders = (view.inContextDrawMatchUps ?? []).filter(
    ({ winnerMatchUpId, structureId }) => winnerMatchUpId === target.matchUpId && structureId === target.structureId,
  );
  const holders = (position: number) => feeders.filter(({ drawPositions }) => drawPositions?.includes(position)).length;
  return !!target.drawPositions?.some((position) => !!position && holders(position) > 1);
}
