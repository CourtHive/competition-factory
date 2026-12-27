import { claimAssignment, claimEdges, winnerClaimEdge } from './placementClaims';
import { feederSendsNobody } from '@Query/drawDefinition/feederSendsNobody';
import { indexed, positionsOf, SINGLE_EXITS } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { projectArrivals } from './directionOps';
import { advanceSeat } from './advanceAfterBye';
import { afterClear } from './clearedMeeting';
import { holdsReasons } from '../reasons';

import { BYE, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs, OutcomeView } from '../types';
import type { WorkingView } from '../overlay';
import type { OutcomeOp } from '../ops';

// Clearing a double exit can take a BYE back from beside another exit.
// When that exit arrived directly, it still reserves its open seat ahead.
// A relay past a BYE has no reservation of its own.
export function restoredReservation(args: PlanArgs, removed: OutcomeOp[]) {
  if (args.view.line || !isDoubleExit(args.view.existing.matchUpStatus)) return;
  const cleared = removed.filter((op) => op.op === 'clearMatchUpBye');
  const [op] = cleared;
  if (cleared.length !== 1 || !op.rederived) return;
  const after = afterClear(args, removed);
  const view = after?.view;
  if (!after || !view?.drawDefinition || !view.inContextDrawMatchUps) return;
  const draw = { drawDefinition: view.drawDefinition, inContextDrawMatchUps: view.inContextDrawMatchUps };
  const feeder = indexed(view, op.matchUpId);
  if (!feeder || feeder.winningSide || feeder.matchUpStatus !== op.rederived.matchUpStatus) return;
  const [position, other] = positionsOf(feeder);
  if (!position || position !== op.drawPosition || other) return;
  const [mark] = Object.values(feeder.sideExitProvenance ?? {});
  const donor = indexed(view, mark?.sourceMatchUpId);
  if (
    !donor ||
    !isDoubleExit(donor.matchUpStatus) ||
    (donor.winnerMatchUpId !== feeder.matchUpId && donor.loserMatchUpId !== feeder.matchUpId)
  )
    return;
  const match = winnerClaimEdge(draw, feeder)?.targetMatchUps.winnerMatchUp;
  if (
    !match ||
    match.structureId !== feeder.structureId ||
    match.winningSide ||
    positionsOf(match).length >= 2 ||
    positionsOf(match).includes(position)
  )
    return;
  return projectArrivals(
    after,
    draw,
    [{ feeder, match, position, previous: feeder.matchUpStatus, claim: { kind: 'open' } }],
    args.request.flags.propagateExitStatus,
    args.view,
  );
}

// A pending exit sent directly by a feeder reserves its one open
// position in the next round. A carried exit past a BYE does not.
function pendingSeat(view: OutcomeView, feeder: HydratedMatchUp) {
  if (!feeder.matchUpStatus || feeder.winningSide || !SINGLE_EXITS.has(feeder.matchUpStatus) || feeder.collectionId)
    return;
  const [position, other] = positionsOf(feeder);
  if (!position || other) return;
  const match = indexed(view, feeder.winnerMatchUpId);
  if (!match || match.structureId !== feeder.structureId || match.winningSide) return;
  if (positionsOf(match).length >= 2 || positionsOf(match).includes(position)) return;
  const direct = Object.values(feeder.sideExitProvenance ?? {}).some((receipt) => {
    const donor = receipt.matchUpStatus && indexed(view, receipt.sourceMatchUpId);
    return donor && (donor.winnerMatchUpId === feeder.matchUpId || donor.loserMatchUpId === feeder.matchUpId);
  });
  return direct
    ? { feeder, match, position, previous: feeder.matchUpStatus, claim: { kind: 'open' as const } }
    : undefined;
}

