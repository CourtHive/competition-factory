import { plannedExitWrite } from '@Mutate/matchUps/matchUpStatus/plannedExitWrite';
import { crossByeAdvancementsAcrossLinks } from '@Mutate/drawDefinitions/positionGovernor/crossLinksThroughByes';
import { reconcileCarriesPastByes } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import { planDrawPositionBye } from '@Mutate/matchUps/drawPositions/planDrawPositionBye';
import { forceProvenanceWrite } from '@Mutate/matchUps/outcome/forceProvenanceWrite';
import { withRoundRobinTallies } from '@Mutate/structures/refreshRoundRobinTallies';
import { applyUnit, planUnit } from '@Mutate/matchUps/outcome/plan/recordedUnit';
import { byeWalkRefusal } from '@Mutate/matchUps/drawPositions/byeWalkRefusal';
import { composeDrawMutation } from '@Mutate/drawDefinitions/composeThenWrite';
import {
  holdsWaitingExit,
  sendAwardedLosers,
  waitingExitIds,
} from '@Mutate/drawDefinitions/positionGovernor/sendAwardedLosers';
import {
  assignDrawPositionBye as placeDrawPositionBye,
  AssignDrawPositionByeArgs,
} from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';

// constants and types
import { BYE_WRITER_PARAMS } from '@Constants/internalParamsConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { ResultType } from '@Types/factoryTypes';
import { HydratedMatchUp } from '@Types/hydrated';

/** a public placement's params: ids and the caller's options, never the writer's own */
export type PublicAssignDrawPositionByeArgs = Omit<AssignDrawPositionByeArgs, (typeof BYE_WRITER_PARAMS)[number]>;

/**
 * THE PUBLIC BYE PLACEMENT: planned against a draft of the draw, every rule asked before the first write, then
 * committed as a finite list of bound writes (`planDrawPositionBye`).
 *
 * The engine's own placements (draw generation, a loser's BYE during scoring, a swap, a propagated BYE) call the writer
 * directly. A public call takes ids, never resolved draw state: one that hands in the writer's own params (`structure`,
 * `matchUpsMap`, `inContextDrawMatchUps`, `loserMatchUp`, `byeFromPropagation`, `drawPositionsInactive`,
 * `activityAsked`) is refused with INVALID_VALUES, its context naming them, before anything is read or written: they
 * reach the writer past the checks a public placement makes first, and the writer can refuse after writing.
 *
 * A walk that meets an exit the planner does not yet plan through is placed by the writer too, which can meet some of
 * its refusals only after it has written (a loser seat downstream already filled, met once the BYE and the advance
 * before it are written). Those refusals are asked first, of the record as it stands (`byeWalkRefusal`): a placement
 * any of them refuses returns that refusal having written nothing, and one none refuses is the writer's, handed the
 * draw's map and in-context matchUps (the planner's hydration of the seat) and the planner's answer on the seat's
 * activity, so it does not build or ask them again.
 */
export function assignDrawPositionBye(params: PublicAssignDrawPositionByeArgs): ResultType {
  const internal = BYE_WRITER_PARAMS.filter((key) => (params as Record<string, unknown>)?.[key] !== undefined);
  if (internal.length) return { error: INVALID_VALUES, context: { params: internal } };
  if (params.force === true && params.drawDefinition) {
    return withRoundRobinTallies(params, forceProvenanceWrite({ records: params, run: placeRequestedBye }));
  }
  return withRoundRobinTallies(params, placeRequestedBye(params));
}

/**
 * What a BYE's advancement sends across the draw's links is sent as forward play sends it:
 * - a BYE placed beside a participant at the source round of a WINNER link sends them across it
 *   (`crossByeAdvancementsAcrossLinks`);
 * - a participant the BYE advances into an exit recorded before their arrival is awarded it, and the participant who
 *   exited goes over that matchUp's loser link (`sendAwardedLosers`), as when the BYE is placed before the exit;
 * - a BYE that meets an exit waiting for an opponent who now cannot arrive moves the participant who exited on, and the
 *   exit goes with them to where they land (`reconcileCarriesPastByes`), as when the BYE is placed before the exit.
 *   Found by randomized testing.
 *
 * All are made after the placement has written, so where the draw has a WINNER link or a waiting exit the placement is
 * composed on a working copy first and written only if the whole of it composed: a crossing, direction or carry that
 * refused leaves the record as it was.
 */
function placeRequestedBye(params: PublicAssignDrawPositionByeArgs): ResultType {
  const crosses = params.drawDefinition?.links?.some((link) => link.linkType === WINNER);
  const settles = crosses || holdsWaitingExit(params.drawDefinition);
  if (!settles) return placeBye(params);
  // A crossing or award can itself leave a new receipt. Validate the
  // complete forced walk once, including those last writes. The inner
  // walk needs no second rehearsal.
  if (params.force === true)
    return checkedExitPlacement(params, (records) => placeAndSettle(records, placeDrawPositionBye));
  return composeDrawMutation(params, placeAndSettle);
}

type ExitWalk = typeof placeDrawPositionBye;

function placeAndSettle(params: PublicAssignDrawPositionByeArgs, walk: ExitWalk = checkedExitPlacement): ResultType {
  const waiting = waitingExitIds(params.drawDefinition);
  const placed = placeBye(params, walk);
  if (placed.error || !params.drawDefinition) return placed;
  const { tournamentRecord, drawDefinition, event } = params;
  if (drawDefinition.links?.some((link) => link.linkType === WINNER)) {
    const crossed = crossByeAdvancementsAcrossLinks({ tournamentRecord, drawDefinition, event });
    if (crossed.error) return crossed;
  }
  const sent = sendAwardedLosers({ tournamentRecord, drawDefinition, waiting, event });
  if (sent) return sent;
  const carried = reconcileCarriesPastByes({ writeExit: plannedExitWrite, tournamentRecord, drawDefinition, event });
  return carried?.error ? carried : placed;
}

function placeBye(params: PublicAssignDrawPositionByeArgs, walk: ExitWalk = checkedExitPlacement): ResultType {
  const planned = planDrawPositionBye(params);
  if (planned.unplanned !== undefined) return placeOnTheExitWalk(params, walk, planned.seatHydration);
  planned.commit?.();
  return planned.result;
}

/** An exit walk can reach several receivers. Only the matchUps the accepted placement would change are checked. */
function checkedExitPlacement(params: AssignDrawPositionByeArgs, run: ExitWalk = placeDrawPositionBye): ResultType {
  const planned = planUnit({
    records: params,
    run,
    checkWrittenReceipts: params.force === true ? 'new' : 'all',
    commitWithWriter: true,
    returnStoredObjects: true,
  });
  return 'refused' in planned ? planned.refused : applyUnit(planned);
}

/** the writer's placement, once nothing it could refuse after writing does (`byeWalkRefusal`) */
function placeOnTheExitWalk(
  params: PublicAssignDrawPositionByeArgs,
  walk: ExitWalk,
  seatHydration?: HydratedMatchUp[],
) {
  const checked = byeWalkRefusal({ ...params, inContextDrawMatchUps: seatHydration });
  if (checked.refusal) return checked.refusal;
  const { matchUpsMap, inContextDrawMatchUps } = checked;
  // the planner asked the seat's activity of the record as it stands, and nothing is written before the writer asks it
  const request = { ...params, matchUpsMap, inContextDrawMatchUps, activityAsked: true };
  return walk(request);
}
