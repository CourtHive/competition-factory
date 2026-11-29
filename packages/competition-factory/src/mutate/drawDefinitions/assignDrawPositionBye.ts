import { forceProvenanceWrite } from '@Mutate/matchUps/outcome/forceProvenanceWrite';
import { applyUnit, planUnit } from '@Mutate/matchUps/outcome/plan/recordedUnit';
import { byeWalkRefusal } from '@Mutate/matchUps/drawPositions/byeWalkRefusal';
import { planDrawPositionBye } from '@Mutate/matchUps/drawPositions/planDrawPositionBye';
import {
  assignDrawPositionBye as placeDrawPositionBye,
  AssignDrawPositionByeArgs,
} from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';

// types
import { HydratedMatchUp } from '@Types/hydrated';
import type { ResultType } from '@Types/factoryTypes';

/**
 * THE PUBLIC BYE PLACEMENT: planned against a draft of the draw, every rule asked before the first write, then
 * committed as a finite list of bound writes (`planDrawPositionBye`).
 *
 * The engine's own placements (draw generation, a loser's BYE during scoring, a swap, a propagated BYE) keep calling the
 * writer directly. Public calls with supplied draw state and unplanned exit walks rehearse this writer before
 * committing, so an unmigrated downstream receipt can refuse the whole placement. A forced placement ignores
 * positional receipts on the matches it writes.
 *
 * A walk that meets an exit the planner does not yet plan through is placed by the writer too, which can meet some of
 * its refusals only after it has written (a loser seat downstream already filled, met once the BYE and the advance
 * before it are written). Those refusals are asked first, of the record as it stands (`byeWalkRefusal`): a placement
 * any of them refuses returns that refusal having written nothing, and one none refuses is the writer's, handed the
 * draw's map and in-context matchUps (the planner's hydration of the seat) and the planner's answer on the seat's
 * activity, so it does not build or ask them again.
 */
export function assignDrawPositionBye(params: AssignDrawPositionByeArgs): ResultType {
  const { structure, matchUpsMap, inContextDrawMatchUps, loserMatchUp, byeFromPropagation } = params;
  if (!params.drawDefinition) return placeDrawPositionBye(params);
  let place = placeRequestedBye;
  if (structure || matchUpsMap || inContextDrawMatchUps || loserMatchUp || byeFromPropagation) {
    if (params.force !== true) return checkedExitPlacement(params);
    place = (copy) => placeDrawPositionBye({ ...copy, inContextDrawMatchUps: undefined });
  }
  return params.force === true ? forceProvenanceWrite({ records: params, run: place }) : place(params);
}

function placeRequestedBye(request: AssignDrawPositionByeArgs): ResultType {
  const planned = planDrawPositionBye(request);
  if (planned.unplanned !== undefined) return placeOnTheExitWalk(request, planned.seatHydration);
  planned.commit?.();
  return planned.result;
}

/** An exit walk can reach several receivers. Only the matchUps the accepted placement would change are checked. */
function checkedExitPlacement(params: AssignDrawPositionByeArgs): ResultType {
  const planned = planUnit({
    records: params,
    run: placeDrawPositionBye,
    checkWrittenReceipts: 'all',
    returnStoredObjects: true,
  });
  return 'refused' in planned ? planned.refused : applyUnit(planned);
}

/** the writer's placement, once nothing it could refuse after writing does (`byeWalkRefusal`) */
function placeOnTheExitWalk(params: AssignDrawPositionByeArgs, seatHydration?: HydratedMatchUp[]) {
  const checked = byeWalkRefusal({ ...params, inContextDrawMatchUps: seatHydration });
  if (checked.refusal) return checked.refusal;
  const { matchUpsMap, inContextDrawMatchUps } = checked;
  // the planner asked the seat's activity of the record as it stands, and nothing is written before the writer asks it
  const request = { ...params, matchUpsMap, inContextDrawMatchUps, activityAsked: true };
  return params.force === true ? placeDrawPositionBye(request) : checkedExitPlacement(request);
}
