import { removeSubsequentRoundsParticipant } from '@Mutate/matchUps/drawPositions/removeSubsequentRoundsParticipant';
import { getStaleByeCrossing, getByeOnlyCrossing, getByeCrossing } from '@Query/drawDefinition/getByeCrossings';
import { assignMatchUpDrawPosition } from '@Mutate/matchUps/drawPositions/assignMatchUpDrawPosition';
import { recordSettleEvent } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { directWinner } from '@Mutate/matchUps/drawPositions/directWinner';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { pushGlobalLog } from '@Functions/global/globalLog';

// constants and types
import type { carryAcrossByeLink } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import type { DrawDefinition, Tournament, Event } from '@Types/tournamentTypes';
import { SETTLE_BOUND_REACHED } from '@Constants/errorConditionConstants';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';

/**
 * A PARTICIPANT ADVANCED THROUGH A BYE CROSSES THE WINNER LINK, as one who won a result does.
 *
 * The carrier advances a settled opponent with `advanceDrawPosition`, which walks through BYEs
 * inside a structure and stops at its edge: it follows a winner target only when that target is in
 * the SAME structure. `drawPositionPlacement` names the crossing — *"an advancement through a BYE
 * or a pending exit is the same crossing, so it goes the same way"* — and makes it with
 * `directWinner`, so this does too.
 *
 * TRACED 2026-09-29, DOUBLE_ELIMINATION 8/7 at seed 77 with the policy off: the held exit reached
 * `Backdraw|3|1` and its occupant advanced into `Backdraw|4|1`, the Backdraw final, opposite a BYE.
 * The Main final never received them and the Main champion waited there alone.
 *
 * ## The view it starts from is the caller's, when the caller's is still current
 *
 * `settleHeldExits` ends by hydrating the draw and finding nothing to carry, then calls this — which
 * hydrated the same unchanged draw again to find, almost always, nothing to cross. Measured
 * 2026-10-01 (`pipelineCost.test.ts`): 627 of 627 calls with the policy off, 4% of everything the
 * pipeline spent. `settledDrawMatchUps` is that last view, handed over ONLY when no write followed
 * it; a pass that crosses somebody derives the next view after its own write, as before.
 */
/**
 * THE SAME CROSSING, OWED AFTER A POSITIONAL ACTION. A participant left beside a BYE at the source round of a WINNER link
 * crosses it whichever call put them there: a BYE placed beside them (`assignDrawPositionBye`, a removal replaced with a
 * BYE, a BYE propagated by a loser link), or a replacement placed beside a BYE (an alternate). Only the outcome settle
 * made it, so a positional action left a PAGE_PLAYOFF's Qualifier 1 winner beside a BYE while the Final waited (found by
 * randomized testing). Asked of the draw once the action has written; nothing to cross writes nothing.
 */
export function crossByeAdvancementsAcrossLinks({
  tournamentRecord,
  drawDefinition,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  event?: Event;
}): ResultType {
  if (!drawDefinition.links?.some((link) => link.linkType === WINNER)) return { ...SUCCESS };
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  return crossLinksThroughByes({ tournamentRecord, drawDefinition, matchUpsMap, event, stack: 'positionAction' });
}

