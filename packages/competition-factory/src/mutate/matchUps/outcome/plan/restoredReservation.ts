import { winnerClaimEdge } from './placementClaims';
import { indexed, positionsOf } from './planShared';
import { isDoubleExit } from '@Validators/isExit';
import { projectArrivals } from './directionOps';
import { afterClear } from './clearedMeeting';

import type { PlanArgs } from '../types';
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
