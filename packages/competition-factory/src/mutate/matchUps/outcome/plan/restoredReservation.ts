import { claimAssignment, winnerClaimEdge } from './placementClaims';
import { indexed, positionsOf, SINGLE_EXITS } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { projectArrivals } from './directionOps';
import { advanceSeat } from './advanceAfterBye';
import { afterClear } from './clearedMeeting';
import { holdsReasons } from '../reasons';

import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs, OutcomeView } from '../types';
import type { WorkingView } from '../overlay';
import type { OutcomeOp } from '../ops';

// Clearing a double exit can take a BYE back from beside another exit.
// When that exit arrived directly, it still reserves its open seat ahead.
// A relay past a BYE has no reservation of its own.
export function restoredReservation(args: PlanArgs, removed: OutcomeOp[]) {
  if (args.view.isTeam || args.view.line || !isDoubleExit(args.view.existing.matchUpStatus)) return;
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

export function reservePendingSeat(working: WorkingView, original: OutcomeView) {
  const { drawDefinition, inContextDrawMatchUps } = working;
  if (!original.inContextDrawMatchUps) return;
  const view = { ...original, drawDefinition, inContextDrawMatchUps };
  for (const feeder of inContextDrawMatchUps) {
    const feed = pendingSeat(view, feeder);
    if (!feed) continue;
    const { position } = feed;
    const seat = claimAssignment(working, feeder, position);
    if (!seat || seat.participantId || seat.bye || seat.qualifier) continue;
    // A relayed BYE, an existing gap or side codes on the old seat
    // need a withdrawal of their own before another position can arrive.
    const prior = indexed(original, feeder.matchUpId);
    if (
      !prior ||
      prior.matchUpStatus === BYE ||
      holdsReasons(prior) ||
      pendingSeat(original, prior)?.position === position
    )
      return;
    return advanceSeat(working, view, feed);
  }
  return undefined;
}