export function crossLinksThroughByes({
  onByeCrossing,
  settledDrawMatchUps,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  event,
  stack,
}: {
  onByeCrossing?: typeof carryAcrossByeLink;
  settledDrawMatchUps?: HydratedMatchUp[];
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  event?: Event;
  stack: string;
}) {
  // a view is current until something is written; `undefined` means derive one
  let currentDrawMatchUps: HydratedMatchUp[] | undefined = settledDrawMatchUps;

  const nextCrossing = () => {
    const inContextDrawMatchUps =
      currentDrawMatchUps ?? getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    // the first matchUp that owes one, or whose links cannot be read, is asked again for the copies the writer is handed
    const owing = inContextDrawMatchUps.find(
      (matchUp) => !!getByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp, reads: true }),
    );
    const crossing = owing && getByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp: owing });
    return { inContextDrawMatchUps, crossing };
  };

  const byeCrossingOwed = () => {
    const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    return inContextDrawMatchUps.some(
      (matchUp) =>
        !!getByeOnlyCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }) ||
        !!getStaleByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }),
    );
  };

  let pass = 0;
  for (; pass < SETTLE_PASS_LIMITS.linkCrossings; pass++) {
    const { inContextDrawMatchUps, crossing } = nextCrossing();
    // a BYE its source no longer sends leaves first, so whoever is owed the seat can take it
    const stale = inContextDrawMatchUps
      .map((matchUp) => getStaleByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }))
      .find(Boolean);
    if (stale) {
      pushGlobalLog({
        method: stack,
        color: 'cyan',
        decision: 'BYE_withdrawn_across_winner_link',
        winnerMatchUpId: stale.target.matchUpId,
      });
      removeSubsequentRoundsParticipant({
        targetDrawPosition: stale.drawPosition,
        roundNumber: stale.target.roundNumber as number,
        structureId: stale.target.structureId,
        inContextDrawMatchUps,
        tournamentRecord,
        drawDefinition,
        matchUpsMap,
        event,
      });
      currentDrawMatchUps = undefined;
      continue;
    }
    if (!crossing) {
      // nobody to cross: a source that sends nobody sends its BYE (`sendsNobody`), and whoever it meets is asked again
      const byeCrossing = inContextDrawMatchUps
        .map((matchUp) => getByeOnlyCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }))
        .find(Boolean);
      if (!byeCrossing) break;
      pushGlobalLog({
        method: stack,
        color: 'cyan',
        decision: 'BYE_crosses_winner_link',
        fromMatchUpId: byeCrossing.matchUp.matchUpId,
        winnerMatchUpId: byeCrossing.target.matchUpId,
      });
      const placed = assignMatchUpDrawPosition({
        drawPosition: byeCrossing.drawPosition,
        matchUpId: byeCrossing.target.matchUpId,
        inContextDrawMatchUps,
        tournamentRecord,
        drawDefinition,
        matchUpsMap,
        event,
      });
      if (placed.error) return decorateResult({ result: placed, stack });
      currentDrawMatchUps = undefined;
      continue;
    }
    if ('error' in crossing) return decorateResult({ result: crossing, stack });

    pushGlobalLog({
      method: stack,
      color: 'cyan',
      decision: 'BYE_advancement_crosses_winner_link',
      fromMatchUpId: crossing.matchUp.matchUpId,
      winnerMatchUpId: crossing.winnerMatchUp.matchUpId,
    });

    const result = directWinner({
      winnerMatchUpDrawPositionIndex: crossing.winnerMatchUpDrawPositionIndex,
      winningDrawPosition: crossing.drawPosition,
      winnerTargetLink: crossing.winnerTargetLink,
      sourceMatchUpId: crossing.matchUp.matchUpId,
      winnerMatchUp: crossing.winnerMatchUp,
      projectedWinningSide: undefined,
      sourceMatchUpStatus: undefined,
      dualMatchUp: undefined,
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    });
    if (result.error) return result;

    // nothing moved: the same crossing would be found again, and asked again, for ever
    const after = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    const target = after.find((matchUp) => matchUp.matchUpId === crossing.winnerMatchUp.matchUpId);
    if (!target?.sides?.some((side) => side.participantId === crossing.participantId)) break;
    const carried = onByeCrossing?.({
      participantId: crossing.participantId,
      feeder: crossing.matchUp,
      inContextDrawMatchUps: after,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      target,
      event,
    });
    if (carried?.error) return carried;
    currentDrawMatchUps = carried ? undefined : after;
  }
  // a `break` leaves the counter short of the bound. At it, refused only if a crossing is still found, and
  // recorded for the census
  if (pass === SETTLE_PASS_LIMITS.linkCrossings && (nextCrossing().crossing || byeCrossingOwed())) {
    recordSettleEvent({ kind: 'bound', site: 'crossLinksThroughByes' });
    return { error: SETTLE_BOUND_REACHED, info: 'crossLinksThroughByes' };
  }

  return { ...SUCCESS };
}
