import { carriedExitStatus, getSideExitProvenance } from '@Helpers/drawTopology/sideExitProvenance';
import { assignDrawPositionBye, assignFedDrawPositionBye } from './assignDrawPositionBye';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { hasStoredGoesTo } from '@Query/matchUps/addGoesTo';
import { isExit } from '@Validators/isExit';

// constants and types
import { DrawDefinition, Event, MatchUp, Tournament } from '@Types/tournamentTypes';
import { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { BYE } from '@Constants/matchUpStatusConstants';

/**
 * THE LOSER OF A PRODUCED EXIT IS NOBODY, SO THE FIRST-ROUND SEAT IT FEEDS IS A BYE.
 *
 * A produced exit has just resolved: one side holds a participant and won, the other carries the exit.
 * That provenance is the engine's own record that **nobody will ever arrive** on the losing side — so
 * this matchUp will never produce a loser, and the seat its loser link feeds can never be filled.
 *
 * Measured on a COMPASS 16/14 draw, one `DOUBLE_WALKOVER` at `East|1|2`, played out: `West|2|1` ends
 * `WALKOVER ws=2` with `drawPositions [2, 3]` where **dp2 is EMPTY** — not a BYE and not a participant,
 * because the double walkover meant nobody was ever placed there — and its loser target
 * `Southwest|1|1` dp1 received nothing, stranding a real participant opposite it forever.
 *
 * ## Why the two existing paths miss it
 *
 *  - `propagateConsolationBye` is gated on `linkCondition === FIRST_MATCHUP`. That
 *    constant names a link TRAVERSAL — a participant crosses only if their first matchUp in the source
 *    structure did not happen — and that traversal never occurs in COMPASS. Nothing is missing from the
 *    draw definition; the gate asks an unrelated question.
 *  - the BYE cascade in `advanceDrawPosition` handles this exact shape when the losing drawPosition IS
 *    a BYE (`North|1|1` gets `byeFromPropagation: true` that way in the same draw). Measured: that
 *    function is never called for `West|2|1` — all ten of its calls in that draw advance a BYE.
 *
 * ## DEAD versus PENDING, which is the entire difficulty
 *
 * "One side empty" also describes a matchUp still waiting for an ordinary arrival, and treating those
 * as dead is what makes the `doubleExitPropagateBye` policy unshippable (measured twice at
 * 34 -> 48 failing census seeds). The discriminator here is the side's own **provenance**, never its
 * emptiness and never its status: `carriedExitStatus` is written only when an exit was carried INTO
 * that side, i.e. when its feeder resolved and delivered nothing. A side still awaiting an arrival has
 * no provenance at all.
 *
 * Deliberately NOT read from `drawPositions` by index — `draw-positions.md` rule 2: those idioms answer
 * confidently with the wrong side when a position is absent.
 * Provenance is keyed by `sideNumber`.
 *
 * ## IT MUST BE CALLED FROM EVERY PATH THAT RESOLVES A PRODUCED EXIT
 *
 * This lives in its own module for that reason, and the reason is measured rather than anticipated.
 * Hooked on the arrival path alone, `sideBlindExitCarry`'s order-independence test went red — entering
 * the exit LAST resolves it through `carryExitOnward`'s settled-opponent branch instead, so the BYE
 * landed in one entry order and not the other, and `correctionDivergence` reported the same asymmetry
 * between its direct and corrected paths. A propagation that depends on which order a director typed
 * two results in is worse than none.
 *
 * Call sites, and both are required:
 *
 *  - `drawPositionPlacement.applyPositionToMatchUp` — a participant arrives and resolves the exit
 *  - `doubleExitAdvancement.carryExitOnward` — the exit arrives and the opponent is already in place
 *
 * ## SCOPE: the connected structure, at any round — and never the same structure
 *
 * An earlier gate was round-1-only; a BYE is produced for feed rounds in connected structures as well.
 *
 * The exclusion that remains is the SAME structure, and it is the distinction drawn about
 * `doubleExitPropagateBye`: when a double exit occurs, **a produced exit in its own structure ALWAYS
 * follows**, and no BYE belongs there. `propagate` was never about that exit. A BYE is only ever the
 * answer at the connected structure the loser would have travelled to — which is also why this function
 * tests `loserMatchUp.structureId !== inContextMatchUp.structureId` rather than testing a round.
 *
 * ## THIS FUNCTION WITHDRAWS NOTHING, and that is measured rather than assumed
 *
 * `propagateConsolationBye`'s docblock records the defect that follows a reservation nobody revisits —
 * *"Correct when placed — and never revisited."* So a withdrawal was written, and then found to be
 * unreachable. Measured on a COMPASS 16/14 draw by playing N steps and then attempting to clear the
 * originating `DOUBLE_WALKOVER`:
 *
 *   steps  1..8    BYE not yet placed    clear PERMITTED
 *   steps  10      BYE not yet placed    clear REFUSED  ERR_INCOMPATIBLE_MATCHUP_STATUS
 *   steps  12+     BYE placed            clear REFUSED
 *
 * **The refusal arrives BEFORE the placement.** By the time this seat is resolved to a BYE, the exit
 * that caused it can no longer be corrected, so there is no state in which a stale reservation exists —
 * the same conclusion `propagateConsolationBye` reaches for itself: *"Once a consolation result exists
 * the correction is REFUSED outright ... so there is no stale reservation left to withdraw."*
 *
 * A withdrawal function was therefore DELETED rather than shipped, because dead code that looks
 * load-bearing is worse than none. "is safe without a withdrawal, because the correction is refused
 * before the BYE is ever placed" in `unfillableLoserTargetBye.test.ts` pins the ordering, so if that refusal ever loosens the test fires
 * and tells the next reader that a withdrawal has become necessary.
 *
 * Whether the BYE still stands is read from the draw by the unwinds that might take it back (`byeSeatStands`, in
 * `removeDoubleExit`, `positionClear` and `withdrawByeSeats`); nothing records who placed it (the `byeClaims` ledger
 * is retired). The measurement above holds for correcting the ORIGINATING exit; a BYE a dissolved convergence
 * no longer owes is withdrawn by `withdrawByeSeats`, not here, and only while nothing else beside it still sends nobody
 * (seed 20964176: `aByeClaimSurvivesTheExitWithdrawnBesideIt.test.ts`).
 */
export function propagateUnfillableLoserBye({
  tournamentRecord,
  drawDefinition,
  pendingExit,
  matchUpsMap,
  matchUpId,
  event,
}: {
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap?: MatchUpsMap;
  pendingExit?: boolean;
  matchUpId?: string;
  event?: Event;
}): ResultType | undefined {
  if (!matchUpId || !drawDefinition || !matchUpsMap) return undefined;

  /**
   * THE CHEAP GUARDS FIRST, on the stored matchUp, because this runs on the arrival path — which is
   * every drawPosition placement in every draw. Nothing below derives the draw until the shape is
   * known to be a resolved produced exit with exactly one exited side.
   */
  const matchUp = matchUpsMap.drawMatchUps?.find((candidate) => candidate.matchUpId === matchUpId);

  /**
   * A MATCHUP THE CASCADE MADE A BYE CANNOT PRODUCE A LOSER EITHER — 2026-09-29.
   *
   * A BYE matchUp has no loser by definition, and the ordinary BYE cascade gives its loser seat a BYE
   * (`advanceDrawPosition`, *"a BYE is being placed in linked structure"*). That cascade runs when the
   * BYE is ASSIGNED, which at generation is before anything has advanced. A BYE the cascade produces
   * at runtime can land on a seat that has ALREADY advanced, and then nothing runs it.
   *
   * Traced on COMPASS 16/16 with `East|1|1` and `East|1|2` both DOUBLE_WALKOVER and a double exit
   * producing a BYE: `West|2|1` holds `[2, _]` from the first exit, seat 2 becomes a BYE on the second,
   * and the winner of `West|1|2` later arrives beside it. `Southwest|1|1`, which the loser of
   * `West|2|1` feeds, kept an empty seat — and the participant who arrived opposite it waited for an
   * opponent who could not exist. Four cells of `convergencePlaysOut`.
   *
   * Only a BYE the CASCADE placed. A structural BYE's loser seat was settled at generation, and
   * re-deriving it here would be a second opinion about a draw nobody has touched.
   */
  if (matchUp?.matchUpStatus === BYE) {
    if (!holdsPropagatedBye({ drawDefinition, matchUp })) return undefined;
  } else {
    // a caller re-owing a dissolved convergence's seat may name a PENDING exit: undecided, one side holding the exit
    // that side will lose, so its loser is nobody as surely as an awarded one's (`feederSendsNobody` EXIT_PENDING)
    const pending = !!pendingExit && !matchUp?.winningSide;
    if (!pending && (!matchUp?.winningSide || !isExit(matchUp.matchUpStatus))) return undefined;

    const stored = getSideExitProvenance({ matchUp });
    // A played exit has no receipt. A convergence has more than one. Neither can owe this BYE.
    if (!stored || Object.values(stored).filter((entry) => !!carriedExitStatus(entry)).length !== 1) return undefined;
  }

  const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
  const inContextMatchUp = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUpId);
  if (matchUp?.matchUpStatus !== BYE) {
    const side = ([1, 2] as const).find((side) => carriedExitStatus(inContextMatchUp?.sideExitProvenance?.[side]));
    if (!side || matchUp?.winningSide === side) return undefined;
    // AN EXIT RECORDED HERE BEFORE THE OPPONENT ARRIVED is stamped like a carried one, but its side holds the
    // participant who exited. Elsewhere the forward settle replaces this BYE with them when the link accepts them, and
    // the BYE stands when it does not (a first-match-loser link). A lucky-based draw's BYE limit refuses the BYE
    // outright, and the seat is never the BYE's: outside a pre-feed round the settle sends the exiter there, and in a
    // pre-feed round (odd matchUp count) nobody moves until the director's `luckyDrawAdvancement` sends the round's
    // losers, the exiter among them (found by randomized testing).
    const exiter = inContextMatchUp?.sides?.find((candidate) => candidate.sideNumber === side)?.participantId;
    if (exiter && isLuckyBasedDraw(drawDefinition.drawType)) return undefined;
  }
  const targetData = positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId });
  if (targetData.error) return decorateResult({ result: targetData, stack: 'propagateUnfillableLoserBye' });
  const {
    targetLinks: { loserTargetLink },
    targetMatchUps: { loserMatchUp, loserTargetDrawPosition },
  } = targetData;

  if (!loserMatchUp || !loserTargetDrawPosition || !loserTargetLink) return undefined;

  /**
   * A DECIDER IS NOT A LOSER TARGET THIS CASCADE MAY FILL — census R11, 2026-10-18.
   *
   * A decider is the one target that a final's winner link AND loser link both feed, and both feed
   * drawPosition 1. `reconcileDecider` owns its seats: they are written from the final, and a final
   * won with no loser leaves it a DEAD_RUBBER holding the champion. A BYE placed here landed in the
   * WINNER's seat, and `seatFinalists` cannot repair a seat a BYE holds.
   *
   * Traced on DOUBLE_ELIMINATION 8/5, seed 21037067: `Main|2|2` WO, `Main|1|2` WO and `Main|2|1`
   * DOUBLE_WALKOVER leave `Main|4|1` won against an exit relayed from the Backdraw. In some entry
   * orders only, the decider ended `[BYE, champion]` rather than the DEAD_RUBBER the docs table in
   * `double-elimination.mdx` publishes ("won against an exit (no loser to send) → DEAD_RUBBER").
   */
  if (targetData.targetMatchUps?.winnerMatchUp?.matchUpId === loserMatchUp.matchUpId) return undefined;

  /**
   * A CONNECTED structure, at ANY round.
   *
   * This was gated on `roundNumber === 1`; it must produce a BYE for feed rounds in connected structures
   * as well. A feed round's target is reached through `assignFedDrawPositionBye`,
   * which is the same dispatch the ordinary BYE cascade makes, and which decides for itself whether the
   * fed drawPosition's own initial round is the one being fed.
   *
   * What the structure test still excludes is the SAME structure, and that exclusion is the whole
   * distinction drawn about `doubleExitPropagateBye`: when a double exit occurs, a produced exit in its
   * own structure ALWAYS follows, and no BYE belongs there. A BYE is only ever the answer at the
   * connected structure the loser would have travelled to.
   */
  if (loserMatchUp.structureId === inContextMatchUp?.structureId) return undefined;

  // the target seat must still be empty; anything already there is not this cascade's to overwrite
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: loserMatchUp.structureId });
  const targetAssignment = positionAssignments?.find(
    (assignment) => assignment.drawPosition === loserTargetDrawPosition,
  );
  if (targetAssignment?.participantId || targetAssignment?.bye) return undefined;

  /**
   * The SAME dispatch the ordinary BYE cascade makes in `advanceDrawPosition`: round 1 assigns directly,
   * and any later round goes through `assignFedDrawPositionBye`, which assigns only when the fed
   * drawPosition's own initial round is the one being fed. Reusing it rather than re-deriving the rule is
   * what keeps the two paths from drifting — this propagation differs from that cascade only in what
   * TRIGGERS it (a provenance-attested dead seat, rather than a BYE that lost), never in where the BYE
   * may land.
   */
  // The reading above still stands where the placement writes nothing before its own: the draw stores its edges, so
  // none are written first, and the seat has its assignment entry, so none is added.
  const standing = targetAssignment && hasStoredGoesTo({ drawDefinition }) ? inContextDrawMatchUps : undefined;
  const result =
    loserMatchUp.roundNumber === 1
      ? assignDrawPositionBye({
          structureId: loserMatchUp.structureId,
          drawPosition: loserTargetDrawPosition,
          inContextDrawMatchUps: standing,
          byeFromPropagation: true,
          tournamentRecord,
          drawDefinition,
          matchUpsMap,
          event,
        })
      : assignFedDrawPositionBye({
          loserTargetDrawPosition,
          byeFromPropagation: true,
          loserTargetLink,
          tournamentRecord,
          drawDefinition,
          loserMatchUp,
          matchUpsMap,
          event,
        });
  if (result?.error) return result;

  return undefined;
}

/** Whether one of this matchUp's seats holds a BYE that the cascade, not the draw, put there. */
function holdsPropagatedBye({
  drawDefinition,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  matchUp: MatchUp;
}): boolean {
  const structure = (drawDefinition.structures ?? []).find((candidate) =>
    (matchUpsOf(candidate) ?? []).some((held) => held.matchUpId === matchUp.matchUpId),
  );
  if (!structure) return false;

  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: structure.structureId });
  return (matchUp.drawPositions ?? []).some((drawPosition: number) =>
    positionAssignments?.some(
      (assignment) => assignment.drawPosition === drawPosition && assignment.bye && assignment.byeFromPropagation,
    ),
  );
}