export function reservePendingSeat(
  working: WorkingView,
  original: OutcomeView,
  planned: OutcomeOp[],
  propagate?: boolean,
) {
  const { drawDefinition, inContextDrawMatchUps } = working;
  if (!original.inContextDrawMatchUps) return;
  const view = { ...original, drawDefinition, inContextDrawMatchUps };
  for (const feeder of inContextDrawMatchUps) {
    const feed = pendingSeat(view, feeder);
    if (!feed) continue;
    const { position } = feed;
    const seat = claimAssignment(working, feeder, position);
    if (!seat || seat.participantId || seat.bye || seat.qualifier) continue;
    const prior = indexed(original, feeder.matchUpId);
    if (!prior || pendingSeat(original, prior)?.position === position) return;
    // A clear already removed the reason for the withdrawn exit. Advancing
    // its empty seat must keep the opposite receipt and reason in place.
    if (
      holdsReasons(prior) &&
      !planned.some((op) => op.op === 'setSideExitProvenance' && op.matchUpId === feeder.matchUpId && op.blankExitSide)
    )
      return;
    if (prior.matchUpStatus === BYE) {
      // A BYE can still belong to the other feeder. Only release its position
      // once that feeder can send a player again.
      const reserved = inContextDrawMatchUps.some((other) => {
        if (other.loserMatchUpId !== feeder.matchUpId) return false;
        const { targetMatchUps, targetLinks } = claimEdges({ drawDefinition, inContextDrawMatchUps }, other);
        if (targetMatchUps?.loserTargetDrawPosition !== position) return false;
        return !!feederSendsNobody({
          drawDefinition,
          inContextDrawMatchUps,
          feeder: other,
          loserTargetLink: targetLinks?.loserTargetLink,
        });
      });
      if (reserved) return;
      // Re-entering an award for the same winner must preserve the original scoring time.
      const relabelled = planned.some((op) => {
        if (op.op !== 'setMatchUpResult' || !op.winningSide) return false;
        const before = indexed(original, op.matchUpId);
        return before?.winningSide === op.winningSide && before.matchUpStatus !== op.matchUpStatus;
      });
      if (relabelled && (original.isTeam || original.line || !isDoubleExit(original.existing.matchUpStatus))) return;
    }
    return advanceSeat(working, view, feed);
  }
  return propagate && !view.isTeam && !view.line ? unplacedAward(working, view) : undefined;
}

// A standing exit can still owe both of its outgoing placements.
// Settle the winner and the carried loser together on the same draw.
function unplacedAward(working: WorkingView, view: OutcomeView) {
  for (const feeder of working.inContextDrawMatchUps) {
    const { matchUpStatus: status, winningSide } = feeder;
    if (
      !winningSide ||
      (status !== WALKOVER && status !== DEFAULTED) ||
      feeder.sideExitProvenance ||
      !feeder.loserMatchUpId ||
      !feeder.winnerMatchUpId ||
      holdsReasons(feeder)
    )
      continue;
    const won = feeder.sides?.find((side) => side.sideNumber === winningSide);
    const lost = feeder.sides?.find((side) => side.sideNumber !== winningSide);
    if (!won?.drawPosition || !won.participantId || !lost?.participantId) continue;
    const edges = winnerClaimEdge(working, feeder);
    const {
      winnerMatchUp: winner,
      loserMatchUp: loser,
      loserTargetDrawPosition: position,
    } = edges?.targetMatchUps ?? {};
    if (
      !winner ||
      winner.structureId !== feeder.structureId ||
      winner.matchUpStatus !== TO_BE_PLAYED ||
      positionsOf(winner).includes(won.drawPosition) ||
      !loser ||
      loser.matchUpId !== feeder.loserMatchUpId ||
      loser.matchUpStatus !== TO_BE_PLAYED ||
      !position ||
      edges?.targetLinks.loserTargetLink?.linkCondition
    )
      continue;
    return projectArrivals(
      { view },
      working,
      [
        {
          feeder,
          match: winner,
          position: won.drawPosition,
          previous: status,
          claim: { kind: 'entrant', participantId: won.participantId },
        },
        {
          feeder,
          match: loser,
          position,
          previous: status,
          linked: true,
          claim: { kind: 'exit', status, participantId: lost.participantId },
        },
      ],
      true,
    );
  }
  return undefined;
}
