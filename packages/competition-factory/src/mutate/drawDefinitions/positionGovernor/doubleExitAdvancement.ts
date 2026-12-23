import { releaseAdvancedDrawPositionAcrossLinks } from '@Mutate/matchUps/drawPositions/releaseLinkedWinnerAdvancement';
import { removeSubsequentRoundsParticipant } from '@Mutate/matchUps/drawPositions/removeSubsequentRoundsParticipant';
import { releaseHoldersByeFromTarget } from '@Mutate/drawDefinitions/positionGovernor/releaseHoldersByeFromTarget';
import { advanceDrawPosition, assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { currentSideReceipts, directLoserSeat, keyDirectLoserReceipt } from '@Query/matchUps/exitReceiptSides';
import { getDrawPositionSideNumber, getWinningSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { getPairedPreviousMatchUpIsDoubleExit } from '@Query/matchUps/getPairedPreviousMatchUpIsDoubleExit';
import { propagateUnfillableLoserBye } from '@Mutate/matchUps/drawPositions/propagateUnfillableLoserBye';
import { clearDrawPosition, drawPositionRemovals } from '@Mutate/matchUps/drawPositions/positionClear';
import { keyReversedWinnerPair, keyWinnerFeederReceipt } from '@Helpers/drawTopology/feederReceipts';
import { assignMatchUpDrawPosition } from '@Mutate/matchUps/drawPositions/assignMatchUpDrawPosition';
import { getExitWinningSide } from '@Mutate/drawDefinitions/matchUpGovernor/getExitWinningSide';
import { removeDirectedBye } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { propagatesByeOnDoubleExit } from '@Query/drawDefinition/propagatesByeOnDoubleExit';
import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { applyWithdrawnExits } from '@Mutate/matchUps/matchUpStatus/applyWithdrawnExits';
import { recordSettleEvent } from '@Mutate/matchUps/matchUpStatus/settleTelemetry';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { settleUnlessIdle } from '@Mutate/matchUps/matchUpStatus/indexPrecheck';
import { buildTargetIndex, type TargetIndex } from '@Query/matchUp/targetIndex';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { getInitialRoundNumber } from '@Query/matchUps/getInitialRoundNumber';
import { directWinner } from '@Mutate/matchUps/drawPositions/directWinner';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { removedByStamp } from '@Helpers/drawTopology/legacyStatusCodes';
import { isFedLoserEligible } from '@Query/matchUp/isFedLoserEligible';
import { seatHeld } from '@Mutate/matchUps/drawPositions/awardStands';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { isDrawPosition } from '@Validators/isDrawPosition';
import { findStructure } from '@Acquire/findStructure';
import { overlap } from '@Tools/arrays';
import {
  getStaleByeCrossing,
  getByeOnlyCrossing,
  type AssignmentsOf,
  sweepAssignments,
  matchUpHoldsBye,
  getByeCrossing,
} from '@Query/drawDefinition/getByeCrossings';
import {
  carriedExitStatus,
  exitReceiptSides,
  getSideExitProvenance,
  getExitSides,
} from '@Helpers/drawTopology/sideExitProvenance';
import {
  deriveExitStateFromProvenance,
  buildCarriedExitProvenance,
  collapseDoubleExitStatus,
  buildSideExitProvenance,
  mergeSideExitProvenance,
  withdrawProducedExits,
  producedExitStatus,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';

// constants
import { CONTAINER, FIRST_MATCHUP, WINNER } from '@Constants/drawDefinitionConstants';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SUCCESS } from '@Constants/resultConstants';
import {
  DRAW_POSITION_ASSIGNED,
  ErrorType,
  MISSING_DRAW_POSITION,
  MISSING_MATCHUP,
  MISSING_STRUCTURE,
  SETTLE_BOUND_REACHED,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

// types
import type { carryAcrossByeLink } from '@Mutate/matchUps/matchUpStatus/reconcileCarriesPastByes';
import type { PositionTargetLinks, PositionTargets } from '@Query/matchUp/positionTargets';
import type { MatchUpsMap, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type {
  SideExitProvenanceEntry,
  SideExitProvenance,
  MatchUpStatusUnion,
  DrawDefinition,
  Structure,
  Tournament,
  DrawLink,
  MatchUp,
  Event,
} from '@Types/tournamentTypes';

/**
 * A DOUBLE EXIT'S LOSER SEAT SHOWS THE EXIT IT PRODUCED under `doubleExitPropagateBye: false`, never a BYE,
 * whether the double exit was entered or two exits converged into it.
 *
 * A matchUp won over a produced exit has nobody to lose, so its loser seat in the connected structure becomes a BYE
 * nobody can fill (`propagateUnfillableLoserBye`). When it then becomes a double exit, its loser target receives a
 * produced exit under the policy off, so that BYE is taken back here before the exit is produced (census
 * 20694910, COMPASS 32/30 policy-off: `East|1|11` re-scored as a walkover converged `West|1|6`, and `South|1|3` kept its
 * BYE on dp 6). This used to take back only a BYE the matchUp alone claimed, and a seat that already held a BYE was
 * otherwise settled, so the same double exit left a BYE or a produced exit there depending on the order the results
 * were entered. It now asks the draw: a propagated BYE on this matchUp's own loser seat. A fed-in seat keeps its BYE,
 * which a double exit places there whatever the policy, and so does a BYE the draw placed at generation.
 */
function reclaimSingleExitBye({
  loserTargetDrawPosition,
  tournamentRecord,
  loserTargetLink,
  drawDefinition,
  sourceMatchUp,
  loserMatchUp,
  matchUpsMap,
  event,
}: {
  loserTargetDrawPosition?: number;
  loserMatchUp?: HydratedMatchUp;
  sourceMatchUp?: HydratedMatchUp;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  loserTargetLink?: DrawLink;
  matchUpsMap: MatchUpsMap;
  event?: Event;
}): boolean {
  if (!sourceMatchUp?.matchUpId || !loserMatchUp?.matchUpId || loserMatchUp.hasFedDrawPosition) return false;
  if (!loserTargetDrawPosition || !loserTargetLink) return false;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: loserMatchUp.structureId });
  const seat = positionAssignments?.find((assignment) => assignment.drawPosition === loserTargetDrawPosition);
  if (!seat?.bye || !seat.byeFromPropagation) return false;
  const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
  removeDirectedBye({
    drawPosition: loserTargetDrawPosition,
    targetLink: loserTargetLink,
    inContextDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
  });
  return true;
}

type LoserTargetArgs = Pick<CascadeParams, 'drawDefinition' | 'matchUpsMap'> & {
  loserTargetDrawPosition?: number;
  sourceMatchUp?: HydratedMatchUp;
  loserMatchUp: HydratedMatchUp;
  params: CascadeParams;
  stack: string;
};

type ExitArrivalArgs = {
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp: HydratedMatchUp;
  sourceMatchUp: HydratedMatchUp;
};

function logAdvancement(method: string, details: Record<string, unknown>) {
  pushGlobalLog({ method, ...details });
}

/**
 * Where a double exit sends nobody on. A round robin group's matchUp (a container's) has no next matchUp. And A LUCKY
 * DRAW'S DOUBLE EXIT ADVANCES NOBODY: it is written on its own matchUp and produces nothing in the next
 * round, no exit awarded to whoever stands or arrives there, no position sent on, no advance withdrawn. Who goes on
 * from a lucky draw's round is chosen (`luckyDrawAdvancement`), and a double exit chooses nobody.
 */
const producesNothing = (structure: Structure, drawDefinition?: DrawDefinition): boolean =>
  structure.structureType === CONTAINER || isLuckyBasedDraw(drawDefinition?.drawType);

export function doubleExitAdvancement<
  T extends CascadeParams & { targetData: PositionTargets; structure: Structure; score?: MatchUp['score'] },
>(args: T): ResultType {
  // THE CALL'S SCORE STAYS ON THE MATCHUP IT WAS ENTERED ON. Every write below spreads these params into
  // `modifyMatchUpScore` for ANOTHER matchUp (the produced exit, a convergence, a carry), so a score the double exit's
  // call carried, even an empty one, was written onto the produced exit too (a DEFAULTED kept it; a WALKOVER blanked
  // it). The double exit's own score is written by `setMatchUpState` before the cascade runs. A format the call
  // carried is the entered matchUp's for the same reason: it was copied onto the produced exit's matchUp.
  const { score: _callScore, matchUpFormat: _callFormat, ...params } = args as T & { matchUpFormat?: string };
  const { tournamentRecord, appliedPolicies, drawDefinition, matchUpsMap, targetData, structure, event } = params;
  const stack = 'doubleExitAdvancement';

  if (producesNothing(structure, drawDefinition)) return decorateResult({ result: { ...SUCCESS }, stack });

  const { matchUp: sourceMatchUp, targetMatchUps, targetLinks } = targetData;
  const { loserMatchUp, winnerMatchUp, loserTargetDrawPosition } = targetMatchUps;

  // the BYE this matchUp claimed while it was a single exit is not what a double exit leaves under the policy off
  if (
    !propagatesByeOnDoubleExit(appliedPolicies) &&
    reclaimSingleExitBye({
      loserTargetLink: targetLinks?.loserTargetLink,
      loserTargetDrawPosition,
      tournamentRecord,
      drawDefinition,
      sourceMatchUp,
      loserMatchUp,
      matchUpsMap,
      event,
    })
  ) {
    const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    const refreshed = positionTargets({
      matchUpId: (sourceMatchUp as HydratedMatchUp).matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
    });
    if (refreshed.error) return decorateResult({ result: refreshed, stack });
    return doubleExitAdvancement({ ...params, targetData: { ...targetData, ...refreshed, matchUp: sourceMatchUp } });
  }

  // if the loserMatchUp is a WALKOVER or DEFAULTED and has no participants assigned, then it is an 'empty' exit
  // an 'empty' exit is an exit propagated by a double walkover or double default
  const loserMatchUpIsEmptyExit =
    isExit(loserMatchUp?.matchUpStatus) &&
    !(loserMatchUp as HydratedMatchUp).sides?.map((side) => side.participantId ?? side.participant).filter(Boolean)
      .length;

  // `=== DOUBLE_WALKOVER` here meant "is this a double exit" while naming itself so, and a
  // DOUBLE_DEFAULT loserMatchUp took the false branch — measured 14 times over the 600-seed sweep
  // window against 33 DOUBLE_WALKOVERs.
  const loserMatchUpIsDoubleExit = isDoubleExit(loserMatchUp?.matchUpStatus);

  logAdvancement(stack, {
    newline: true,
    color: 'brightyellow',
    keyColors: { sourceMatchUpId: 'brightcyan', loserMatchUpId: 'brightmagenta', winnerMatchUpId: 'brightgreen' },
    sourceMatchUpId: sourceMatchUp?.matchUpId,
    sourceStatus: params.matchUpStatus,
    sourceDP: JSON.stringify(sourceMatchUp?.drawPositions),
    loserMatchUpId: loserMatchUp?.matchUpId,
    loserStatus: loserMatchUp?.matchUpStatus,
    loserDP: JSON.stringify(loserMatchUp?.drawPositions),
    loserTargetDP: loserTargetDrawPosition,
    loserIsEmptyExit: loserMatchUpIsEmptyExit,
    loserIsDoubleExit: loserMatchUpIsDoubleExit,
    loserSides: JSON.stringify(
      loserMatchUp?.sides?.map((s) => ({ sn: s.sideNumber, pid: s.participantId?.slice(0, 8), fed: s.participantFed })),
    ),
    winnerMatchUpId: winnerMatchUp?.matchUpId,
    winnerStatus: winnerMatchUp?.matchUpStatus,
    winnerDP: JSON.stringify(winnerMatchUp?.drawPositions),
  });

  /**
   * A loser matchUp that is ALREADY a BYE can still be owed one — and before this branch, NOTHING is what it got.
   *
   * `handleLoserMatchUp` offers a target exactly two things: a BYE (`advanceByeToLoserMatchUp`) or a
   * produced WALKOVER (`conditionallyAdvanceDrawPosition`). The guard below read
   * `matchUpStatus !== BYE` as "there is nothing to place here" and skipped the function, so on this
   * path the target received **neither** — the position a double exit was supposed to feed was left
   * vacant, and nobody could ever fill it. A matchUp is `BYE` as soon as ONE of its positions is a
   * draw BYE; the OTHER can still be that vacant slot, and that combination is the whole defect.
   *
   * The rule: *a DOUBLE_WALKOVER in a source structure can logically only produce a BYE
   * in a target structure* — a double exit removes BOTH competitors, so nobody will ever arrive, and
   * a position that will receive nobody is a BYE.
   *
   * ## Why this is gated on the policy, when the rule reads as universal
   *
   * Two alternatives to the gate were built and measured, and both are worse:
   *
   * 1. **Route this case through `handleLoserMatchUp` with the policy off** — it takes the
   *    produced-WALKOVER branch and writes a `winningSide` onto a matchUp that contains a BYE,
   *    AWARDING IT TO THE BYE, which `exitAwardable` forbids outright. It also
   *    leaves the downstream slot unclaimable, so it fixes nothing.
   * 2. **Place the BYE unconditionally** — census over six arms: **2 closed, 11 OPENED.** Three
   *    `ERR_EXISTING_POSITION_ASSIGNMENT` after mutating, three `WINNING_SIDE_ADVANCEMENT_MISMATCH`,
   *    and a `BYE_WON` on COMPASS. A drawPosition is a number in ONE structure, and an unconditional
   *    BYE placement pushes it into occupied positions across a link — the trap #4907 closed in five
   *    other places.
   *
   * So the semantic is right, and since #5029 it is the default (`propagatesByeOnDoubleExit`); `doubleExitPropagateBye:
   * false` keeps the older behaviour. Behind
   * the policy the census is **0 closed, 0 opened, 0 changed** on all six arms.
   *
   * `assignDrawPositionBye` returns early on a position that already holds a BYE, so this is a no-op
   * wherever the slot is already settled.
   */
  const loserTargetStillOpen = !!(
    propagatesByeOnDoubleExit(appliedPolicies) &&
    loserMatchUp?.matchUpStatus === BYE &&
    loserTargetDrawPosition !== undefined &&
    !getPositionAssignments({
      structureId: targetLinks?.loserTargetLink?.target?.structureId,
      drawDefinition,
    }).positionAssignments?.find((assignment) => assignment.drawPosition === loserTargetDrawPosition)?.participantId
  );

  if (loserTargetStillOpen) {
    const result = advanceByeToLoserMatchUp({
      loserTargetLink: targetLinks?.loserTargetLink,
      loserSourceMatchUp: sourceMatchUp,
      loserTargetDrawPosition,
      tournamentRecord,
      drawDefinition,
      sourceMatchUp,
      loserMatchUp,
      matchUpsMap,
      event,
    });
    if (result?.error) return decorateResult({ result, stack });
  }

  /**
   * A FIRST_MATCHUP loser link carries a loser only if it WAS their first match.
   *
   * `isFedLoserEligible` states that rule — zero prior SCORED wins — and the engine applies it on
   * the ordinary loser path (`directLoser`) and on the swap path (`reconcileFedLoserEligibility`).
   * The double-exit path applied it NOWHERE, on either branch below, so a produced exit travelled a
   * first-match link for participants who had already won a match.
   *
   * Measured on FIRST_MATCH_LOSER_CONSOLATION 16/16 `nonRandom: 20324524` (2026-09-21): both of
   * `Main|2|1`'s drawPositions carry **one prior win**, so neither is a first-match loser and
   * nothing about that matchUp belongs in the consolation. Its DOUBLE_WALKOVER was carried through
   * the consolation BYE into `Consolation|3|1` anyway, taking side 1 — the very side the winner of
   * `Consolation|1|1` then advanced into. A participant and the exit that should not be there ended
   * up on the same side, and she was awarded a win that never advanced.
   *
   * `getDrawInconsistencies` reports that as `WINNER_NOT_ADVANCED` using THIS SAME predicate, which
   * is how the engine came to contradict its own integrity check: the check knew the rule and the
   * propagation did not.
   *
   * **This does not narrow the 2026-09-20 rule** — *"the missing WALKOVER [must be] advanced
   * past the BYE in consolation R2P1"* — which was driven on a MAIN ROUND 1 double walkover. A
   * round-1 loser has zero prior wins, is eligible, and still carries onward exactly as certified.
   * What changes is only the case the rule was never true of.
   *
   * Prior rounds ONLY, as `reconcileFedLoserEligibility` counts them: a win in the matchUp being
   * exited is not a PRIOR win.
   */
  let loserFeedEligible = true;
  const loserTargetLink = targetLinks?.loserTargetLink;
  if (loserMatchUp && loserTargetLink?.linkCondition === FIRST_MATCHUP) {
    const { structure: sourceStructure } = findStructure({
      structureId: sourceMatchUp?.structureId,
      drawDefinition,
    });
    const { matchUps: structureMatchUps } = getAllStructureMatchUps({
      afterRecoveryTimes: false,
      structure: sourceStructure,
      inContext: true,
      drawDefinition,
      event,
    });
    const priorRounds = (structureMatchUps ?? []).filter(
      (matchUp) => (matchUp.roundNumber ?? 0) < (sourceMatchUp?.roundNumber ?? 0),
    );
    const anyEligible = (sourceMatchUp?.drawPositions ?? [])
      .filter(Boolean)
      .some((drawPosition) =>
        isFedLoserEligible({ sourceMatchUps: priorRounds, loserDrawPosition: drawPosition, loserTargetLink }),
      );

    if (!anyEligible) {
      logAdvancement(stack, {
        color: 'yellow',
        decision: 'FIRST_MATCHUP_ineligible__no_loser_propagation',
        drawPositions: JSON.stringify(sourceMatchUp?.drawPositions),
        sourceRound: sourceMatchUp?.roundNumber,
      });
      // The LOSER side only. The winner target below still advances — a double exit's winner
      // progression has nothing to do with who may be fed into a consolation.
      loserFeedEligible = false;
    }
  }

  if (loserFeedEligible && loserMatchUp && loserMatchUp.matchUpStatus !== BYE) {
    const result = handleLoserMatchUp({
      loserMatchUpIsEmptyExit,
      loserMatchUpIsDoubleExit,
      loserTargetDrawPosition,
      appliedPolicies,
      tournamentRecord,
      drawDefinition,
      sourceMatchUp,
      loserMatchUp,
      targetLinks,
      matchUpsMap,
      params,
      event,
      stack,
    });
    if (result?.error) return decorateResult({ result, stack });
  } else if (
    loserFeedEligible &&
    loserMatchUp &&
    !loserTargetStillOpen &&
    isExit(producedExitStatus(params.matchUpStatus))
  ) {
    /**
     * A LOSER TARGET THAT ALREADY HOLDS A BYE STILL RECEIVES THE EXIT — it just does not become one.
     *
     * The guard above reads `matchUpStatus !== BYE` as "there is nothing to do here", and for the
     * two things `handleLoserMatchUp` offers — placing a BYE, or awarding a produced WALKOVER —
     * that is right: a matchUp holding a BYE needs neither, and awarding it would hand the match to
     * the BYE, which `exitAwardable` forbids outright. But there is a third thing
     * the target is owed, and it was getting nothing at all: THE RECORD OF THE EXIT THAT ARRIVED.
     *
     * Reported 2026-09-20, driving FIRST_MATCH_LOSER_CONSOLATION 8 in TMX with BYEs on Main
     * drawPositions 1 and 2 and `MAIN|1|2` a DOUBLE_WALKOVER: *"the DOUBLE_WALKOVER from Main R1P2
     * does not produce a WALKOVER as the matchUpStatusCode provenance for consolation dp4 as it
     * should, and also that the missing WALKOVER is not advanced past the [...] BYE in consolation
     * R2P1 which should produce a matchUpStatus: WALKOVER in consolation R3P1 with winningSide: 2."*
     *
     * `conditionallyAdvanceDrawPosition` is the same function the winner target goes through and it
     * already keeps a BYE-held target a BYE, derives the arriving side structurally and projects the
     * codes from provenance — so the loser target is handed to it rather than to a second
     * derivation of those rules. No `walkoverWinningSide` is passed: on a BYE-held target it has
     * none, and supplying one is what awarded the BYE in the alternative measured above.
     *
     * Then the exit travels, which in a consolation can mean more than one hop — `CONSOLATION|1|1`
     * and `CONSOLATION|2|1` are both BYE-held in the scenario above.
     */
    const result = stampExitOnByeHeldLoserTarget(
      {
        loserTargetDrawPosition,
        drawDefinition,
        sourceMatchUp,
        loserMatchUp,
        matchUpsMap,
        params,
        stack,
      },
      directLoserSeat(sourceMatchUp, loserMatchUp, loserTargetLink, loserTargetDrawPosition, true),
    );
    if (result.error) return decorateResult({ result, stack });

    /**
     * AN EXIT THAT WAS NOT RECORDED HERE DOES NOT TRAVEL ON FROM HERE.
     *
     * The stamp above declines a target position that already holds a BYE — *"it is SETTLED, and the
     * BYE is its record"* — and the carry ran regardless, so an exit was carried onward from a
     * matchUp it had never been recorded on. When the loser target's own seat is the BYE, the loser
     * who will never arrive is ALREADY represented, by that BYE, and the matchUp's other side is
     * free to hold somebody real.
     *
     * Measured 2026-09-28 on MODIFIED_FEED_IN_CHAMPIONSHIP and CURTIS_CONSOLATION 16/16 with
     * `Main|1|1` and `Main|1|2` both DOUBLE_WALKOVER. `Main|2|1` converges; its loser seat,
     * Consolation drawPosition 4, has been a BYE since the first exit. The carry put an exit on
     * `Consolation|3|2` side 2 — the side `Consolation|2|4`'s survivor advances into:
     *
     *     Consolation|3|2   WALKOVER ws=1   dp=3.11   both sides hold a PARTICIPANT
     *     Consolation|4|1   TO_BE_PLAYED    dp=3.11   and both of them advanced out of it
     *
     * A played match was decided as a walkover against somebody who was there, the final filled
     * from one semifinal, and the other semifinal's score was refused with
     * `ERR_EXISTING_POSITION_ASSIGNMENT` after the mutation had written.
     */
    if (result.stamped) {
      // derived fresh: the write above changed the draw the next hop is decided on
      const refreshed = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
      const carried = carryExitOnward({
        fromMatchUp: refreshed.find((m) => m.matchUpId === loserMatchUp.matchUpId) ?? loserMatchUp,
        EXIT: producedExitStatus(params.matchUpStatus),
        originMatchUpId: sourceMatchUp?.matchUpId,
        inContextDrawMatchUps: refreshed,
        drawDefinition,
        matchUpsMap,
        params,
        stack,
      });
      if (carried.error) return decorateResult({ result: carried, stack });
    }
  }
  if (winnerMatchUp) {
    logAdvancement(stack, {
      color: 'cyan',
      decision: 'conditionallyAdvanceWinner',
      winnerMatchUpId: winnerMatchUp.matchUpId,
    });
    const result = conditionallyAdvanceDrawPosition({
      ...params,
      matchUpId: winnerMatchUp.matchUpId,
      targetMatchUp: winnerMatchUp,
      tournamentRecord,
      sourceMatchUp,
    });
    if (result.error) return decorateResult({ result, stack });
  }

  return decorateResult({ result: { ...SUCCESS }, stack });
}

function handleLoserMatchUp({
  loserMatchUpIsEmptyExit,
  loserMatchUpIsDoubleExit,
  loserTargetDrawPosition,
  appliedPolicies,
  tournamentRecord,
  drawDefinition,
  sourceMatchUp,
  loserMatchUp,
  targetLinks,
  matchUpsMap,
  params,
  event,
  stack,
}: LoserTargetArgs &
  Pick<CascadeParams, 'appliedPolicies' | 'tournamentRecord' | 'event'> & {
    loserMatchUpIsEmptyExit: boolean;
    loserMatchUpIsDoubleExit: boolean;
    targetLinks: PositionTargetLinks;
  }) {
  const { loserTargetLink } = targetLinks;
  const propagateBye = propagatesByeOnDoubleExit(appliedPolicies);

  /**
   * Does this target hold a RESERVED drawPosition for the arrival the double exit will never send?
   *
   * This read `loserMatchUp.feedRound && loserMatchUp.sides?.[0]?.participantFed`, and the second
   * conjunct said nothing: `participantFed` was assigned to side 1 by `getSide` **iff** the round was
   * a feed round, so the condition tested `feedRound` twice. It is one of the two disjuncts that admit
   * a double exit's BYE into the target structure — a real decision path standing on a round-level
   * flag wearing a per-side name. Same family as punch-list P3.
   *
   * `hasFedDrawPosition` is the fact the pair was groping for, and it is not the same as `feedRound`:
   * `DOUBLE_ELIMINATION`'s Main final is a feed round that reserves nothing. See `getRoundMatchUps`.
   */
  const targetFedIn = loserMatchUp.hasFedDrawPosition;

  if (propagateBye || targetFedIn) {
    logAdvancement(stack, {
      color: 'cyan',
      decision: 'advanceByeToLoserMatchUp',
      propagateBye,
      targetFedIn: !!targetFedIn,
    });
    return advanceByeToLoserMatchUp({
      loserSourceMatchUp: sourceMatchUp,
      loserTargetDrawPosition,
      tournamentRecord,
      loserTargetLink,
      drawDefinition,
      sourceMatchUp,
      loserMatchUp,
      matchUpsMap,
      event,
    });
  }

  /**
   * A LOSER SEAT THAT STILL HOLDS A BYE HERE IS SETTLED: nothing is produced onto it. Under the policy off, a BYE this
   * matchUp's own cascade propagated there has already given way to the produced exit by now (`reclaimSingleExitBye`
   * for a double exit entered, `serveConvergedLoserLink` for one converged), so what stays is
   * a BYE the draw placed at generation, or one a fed-in seat takes whatever the policy.
   *
   * Before that a propagated BYE was settled here too: two opposed debate agents had concluded it stays (census
   * 20694910, COMPASS 32/30 policy-off: `South|1|2` dp 3), and the same double exit then left a BYE or the produced exit
   * on its seat depending on the order the results were entered (COMPASS 8/8 20853116, `South|1|1`).
   *
   * It is asked BEFORE the empty-exit branch. A seat can become a BYE while its matchUp holds only a pending exit from
   * the other side; re-converging, a matchUp that found such a pending walkover with nobody in it made it a double
   * walkover over the BYE (census policy-off 20551581, COMPASS 32/31: `South|1|4`'s loser seat in `Southeast|1|2`).
   */
  const { positionAssignments } = getPositionAssignments({ structureId: loserMatchUp.structureId, drawDefinition });
  if (positionAssignments?.find((assignment) => assignment.drawPosition === loserTargetDrawPosition)?.bye) {
    return { ...SUCCESS };
  }

  if (loserMatchUpIsEmptyExit && !ownPendingExit(loserMatchUp, sourceMatchUp, matchUpsMap)) {
    return handleEmptyExitLoser(
      {
        loserTargetDrawPosition,
        drawDefinition,
        sourceMatchUp,
        loserMatchUp,
        matchUpsMap,
        params,
        stack,
      },
      directLoserSeat(sourceMatchUp, loserMatchUp, loserTargetLink, loserTargetDrawPosition, true),
    );
  }

  if (loserMatchUpIsDoubleExit) {
    logAdvancement(stack, {
      color: 'brightyellow',
      decision: 'SKIP_loserMatchUp_already_doubleExit',
      loserMatchUpId: loserMatchUp.matchUpId,
    });
    return { ...SUCCESS };
  }

  const { feedRound, matchUpId } = loserMatchUp;
  // the side opposite the loser's target position, read structurally: a lone position's side is not its index
  const loserTargetSide = getDrawPositionSideNumber({
    matchUp: { ...loserMatchUp, sides: undefined },
    structureId: loserMatchUp.structureId,
    drawPosition: loserTargetDrawPosition,
    drawDefinition,
  });
  const walkoverWinningSide: number | undefined = feedRound ? 2 : loserTargetSide && 3 - loserTargetSide;
  logAdvancement(stack, {
    color: 'cyan',
    decision: 'conditionallyAdvanceLoser',
    feedRound,
    walkoverWinningSide,
    loserMatchUpId: matchUpId,
  });
  return conditionallyAdvanceDrawPosition(
    { ...params, targetMatchUp: loserMatchUp, walkoverWinningSide, tournamentRecord, sourceMatchUp, matchUpId },
    directLoserSeat(sourceMatchUp, loserMatchUp, loserTargetLink, loserTargetDrawPosition, true),
  );
}

/**
 * Record an arriving exit on a loser target that already holds a BYE, WITHOUT making it one.
 *
 * The two things `handleLoserMatchUp` can offer a target — a BYE, or a produced WALKOVER — are both
 * wrong here, which is why the guard that skips this case exists. What the target is owed is the
 * third thing: the record of the exit that arrived at the drawPosition the loser link named, on
 * that position's own side, with the matchUp still reading `BYE`.
 *
 * The exiting side is derived the way this file's sibling loser paths already derive it —
 * `handleLoserMatchUp`'s `walkoverWinningSide` and `handleEmptyExitLoser`'s `exitingSideNumber` —
 * from where `loserTargetDrawPosition` sits in the target's ascending `drawPositions`, and side 1
 * on a feed round because a fed position IS side 1 (`draw-positions.md` rule 4).
 *
 * This is NOT the derivation rejected on 2026-09-20. That one asked which of two positions had
 * ADVANCED, a question the array genuinely cannot answer. This one is handed the drawPosition by
 * the loser link itself and only has to locate it.
 *
 * Only the arriving side is stamped. The BYE beside it has an origin too — the source structure's
 * own BYE — but establishing it needs the paired feeder's status, which is `buildSideExitProvenance`'s
 * job on the winner path and not a fact this write knows. An unattributed entry is worse than none.
 */
function stampExitOnByeHeldLoserTarget(
  { loserTargetDrawPosition, drawDefinition, sourceMatchUp, loserMatchUp, matchUpsMap, params, stack }: LoserTargetArgs,
  loserSeat?: ReturnType<typeof directLoserSeat>,
): { error?: ErrorType; success?: boolean; stamped?: boolean } {
  // THE TARGET POSITION MUST BE GENUINELY VACANT. A loser target drawPosition that already holds a
  // draw BYE is not an empty slot awaiting an arrival — it is SETTLED, and the BYE is its record.
  // Stamping an exit there says "this side came from a double walkover" about a side that came from
  // the draw, which is false. Measured 2026-09-20 on FIRST_MATCH_LOSER_CONSOLATION 8 with BOTH Main
  // first-round matchUps double-walked-over: `Consolation|2|1` drawPosition 1 IS a BYE, and without
  // this test it gained a WALKOVER origin that `byeMeetingAProducedExit` pins as a reserved slot.
  // A position holding a PARTICIPANT is likewise not ours — somebody already arrived there.
  const { positionAssignments } = getPositionAssignments({ structureId: loserMatchUp.structureId, drawDefinition });
  const targetAssignment = positionAssignments?.find(
    (assignment) => assignment.drawPosition === loserTargetDrawPosition,
  );
  if (targetAssignment?.bye || targetAssignment?.participantId) return { ...SUCCESS, stamped: false };

  // the loser's target side, read structurally: a lone position's side is not its index
  const targetSide = getDrawPositionSideNumber({
    matchUp: { ...loserMatchUp, sides: undefined },
    structureId: loserMatchUp.structureId,
    drawPosition: loserTargetDrawPosition,
    drawDefinition,
  });
  const exitingSideNumber = loserMatchUp.feedRound ? 1 : targetSide;
  if (!targetSide || (exitingSideNumber !== 1 && exitingSideNumber !== 2)) {
    return { ...SUCCESS, stamped: false };
  }

  const noContextLoserMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp) => matchUp.matchUpId === loserMatchUp.matchUpId,
  );
  if (!noContextLoserMatchUp) return { error: MISSING_MATCHUP };

  // ACCUMULATE: the other side can already carry an origin recorded by an earlier propagation.
  const provenance = keyDirectLoserReceipt(
    buildCarriedExitProvenance({
      sourceMatchUpId: sourceMatchUp?.matchUpId,
      previousMatchUpStatus: params.matchUpStatus,
      matchUpStatus: params.matchUpStatus,
      exitingSideNumber,
    }),
    loserSeat,
    loserMatchUp.matchUpId,
    exitingSideNumber,
  );

  logAdvancement(stack, {
    color: 'brightcyan',
    keyColors: { decision: 'brightgreen' },
    decision: 'BYE_HELD_loser_target_records_exit',
    loserMatchUpId: loserMatchUp.matchUpId,
    loserTargetDrawPosition,
    exitingSideNumber,
  });

  const result = modifyMatchUpScore({
    retainedStatusCodes: { matchUpId: noContextLoserMatchUp.matchUpId },
    appliedPolicies: params.appliedPolicies,
    matchUpId: loserMatchUp.matchUpId,
    matchUp: noContextLoserMatchUp,
    // the BYE is untouched, and a BYE is never won
    matchUpStatus: BYE,
    removeScore: true,
    context: stack,
    drawDefinition,
  });
  if (result.error) return result;

  mergeSideExitProvenance({ matchUp: noContextLoserMatchUp, provenance });
  return { ...SUCCESS, stamped: true };
}

/**
 * The pending exit on the loser matchUp is this source's own: every side it records came from `sourceMatchUp`. A double
 * exit re-scored as another double exit (DOUBLE_WALKOVER to DOUBLE_DEFAULT) sends its loser to the seat it already holds,
 * so the exit is restamped there rather than converged with itself into a double exit that sends a produced exit on
 * (COMPASS 32/24 policy off 200696: `West|2|1`'s re-score made `Southwest|1|1` a DOUBLE_WALKOVER with one side).
 */
function ownPendingExit(
  loserMatchUp: HydratedMatchUp,
  sourceMatchUp: HydratedMatchUp | undefined,
  matchUpsMap: MatchUpsMap,
): boolean {
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === loserMatchUp.matchUpId);
  const entries = Object.values(getSideExitProvenance({ matchUp: stored }) ?? {});
  return (
    !!sourceMatchUp?.matchUpId &&
    entries.length > 0 &&
    entries.every((entry) => entry?.sourceMatchUpId === sourceMatchUp.matchUpId)
  );
}

function handleEmptyExitLoser(
  { loserTargetDrawPosition, drawDefinition, sourceMatchUp, loserMatchUp, matchUpsMap, params, stack }: LoserTargetArgs,
  loserSeat?: ReturnType<typeof directLoserSeat>,
) {
  // WHICH double exit this convergence becomes, from BOTH origins rather than the arriving one
  // alone. `loserMatchUp` already carries the exit produced by the first arrival, which IS the other
  // side's origin.
  //
  // Reading only `params.matchUpStatus` made the stored status a function of ENTRY ORDER: measured
  // on SINGLE_ELIMINATION 8 and 16, the same two feeders give DOUBLE_DEFAULT one way and
  // DOUBLE_WALKOVER the other, while the per-side facts are identical in both.
  //
  // Passing the target's PRODUCED exit beside the arriving RAW status is sound because
  // `producedExitStatus` preserves the flavour family — DOUBLE_DEFAULT produces DEFAULTED, both
  // default-flavoured — so the collapse classifies them the same either way.
  const DOUBLE_EXIT = collapseDoubleExitStatus([params.matchUpStatus, loserMatchUp?.matchUpStatus]);

  const noContextLoserMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp) => matchUp.matchUpId === loserMatchUp.matchUpId,
  );

  logAdvancement(stack, {
    color: 'brightred',
    decision: 'EMPTY_EXIT_converting_to_DOUBLE_EXIT',
    loserMatchUpId: loserMatchUp.matchUpId,
    currentStatus: loserMatchUp.matchUpStatus,
    newStatus: DOUBLE_EXIT,
  });

  if (noContextLoserMatchUp) {
    // This is the SECOND arrival at a convergence: the target already carries the exit the first
    // arrival produced, and — measured over the exit-propagation suite, 222 of 223 firings — already
    // carries that side's provenance. Recording the arriving side and projecting the codes from the
    // union is what makes the pair order-invariant.
    //
    // The arriving side is where the cascade is directing this loser. `loserTargetDrawPosition` names
    // that drawPosition and the target's `drawPositions` are in side order, which is the same
    // derivation the sibling non-empty branch uses for `walkoverWinningSide`. Measured across those
    // 223 firings it resolves to a valid side every time, and to the side the existing provenance
    // does NOT hold in every case but one — a re-score of the same side, where replacing is right.
    // read structurally: a lone position's side is not its index (0 when the position is absent, which the
    // provenance builder refuses, as `indexOf + 1` gave)
    const exitingSideNumber =
      getDrawPositionSideNumber({
        matchUp: { ...loserMatchUp, sides: undefined },
        structureId: loserMatchUp.structureId,
        drawPosition: loserTargetDrawPosition,
        drawDefinition,
      }) ?? 0;
    const arrivingProvenance = buildCarriedExitProvenance({
      previousMatchUpStatus: params.matchUpStatus,
      sourceMatchUpId: sourceMatchUp?.matchUpId,
      matchUpStatus: params.matchUpStatus,
      exitingSideNumber,
    });
    const provenance = keyDirectLoserReceipt(arrivingProvenance, loserSeat, loserMatchUp.matchUpId, exitingSideNumber);

    // GENERATED, not hand-built. The previous pair was `[{ matchUpStatus: EXIT, previousMatchUpStatus:
    // DOUBLE_EXIT, sideNumber: 1 }, { matchUpStatus: EXIT, previousMatchUpStatus: params.matchUpStatus,
    // sideNumber: 2 }]`, which was wrong in three ways at once: side 1's `previousMatchUpStatus` was
    // the target's own COLLAPSED status rather than an origin, both sides took the ARRIVING exit's
    // produced status, and the write replaced an array whose other entry was still true. In the mixed
    // case that stored `{ matchUpStatus: DEFAULTED, previousMatchUpStatus: DOUBLE_WALKOVER }` — a
    // walkover origin producing a default — and it stored the opposite in the opposite entry order.

    const result = modifyMatchUpScore({
      ...params,
      matchUp: noContextLoserMatchUp,
      matchUpId: loserMatchUp.matchUpId,
      matchUpStatus: DOUBLE_EXIT,
      retainedStatusCodes: { matchUpId: noContextLoserMatchUp.matchUpId },
      winningSide: undefined,
      removeScore: true,
      context: stack,
    });
    if (result.error) return result;

    mergeSideExitProvenance({ matchUp: noContextLoserMatchUp, provenance });

    // THE CONVERGENCE IS NOW A DOUBLE EXIT, AND A DOUBLE EXIT PRODUCES AN EXIT DOWNSTREAM.
    //
    // `doubleExitAdvancement` does exactly that for the matchUp the director scored — its winner
    // target gets a produced exit through `conditionallyAdvanceDrawPosition`. A matchUp that becomes
    // a double exit HERE, as a consequence, got nothing: the cascade treated it as a leaf and
    // stopped. So the second of two adjacent double exits converted the consolation matchUp and its
    // own winner target was never told.
    //
    // Reported from TMX 2026-09-20, FIRST_MATCH_LOSER_CONSOLATION 8, `Main|1|1` and `Main|1|2` both
    // DOUBLE_WALKOVER: `Consolation|1|1` collapses to DOUBLE_WALKOVER correctly, and
    // `Consolation|2|1` — which holds a propagated BYE on one side and the slot fed from `1|1` on
    // the other — stayed `BYE` with NO `matchUpStatusCodes` at all, so nothing reached
    // `Consolation|3|1`. As reported: *"we're just missing that produced WALKOVER in r2p1 that encounters
    // the BYE."*
    //
    // The winner target is re-derived from FRESH in-context matchUps: the write above has just
    // changed this matchUp's status, and `positionTargets` reads that status.
    const onward = advanceConvergedWinner({
      convergedMatchUp: loserMatchUp,
      drawDefinition,
      matchUpsMap,
      DOUBLE_EXIT,
      params,
      stack,
    });
    if (onward?.error) return onward;

    // ...and under the policy off its loser seat shows the exit it produced, not a BYE placed there while it was a single
    // exit (census COMPASS 8/8 20853116: `South|1|1` kept `West|1|1`'s BYE when its two
    // produced exits converged, where the re-scored order left the produced walkover)
    if (!propagatesByeOnDoubleExit(params.appliedPolicies)) {
      const converged = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps?.find(
        (candidate) => candidate.matchUpId === loserMatchUp.matchUpId,
      );
      const served =
        converged &&
        serveConvergedLoserLink({ convergedMatchUp: converged, drawDefinition, matchUpsMap, params, stack });
      if (served?.error) return served;
    }

    return result;
  }

  return { ...SUCCESS };
}

/**
 * A CONVERGENCE PRODUCES AN EXIT FOR ITS WINNER TARGET, and for nothing else.
 *
 * Two routes reach a convergence and they must leave the same draw. `handleEmptyExitLoser` is taken
 * when the second exit arrives at a target nobody has ever sat in; `advanceFromTarget` is taken when
 * it arrives on a RE-SCORE, at a target whose occupant this mutation has just removed. Both call
 * this, so the onward step cannot differ between them.
 *
 * ONLY THE WINNER TARGET. The convergence's own LOSER link is deliberately not walked: whatever the
 * link feeds was already resolved when the FIRST exit arrived — a seat that can never receive a
 * loser is a BYE by then (`propagateUnfillableLoserBye`) — and the second exit changes nothing about
 * it. Walking it anyway was measured 2026-09-28 on COMPASS and OLYMPIC 16/16: recursing into
 * `doubleExitAdvancement` stamped a carried exit on `South|2|1` side 1, which is the seat the loser
 * of `West|1|2` arrives into — a real participant marked as carrying an exit nobody delivered.
 *
 * The winner target is re-derived from FRESH in-context matchUps: the convergence's status changed a
 * moment ago, and `positionTargets` reads that status.
 */
function advanceConvergedWinner({
  convergedMatchUp,
  drawDefinition,
  matchUpsMap,
  DOUBLE_EXIT,
  params,
  stack,
}: {
  convergedMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  DOUBLE_EXIT?: MatchUpStatusUnion;
  params: CascadeParams;
  stack: string;
}) {
  const refreshed = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
  const convergedTargets = positionTargets({
    matchUpId: convergedMatchUp.matchUpId,
    inContextDrawMatchUps: refreshed,
    drawDefinition,
  });
  if (convergedTargets.error) return decorateResult({ result: convergedTargets, stack });
  const convergedWinnerMatchUp = convergedTargets?.targetMatchUps?.winnerMatchUp;
  if (!convergedWinnerMatchUp) return { ...SUCCESS };

  logAdvancement(stack, {
    color: 'cyan',
    decision: 'CONVERGED_advance_its_own_winner',
    from: convergedMatchUp.matchUpId,
    to: convergedWinnerMatchUp.matchUpId,
  });
  return conditionallyAdvanceDrawPosition({
    ...params,
    // derived for the matchUp the exit ARRIVED in; it names a different seat in the next one
    walkoverWinningSide: undefined,
    inContextDrawMatchUps: refreshed,
    matchUpId: convergedWinnerMatchUp.matchUpId,
    targetMatchUp: convergedWinnerMatchUp,
    sourceMatchUp: inContextLoserMatchUp(refreshed, convergedMatchUp.matchUpId) ?? convergedMatchUp,
    matchUpStatus: DOUBLE_EXIT,
    drawDefinition,
    matchUpsMap,
  });
}

/** a double exit's own position, found in its target, is taken back across the links it was advanced over */
function withdrawOwnAdvancement({
  targetMatchUpDrawPositions,
  sourceDrawPositions,
  ...release
}: Omit<Parameters<typeof releaseAdvancedDrawPositionAcrossLinks>[0], 'drawPosition'> & {
  targetMatchUpDrawPositions: number[];
  sourceDrawPositions: number[];
}) {
  for (const drawPosition of targetMatchUpDrawPositions.filter((position) => sourceDrawPositions.includes(position))) {
    releaseAdvancedDrawPositionAcrossLinks({ ...release, drawPosition });
  }
}

/**
 * The target's positions that no feeder holds any more, taken back as the source's own stale advances (see the caller),
 * and the positions the target still holds.
 */
function withdrawStaleAdvances({
  targetMatchUpDrawPositions,
  inContextDrawMatchUps,
  staleCandidates,
  tournamentRecord,
  drawDefinition,
  targetMatchUp,
  matchUpsMap,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  targetMatchUpDrawPositions: number[];
  /** only a double exit's target in the same structure can hold one */
  staleCandidates: boolean;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  targetMatchUp: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  event?: Event;
}): number[] {
  if (!staleCandidates || !targetMatchUpDrawPositions.length) return targetMatchUpDrawPositions;
  const feeders = inContextDrawMatchUps.filter((matchUp) => matchUp.winnerMatchUpId === targetMatchUp.matchUpId);
  const structureMatchUps = matchUpsMap?.mappedMatchUps?.[targetMatchUp.structureId]?.matchUps ?? [];
  const orphans = targetMatchUpDrawPositions.filter((drawPosition) => {
    if (feeders.some((feeder) => feeder.drawPositions?.includes(drawPosition))) return false;
    const { initialRoundNumber } = getInitialRoundNumber({ drawPosition, matchUps: structureMatchUps });
    return !!initialRoundNumber && initialRoundNumber < (targetMatchUp.roundNumber ?? 0);
  });
  if (!orphans.length) return targetMatchUpDrawPositions;
  withdrawOwnAdvancement({
    clearDrawPosition,
    fromRoundNumber: targetMatchUp.roundNumber as number,
    structureId: targetMatchUp.structureId,
    targetMatchUpDrawPositions,
    sourceDrawPositions: orphans,
    withdrawingExit: true,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
  });
  return targetMatchUpDrawPositions.filter((drawPosition) => !orphans.includes(drawPosition));
}

/** the converged matchUp as the cascade now sees it — its status changed a moment ago */
function inContextLoserMatchUp(inContextDrawMatchUps: HydratedMatchUp[], matchUpId: string) {
  return inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUpId);
}

// 1. Assigns a WALKOVER or DEFAULTED status to the winnerMatchUp
// 2. Advances any drawPosition that is already present
/** a cascade's parameters, for the matchUp a double exit produces an exit into */
type TargetAdvanceParams = CascadeParams & {
  /** the side a produced exit awards, when the caller derived it for this target */
  walkoverWinningSide?: number;
  sourceMatchUp?: HydratedMatchUp;
  targetMatchUp: HydratedMatchUp;
  matchUpId: string;
};

/**
 * The target, stored, and its structure. The target is a matchUp in context: it names one of this draw's structures,
 * a round robin group's among them, so it is found as any possibly-nested structure is (`findStructure`). No link the
 * factory generates targets a group; one the draw does not hold is refused.
 */
function advancementTarget(
  { drawDefinition, targetMatchUp, matchUpsMap }: TargetAdvanceParams,
  stack: string,
): ResultType & { structure?: Structure; noContextTargetMatchUp?: MatchUp } {
  const noContextTargetMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp: MatchUp) => matchUp.matchUpId === targetMatchUp.matchUpId,
  );
  if (!noContextTargetMatchUp) return { error: MISSING_MATCHUP };
  const { structure } = findStructure({ drawDefinition, structureId: targetMatchUp.structureId });
  if (structure) return { structure, noContextTargetMatchUp };
  return decorateResult({
    info: 'the advancement target names a structure the draw does not hold',
    context: { structureId: targetMatchUp.structureId, matchUpId: targetMatchUp.matchUpId },
    result: { error: STRUCTURE_NOT_FOUND },
    stack,
  });
}

function conditionallyAdvanceDrawPosition(
  params: TargetAdvanceParams,
  loserSeat?: ReturnType<typeof directLoserSeat>,
): ResultType {
  const { inContextDrawMatchUps, tournamentRecord, drawDefinition, sourceMatchUp, targetMatchUp, matchUpsMap } = params;

  const stack = 'conditionallyAdvanceDrawPosition';

  // What the double exit PRODUCES, through the single implementation rather than another inline copy
  // of the mapping — it read `=== DOUBLE_DEFAULT ? DEFAULTED : WALKOVER` at both sites, two of four
  // independent derivations of one rule.
  //
  // A UNIFORM double exit produces its own flavour: DOUBLE_DEFAULT produces DEFAULTED. The
  // unattributed WALKOVER belongs to the MIXED case and is decided by `collapseDoubleExitStatus`
  // choosing DOUBLE_WALKOVER for the convergence, not here. (An earlier revision of this comment
  // said either flavour produces a WALKOVER; that over-read the ruling and the code was reverted
  // while the comment was not.)
  // a cascade carries the double exit's status, so an exit is produced
  const EXIT = producedExitStatus(params.matchUpStatus) as MatchUpStatusUnion;

  const { structure, noContextTargetMatchUp, ...missing } = advancementTarget(params, stack);
  if (!structure || !noContextTargetMatchUp) return missing;

  const sourceDrawPositions = sourceMatchUp?.drawPositions ?? [];
  // a matchUp nobody has reached may store no drawPositions at all (a lucky draw's later rounds)
  let targetMatchUpDrawPositions = noContextTargetMatchUp.drawPositions?.filter(Boolean) ?? [];

  const sameStructure = sourceMatchUp?.structureId === targetMatchUp.structureId;

  logAdvancement(stack, {
    newline: true,
    color: 'magenta',
    keyColors: { targetMatchUpId: 'brightcyan', sourceMatchUpId: 'brightyellow' },
    targetMatchUpId: targetMatchUp.matchUpId,
    targetStructureId: targetMatchUp.structureId?.slice(0, 8),
    targetRound: [targetMatchUp.roundNumber, targetMatchUp.roundPosition],
    targetDP: JSON.stringify(noContextTargetMatchUp.drawPositions),
    targetStatus: noContextTargetMatchUp.matchUpStatus,
    targetFeedRound: targetMatchUp.feedRound,
    sourceMatchUpId: sourceMatchUp?.matchUpId,
    sourceStructureId: sourceMatchUp?.structureId?.slice(0, 8),
    sourceRound: sourceMatchUp ? [sourceMatchUp.roundNumber, sourceMatchUp.roundPosition] : undefined,
    sourceDP: JSON.stringify(sourceDrawPositions),
    sameStructure,
    paramMatchUpStatus: params.matchUpStatus,
    EXIT,
  });

  // ensure targetMatchUp.drawPositions does not contain sourceMatchUp.drawPositions
  // this covers the case where a pre-existing advancement was made
  if (sameStructure && overlap(sourceDrawPositions, targetMatchUpDrawPositions)) {
    /**
     * A DOUBLE EXIT ADVANCES NOBODY, so a position of its own found downstream is taken back.
     *
     * **Order-dependent play at a convergence's winner target.** The filter below has always known such a position can
     * be here — *"this covers the case where a pre-existing advancement was made"* — and removed it from a LOCAL copy.
     * The matchUp kept it, and `hasDrawPosition` and `walkoverWinningSide` further down are read from the matchUp. Two
     * defects followed, measured 2026-09-28 on the 192-cell matrix:
     *
     *  - ORDER DEPENDENCE, 52 cells. The position is the seat the FIRST exit's arrival advanced as
     *    the pending winner, so which seat it is depends on which double exit was entered first.
     *  - THE EXIT AWARDED ITS OWN WIN, 24 cells. With exactly one position present the winner is
     *    read off that position, and it is the exit's own: `ws=1 dp=2` with the origin on side 1.
     *
     * It was not cosmetic either. Played to exhaustion over 56 draws the position sat in a seat a
     * real participant needed: stranded participants 36 -> 12, decided matchUps 704 -> 728, 24
     * draws better, 32 unchanged, none worse.
     *
     * What the target holds instead is a PENDING exit — the produced status, the origin on its
     * side, no position and no winner — which is what a later-round target (`Main|3|1`) always
     * held. The award is made when an opponent arrives.
     *
     * `withdrawingExit` because this IS the produced exit's own advancement being taken back, which
     * is the one case `releaseAdvancedDrawPosition`'s produced-exit guard must not protect.
     */
    if (isDoubleExit(params.matchUpStatus))
      withdrawOwnAdvancement({
        clearDrawPosition,
        // a matchUp a double exit's winner advances into has a round
        fromRoundNumber: targetMatchUp.roundNumber as number,
        structureId: targetMatchUp.structureId,
        targetMatchUpDrawPositions,
        withdrawingExit: true,
        sourceDrawPositions,
        event: params.event,
        tournamentRecord,
        drawDefinition,
        matchUpsMap,
      });
    targetMatchUpDrawPositions = targetMatchUpDrawPositions.filter(
      (drawPosition) => !sourceDrawPositions.includes(drawPosition),
    );
  }

  /**
   * ...AND A POSITION NO FEEDER HOLDS ANY MORE IS A STALE ADVANCE OUT OF THIS SOURCE. The test above knows the source's
   * own positions; it cannot see one the source advanced and has since released — an occupant who took a produced exit
   * here, went on, and left (the seat is dead: the source has become a double exit). Their position stayed a round on,
   * held by no feeder, and the exit this double exit now produces for that very seat found the target full (census
   * policy-off 20177818, CURTIS_CONSOLATION 16/11: `Consolation 1|4|1` refused ERR_EXISTING_POSITION_ASSIGNMENT after
   * the draw had changed, and the final then stalled). A position every feeder has let go of came from one of them by
   * a result that no longer stands, and is taken back the same way, as the source's own.
   */
  targetMatchUpDrawPositions = withdrawStaleAdvances({
    staleCandidates: sameStructure && isDoubleExit(params.matchUpStatus),
    targetMatchUpDrawPositions,
    inContextDrawMatchUps,
    event: params.event,
    tournamentRecord,
    drawDefinition,
    targetMatchUp,
    matchUpsMap,
  });

  // if there are 2 drawPositions in targetMatchUp, something is wrong
  if (sameStructure && targetMatchUpDrawPositions.length > 1)
    return decorateResult({ result: { error: DRAW_POSITION_ASSIGNED }, stack });

  const { pairedPreviousMatchUpIsDoubleExit, pairedPreviousMatchUp } = getPairedPreviousMatchUpIsDoubleExit({
    ...params,
    structure, // use locally-computed structure (from targetMatchUp.structureId)
  });

  logAdvancement(stack, {
    color: 'magenta',
    keyColors: { pairedMatchUpId: 'brightcyan' },
    pairedMatchUpId: pairedPreviousMatchUp?.matchUpId,
    pairedRound: pairedPreviousMatchUp
      ? [pairedPreviousMatchUp.roundNumber, pairedPreviousMatchUp.roundPosition]
      : undefined,
    pairedStatus: pairedPreviousMatchUp?.matchUpStatus,
    pairedStructureId: pairedPreviousMatchUp?.structureId?.slice(0, 8),
    pairedIsDoubleExit: pairedPreviousMatchUpIsDoubleExit,
  });

  // get the targets for the targetMatchUp
  const targetData = positionTargets({
    matchUpId: targetMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
  });
  if (targetData.error) return decorateResult({ result: targetData, stack });
  const { targetMatchUps, targetLinks } = targetData;

  const {
    loserTargetDrawPosition: nextLoserTargetDrawPosition,
    winnerMatchUp: nextWinnerMatchUp,
    loserMatchUp: nextLoserMatchUp,
  } = targetMatchUps;

  if (nextLoserMatchUp) {
    const { loserTargetLink } = targetLinks;
    const result = advanceByeToLoserMatchUp({
      loserTargetDrawPosition: nextLoserTargetDrawPosition,
      loserSourceMatchUp: targetMatchUp,
      loserMatchUp: nextLoserMatchUp,
      tournamentRecord,
      loserTargetLink,
      drawDefinition,
      sourceMatchUp,
      matchUpsMap,
    });
    if (result.error) return decorateResult({ result, stack });
  }

  const drawPositions = noContextTargetMatchUp.drawPositions?.filter(Boolean) ?? [];

  const hasDrawPosition = drawPositions.length === 1;
  // the one position present, when it is alone: not a side read, so it holds for either stored shape
  const [lonePosition] = drawPositions;
  /**
   * A PRODUCED EXIT IS AWARDED ONLY TO AN OPPONENT IN PLACE: it lands
   * pending until the opponent arrives. The lone drawPosition here can be a seat nobody occupies yet: one a
   * BYE advanced forward, still waiting for the loser fed into it from another structure. Census w1 9000477
   * (COMPASS 32/29): `South|1|3`'s double walkover produced into `South|2|2`, whose dp 7 had been BYE-advanced
   * from `South|1|4` and held no participant; the walkover was awarded to dp 7 and advanced it on, and when
   * the seat's real occupant arrived later `South|3|1` held two positions from one feeder.
   */
  const occupiedDrawPosition = hasDrawPosition && isOccupiedSeat({ structure, drawPosition: lonePosition });
  const walkoverWinningSide =
    params.walkoverWinningSide ||
    (occupiedDrawPosition &&
      getExitWinningSide({
        drawPosition: lonePosition,
        matchUpId: targetMatchUp.matchUpId,
        inContextDrawMatchUps,
      })) ||
    undefined;

  /**
   * ALREADY AN EXIT, AND NOT THE PROVENANCE FORM OF THE QUESTION — measured, 2026-09-27.
   *
   * This reads as a STATUS test standing in for a provenance question, which is the P3 defect class,
   * and the obvious correction is to ask whether either side already carries a DELIVERED exit:
   *
   *     carriedExitStatus(prov?.[side]) && isDoubleExit(prov?.[side]?.previousMatchUpStatus)
   *
   * **Do not.** It was built and run when the exit provenance moved out of `matchUpStatusCodes` and took the suite from
   * 4 failures to 21 — `exitPropagationMatrix` alone lost 13 cells across COMPASS and FIRST_ROUND_LOSER_CONSOLATION,
   * plus three census replays. It re-routes convergences this rule has nothing to do with, which is the same result
   * recorded for the analogous stronger form of `progressExitStatus`' RULE 4 gate.
   *
   * The state this gate MISSES is real and is tracked separately: a target holding two DELIVERED
   * double-walkover origins with `dps=[5, 6]` fails `!drawPositions.length`, so it settles as a single
   * `WALKOVER` with a `winningSide` while its own provenance describes a convergence. That is
   * pre-existing — measured identical on clean `dev` — and it wants a convergence PR and census arm of
   * its own, not a rider on the eviction.
   */
  // THE OCCUPANT OPPOSITE CARRIES AN EXIT, so the exit produced here meets it and converges (RULE 4) rather than
  // awarding them. Read off provenance on the occupant's side: the fed seat the exit arrives on can still be listed
  // (a first-round seat stays in the array once its participant is removed), so a count of one position does not
  // describe it. Census 20099689 (FIRST_ROUND_LOSER_CONSOLATION 8/7, `doubleExitPropagateBye: false`): `Main|1|4`
  // re-scored from a played win to a DOUBLE_DEFAULT produced a DEFAULTED onto its old loser's seat in
  // `Consolation|1|2`, opposite `Main|1|3`'s walkover loser carrying their WALKOVER, and awarded it to that loser.
  // The occupant's side as derived above, not only as a caller passed it: a double exit producing straight into its
  // winner target passes none, and the carrier there was awarded the exit (census DOUBLE_ELIMINATION 8/7,
  // 20522496: Julian carried `Main|1|2`'s walkover into `Backdraw|3|1`, `Backdraw|2|1`'s double walkover then produced
  // onto the other side, and Julian went on; a later correction was refused placing the real winner after him).
  // Whatever kind of exit the target holds: a double exit left standing from an earlier pass, whose produced side this
  // exit now replaces, is an exit too, and its occupant still carries theirs (census, `allowChangePropagation` on, OLYMPIC 32/30,
  // 20625776: `West|3|1` still read DOUBLE_WALKOVER when `West|2|2` converged again, and its carrier was awarded).
  const currentReceipts = currentSideReceipts(noContextTargetMatchUp, targetMatchUp, drawDefinition);
  const occupantCarriesExit =
    isAnyExit(noContextTargetMatchUp.matchUpStatus) &&
    !!walkoverWinningSide &&
    !!carriedExitStatus(currentReceipts?.[walkoverWinningSide]);
  // a fed target round has no paired previous matchUp within this structure: its other
  // side arrives over a feed link from another structure. sourceSideNumber is then
  // derived by inferSourceSideNumber's feedRound branch, so undefined is expected here,
  // not exceptional.
  const inContextPairedPreviousMatchUp = pairedPreviousMatchUp
    ? inContextDrawMatchUps.find((candidate) => candidate.matchUpId === pairedPreviousMatchUp.matchUpId)
    : undefined;

  const sourceSideNumber = inferSourceSideNumber({
    inContextPairedPreviousMatchUp,
    pairedPreviousMatchUp,
    walkoverWinningSide,
    sourceMatchUp,
    targetMatchUp,
    stack,
  });

  // ...and a target holding no position yet holds an exit on the OTHER side only if one is recorded there: an exit
  // standing only on the side this one arrives at came the same way, relayed past a BYE that has since been replaced,
  // and this one supersedes it rather than meeting it (census run 18, FEED_IN_CHAMPIONSHIP_TO_SF 16/13 seed 20733977:
  // `Consolation|1|3`'s produced default, relayed past `2|3`'s BYE into `3|2`, was read as meeting the default `2|3`
  // produced once a loser took that BYE's seat — a DOUBLE_DEFAULT that then produced onward into `4|2`)
  const standsOnlyOnArrivalSide = exitStandsOnlyOnSide(currentReceipts, sourceSideNumber);
  const existingExit =
    (isExit(noContextTargetMatchUp.matchUpStatus) && !drawPositions.length && !standsOnlyOnArrivalSide) ||
    occupantCarriesExit;

  // Derived HERE, not at the top of the function, because this is where the other origin is known:
  // `existingExit` means the target already carries the exit the first arrival produced. See
  // handleEmptyExitLoser for the order-dependence measurement this removes.
  const DOUBLE_EXIT = collapseDoubleExitStatus([params.matchUpStatus, noContextTargetMatchUp.matchUpStatus]);

  // A BYE-HELD matchUp STAYS A BYE. The exit still lands — its side is recorded below and it
  // advances onward — but the matchUp itself is a BYE because one of its drawPositions carries one,
  // and that is a fact about the DRAW, not about this cascade. Overwriting it with the produced exit
  // is how `Consolation|2|1` lost its BYE while gaining a WALKOVER nobody could play.
  //
  // Read from the positionAssignment, never from `matchUpStatus`: by the time the cascade reaches
  // here the status may already have been overwritten, which is the same reason
  // `removeDoubleExit.targetDrawPositionIsBye` reads the assignment.
  const targetHoldsBye = !!getPositionAssignments({ structure })?.positionAssignments?.some(
    (assignment) => assignment.bye && drawPositions.includes(assignment.drawPosition),
  );

  const producedStatus = existingExit ? DOUBLE_EXIT : EXIT;
  const matchUpStatus = targetHoldsBye ? BYE : producedStatus;

  /**
   * A BYE IS NEVER WON, so a BYE-held target takes no winningSide — not even one a caller supplied.
   *
   * The status above already refuses to overwrite the BYE. The winningSide beside it was left
   * alone, so the matchUp came out reading `BYE` while also naming a winner, and that winner is
   * whatever drawPosition the arithmetic landed on — which on this path is the VACANT one.
   *
   * Measured on CURTIS_CONSOLATION 8/7 (`nonRandom: 20020173`), the sweep's most-reachable
   * `BYE_WITH_WINNING_SIDE`: score `Main|1|4` a double walkover, `Main|1|3` a double default, then
   * CORRECT `Main|1|4` to an ordinary win and correct it BACK. The cascade places a propagated BYE
   * at Play Off drawPosition 2 and `handleLoserMatchUp` hands down
   * `walkoverWinningSide = 2 - drawPositions.indexOf(2) = 1`, so:
   *
   *     [Play Off]  1:-  2:BYE(propagated)
   *     Play Off|1|1   BYE   ws=1   dps=[1, 2]      <- side 1 holds NOBODY
   *
   * The rule is the engine's own and is stated in three places already: `getExitWinningSide` —
   * *"A BYE draw position can never be the winning side"* — `exitAwardable`, and the
   * `doubleExitPropagateBye` docblock's *"a matchUp containing a BYE may never carry a
   * winningSide."* Nothing enforced it at the one site that writes the status.
   *
   * `removeWinningSide` as well as withholding it: this write is reached on a RE-SCORE, where the
   * matchUp can already carry the award an earlier pass gave it, and passing `undefined` does not
   * remove one.
   */
  // a double exit has no winner: two exits meeting here (the second produced into a seat where one already stands,
  // or a held exit converging at settle) take back a winningSide the first exit had been awarded (parity, FMLC 16/16:
  // a DOUBLE_DEFAULT kept the DEFAULTED's side 2 and the two statuses' draws came apart)
  const noWinner = targetHoldsBye || isDoubleExit(matchUpStatus);
  // a winner is set only where a seat is held: a produced exit to an empty seat waits, pending, for its arrival
  const winnerSeated = seatedWinner(
    drawDefinition,
    targetMatchUp.structureId,
    noContextTargetMatchUp,
    walkoverWinningSide,
  );
  const awardedWinningSide = noWinner || !winnerSeated ? undefined : walkoverWinningSide;

  logAdvancement(stack, {
    color: 'brightyellow',
    keyColors: { matchUpStatus: 'brightgreen', existingExit: 'brightred' },
    existingExit,
    matchUpStatus,
    targetCurrentStatus: noContextTargetMatchUp.matchUpStatus,
    targetDP: JSON.stringify(drawPositions),
    hasDrawPosition,
    walkoverWinningSide,
  });

  const sourceMatchUpStatus = params.matchUpStatus;
  // A BYE ORIGIN WAITS FOR ITS FEEDER TO DELIVER. A paired feeder reading `BYE` beside a seat nobody has reached yet
  // has delivered nothing: whoever reaches that seat advances through the BYE, so the side it feeds is not decided.
  // "A side that has not been decided has no origin" (exit-propagation.md). Read as decided, the side recorded
  // `{ BYE }` only when the BYE was placed before this exit, never when it came after (census
  // FIRST_MATCH_LOSER_CONSOLATION 8/7, `propagateExitStatus: false`, seed 20498521: `Consolation|3|1` side 2 in 8 of
  // 12 entry orders).
  // The same pending-not-dead reading `opponentFeederCanDeliver` makes of a BYE feeder.
  const pairedMatchUpStatus = deliveredStatus({
    structureId: inContextPairedPreviousMatchUp?.structureId,
    matchUp: pairedPreviousMatchUp,
    drawDefinition,
  });

  // CODES first-class: the facts, keyed by sideNumber and attributed to their source.
  const newProvenance = keepCarriedExitOnPairedSide({
    existing: currentReceipts,
    built: buildSideExitProvenance({
      pairedMatchUpId: pairedPreviousMatchUp?.matchUpId,
      sourceMatchUpId: sourceMatchUp?.matchUpId,
      pairedMatchUpStatus,
      sourceMatchUpStatus,
      sourceSideNumber,
    }),
    sourceSideNumber,
  });

  logAdvancement(stack, {
    color: 'brightgreen',
    keyColors: { matchUpStatus: 'brightcyan', winningSide: 'brightyellow' },
    action: 'modifyMatchUpScore',
    targetMatchUpId: noContextTargetMatchUp.matchUpId,
    matchUpStatus,
    winningSide: awardedWinningSide,
    sourceStatus: sourceMatchUpStatus,
    pairedStatus: pairedMatchUpStatus,
  });

  const result = modifyMatchUpScore({
    ...params,
    removeWinningSide: noWinner,
    winningSide: awardedWinningSide,
    matchUp: noContextTargetMatchUp,
    retainedStatusCodes: { matchUpId: noContextTargetMatchUp.matchUpId },
    context: stack,
    matchUpStatus,
  });
  if (result.error) return decorateResult({ result, stack });

  // ACCUMULATE, not replace: one side's origin can arrive before the other's, so a write that knows
  // only its own side must not wipe an origin recorded earlier: *"provenance is
  // provenance… where did the sides come from. One origin can arrive before the other."*
  mergeSideExitProvenance({
    matchUp: noContextTargetMatchUp,
    provenance: producedReceipts({
      drawDefinition,
      provenance: newProvenance,
      receiver: targetMatchUp,
      feeder: sourceMatchUp,
      paired: inContextPairedPreviousMatchUp,
      sideNumber: sourceSideNumber,
      loserSeat,
      structure,
    }),
  });

  /**
   * TWO DELIVERED EXITS ARE A DOUBLE EXIT — reconciled AFTER the merge, because that is when both are
   * known.
   *
   * **A single exit re-scored up to a double.** `existingExit` above decides whether this write produces a DOUBLE_EXIT
   * or a single one, and it decides it BEFORE `newProvenance` is merged in. On a RE-SCORE that is too early: the target
   * can already hold one side's delivered exit from an earlier propagation while this write delivers the other, and
   * `existingExit`'s `!drawPositions.length` half is false because the target holds positions. So it settled as a
   * single exit WITH a winningSide — a matchUp nobody played showing a winner — while its own provenance recorded an
   * exit delivered into both sides.
   *
   * Measured before the fix: **52 of 192 cells** across seven draw types, independent of
   * `propagateExitStatus`, and reported by `UNCOLLAPSED_CONVERGENCE` at every one. Zero on the 600-cell
   * census, because ordinary play never reaches it — it needs a single exit RE-SCORED UP to a double,
   * which is the direction `correctionDivergence` had never swept.
   *
   * ## Why AFTER the write rather than in the gate
   *
   * Changing `existingExit` to ask provenance was built and measured the same day: **4 failures to 21**,
   * losing 13 `exitPropagationMatrix` cells and three census replays. It re-routes convergences on the
   * DIRECT path too, and the sweep shows the direct path is already correct. This reconciliation cannot
   * do that: it fires only where the status and the provenance already CONTRADICT each other, which on
   * the direct path is never.
   *
   * ## Why BOTH sides must be DELIVERED
   *
   * The first version tested only that `deriveExitStateFromProvenance` disagreed with the status, and it
   * over-fired: 52 findings became 58, with six NEW divergences in SINGLE_ELIMINATION where
   * `Main|3|1` went `DEFAULTED` to `WALKOVER`. An entry whose `previousMatchUpStatus` is a single exit or
   * a `COMPLETED` records that the side's occupant ARRIVED having won upstream, not that an exit was
   * delivered into it — feeding those to the collapse applies the mixed-flavour rule to a convergence
   * that is not one. `isDoubleExit` on `previousMatchUpStatus` is the same discriminator
   * `deriveStatusCodes` and `UNCOLLAPSED_CONVERGENCE` use, so the three agree by construction.
   *
   * ## WHAT THIS DOES NOT FIX, and it is half the defect
   *
   * The status is corrected; the ONWARD PROPAGATION that should follow from it is not. The re-scored path
   * still diverges from the direct one at the next round — `correctionDivergence`'s UPGRADE arm still
   * reports **52 severe**, now on the consequence rather than the status. That is the same missing half,
   * *"cross-structure re-advancement"*, and it is why that arm's baseline is not lowered
   * here.
   */
  const merged = currentSideReceipts(noContextTargetMatchUp, targetMatchUp, drawDefinition);
  const bothDelivered = ([1, 2] as const).every((sideNumber) =>
    isDoubleExit(merged?.[sideNumber]?.previousMatchUpStatus),
  );
  /**
   * A CONVERGENCE AWARDS NOBODY, so `advanceFromTarget` must not treat one of its seats as a winner.
   *
   * **A single exit re-scored up to a double, the propagation half.** The reconciliation below corrects the STATUS of a
   * convergence. It does not stop the advancement that runs immediately afterwards.
   *
   * `advanceFromTarget` picks its drawPosition as
   * `targetMatchUpDrawPositions[walkoverWinningSide - 1]`, and `handleLoserMatchUp` derives
   * `walkoverWinningSide` from where the arriving exit LANDED — `2 - drawPositions.indexOf(…)`. So
   * the second delivered exit nominates the OTHER seat as a winner, and that seat is the one the
   * FIRST exit was delivered into.
   *
   * TRACED, 2026-09-28, FIRST_ROUND_LOSER_CONSOLATION 8/8 `nonRandom: 9000230` — `Main|1|2` a single
   * WALKOVER, `Main|1|1` a DOUBLE_WALKOVER, then `Main|1|2` RE-SCORED UP to a double:
   *
   * ```text
   * step 2  exit -> Consolation dp 1;  walkoverWinningSide = 2;  dp 2 advances  (correct: the pending winner)
   * step 3  exit -> Consolation dp 2;  walkoverWinningSide = 1;  dp 1 advances  (WRONG: dp 1 carries step 2's exit)
   * ```
   *
   * The route ordinary play takes to the same convergence, `handleEmptyExitLoser`, never asks that
   * question: it hands the convergence's winner target a produced exit and stops. So on a
   * convergence this route now does exactly the same thing, through the same function
   * (`advanceConvergedWinner`), rather than a second derivation of it.
   *
   * ## Why THIS discriminator and not `existingExit`
   *
   * `existingExit` is decided before the merge and its `!drawPositions.length` half is false on a
   * first-round matchUp, whose seats exist structurally even while empty. Asking provenance THERE was
   * built and refuted — 4 failures to 21, `exitPropagationMatrix` losing 13 cells. This asks the same
   * question the reconciliation already asks, in the same place, AFTER the merge: both sides hold a
   * DELIVERED double exit. On a first arrival only one side does, so it cannot fire there.
   *
   * ## This is one of TWO changes, and this one moves nothing alone
   *
   * `correctionDivergence`'s UPGRADE arm, severe cells of 192, each measured in isolation:
   *
   * | change | alone | together |
   * |---|---|---|
   * | this routing | 52 | |
   * | `releaseAdvancedDrawPosition` keeps a seat a PRODUCED EXIT advanced | 24 | **0** |
   *
   * Alone this cannot help, because without the other change the re-scored path has already lost
   * the advancement the convergence's exit travels with. The DOWNGRADE arm is 8 throughout.
   *
   * A THIRD change was built and removed: reading `advanceByeAdvancedDrawPosition`'s occupant from the
   * positionAssignment rather than from hydrated matchUps closed 8 cells while this routing still
   * recursed into `doubleExitAdvancement`. `advanceConvergedWinner` re-hydrates before it advances,
   * which made that read fresh by construction — reverting the third change failed no test and left
   * the sweep at zero, so it is not here.
   */
  const convergedAfterMerge = bothDelivered && !targetHoldsBye;
  {
    const derived = bothDelivered ? deriveExitStateFromProvenance(merged) : undefined;
    if (derived && !targetHoldsBye && derived.matchUpStatus !== noContextTargetMatchUp.matchUpStatus) {
      const reconcile = modifyMatchUpScore({
        ...params,
        removeWinningSide: derived.winningSide === undefined,
        winningSide: derived.winningSide,
        matchUp: noContextTargetMatchUp,
        matchUpStatus: derived.matchUpStatus,
        // the reasons the target retains are kept, and no bare `WO`/`DEF` becomes one
        retainedStatusCodes: { matchUpId: noContextTargetMatchUp.matchUpId },
        context: `${stack}-reconcile`,
      });
      if (reconcile.error) return decorateResult({ result: reconcile, stack });
    }
  }

  return advanceFromTarget({
    params,
    awardsEmptySeat: !noWinner && !!walkoverWinningSide && !winnerSeated,
    pairedPreviousMatchUpIsDoubleExit,
    targetMatchUpDrawPositions,
    convergedAfterMerge,
    noContextTargetMatchUp,
    inContextDrawMatchUps,
    walkoverWinningSide,
    nextWinnerMatchUp,
    drawDefinition,
    existingExit,
    // WHAT THIS TARGET PROPAGATES, WHICH IS NOT WHAT IT DISPLAYS. `advanceFromTarget` uses this
    // value for one purpose only — the status it hands to a nested `doubleExitAdvancement` — so it
    // must be the exit the target PRODUCES, never the `BYE` the target wears because one of its own
    // drawPositions carries one. `producedExitStatus(BYE)` is `BYE`, so forwarding the display
    // status wrote a BYE onto an empty downstream matchUp that the unwind could not take back:
    // measured on FIRST_MATCH_LOSER_CONSOLATION 16/16, Consolation `r4p1` went `TO_BE_PLAYED` ->
    // `BYE` on apply and stayed `BYE` after the clear. Before the BYE override was added above,
    // `matchUpStatus` and `producedStatus` were the same value and the distinction did not exist.
    matchUpStatus: producedStatus,
    targetMatchUp,
    matchUpsMap,
    targetData,
    DOUBLE_EXIT,
    structure,
    stack,
    EXIT,
  });
}

/** A produced exit may record two independently witnessed arrivals. Key each one to its own incoming edge. */
function producedReceipts({
  provenance,
  receiver,
  feeder,
  paired,
  sideNumber,
  loserSeat,
  structure,
  drawDefinition,
}: {
  provenance?: SideExitProvenance;
  receiver: HydratedMatchUp;
  feeder?: HydratedMatchUp;
  paired?: HydratedMatchUp;
  sideNumber?: number;
  loserSeat?: ReturnType<typeof directLoserSeat>;
  structure: Structure;
  drawDefinition: DrawDefinition;
}) {
  if (!provenance || !sideNumber || !feeder) return provenance;
  const records =
    !loserSeat && feeder.winnerMatchUpId === receiver.matchUpId
      ? keyWinnerFeederReceipt({ provenance, structure, receiver, feeder, sideNumber, drawDefinition })
      : keyDirectLoserReceipt(provenance, loserSeat, receiver.matchUpId, sideNumber);
  if (!records || !paired) return records;
  const pairedRecords = keyWinnerFeederReceipt({
    provenance: records,
    drawDefinition,
    structure,
    receiver,
    feeder: paired,
    sideNumber: 3 - sideNumber,
  });
  return !loserSeat && pairedRecords[sideNumber] && pairedRecords[3 - sideNumber]
    ? keyReversedWinnerPair(pairedRecords, receiver, structure, feeder, paired, sideNumber)
    : pairedRecords;
}

// an exit recorded on `sideNumber` and none on the other side
function exitStandsOnlyOnSide(provenance: SideExitProvenance | undefined, sideNumber?: number) {
  if (!sideNumber) return false;
  return !!carriedExitStatus(provenance?.[sideNumber]) && !carriedExitStatus(provenance?.[3 - sideNumber]);
}

function inferSourceSideNumber({
  inContextPairedPreviousMatchUp,
  pairedPreviousMatchUp,
  walkoverWinningSide,
  sourceMatchUp,
  targetMatchUp,
  stack,
}: {
  inContextPairedPreviousMatchUp?: HydratedMatchUp;
  pairedPreviousMatchUp?: MatchUp;
  sourceMatchUp?: HydratedMatchUp;
  targetMatchUp: HydratedMatchUp;
  walkoverWinningSide?: number;
  stack: string;
}) {
  if (!sourceMatchUp) return undefined;

  let sourceSideNumber;

  if (targetMatchUp.feedRound) {
    // A FEED ROUND FIRST, because on one the side is a CONSTANT and the roundPosition comparison
    // below is meaningless. `draw-positions.md` rule 4: *fed positions are `{ sideNumber: 1 }`*, and
    // *"the test is structural, not numeric"* — a position that played its way here from the prior
    // round of this structure is ADVANCED, one fed from elsewhere is not. So a source sharing the
    // TARGET's structure advanced into it and takes side 2; anything else was fed and takes side 1.
    //
    // THIS BRANCH WAS UNREACHABLE for a convergence advancing within one structure. Both the source
    // and the paired previous matchUp live in the consolation, so the `roundPosition` branch matched
    // first and inferred the side from round ORDER. Measured 2026-09-20 on
    // FIRST_MATCH_LOSER_CONSOLATION 8 with `Main|1|1` and `Main|1|2` both DOUBLE_WALKOVER:
    // `Consolation|2|1` holds `[1, 4]`, dp1 the BYE fed from Main and dp4 advanced from
    // `Consolation|1|1`; the roundPosition branch returned side 1, this one returns side 2.
    //
    // `feedRound`, NOT `hasFedDrawPosition`. They are two facts (`draw-positions.md` rule 4), and
    // this is the SIDE-ORDERING question — the one `feedRound` still answers. `hasFedDrawPosition`
    // answers "does this round RESERVE a slot", which is what #4932 moved `getTargetMatchUp` onto.
    //
    // Deliberately NOT derived by locating the advancing drawPosition in the array. WHICH of the two
    // consolation positions advances depends on the ORDER the director entered the two double
    // walkovers, and rule 5 forbids reading the array's shape at all: `[2, 5]` cannot say which of
    // its members was fed.
    sourceSideNumber = sourceMatchUp.structureId === targetMatchUp.structureId ? 2 : 1;
  } else if (sourceMatchUp?.structureId === inContextPairedPreviousMatchUp?.structureId) {
    // if structureIds are equivalent then sideNumber is inferred from roundPositions
    // compared as `<` compares them: an absent roundPosition is NaN, which is before nothing
    sourceSideNumber = Number(sourceMatchUp.roundPosition) < Number(pairedPreviousMatchUp?.roundPosition) ? 1 : 2;
  } else if (walkoverWinningSide) {
    sourceSideNumber = 3 - walkoverWinningSide;
  }

  logAdvancement(stack, {
    color: 'cyan',
    keyColors: { sourceSideNumber: 'brightgreen' },
    sourceSideNumber,
    sourceStructureId: sourceMatchUp.structureId?.slice(0, 8),
    pairedStructureId: inContextPairedPreviousMatchUp?.structureId?.slice(0, 8),
    targetStructureId: targetMatchUp.structureId?.slice(0, 8),
    sameStructureAsPaired: sourceMatchUp?.structureId === inContextPairedPreviousMatchUp?.structureId,
    targetFeedRound: targetMatchUp.feedRound,
    sourceRP: sourceMatchUp.roundPosition,
    pairedRP: pairedPreviousMatchUp?.roundPosition,
  });

  return sourceSideNumber;
}

/**
 * A convergence written by the merge produces onward, and under the policy off its loser seat shows the exit it produced,
 * as one written by `handleEmptyExitLoser` does (census RUN16-ASSIGNMENT policyoff 20586104,
 * COMPASS 16/14: `West|1|2` converged by `East|1|4`'s walkover produced into `West|2|1`, which converged there and kept
 * the BYE `Southwest|1|1` dp 1 was given while it held a single exit).
 */
function advanceMergedConvergence({
  drawDefinition,
  targetMatchUp,
  DOUBLE_EXIT,
  matchUpsMap,
  params,
  stack,
}: {
  params: CascadeParams;
  DOUBLE_EXIT: MatchUpStatusUnion;
  drawDefinition: DrawDefinition;
  targetMatchUp: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  stack: string;
}) {
  const onward = advanceConvergedWinner({
    convergedMatchUp: targetMatchUp,
    drawDefinition,
    matchUpsMap,
    DOUBLE_EXIT,
    params,
    stack,
  });
  if (onward?.error || propagatesByeOnDoubleExit(params.appliedPolicies)) return onward;
  const converged = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps?.find(
    (candidate) => candidate.matchUpId === targetMatchUp.matchUpId,
  );
  const served =
    converged && serveConvergedLoserLink({ convergedMatchUp: converged, drawDefinition, matchUpsMap, params, stack });
  if (served?.error) return decorateResult({ result: served, stack });
  return onward;
}

/** the side a produced exit would award holds somebody */
function seatedWinner(
  drawDefinition: DrawDefinition,
  structureId: string,
  matchUp: MatchUp,
  sideNumber?: number,
): boolean {
  return !!sideNumber && seatHeld({ drawDefinition, structureId, matchUp, sideNumber });
}

function advanceFromTarget({
  awardsEmptySeat = false,
  pairedPreviousMatchUpIsDoubleExit,
  targetMatchUpDrawPositions,
  convergedAfterMerge,
  noContextTargetMatchUp,
  inContextDrawMatchUps,
  walkoverWinningSide,
  nextWinnerMatchUp,
  drawDefinition,
  existingExit,
  matchUpStatus,
  targetMatchUp,
  matchUpsMap,
  targetData,
  DOUBLE_EXIT,
  structure,
  params,
  stack,
  EXIT,
}: {
  pairedPreviousMatchUpIsDoubleExit: boolean;
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp?: HydratedMatchUp;
  targetMatchUpDrawPositions: number[];
  noContextTargetMatchUp: MatchUp;
  matchUpStatus: MatchUpStatusUnion;
  DOUBLE_EXIT: MatchUpStatusUnion;
  targetMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  walkoverWinningSide?: number;
  convergedAfterMerge: boolean;
  params: TargetAdvanceParams;
  targetData: PositionTargets;
  matchUpsMap: MatchUpsMap;
  awardsEmptySeat?: boolean;
  existingExit: boolean;
  /** the target's structure: a recursion advances from the target, in its structure */
  structure: Structure;
  EXIT: MatchUpStatusUnion;
  stack: string;
}) {
  // when there is an existing 'Double Exit", the created "Exit" is replaced
  // with a "Double Exit" and move on to advancing from this position
  if (convergedAfterMerge && !existingExit) {
    return advanceMergedConvergence({ targetMatchUp, drawDefinition, matchUpsMap, DOUBLE_EXIT, params, stack });
  }

  if (existingExit) {
    logAdvancement(stack, {
      color: 'brightred',
      decision: 'EXISTING_EXIT_triggers_recursive_doubleExitAdvancement',
      targetMatchUpId: noContextTargetMatchUp.matchUpId,
      matchUpStatus,
    });
    /**
     * THE NEXT HOP IS DECIDED ON THE DRAW THIS HOP LEFT, as `advanceConvergedWinner` decides it.
     *
     * This hop wrote the convergence and may have released positions on the way (`withdrawOwnAdvancement` follows a
     * released position across its winner link), so the in-context view in `params` and the targets read from it
     * describe the draw before both. Carried into the recursion, the produced exit's winner was read off a seat
     * that had moved: DOUBLE_ELIMINATION 8/6 under `doubleExitPropagateBye: false` (census fixture, 20506968),
     * `Main|1|3` re-scored as a walkover made `Backdraw|3|1` and then `Backdraw|4|1` double walkovers; the Backdraw
     * finalist was taken back out of `Main|4|1`, leaving the Main winner alone on side 2, and the produced WALKOVER
     * there was awarded to side 1, the seat the stale view still showed them in. The final read WALKOVER won by
     * nobody until a later call rewrote it.
     */
    const refreshed = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    const refreshedTargetData = positionTargets({
      matchUpId: targetMatchUp.matchUpId,
      inContextDrawMatchUps: refreshed,
      drawDefinition,
    });
    if (refreshedTargetData.error) return decorateResult({ result: refreshedTargetData, stack });
    return doubleExitAdvancement({
      ...params,
      inContextDrawMatchUps: refreshed,
      targetData: refreshedTargetData,
      structure,
      // derived for the matchUp the exit ARRIVED in; it names a different seat in the next one (as for
      // advanceConvergedWinner). Carried into the recursion it awarded the onward produced exit to its own exiting side:
      // census 20349817 (COMPASS 16/11, `doubleExitPropagateBye: false`), `North|2|1` WALKOVER won by side 2, the side
      // the exit came in on, and the participant arriving on side 1 was then never awarded it.
      walkoverWinningSide: undefined,
      matchUpStatus,
    });
  }

  // nobody holds the seat the exit would award: it waits, pending, and nothing goes on until somebody arrives
  if (!nextWinnerMatchUp || awardsEmptySeat) return decorateResult({ result: { ...SUCCESS }, stack });

  // any remaining drawPosition in targetMatchUp should be advanced
  // with both positions present only the walkover winning side names one; without it nothing advances
  let drawPositionToAdvance: number | undefined;
  if (targetMatchUpDrawPositions.length !== 2) drawPositionToAdvance = targetMatchUpDrawPositions[0];
  else if (walkoverWinningSide) drawPositionToAdvance = targetMatchUpDrawPositions[walkoverWinningSide - 1];

  const { positionAssignments } = getPositionAssignments({ structure });
  const assignment = positionAssignments?.find((a) => a.drawPosition === drawPositionToAdvance);

  const noContextNextWinnerMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp) => matchUp.matchUpId === nextWinnerMatchUp.matchUpId,
  );
  const nextWinnerMatchUpDrawPositions = noContextNextWinnerMatchUp?.drawPositions?.filter(Boolean) ?? [];
  const nextWinnerMatchUpHasDrawPosition = nextWinnerMatchUpDrawPositions.length === 1;

  if (drawPositionToAdvance) {
    if (assignment?.bye) {
      return advanceByeAdvancedDrawPosition({
        nextWinnerMatchUpDrawPositions,
        nextWinnerMatchUpHasDrawPosition,
        noContextNextWinnerMatchUp,
        inContextDrawMatchUps,
        nextWinnerMatchUp,
        drawDefinition,
        matchUpStatus,
        targetMatchUp,
        matchUpsMap,
        params,
        stack,
        EXIT,
      });
    }

    // A winner target in ANOTHER structure has its OWN drawPosition space. The Decider of a
    // DOUBLE_ELIMINATION holds drawPositions 1 and 2; handing it a Main-draw position is not an
    // occupied slot but a FOREIGN one, and `assignMatchUpDrawPosition` has no way to say so — it
    // reports "drawPosition already assigned", and it reports it AFTER this cascade has written
    // four structures. Measured on DOUBLE_ELIMINATION 8/8: target Decider r1p1, existing
    // drawPositions [1, 2], requested drawPosition 3.
    //
    // Cross-structure progression is the link's job, so it goes through directWinner like any
    // other linked advancement rather than through a raw drawPosition assignment.
    if (nextWinnerMatchUp.structureId !== targetMatchUp.structureId) {
      directExitWinnerAcrossLink({
        sourceStructureId: targetMatchUp.structureId,
        sourceMatchUp: noContextTargetMatchUp,
        drawPositionToAdvance,
        inContextDrawMatchUps,
        drawDefinition,
        matchUpsMap,
        targetData,
        params,
      });
      return decorateResult({ result: { ...SUCCESS }, stack });
    }

    return assignMatchUpDrawPosition({
      matchUpId: nextWinnerMatchUp.matchUpId,
      drawPosition: drawPositionToAdvance,
      inContextDrawMatchUps,
      drawDefinition,
    });
  } else if (pairedPreviousMatchUpIsDoubleExit) {
    if (!noContextNextWinnerMatchUp) return { error: MISSING_MATCHUP };

    const nextMatchUpStatus = isExit(noContextNextWinnerMatchUp.matchUpStatus) ? EXIT : DOUBLE_EXIT;

    const result = modifyMatchUpScore({
      matchUpId: noContextNextWinnerMatchUp.matchUpId,
      appliedPolicies: params.appliedPolicies,
      matchUp: noContextNextWinnerMatchUp,
      matchUpStatus: nextMatchUpStatus,
      clearsStatusReasons: true,
      removeScore: true,
      context: stack,
      drawDefinition,
    });

    if (result.error) return decorateResult({ result, stack });

    if (nextMatchUpStatus === DOUBLE_EXIT) {
      const targetData = positionTargets({
        matchUpId: targetMatchUp.matchUpId,
        inContextDrawMatchUps,
        drawDefinition,
      });
      if (targetData.error) return decorateResult({ result: targetData, stack });
      const advancementResult = doubleExitAdvancement({
        ...params,
        matchUpId: targetMatchUp.matchUpId,
        matchUpStatus: nextMatchUpStatus,
        targetData,
        structure,
      });
      if (advancementResult.error) return advancementResult;
    }
  }

  return decorateResult({ result: { ...SUCCESS }, stack });
}

/**
 * THE PAIRED SIDE'S ENTRY IS AN INFERENCE; A CARRIED EXIT ALREADY ON THAT SIDE IS A FACT.
 *
 * `buildSideExitProvenance` stamps a convergence as a pair: the source's side from the source, the other side from
 * the PAIRED PREVIOUS matchUp in this structure. That is who would have arrived there by advancing — but on a fed
 * round the occupant can have arrived another way, fed over a link CARRYING an exit, and `progressExitStatus` has
 * already recorded that exit on the side. Merging the pair replaced it.
 *
 * Census 20035463 (FEED_IN_CHAMPIONSHIP 8/5, forward play only): the loser of `Main|2|2`, walked over, is fed into
 * `Consolation|2|1` and passes its BYE into `Consolation|3|1` carrying the WALKOVER. A DOUBLE_WALKOVER at
 * `Consolation|2|2` then converges there, and the pair stamp wrote side 1 as `{ BYE }` from `Consolation|2|1` — the
 * walked-over occupant's exit was erased, and `STALLED_POSITION` reported somebody who had exited as stranded
 * (*"an occupant who exited is not waiting"*).
 *
 * So the paired side's entry yields to an existing entry that carries an exit, unless it carries one itself.
 */
function keepCarriedExitOnPairedSide({
  sourceSideNumber,
  existing,
  built,
}: {
  existing?: SideExitProvenance;
  built?: SideExitProvenance;
  sourceSideNumber?: number;
}): SideExitProvenance | undefined {
  if (!built || (sourceSideNumber !== 1 && sourceSideNumber !== 2)) return built;
  const pairedSideNumber = sourceSideNumber === 1 ? 2 : 1;
  if (!carriedExitStatus(existing?.[pairedSideNumber]) || carriedExitStatus(built[pairedSideNumber])) return built;
  const kept: SideExitProvenance = { ...built };
  delete kept[pairedSideNumber];
  return Object.keys(kept).length ? kept : undefined;
}

/**
 * The side a drawPosition occupies in a matchUp, read from the STORED matchUp and its structure's assignments — never
 * from a hydrated view, which a cascade can have outrun. A BYE position occupies no side: `advanceByeAdvancedDrawPosition`
 * relies on that to refuse an award to a BYE (a BYE is never won).
 */
function getStructuralOccupiedSide({
  drawDefinition,
  drawPosition,
  structureId,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  drawPosition?: number;
  structureId?: string;
  matchUp: MatchUp;
}): number | undefined {
  const structure = findStructure({ drawDefinition, structureId })?.structure;
  if (!structure) return undefined;
  const assignment = getPositionAssignments({ structure })?.positionAssignments?.find(
    (candidate) => candidate.drawPosition === drawPosition,
  );
  if (assignment?.bye) return undefined;
  return getDrawPositionSideNumber({ drawDefinition, drawPosition, structureId, matchUp });
}

/**
 * A PENDING EXIT ALREADY STANDS OPPOSITE: TWO EXITS MEET, AND THEY CONVERGE (RULE 4).
 *
 * `pending` waits for an opponent to arrive on the other side. When that side already carries an exit of its own,
 * nobody can, and the target is a convergence — the one `carryExitOnward` resolves when the exits meet in the other
 * order. Census policy-off 20380227 (FEED_IN_CHAMPIONSHIP 8/7, `doubleExitPropagateBye: false`): `Main|1|4`
 * re-scored from a win to a WALKOVER with the same winner sent its loser's walkover into `Consolation|1|2`, whose
 * double exit passed `Consolation|2|2`'s BYE and reached `Consolation|3|1` beside the WALKOVER standing there for
 * `Main|1|2`'s double exit. Written as one more pending WALKOVER, it produced nothing, and the consolation final's
 * occupant waited for nobody. Recorded directly, the same walkover converged `Consolation|3|1` and the occupant won.
 */
function convergeWithStandingExit({
  feeder,
  inContextDrawMatchUps,
  arrivalSideNumber,
  nextWinnerMatchUp,
  storedMatchUp,
  drawDefinition,
  matchUpsMap,
  pending,
  params,
  stack,
}: {
  params: {
    sourceMatchUp?: { matchUpId?: string };
    matchUpStatus?: MatchUpStatusUnion;
    appliedPolicies?: PolicyDefinitions;
    tournamentRecord?: Tournament;
    event?: Event;
  };
  feeder: HydratedMatchUp;
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  arrivalSideNumber?: number;
  storedMatchUp: MatchUp;
  matchUpsMap: MatchUpsMap;
  pending: boolean;
  stack: string;
}): ResultType | undefined {
  // an exit with no arrival side converges with nothing
  if (arrivalSideNumber === undefined) return undefined;
  // the stored matchUp says what stands there now; the hydrated view can be one write behind
  const standing = {
    ...storedMatchUp,
    sideExitProvenance: currentSideReceipts(storedMatchUp, nextWinnerMatchUp, drawDefinition),
  };
  if (!pending || !convergesAtTarget({ nextWinnerMatchUp: standing, arrivalSideNumber })) return undefined;
  return convergeCarriedExit({
    originMatchUpId: params.sourceMatchUp?.matchUpId,
    feeder,
    inContextDrawMatchUps,
    arrivalSideNumber,
    nextWinnerMatchUp,
    drawDefinition,
    matchUpsMap,
    params,
    stack,
  });
}

// the advancing position's occupant stands opposite the arriving exit and carries an exit of their own
function occupantOppositeCarriesExit({
  drawDefinition,
  receiver,
  advancingParticipantId,
  exitSideNumber,
  occupiedSide,
  matchUp,
}: {
  advancingParticipantId?: string;
  exitSideNumber?: number;
  occupiedSide?: number;
  matchUp: MatchUp;
  receiver: HydratedMatchUp;
  drawDefinition: DrawDefinition;
}): boolean {
  if (!advancingParticipantId || !exitSideNumber || occupiedSide !== 3 - exitSideNumber) return false;
  return !!carriedExitStatus(currentSideReceipts(matchUp, receiver, drawDefinition)?.[occupiedSide]);
}

/**
 * A POSITION THAT CAME OUT OF THIS TARGET IS NOT AN OPPONENT WAITING IN THE NEXT ONE.
 *
 * The lone position in the next winner matchUp is read as the opponent the produced exit is awarded to, and moved on.
 * When it is the target's OWN position (its BYE, sent on before the exit arrived), the exit would be awarded to the
 * seat it is travelling from, and that BYE carried a round further over a side still owed to its other feeder. The
 * BYE stays; the exit travels: it is carried on as onto an empty target, and
 * `carryExitOnward` takes the holder's BYE back out first (`releaseHoldersByeFromTarget`). Census run 18,
 * DOUBLE_ELIMINATION 16/14 (20625526): `Backdraw|4|1`'s BYE stood alone in `Backdraw|5|1` when `Backdraw|3|1`'s
 * convergence produced its exit into `4|1`; the BYE went on into the Backdraw final and the Main final's loser across
 * the link into the decider, while `Backdraw|3|2` was still to be played.
 */
function sentOnFromTarget({
  nextWinnerMatchUpHasDrawPosition,
  nextWinnerMatchUpDrawPositions,
  targetMatchUp,
  matchUpsMap,
  EXIT,
}: {
  nextWinnerMatchUpHasDrawPosition?: boolean;
  nextWinnerMatchUpDrawPositions: number[];
  targetMatchUp: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  EXIT?: MatchUpStatusUnion;
}): boolean {
  if (!nextWinnerMatchUpHasDrawPosition || !isExit(EXIT)) return false;
  const storedTarget = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === targetMatchUp.matchUpId);
  const heldPosition = nextWinnerMatchUpDrawPositions.find(Boolean);
  return !!heldPosition && !!storedTarget?.drawPositions?.includes(heldPosition);
}

function exitTravelsToEmptyTarget({
  nextWinnerMatchUpDrawPositions,
  nextWinnerMatchUp,
  EXIT,
}: {
  nextWinnerMatchUpDrawPositions?: number[];
  nextWinnerMatchUp: HydratedMatchUp;
  EXIT?: MatchUpStatusUnion;
}): boolean {
  return isExit(EXIT) && !nextWinnerMatchUpDrawPositions?.length && !isAnyExit(nextWinnerMatchUp.matchUpStatus);
}

/**
 * AN EXIT RE-DELIVERED INTO THE SEAT IT ALREADY STANDS ON IS NOT A SECOND EXIT.
 *
 * A double exit re-settled with a different origin on one side (a carried exit becoming a produced one) propagates
 * again, past the same BYE, into the matchUp its first pass already left pending with this exit on the arrival
 * side. Read as an exit meeting a standing one, the matchUp was advanced FROM as though decided: a WALKOVER nobody
 * won was sent on into the next round, which became an exit stamped with an arrival from a matchUp nobody had won,
 * and the participant who later did win it arrived into a TO_BE_PLAYED matchUp still carrying that origin.
 * Census 21030358 (DOUBLE_ELIMINATION 16/11): `Backdraw|3|1` re-settled when `Main|2|2`'s double walkover was
 * corrected to a default, and `Backdraw|5|1`'s pending walkover was sent on into the backdraw final.
 */
function advanceFromStandingExit({
  noContextNextWinnerMatchUp,
  inContextDrawMatchUps,
  nextWinnerMatchUp,
  nextTargetData,
  targetMatchUp,
  matchUpStatus,
  params,
  stack,
}: {
  nextTargetData: PositionTargets;
  params: TargetAdvanceParams;
  inContextDrawMatchUps: HydratedMatchUp[];
  matchUpStatus?: MatchUpStatusUnion;
  nextWinnerMatchUp: HydratedMatchUp;
  noContextNextWinnerMatchUp: MatchUp;
  targetMatchUp: HydratedMatchUp;
  stack: string;
}): ResultType {
  const arrivalSideNumber = getExitArrivalSideNumber({
    inContextDrawMatchUps,
    nextWinnerMatchUp,
    sourceMatchUp: targetMatchUp,
  });
  if (
    exitStandsOnlyOnSide(
      currentSideReceipts(noContextNextWinnerMatchUp, nextWinnerMatchUp, params.drawDefinition),
      arrivalSideNumber,
    )
  )
    return decorateResult({ result: { ...SUCCESS }, stack });

  // A PENDING EXIT OPPOSITE THE ARRIVAL, in a matchUp nobody has reached, meets the exit carried in: the matchUp converges,
  // as it does when the pending exit is the one to arrive second. Advanced from as though it were the double exit, it
  // recorded nothing (census COMPASS 32/29 21129718: `aCarryPastAByeMeetsAPendingExit`).
  if (arrivalSideNumber && !noContextNextWinnerMatchUp.drawPositions?.filter(Boolean).length) {
    const converged = convergeWithStandingExit({
      feeder: targetMatchUp,
      storedMatchUp: noContextNextWinnerMatchUp,
      inContextDrawMatchUps,
      nextWinnerMatchUp,
      drawDefinition: params.drawDefinition,
      matchUpsMap: params.matchUpsMap,
      arrivalSideNumber,
      pending: true,
      params,
      stack,
    });
    if (converged) return converged;
  }

  // the exit standing on the next targetMatchUp is on the OTHER side: the arriving exit meets it, in its own structure
  const { drawDefinition } = params;
  const { structure } = findStructure({ drawDefinition, structureId: nextWinnerMatchUp.structureId });
  if (!structure) return decorateResult({ result: { error: MISSING_STRUCTURE }, stack });
  const result = doubleExitAdvancement({
    ...params,
    matchUpId: noContextNextWinnerMatchUp.matchUpId,
    targetData: nextTargetData,
    matchUpStatus,
    structure,
  });
  if (result.error) return decorateResult({ result, stack });
  return decorateResult({ result: { ...SUCCESS }, stack });
}

/** a participant stands on the side opposite the exit's; with no exit side there is no opposite side to look on */
function opponentOpposite(matchUp: HydratedMatchUp, exitSideNumber?: number): boolean {
  if (exitSideNumber === undefined) return false;
  return !!matchUp.sides?.some((side) => side?.sideNumber === 3 - exitSideNumber && side?.participantId && !side?.bye);
}

export function advanceByeAdvancedDrawPosition({
  nextWinnerMatchUpDrawPositions,
  nextWinnerMatchUpHasDrawPosition,
  noContextNextWinnerMatchUp,
  inContextDrawMatchUps,
  nextWinnerMatchUp,
  drawDefinition,
  matchUpStatus,
  targetMatchUp,
  matchUpsMap,
  params,
  stack,
  EXIT,
}: {
  nextWinnerMatchUpHasDrawPosition: boolean;
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUpDrawPositions: number[];
  noContextNextWinnerMatchUp?: MatchUp;
  nextWinnerMatchUp: HydratedMatchUp;
  matchUpStatus: MatchUpStatusUnion;
  drawDefinition: DrawDefinition;
  targetMatchUp: HydratedMatchUp;
  EXIT: MatchUpStatusUnion;
  matchUpsMap: MatchUpsMap;
  params: TargetAdvanceParams;
  stack: string;
}) {
  // WO/WO advanced by BYE
  if (!noContextNextWinnerMatchUp) return decorateResult({ result: { error: MISSING_MATCHUP }, stack });
  const nextTargetData = positionTargets({
    matchUpId: noContextNextWinnerMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
  });
  if (nextTargetData.error) return decorateResult({ result: nextTargetData, stack });

  const ownPositionOnward = sentOnFromTarget({
    nextWinnerMatchUpHasDrawPosition,
    nextWinnerMatchUpDrawPositions,
    targetMatchUp,
    matchUpsMap,
    EXIT,
  });

  if (nextWinnerMatchUpHasDrawPosition && !ownPositionOnward) {
    // one drawPosition is held (nextWinnerMatchUpHasDrawPosition)
    const nextDrawPositionToAdvance = nextWinnerMatchUpDrawPositions.find(Boolean) as number;

    // WHICH SIDE THE ADVANCING POSITION OCCUPIES — not which side wins.
    //
    // READ STRUCTURALLY, from the stored matchUp and the structure's own assignments. `inContextDrawMatchUps` is the
    // view this cascade started from, and an unwind earlier in the same cascade can have taken positions out of the
    // target since: census de 9305831 (DOUBLE_ELIMINATION 8/5, `allowChangePropagation`) re-scored `Backdraw|3|1` from
    // a win to a DOUBLE_DEFAULT, and the view still showed the Main final as `[dp3, dp4]` after dp4 had gone. The
    // positional fallback then put Ola (dp3, side 2) on side 1, awarded the final to the empty fed slot, and left Ola
    // alone in the Decider. A BYE position still occupies no side — that refusal is what this gate carries (below).
    const structuralSide = getStructuralOccupiedSide({
      drawPosition: nextDrawPositionToAdvance,
      matchUp: noContextNextWinnerMatchUp,
      structureId: nextWinnerMatchUp.structureId,
      drawDefinition,
    });
    const occupiedSide =
      structuralSide ||
      getExitWinningSide({
        drawPosition: nextDrawPositionToAdvance,
        matchUpId: noContextNextWinnerMatchUp.matchUpId,
        inContextDrawMatchUps,
      });

    // WHAT ADVANCED THROUGH THE BYE IS AN EXIT, NOT A WINNER.
    //
    // This function exists for "WO/WO advanced by BYE": the position it carries forward is a
    // PRODUCED exit, and behind it is nobody. Awarding the match to the side that position occupies
    // makes the exit itself the winner and reserves the slot against an opponent who can never
    // arrive — the dead-reservation shape. The exit belongs to that side and the OTHER side wins,
    // which is `progressExitStatus` RULE 2: *the side WITHOUT the exit wins, and it wins even while
    // still empty, because it is the side that will receive the eventual opponent.*
    //
    // The rule, 2026-09-20: *"dp4's provenance was the double walkover propagated by the bye and it should
    // not be the winning side; the winningSide should be 2, the side yet to arrive."*
    //
    // A position holding a real PARTICIPANT genuinely advanced and keeps the old behaviour — that is
    // the discriminator, and it is the presence of somebody rather than the shape of the array.
    const advancingParticipantId = inContextDrawMatchUps
      .find((candidate: HydratedMatchUp) => candidate.matchUpId === noContextNextWinnerMatchUp.matchUpId)
      ?.sides?.find((side) => side.drawPosition === nextDrawPositionToAdvance)?.participantId;

    /**
     * WHICH SIDE THE EXIT ARRIVES ON IS A QUESTION ABOUT THE FEEDER, NOT ABOUT A DRAWPOSITION.
     *
     * `occupiedSide` above is read off `nextWinnerMatchUpDrawPositions.find(Boolean)`, i.e. THE FIRST
     * DRAWPOSITION ALREADY SITTING IN THE TARGET. That is only the exit's own slot while the target
     * holds no other position — and a fed matchUp routinely does, because a feed link RESERVES its
     * drawPosition before the participant arrives. When it does, the exit is attributed to the side
     * that will be filled and the award goes to the side that can never be, which is the defect:
     * *a produced WALKOVER awarded to the side that carries the exit*, so the participant who does
     * turn up loses a matchUp against nobody.
     *
     * Measured 2026-09-26 on `FEED_IN_CHAMPIONSHIP 16/16`, seeds 397-400 — `Consolation|4|1`
     * DOUBLE_WALKOVER, `Consolation|5|1` BYE-held, target `Consolation|6|1` the consolation final:
     *
     *   drawPositions [1]      dp1 is RESERVED for the LOSER of Main r4 (a BOTTOM_UP feed link)
     *   occupiedSide  1        read off dp1 -- the fed slot, not the exit's
     *   awarded       ws 2     the side the dead Consolation|5|1 would have filled
     *   then          the Main final is played, its loser arrives at dp1 / side 1, and LOSES
     *
     * `getExitArrivalSideNumber` answers the question structurally instead, of the FEEDER, and its
     * docblock already states why the position-keyed reader cannot serve here. On a feed round it
     * returns `draw-positions.md` rule 4 directly: a position fed from elsewhere is side 1, one that
     * advanced from the prior round of the SAME structure is side 2. For the cell above that is 2 —
     * the exit — so the winner is side 1, the fed slot, which is where the participant does arrive.
     *
     * Only the identification of WHICH side carries the exit changes: the exit itself waits, pending,
     * until the side opposite it is held (below), since a winner is set only where a seat is held. The positional derivation is kept as the
     * fallback for a target whose feeders cannot be resolved, so a structure this helper cannot read
     * behaves exactly as before rather than silently losing its award.
     */
    const arrivalSideNumber = getExitArrivalSideNumber({
      inContextDrawMatchUps,
      nextWinnerMatchUp,
      sourceMatchUp: targetMatchUp,
    });

    /**
     * `occupiedSide` STAYS THE GATE, because its emptiness is what carries the BYE refusal.
     *
     * `getExitWinningSide` returns `undefined` for a BYE drawPosition on purpose — *"A BYE draw
     * position can never be the winning side"* — so `!occupiedSide` was never merely a null check: it
     * is how this expression declines to award anything when the position advancing through is a BYE.
     *
     * #4988 replaced it with `!exitSideNumber`, where `exitSideNumber = arrivalSideNumber ??
     * occupiedSide`. `arrivalSideNumber` is derived structurally and resolves even when the position is
     * a BYE, so the guard stopped firing and the award landed on the BYE's own side. Measured:
     * `BYE_WON` went from **0 to 13** in `src/tests/mutations/exitPropagation` with
     * `doubleExitPropagateBye` on — *"matchUpStatus WALKOVER awards winningSide 2 to side 2, which is a
     * BYE (drawPosition 7)"* at `Backdraw|3|2`, a matchUp holding a hole and a propagated BYE and no
     * participant at all.
     *
     * The rule: *"there can never be { winningSide } with a value in a matchUp with
     * matchUpStatus: BYE. If two BYEs encounter each other then a BYE is produced for the next matchUp,
     * rinse and repeat."*
     *
     * So the gate is restored and `arrivalSideNumber` is used only to choose WHICH side, once an award
     * is owed at all. The side correction is untouched: at `FEED_IN_CHAMPIONSHIP 16/16 Consolation|6|1`
     * `occupiedSide` is 1 (a real fed position, not a BYE) and `arrivalSideNumber` is 2, so the winner
     * is still side 1 — the slot the participant arrives into.
     */
    const exitSideNumber = arrivalSideNumber ?? occupiedSide;
    const opponentPresent = opponentOpposite(nextWinnerMatchUp, exitSideNumber);

    /**
     * A PRODUCED EXIT LANDS PENDING UNTIL ITS OPPONENT ARRIVES, past a BYE as anywhere else.
     *
     * The 2026-09-20 rule (`carryExitOnward`: no winningSide until the opponent arrives, unless the
     * opponent is already in place) was never applied here, so an exit carried on past a BYE was
     * awarded to the side yet to arrive. At `FEED_IN_CHAMPIONSHIP 16/16 Consolation|6|1` (seeds 397-400)
     * that is drawPosition 1, RESERVED by the feed link for the loser of the Main final, with nobody in
     * it. The side correction had moved the award onto the right side; the award itself was the defect. Pending, the
     * arrival resolves it, as it does on the direct path, and nothing is advanced from here: there is no
     * winner to advance yet.
     */
    const pending = !advancingParticipantId && !!occupiedSide && !opponentPresent;
    // ...OR THE PARTICIPANT STANDING OPPOSITE IS A CARRIER. Somebody who arrived carrying an exit of their own (the matchUp
    // waited, pending, for the seat awaiting them) has not won anything here; the exit arriving now meets theirs, and
    // the two converge (RULE 4) exactly as on an empty seat. Read as an ordinary participant they were awarded the
    // produced exit and advanced: census DOUBLE_ELIMINATION 16/14 (20460396), Cimorene carried `Main|1|2`'s walkover
    // into `Backdraw|3|2`, `Backdraw|1|3`'s double walkover then arrived past a BYE, she went on into `4|2`, and a later
    // correction was refused seating the real winner there after the draw had been written.
    const opponentCarriesExit = occupantOppositeCarriesExit({
      drawDefinition,
      receiver: nextWinnerMatchUp,
      matchUp: noContextNextWinnerMatchUp,
      advancingParticipantId,
      exitSideNumber,
      occupiedSide,
    });

    const converged = convergeWithStandingExit({
      feeder: targetMatchUp,
      pending: pending || opponentCarriesExit,
      storedMatchUp: noContextNextWinnerMatchUp,
      arrivalSideNumber: exitSideNumber,
      inContextDrawMatchUps,
      nextWinnerMatchUp,
      drawDefinition,
      matchUpsMap,
      params,
      stack,
    });
    if (converged) return converged;

    let winningSide: number | undefined;
    if (advancingParticipantId || !occupiedSide) winningSide = occupiedSide;
    // an occupied side is an exit side: there is one here
    else if (!pending && exitSideNumber !== undefined) winningSide = 3 - exitSideNumber;

    /**
     * THE ORIGIN TRAVELS WITH THE EXIT, and until now it did not.
     *
     * This site wrote `matchUpStatusCodes: []` unconditionally and stamped no provenance, so the
     * matchUp ended up an exit WITH a winningSide and no record of where it came from.
     * `knownFailures.ts` names it — *"the hard-coded empty codes in
     * `advanceByeAdvancedDrawPosition`"* — and it is what 13 `exitPropagationMatrix` cells were
     * reporting as `EXIT_WITHOUT_LOSER`: that rule exempts a propagation-produced exit via
     * `isPropagatedExit`, which reads the PRESENCE of provenance, so an unstamped one looks exactly
     * like a genuine orphan — a walkover recorded against a drawPosition that lost its participant.
     *
     * THE EXITING SIDE IS THE SIDE THAT DID NOT WIN, derived as `3 - winningSide` rather than from
     * `occupiedSide` directly, because the two cases above resolve oppositely and this expression
     * is correct in both: where nobody advanced, the occupied position CARRIES the exit and the
     * other side wins; where a real participant advanced, they win and the exit sits on the empty
     * side they were awarded against.
     *
     * No winningSide means no attributable side, and an unattributed entry is worse than none —
     * the unwind would trust it. Same refusal as `buildSideExitProvenance`'s own.
     */
    let exitingSideNumber: number | undefined;
    if (isExit(EXIT) && winningSide) exitingSideNumber = 3 - winningSide;
    else if (isExit(EXIT) && pending) exitingSideNumber = exitSideNumber;
    const provenance = {
      ...getSideExitProvenance({ matchUp: noContextNextWinnerMatchUp }),
      ...buildCarriedExitProvenance({
        sourceMatchUpId: params.sourceMatchUp?.matchUpId,
        previousMatchUpStatus: params.matchUpStatus,
        matchUpStatus: params.matchUpStatus,
        exitingSideNumber,
      }),
    };

    /**
     * AN EXIT MEETING A BYE LEAVES A BYE, NOT AN EXIT LABEL:
     * *"a propagated exit encountering a BYE should be advanced. In both cases the BYE remains a BYE."*
     *
     * When the position advancing out of this matchUp is itself a BYE and nobody is here, the BYE is
     * what moves on, carrying the exit with it. Writing EXIT here left a matchUp labelled WALKOVER
     * with a BYE on one side and nobody on the other: 26 draws of the exit-propagation suite ended in
     * that shape (19 FIRST_MATCH_LOSER_CONSOLATION, 7 DOUBLE_ELIMINATION), each with the exit already
     * carried onward. `carryExitOnward` writes BYE in the same situation; this branch predates it.
     * The provenance below is still stamped, so the exit's origin stays on record, and the advance
     * that follows is unchanged.
     */
    // asked of the STORED matchUp: the hydrated one is the view this cascade started from, and a BYE taken out of it
    // since (a propagated BYE giving way to a produced exit) still reads there as holding it, so the
    // position opposite advanced past a BYE that had gone and stayed a round on (census policy-off OLYMPIC 32/32
    // 21036479: `South|2|2` lost dp 6's BYE to `South|1|3`'s relayed walkover and dp 7 stayed in `South|3|1`)
    const byeAdvances =
      !advancingParticipantId &&
      matchUpHoldsBye({
        matchUp: {
          drawPositions: noContextNextWinnerMatchUp.drawPositions,
          structureId: nextWinnerMatchUp.structureId,
        },
        drawDefinition,
      });
    const result = modifyMatchUpScore({
      retainedStatusCodes: { matchUpId: noContextNextWinnerMatchUp.matchUpId },
      appliedPolicies: params.appliedPolicies,
      matchUpId: noContextNextWinnerMatchUp.matchUpId,
      matchUp: noContextNextWinnerMatchUp,
      matchUpStatus: byeAdvances ? BYE : EXIT,
      winningSide: byeAdvances ? undefined : winningSide,
      removeScore: true,
      context: stack,
      drawDefinition,
    });
    if (result.error) return decorateResult({ result, stack });

    // stamped AFTER the state write, for the reason progressExitStatus states: a write that blanks
    // the codes the provenance describes clears the provenance with them (#4816).
    mergeSideExitProvenance({
      matchUp: noContextNextWinnerMatchUp,
      provenance: keyWinnerFeederReceipt({
        drawDefinition,
        inContextMatchUps: inContextDrawMatchUps,
        provenance,
        feeder: targetMatchUp,
        receiver: nextWinnerMatchUp,
        sideNumber: exitingSideNumber,
      }),
    });
    if (pending && !byeAdvances) return decorateResult({ result: { ...SUCCESS }, stack });

    const advanceResult = advanceDrawPosition({
      drawPositionToAdvance: nextDrawPositionToAdvance,
      matchUpId: noContextNextWinnerMatchUp.matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
    });
    if (advanceResult?.error) return decorateResult({ result: advanceResult, stack });

    directExitWinnerAcrossLink({
      drawPositionToAdvance: nextDrawPositionToAdvance,
      sourceMatchUp: noContextNextWinnerMatchUp,
      sourceStructureId: nextWinnerMatchUp.structureId,
      inContextDrawMatchUps,
      targetData: nextTargetData,
      drawDefinition,
      matchUpsMap,
      params,
    });

    return advanceResult;
  } else if (isExit(nextWinnerMatchUp.matchUpStatus)) {
    return advanceFromStandingExit({
      noContextNextWinnerMatchUp,
      inContextDrawMatchUps,
      nextWinnerMatchUp,
      nextTargetData,
      targetMatchUp,
      matchUpStatus,
      params,
      stack,
    });
  } else if (
    ownPositionOnward ||
    exitTravelsToEmptyTarget({ nextWinnerMatchUpDrawPositions, nextWinnerMatchUp, EXIT })
  ) {
    // NOBODY ADVANCES, AND THE EXIT STILL TRAVELS.
    //
    // The branch above carries the exit onward by ADVANCING A POSITION — the opponent who already
    // reached the winner target. When that target is still empty there is no position to move, and
    // until now the cascade simply stopped here: measured on SINGLE_ELIMINATION 8 with a BYE forced
    // onto drawPosition 1, `MAIN|2|1` correctly became a BYE carrying the produced WALKOVER on side
    // 2 and `MAIN|3|1` received NOTHING — `TO_BE_PLAYED`, no winningSide, no codes.
    //
    // The rule: *"a propagated exit encountering a BYE should be advanced. In both
    // cases the BYE remains a BYE."* What must carry forward is the EXIT, not a participant — and a
    // BYE-held matchUp has no participant to offer, which is precisely why `getExitWinningSide`
    // refuses its drawPosition and why nothing moved.
    //
    // `isExit(EXIT)` FIRST, and it is not a formality. `EXIT` is `producedExitStatus` of whatever
    // status this cascade is carrying, and `advanceFromTarget`'s `existingExit` branch re-enters
    // `doubleExitAdvancement` with the BYE that `conditionallyAdvanceDrawPosition` derived for a
    // BYE-held target — so `params.matchUpStatus` can be `BYE`, and `producedExitStatus(BYE)` is
    // `BYE`. Without the test this branch wrote a BYE onto an empty downstream matchUp and the
    // unwind could not take it back: measured on FIRST_MATCH_LOSER_CONSOLATION 16/16, Consolation
    // `r4p1` went `TO_BE_PLAYED` -> `BYE` on apply and stayed `BYE` after the clear, opening both
    // `doubleExitUnwindRestoresBye` cells. There is no exit to carry here, so there is nothing to
    // do.
    return carryExitOnward({
      originMatchUpId: params.sourceMatchUp?.matchUpId,
      fromMatchUp: targetMatchUp,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
      params,
      stack,
      EXIT,
    });
  }

  return decorateResult({ result: { ...SUCCESS }, stack });
}

/**
 * WHICH SIDE OF A WINNER TARGET A GIVEN FEEDER ARRIVES ON.
 *
 * `getExitWinningSide` answers the same question keyed on a DRAW POSITION, and refuses a BYE
 * position outright — *"a BYE draw position can never be the winning side"*. That refusal is
 * correct and it is exactly why it cannot be used here: the only position the BYE-held matchUp
 * holds IS the BYE. What arrives downstream is the matchUp's produced exit, so the question is
 * asked of the FEEDER rather than of a position.
 *
 * A FEED ROUND FIRST, for the reason `inferSourceSideNumber` states: on one the side is structural
 * (`draw-positions.md` rule 4 — a position fed from elsewhere is side 1, one that advanced from the
 * prior round of the SAME structure is side 2) and the roundPosition ordering below says nothing.
 * Deliberately NOT derived from the target's `drawPositions` array, which rule 5 forbids reading
 * the shape of — and which is empty on this path in any case.
 */
export function getExitArrivalSideNumber({
  inContextDrawMatchUps,
  nextWinnerMatchUp,
  sourceMatchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp?: HydratedMatchUp;
  sourceMatchUp?: HydratedMatchUp;
}) {
  if (!sourceMatchUp?.matchUpId || !nextWinnerMatchUp?.matchUpId) return undefined;

  if (nextWinnerMatchUp.feedRound) {
    return sourceMatchUp.structureId === nextWinnerMatchUp.structureId ? 2 : 1;
  }

  /**
   * THE SEAT IS ALREADY THERE — READ ITS SIDE, DO NOT PREDICT IT.
   *
   * A seat whose opponent is a draw BYE advances from generation, before anything is played, so the
   * target can already hold the source feeder's seat when the exit sets out. Rule 3 of
   * `draw-positions.md` then fixes the side — *"when both positions are present, side 1 is the LOWER
   * drawPosition … even where fed positions meet advanced ones"* — and the roundPosition order below
   * disagrees with it wherever fed seat numbers interleave with advanced ones.
   *
   * Measured 2026-09-30 by `correctionDivergenceDeep` on FIRST_MATCH_LOSER_CONSOLATION 8/5 with the
   * BYE policy off, `Main|2|2` a DOUBLE_WALKOVER: its loser seat, Consolation 2, sits beside the BYE
   * on seat 5 and was advanced into `Consolation|3|1` at generation, where it reads `[2, 4]` — seat 2
   * on SIDE 1. `Consolation|2|2` is the second feeder by roundPosition, so this returned 2, found the
   * `Consolation|2|1` winner sitting there and declined: *exit_not_carried_arriving_side_occupied*.
   * The exit stopped on the BYE-held `Consolation|2|2` and the semifinal waited on nobody, for ever.
   *
   * Only when BOTH real positions are present. With one, the side a seat ends on still depends on
   * the number the other arrives with, and the hydrated `sideNumber` of a lone position is not that
   * answer; the feeder-order rule stays the fallback there, exactly as before.
   */
  const sourcePositions = (sourceMatchUp.drawPositions ?? []).filter(Boolean);
  const targetPositions = (nextWinnerMatchUp.drawPositions ?? []).filter(Boolean);
  if (targetPositions.length === 2) {
    const seated = nextWinnerMatchUp.sides?.find(
      (side: HydratedSide) => side?.sideNumber && side.drawPosition && sourcePositions.includes(side.drawPosition),
    );
    if (seated) return seated.sideNumber;
  }

  const feeders = inContextDrawMatchUps.filter(
    ({ winnerMatchUpId, loserMatchUpId }: HydratedMatchUp) =>
      winnerMatchUpId === nextWinnerMatchUp.matchUpId || loserMatchUpId === nextWinnerMatchUp.matchUpId,
  );
  // a feeder without a roundPosition cannot be ordered, so the arrival side is unknown
  if (feeders.some(({ roundPosition }: HydratedMatchUp) => typeof roundPosition !== 'number')) return undefined;
  // feeders MUST be sorted by roundPosition — the same ordering getExitWinningSide relies on
  feeders.sort((a, b) => (a.roundPosition ?? 0) - (b.roundPosition ?? 0));

  const index = feeders.findIndex(({ matchUpId }: HydratedMatchUp) => matchUpId === sourceMatchUp.matchUpId);
  return index === -1 ? undefined : index + 1;
}

/**
 * Can the OTHER feeder of this winner target still send somebody?
 *
 * Only a demonstrated dead end says no. A feeder that is an exit, or a BYE-held matchUp, and that
 * holds no participant on any side, has nobody left to advance; anything else — a matchUp still to
 * be played, one whose own feeders are undecided — is treated as live, because refusing there would
 * stop the exit travelling in the ordinary case where the opponent simply has not been played yet.
 */
function opponentFeederCanDeliver({ inContextDrawMatchUps, nextWinnerMatchUp, sourceMatchUp }: ExitArrivalArgs) {
  const opponentFeeders = inContextDrawMatchUps.filter(
    ({ matchUpId, winnerMatchUpId, loserMatchUpId }) =>
      matchUpId !== sourceMatchUp?.matchUpId &&
      (winnerMatchUpId === nextWinnerMatchUp.matchUpId || loserMatchUpId === nextWinnerMatchUp.matchUpId),
  );
  // no identifiable opponent feeder is not a dead end — the other side may arrive over a link this
  // read cannot see, and refusing on an absence would silently stop the cascade
  if (!opponentFeeders.length) return true;

  return opponentFeeders.some((feeder) => {
    const holdsParticipant = feeder.sides?.some((side) => side.participantId);
    if (holdsParticipant) return true;
    /**
     * A `BYE` STATUS IS NOT A STATEMENT THAT THE FEEDER IS FINISHED.
     *
     * It says one of the feeder's positions is a draw BYE. The OTHER position can still be
     * unassigned and awaiting its own arrival, and such a feeder does deliver — the BYE advances
     * whoever lands there.
     *
     * Measured 2026-09-24, OLYMPIC 8/6: `West|2|1`'s opponent feeder `West|1|2` is `BYE` on drawPosition
     * 4 with drawPosition 3 still empty, waiting for `East|1|3`'s loser. Reading its status alone
     * said "no live opponent", so a `DOUBLE_WALKOVER` at `East|1|2` stamped the exit onto `West|1|1`
     * and then stopped. `West|2|1` stayed `TO_BE_PLAYED` with no record, in both entry orders.
     *
     * This is the pending-versus-dead distinction that `directLoser.ts` gets wrong the same way
     * (`if (!loserParticipantId) return SUCCESS`) and that `STALLED_POSITION` exists to name: an
     * empty seat is only dead once nothing can reach it. Where the two are indistinguishable from
     * here, prefer PENDING — carrying an exit records where it went and leaves a matchUp a director
     * can see, while refusing leaves no trace at all.
     */
    if (feeder.matchUpStatus === BYE) return !!feeder.sides?.some((side) => side && !side.participantId && !side.bye);
    // An exit already awarded to a seat nobody has reached yet delivers whoever reaches it. Read as finished, a held
    // exit opposite it was never sent on, and the matchUp they both feed read TO_BE_PLAYED only when the exit came last
    // (census run 17, COMPASS and OLYMPIC 32 policy off: 20630712 `Southeast|1|2` won by `South|1|4`'s loser).
    if (awardsASeatAwaitingArrival(feeder)) return true;
    if (pendingExitAwaitsArrival(feeder)) return true;
    return !isAnyExit(feeder.matchUpStatus);
  });
}

/**
 * The status a feeder has delivered to the side it feeds. A BYE matchUp whose other seat holds neither a participant
 * nor a BYE yet has delivered nothing, so it gives none; nor does a single exit nobody has won yet (`exitDelivered`).
 * Read from the structure's positionAssignments and the stored drawPositions rather than the hydrated copy, which can
 * predate a placement made in this cascade.
 */
function deliveredStatus({
  drawDefinition,
  structureId,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  structureId?: string;
  matchUp?: MatchUp;
}): MatchUpStatusUnion | undefined {
  if (isExit(matchUp?.matchUpStatus) && !exitDelivered({ drawDefinition, structureId, matchUp })) return undefined;
  if (matchUp?.matchUpStatus !== BYE || !structureId) return matchUp?.matchUpStatus;
  const { positionAssignments } = getPositionAssignments({ structureId, drawDefinition });
  const filled = (matchUp.drawPositions ?? []).filter((drawPosition: number) =>
    positionAssignments?.some(
      (assignment) => assignment.drawPosition === drawPosition && (assignment.bye || assignment.participantId),
    ),
  );
  return filled.length < 2 ? undefined : BYE;
}

/**
 * A SINGLE EXIT HAS DELIVERED SOMEONE only once a participant holds its winning seat. Pending (no winningSide), or
 * awarded to a seat awaiting its arrival, it has sent nobody on: whoever reaches that seat wins it, and until then the
 * side it feeds has no origin ("a side that has not been decided has no origin", exit-propagation.md). Recorded, the
 * side kept an arrival entry naming an undecided source, and only in the orders where the seat was still empty as the
 * exit opposite arrived (census COMPASS 32/31 policy-off 20551581: `South|2|2` side 1 from
 * `South|1|3`'s DEFAULTED, pending in the census order and awarded to its empty dp 6 round by round;
 * `anExitThatDeliveredNobodyIsNoOrigin`).
 */
function exitDelivered({
  drawDefinition,
  structureId,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  structureId?: string;
  matchUp?: MatchUp;
}): boolean {
  if (!matchUp?.winningSide) return false;
  if (!structureId) return true;
  const drawPosition = getWinningSideDrawPosition({ drawDefinition, structureId, matchUp });
  const { positionAssignments } = getPositionAssignments({ structureId, drawDefinition });
  const seat = positionAssignments?.find((assignment) => assignment.drawPosition === drawPosition);
  return !!(seat?.participantId || seat?.qualifier);
}

/** an exit already awarded to a seat nobody has reached yet: whoever reaches that seat is delivered onward */
function awardsASeatAwaitingArrival(feeder: HydratedMatchUp): boolean {
  const awaitedWinner = feeder.sides?.find((side) => side.sideNumber === feeder.winningSide);
  return isExit(feeder.matchUpStatus) && !!awaitedWinner && !awaitedWinner.participantId && !awaitedWinner.bye;
}

/**
 * A PENDING exit whose other seat nobody has reached yet: whoever reaches it wins the exit and goes on. Until then the
 * exit has no winner (a produced exit awards no empty seat), but it delivers just as an awarded one does.
 */
function pendingExitAwaitsArrival(feeder: HydratedMatchUp): boolean {
  if (!isExit(feeder.matchUpStatus) || feeder.winningSide) return false;
  const exitSides = getExitSides({ matchUp: feeder });
  if (!exitSides.length) return false;
  return !!feeder.sides?.some(
    (side) => !!side?.sideNumber && !exitSides.includes(side.sideNumber) && !side.participantId && !side.bye,
  );
}

/** the target's other feeder is an exit awarded to a seat nobody has reached: the held exit goes on to wait for them */
function opponentFeederAwaitsArrival({
  inContextDrawMatchUps,
  holder,
  target,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  holder: HydratedMatchUp;
  target: HydratedMatchUp;
}): boolean {
  const feeders = inContextDrawMatchUps.filter(
    (candidate) => candidate.winnerMatchUpId === target.matchUpId && candidate.matchUpId !== holder.matchUpId,
  );
  return feeders.length === 1 && awardsASeatAwaitingArrival(feeders[0]);
}

/**
 * Carry a produced exit onward from a matchUp that can advance nobody, through as many BYEs as it
 * takes, and write it where it comes to rest.
 *
 * The rule: *"a propagated exit encountering a BYE should be advanced. In both cases
 * the BYE remains a BYE."* The exit lands on the side the dead matchUp feeds, and the side YET TO
 * ARRIVE wins it — `progressExitStatus` RULE 2: *the side WITHOUT the exit wins, and it wins even
 * while still empty, because it is the side that will receive the eventual opponent.* Awarding it
 * to the arriving side instead would make the exit its own winner and reserve the slot against an
 * opponent who can never come.
 *
 * ## Why this RECURSES rather than taking a single hop
 *
 * A single hop is enough in a main draw, where the BYE-held matchUp feeds an ordinary one. It is
 * not enough in a consolation, where a BYE can meet a BYE. Measured 2026-09-20 on
 * FIRST_MATCH_LOSER_CONSOLATION 8 with BYEs forced onto Main drawPositions 1 and 2 and `MAIN|1|2`
 * a DOUBLE_WALKOVER: the exit reaches `CONSOLATION|1|1`, which is BYE-held; its winner target
 * `CONSOLATION|2|1` is ALSO BYE-held; only `CONSOLATION|3|1` can receive the walkover. Two hops,
 * and the intermediate one must be stamped rather than skipped or the record loses where the exit
 * went.
 *
 * ## What stops it
 *
 * - **A participant.** Somebody genuinely advanced into the target; the exit is not theirs to
 *   overwrite, and `advanceByeAdvancedDrawPosition`'s first branch already handles that case.
 * - **An exit already there.** Two exits MEETING is a convergence — `progressExitStatus` RULE 4,
 *   where nobody wins — and resolving it is a separate piece of work, left exactly as it was.
 * - **No live opponent.** The `winningSide` written below is the side yet to arrive, and that claim
 *   is only true while somebody still can. Measured 2026-09-20 on `exitPropagationMatrix`: without
 *   this test, FEED_IN_CHAMPIONSHIP and FEED_IN_CHAMPIONSHIP_TO_SF 16/16 open all four cells each.
 *   Consolation `r2p3` and `r2p4` are BOTH BYE-held and BOTH feed `r3p2`, so the walkover written
 *   there was owed to nobody; the phantom winner then advanced into the fed `r4p2` and the BYE at
 *   drawPosition 3 was awarded the match — `BYE_WITH_WINNING_SIDE`, four cells, all new.
 * - **No attributable side**, because an unattributed exit is worse than none: the unwind would
 *   then trust it. Same refusal as `buildSideExitProvenance`'s own.
 *
 * The ORIGIN is preserved across every hop rather than replaced by the matchUp the exit passed
 * through, which is the convention `progressExitStatus` RULE 1 already follows when it
 * re-propagates through a BYE with the same `sourceMatchUpId`. Recording the BYE as the origin
 * would say this side came from a BYE and lose the walkover entirely.
 *
 * The provenance is not decoration: `isPropagatedExit` reads its PRESENCE, and `EXIT_WITHOUT_LOSER`
 * fires on any exit matchUp that has a winningSide and no participant on the losing side unless
 * that exemption applies. Writing the status without the provenance would trade one defect for a
 * detector finding.
 */
function carryExitOnward({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  originMatchUpId,
  fromMatchUp,
  visited,
  params,
  stack,
  EXIT,
}: {
  params: {
    matchUpStatus?: MatchUpStatusUnion;
    appliedPolicies?: PolicyDefinitions;
    tournamentRecord?: Tournament;
    event?: Event;
  };
  inContextDrawMatchUps: HydratedMatchUp[];
  fromMatchUp?: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  EXIT?: MatchUpStatusUnion;
  originMatchUpId?: string;
  matchUpsMap: MatchUpsMap;
  visited?: Set<string>;
  stack: string;
}): ResultType {
  // a matchUp is visited at most once, so a malformed winner-target cycle cannot spin here
  const seen = visited ?? new Set<string>();
  if (!fromMatchUp?.matchUpId || seen.has(fromMatchUp.matchUpId)) {
    return decorateResult({ result: { ...SUCCESS }, stack });
  }
  seen.add(fromMatchUp.matchUpId);

  /**
   * DERIVED FRESH ON ENTRY, not only between hops.
   *
   * The recursion below already re-derived context for each subsequent hop, but the FIRST call took
   * whatever `advanceByeAdvancedDrawPosition` was handed — a view computed in
   * `conditionallyAdvanceDrawPosition` BEFORE this cascade's own writes. Every test below reads
   * that view, and one of them is "has somebody genuinely arrived here", which is precisely the
   * kind of fact the cascade changes as it runs.
   *
   * Measured on FIRST_MATCH_LOSER_CONSOLATION 8/8, `Main|1|1` DOUBLE_DEFAULT then `Main|1|2`
   * DEFAULTED/ws1: the stale view showed `CONSOLATION|3|1` holding a participant, so the carry
   * refused; the settled draw shows `sides=[{}, {}]` and no participant at all. The exit stopped at
   * `CONSOLATION|2|1` and the final stayed `TO_BE_PLAYED`.
   *
   * Same trap this file already names at `progressExitStatus`' provenance stamp — *"that one
   * predates the `setMatchUpState` above, and the objects it holds can be detached from
   * `drawDefinition.structures` by the time the write returns"* — and at `mergeSideExitProvenance`.
   * A propagation decision may only be taken on state derived after the writes that precede it.
   */
  let currentDrawMatchUps =
    getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? inContextDrawMatchUps;

  const fromTargets = positionTargets({
    inContextDrawMatchUps: currentDrawMatchUps,
    matchUpId: fromMatchUp.matchUpId,
    drawDefinition,
  });
  if (fromTargets.error) return decorateResult({ result: fromTargets, stack });
  let nextWinnerMatchUp = fromTargets.targetMatchUps?.winnerMatchUp;
  if (!nextWinnerMatchUp?.matchUpId) return decorateResult({ result: { ...SUCCESS }, stack });

  let arrivalSideNumber = getExitArrivalSideNumber({
    inContextDrawMatchUps: currentDrawMatchUps,
    sourceMatchUp: fromMatchUp,
    nextWinnerMatchUp,
  });
  if (!arrivalSideNumber) return decorateResult({ result: { ...SUCCESS }, stack });

  /**
   * SOMEBODY GOT THERE FIRST — ON THE SIDE THE EXIT IS ARRIVING AT.
   *
   * This asked whether the target held ANY participant, and refused. It is the slot the exit is
   * travelling TO that must be free; the other side routinely holds a participant who advanced from
   * the previous round of the same structure and has nothing to do with this cascade. `arrivalSideNumber`
   * is computed immediately above and was not consulted.
   *
   * Measured 2026-09-25 on a COMPASS 16/14 with the `DOUBLE_WALKOVER` entered LAST: `West|2|1`
   * holds the `West|1|2` winner on drawPosition 3 (side 2) while the exit travels to drawPosition 2
   * (side 1). The exit stopped at `West|1|1` and `West|2|1` stayed `TO_BE_PLAYED` forever. The same
   * guard refused OLYMPIC 8/6 with the opponent advanced first, and refused every clear-and-re-enter
   * sequence — one guard, three reported symptoms.
   *
   * `isAnyExit` is retained unchanged: two exits MEETING is a convergence, which
   * `progressExitStatus` RULE 4 owns rather than this carrier.
   */
  // occupied by somebody other than the holder's own occupant, who passed its BYE and takes the exit with them
  const holderOccupantId = fromMatchUp.sides?.find((side) => side.participantId)?.participantId;
  const arrivingSideOccupied = !!nextWinnerMatchUp.sides?.some(
    (side) => side?.sideNumber === arrivalSideNumber && side?.participantId && side.participantId !== holderOccupantId,
  );
  if (!arrivingSideOccupied) {
    const released = releaseHoldersByeFromTarget({
      arrivalSideNumber,
      nextWinnerMatchUp,
      drawDefinition,
      fromMatchUp,
      matchUpsMap,
      params,
    });
    if (released) {
      // THE TARGET IS READ AGAIN ONCE THE HOLDER'S BYE HAS GONE: its side, who stands opposite and the award are
      // all read off the draw as the release left it. With both positions present the side was read from that BYE's
      // seat (`draw-positions.md` rule 3: side 1 is the lower drawPosition); with it released, the position that
      // stays reads its own side and what it carries moves with it. Read before the release, the arrival took the side
      // the staying position now holds, and two exits meeting there were read as one (census
      // FIRST_MATCH_LOSER_CONSOLATION 16 policy-off: `Consolation|3|1` held `[2, 6]`, the BYE dp2 on side 1); and an
      // opponent read from the stale sides was the BYE, so a participant standing there was never awarded the exit
      // (stall census 20147549, FEED_IN_CHAMPIONSHIP 16/11, `Consolation|5|1`).
      currentDrawMatchUps =
        getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? currentDrawMatchUps;
      const refreshed = currentDrawMatchUps.find((matchUp) => matchUp.matchUpId === nextWinnerMatchUp?.matchUpId);
      nextWinnerMatchUp = refreshed ?? {
        ...nextWinnerMatchUp,
        sideExitProvenance: released.sideExitProvenance,
        matchUpStatus: released.matchUpStatus,
        drawPositions: released.drawPositions,
        winningSide: undefined,
      };
      arrivalSideNumber =
        getExitArrivalSideNumber({
          inContextDrawMatchUps: currentDrawMatchUps,
          sourceMatchUp: fromMatchUp,
          nextWinnerMatchUp,
        }) ?? arrivalSideNumber;
    }
  }
  if (!arrivingSideOccupied && convergesAtTarget({ nextWinnerMatchUp, arrivalSideNumber })) {
    return convergeCarriedExit({
      feeder: fromMatchUp,
      inContextDrawMatchUps: currentDrawMatchUps,
      arrivalSideNumber,
      nextWinnerMatchUp,
      originMatchUpId,
      drawDefinition,
      matchUpsMap,
      params,
      stack,
    });
  }
  if (arrivingSideOccupied || isAnyExit(nextWinnerMatchUp.matchUpStatus)) {
    logAdvancement(stack, {
      color: 'brightyellow',
      decision: arrivingSideOccupied ? 'exit_not_carried_arriving_side_occupied' : 'exit_not_carried_convergence',
      nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
      fromMatchUpId: fromMatchUp.matchUpId,
      arrivalSideNumber,
    });
    return decorateResult({ result: { ...SUCCESS }, stack });
  }

  const noContextNextWinnerMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp) => matchUp.matchUpId === nextWinnerMatchUp.matchUpId,
  );
  if (!noContextNextWinnerMatchUp) return decorateResult({ result: { ...SUCCESS }, stack });

  // A BYE-HELD TARGET KEEPS ITS BYE and the exit keeps travelling. The arriving side is recorded so
  // the record says where the exit went; the status is not touched, because a BYE is a fact about
  // the DRAW rather than about this cascade.
  /**
   * A BYE THE OTHER HOLDER LEFT HERE IS NOT ONE THIS EXIT PASSES. The other feeder is a holder too —
   * a BYE with nobody in it and an exit on record — and the BYE position standing opposite is its own, advanced while
   * it was empty. Its exit is coming to that seat (the BYE stays; the exit travels), so this one lands PENDING and the
   * two meet when it arrives (RULE 4; `opponentFeederHoldsAnExit`, `twoHeldExitsMeet`). Read as a BYE, this exit was
   * carried straight through and on into the next round, taking its seat with it, and the other exit found the
   * matchUp already passed and stayed held: census FIRST_MATCH_LOSER_CONSOLATION 16 under
   * `doubleExitPropagateBye: false` (20515211, 20496326), `Consolation|3|1`.
   */
  const awaitsHeldExit = opponentFeederHoldsAnExit({
    inContextDrawMatchUps: currentDrawMatchUps,
    target: nextWinnerMatchUp,
    holder: fromMatchUp,
    drawDefinition,
    matchUpsMap,
  });
  const holdsBye = !awaitsHeldExit && matchUpHoldsBye({ drawDefinition, matchUp: nextWinnerMatchUp });

  if (
    !holdsBye &&
    !awaitsHeldExit &&
    !opponentFeederCanDeliver({ inContextDrawMatchUps, nextWinnerMatchUp, sourceMatchUp: fromMatchUp })
  ) {
    logAdvancement(stack, {
      color: 'brightyellow',
      decision: 'BYE_HELD_exit_not_carried_no_live_opponent',
      nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
      fromMatchUpId: fromMatchUp.matchUpId,
    });
    return decorateResult({ result: { ...SUCCESS }, stack });
  }

  /**
   * The opponent's side, but only when a REAL participant is already sitting on it.
   *
   * `undefined` when the slot is empty or holds a BYE, which keeps the pending case — the common one —
   * exactly as it was: no winner, resolved later by the arrival. See the write below.
   */
  const opponentSideNumber = arrivalSideNumber === 1 ? 2 : 1;
  const settledOpponentSide = nextWinnerMatchUp.sides?.find(
    (side) => side?.sideNumber === opponentSideNumber && side?.participantId && !side?.bye,
  );
  const settledOpponentSideNumber = settledOpponentSide ? opponentSideNumber : undefined;

  // ACCUMULATE: the opponent's side can already carry an origin of its own.
  const provenance = {
    ...getSideExitProvenance({ matchUp: noContextNextWinnerMatchUp }),
    ...buildCarriedExitProvenance({
      previousMatchUpStatus: params.matchUpStatus,
      exitingSideNumber: arrivalSideNumber,
      matchUpStatus: params.matchUpStatus,
      sourceMatchUpId: originMatchUpId,
    }),
  };

  logAdvancement(stack, {
    color: 'brightcyan',
    keyColors: { decision: 'brightgreen', winningSide: 'brightyellow' },
    decision: holdsBye ? 'BYE_HELD_stamp_and_keep_walking' : 'BYE_HELD_carry_exit_onward',
    nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
    fromMatchUpId: fromMatchUp.matchUpId,
    arrivalSideNumber,
    matchUpStatus: holdsBye ? BYE : EXIT,
  });

  const result = modifyMatchUpScore({
    retainedStatusCodes: { matchUpId: noContextNextWinnerMatchUp.matchUpId },
    matchUpId: noContextNextWinnerMatchUp.matchUpId,
    appliedPolicies: params.appliedPolicies,
    matchUp: noContextNextWinnerMatchUp,
    // NO winningSide, EVER, FROM HERE. The exit is recorded; who wins is not this write's business.
    //
    // This used to award `3 - arrivalSideNumber` — the side yet to arrive — and it was the ONLY
    // code in the engine that set a winningSide on a matchUp holding no drawPositions. Everywhere
    // else the side is READ OFF the arriving drawPosition, which is why `getExitWinningSide` is
    // keyed on one.
    //
    // It was also redundant. Measured on SINGLE_ELIMINATION 8/7 with the award suppressed:
    //
    //   after the double walkover   MAIN|3|1  WALKOVER  ws=-   dps=null
    //   after MAIN|2|2 is played    MAIN|3|1  WALKOVER  ws=2   dps=[5]
    //
    // The arrival mechanism reaches the same answer unaided. The 2026-09-20 rule, given that the factory once did set a
    // winningSide for a produced WALKOVER with the drawPosition unknown and that it caused side-determination bugs
    // around fed rounds and drawPosition sorting: *"that is unnecessary if the winningSide will display the checkmark
    // once a participant arrives... so, you don't need to keep it."*
    //
    // A pending exit with no winningSide is a STATE, not an incomplete one: it resolves when the
    // opponent's match is played. Pre-computing the answer buys a checkmark a few clicks earlier
    // and re-introduces the one pattern this area moved away from.
    //
    // ONE EXCEPTION, added 2026-09-25: the opponent is ALREADY HERE.
    //
    // Everything above rests on an unstated precondition — that the opponent has not yet arrived, so
    // an arrival is still coming to resolve this. When they are already in place there is no future
    // arrival, and leaving it unresolved produces a `WALKOVER` holding a real participant with no
    // winner: a matchUp that is still stuck AND invisible to `getStructureInconsistencies`, whose
    // stall test requires `TO_BE_PLAYED`. Measured on a COMPASS 16/14 with the exit entered last.
    //
    // The side is not pre-computed here, it is READ OFF the occupied side — the same thing the
    // arrival mechanism would have read — so the objection above does not apply. RULE 2: the side
    // WITHOUT the exit wins. A BYE-held target is excluded, because a BYE is never won.
    winningSide: !holdsBye ? settledOpponentSideNumber : undefined,
    matchUpStatus: holdsBye ? BYE : EXIT,
    removeScore: true,
    context: stack,
    drawDefinition,
  });
  if (result.error) return decorateResult({ result, stack });

  // stamped AFTER the state write, for the reason progressExitStatus states: a write that blanks
  // the codes the provenance describes clears the provenance with them (#4816).
  mergeSideExitProvenance({
    matchUp: noContextNextWinnerMatchUp,
    provenance: keyWinnerFeederReceipt({
      drawDefinition,
      structure: findStructure({ drawDefinition, structureId: nextWinnerMatchUp.structureId }).structure,
      provenance,
      feeder: fromMatchUp,
      receiver: nextWinnerMatchUp,
      sideNumber: arrivalSideNumber,
    }),
  });

  /**
   * An awarded winner must also be ADVANCED, or the walkover is a dead end.
   *
   * Only when the opponent was already in place — that is the one case this function awards a
   * `winningSide` at all (see the write above). Without this the target reads `WALKOVER ws=2` and the
   * participant never reaches the next round, which is the state reported: *"an advanced propagated
   * WALKOVER … encountering a participant at WEST|2|1 SHOULD advance the encountered participant to
   * WEST|3|1."*
   *
   * Same call shape as the sibling advancement earlier in this file, on freshly derived context
   * because the write above changed the draw.
   */
  if (!holdsBye && settledOpponentSideNumber && settledOpponentSide?.drawPosition) {
    logAdvancement(stack, {
      color: 'brightcyan',
      keyColors: { decision: 'brightgreen' },
      decision: 'carried_exit_advances_settled_opponent',
      nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
      drawPositionToAdvance: settledOpponentSide.drawPosition,
      winningSide: settledOpponentSideNumber,
    });
    const advanced = advanceDrawPosition({
      inContextDrawMatchUps: getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [],
      drawPositionToAdvance: settledOpponentSide.drawPosition,
      matchUpId: noContextNextWinnerMatchUp.matchUpId,
      tournamentRecord: params.tournamentRecord,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    if (advanced?.error) return decorateResult({ result: advanced, stack });

    /**
     * The unfillable loser seat's BYE — and this site is REQUIRED, not belt-and-braces.
     *
     * The exit has just resolved against an opponent who was already in place, so this matchUp will
     * never produce a loser and the first-round seat its loser link feeds can never be filled. The
     * arrival path resolves the mirror-image case; hooking only there made the outcome depend on
     * WHICH ORDER the two results were entered — `sideBlindExitCarry`'s order-independence test and
     * `correctionDivergence` both went red on exactly that asymmetry.
     */
    const unfillable = propagateUnfillableLoserBye({
      matchUpId: noContextNextWinnerMatchUp.matchUpId,
      tournamentRecord: params.tournamentRecord,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    if (unfillable?.error) return decorateResult({ result: unfillable, stack });
  }

  if (!holdsBye) return decorateResult({ result: { ...SUCCESS }, stack });

  // the write above changed the draw, so the next hop is decided on freshly derived context
  const refreshed =
    getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? inContextDrawMatchUps;
  return carryExitOnward({
    fromMatchUp: refreshed.find((m) => m.matchUpId === nextWinnerMatchUp.matchUpId) ?? nextWinnerMatchUp,
    inContextDrawMatchUps: refreshed,
    originMatchUpId,
    visited: seen,
    drawDefinition,
    matchUpsMap,
    params,
    stack,
    EXIT,
  });
}

/**
 * Direct the winner of a cascade-resolved exit into a winner target in ANOTHER structure.
 *
 * `advanceDrawPosition` advances a winner only when the winner target belongs to the same
 * structure; a target reached over a WINNER link falls through it silently. That left the matchUp
 * decided with a winner who never appeared in the linked structure — the state the repo's own
 * `getDrawInconsistencies` reports as DROPPED_PROGRESSION.
 *
 * Measured over the 600-cell exit-propagation matrix, this is reached 4 times out of 2107
 * `advanceDrawPosition` calls, and every one is the DOUBLE_ELIMINATION Main final feeding the
 * Decider after a Backdraw double-exit cascade resolved it as a walkover.
 *
 * `directWinner` is the engine's own link-direction path — the one `directParticipants` uses for a
 * scored result — so the placement rules are not re-derived here. A BYE or unassigned position is
 * excluded: it has no participant to direct, and `directWinnerViaLink`'s terminal branch would
 * report an unavailable target for it.
 */
/**
 * A CARRIED EXIT THAT MEETS AN EXIT CONVERGES (RULE 4), and the double exit produces onward.
 *
 * `carryExitOnward` used to stop here: *"Two exits MEETING is a convergence ... resolving it is a separate piece of
 * work, left exactly as it was."* Left so, the carried exit reached its target as a bare empty seat with no record,
 * the exit standing on the other side waited for an opponent who could never arrive, and everything downstream
 * stalled. With `doubleExitPropagateBye` on, a BYE fills such seats; with it off, this was the whole of the second
 * stall budget: 11 cells, 17 findings, in COMPASS, PLAYOFF, FIRST_MATCH_LOSER_CONSOLATION and DOUBLE_ELIMINATION
 * 16/13. Settling held exits after the fact was tried for this family
 * and taken out on 2026-09-29; converging where the carry arrives is RULE 4 applied where it was skipped.
 *
 * Converges only a single exit recorded on the OPPONENT's side, with nothing recorded as an exit on the arriving
 * side; a double exit already there, or an exit on the arriving side, is left as it was. The write and the onward
 * step are `handleEmptyExitLoser`'s, so both routes to a convergence leave the same draw.
 */
function convergesAtTarget({
  nextWinnerMatchUp,
  arrivalSideNumber,
}: {
  nextWinnerMatchUp: HydratedMatchUp | MatchUp;
  arrivalSideNumber: number;
}): boolean {
  if (!isExit(nextWinnerMatchUp.matchUpStatus) || isDoubleExit(nextWinnerMatchUp.matchUpStatus)) return false;
  const provenance = getSideExitProvenance({ matchUp: nextWinnerMatchUp });
  return (
    !!carriedExitStatus(provenance?.[3 - arrivalSideNumber]) && !carriedExitStatus(provenance?.[arrivalSideNumber])
  );
}

function convergeCarriedExit({
  inContextDrawMatchUps,
  arrivalSideNumber,
  nextWinnerMatchUp,
  originMatchUpId,
  feeder,
  drawDefinition,
  matchUpsMap,
  params,
  stack,
}: {
  params: {
    matchUpStatus?: MatchUpStatusUnion;
    appliedPolicies?: PolicyDefinitions;
    tournamentRecord?: Tournament;
    event?: Event;
  };
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  originMatchUpId?: string;
  feeder?: HydratedMatchUp;
  arrivalSideNumber: number;
  matchUpsMap: MatchUpsMap;
  stack: string;
}): ResultType {
  const stored = matchUpsMap.drawMatchUps.find((matchUp) => matchUp.matchUpId === nextWinnerMatchUp.matchUpId);
  if (!stored) return decorateResult({ result: { ...SUCCESS }, stack });
  // the exit standing on the other side: the target's own status, or, on a BYE target, the exit carried in there
  const standingExit = isExit(nextWinnerMatchUp.matchUpStatus)
    ? nextWinnerMatchUp.matchUpStatus
    : carriedExitStatus(currentSideReceipts(stored, nextWinnerMatchUp, drawDefinition)?.[3 - arrivalSideNumber]);
  const DOUBLE_EXIT = collapseDoubleExitStatus([params.matchUpStatus, standingExit]);
  const arriving = buildCarriedExitProvenance({
    previousMatchUpStatus: params.matchUpStatus,
    exitingSideNumber: arrivalSideNumber,
    matchUpStatus: params.matchUpStatus,
    sourceMatchUpId: originMatchUpId,
  });
  const provenance = {
    ...getSideExitProvenance({ matchUp: stored }),
    ...keyWinnerFeederReceipt({
      drawDefinition,
      provenance: arriving ?? {},
      receiver: nextWinnerMatchUp,
      sideNumber: arrivalSideNumber,
      inContextMatchUps: inContextDrawMatchUps,
      feeder,
    }),
  };
  logAdvancement(stack, {
    color: 'brightred',
    decision: 'CARRIED_EXIT_converges_at_target',
    nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
    newStatus: DOUBLE_EXIT,
    arrivalSideNumber,
  });
  const result = modifyMatchUpScore({
    retainedStatusCodes: { matchUpId: stored.matchUpId },
    appliedPolicies: params.appliedPolicies,
    matchUpId: stored.matchUpId,
    matchUpStatus: DOUBLE_EXIT,
    winningSide: undefined,
    removeScore: true,
    matchUp: stored,
    context: stack,
    drawDefinition,
  });
  if (result.error) return decorateResult({ result, stack });
  mergeSideExitProvenance({ matchUp: stored, provenance });

  // What this matchUp produced as a single pending exit is withdrawn first: the double exit produces its own, and
  // meeting the old one there converged the matchUp with itself (MODIFIED_FEED_IN_CHAMPIONSHIP, CURTIS_CONSOLATION and
  // FEED_IN_CHAMPIONSHIP_TO_QF 16/16: `Consolation|4|1` a DOUBLE_WALKOVER beside a real participant).
  const withdrawnExits = withdrawProducedExits({
    mappedMatchUps: matchUpsMap.mappedMatchUps,
    sourceMatchUpId: stored.matchUpId,
    drawDefinition,
  });
  applyWithdrawnExits({
    tournamentRecord: params.tournamentRecord,
    event: params.event,
    withdrawnExits,
    drawDefinition,
    matchUpsMap,
  });

  // the carrier's params are narrower than `doubleExitAdvancement`'s; a nested double exit downstream reads `structure`
  const { structure } = findStructure({ drawDefinition, structureId: nextWinnerMatchUp.structureId });
  const onward = advanceConvergedWinner({
    convergedMatchUp: nextWinnerMatchUp,
    params: { ...params, inContextDrawMatchUps, drawDefinition, matchUpsMap, structure },
    drawDefinition,
    matchUpsMap,
    DOUBLE_EXIT,
    stack,
  });
  if (onward?.error) return decorateResult({ result: onward, stack });

  // A double exit serves BOTH its links, and a convergence is one: nobody wins it, and nobody loses it to go on over the
  // loser link either. `doubleExitAdvancement` gives a director's double exit's loser target a BYE or a produced exit
  // (`handleLoserMatchUp`); a convergence written here served only its winner target, and the seat its loser link
  // feeds waited for nobody (census policy-off 20168928, COMPASS 16/13: two produced exits met in `West|2|1`, and
  // `Southwest|1|1` stalled). Served the same way, for a seat that holds nothing yet.
  const served = serveConvergedLoserLink({
    convergedMatchUp: nextWinnerMatchUp,
    params: { ...params, matchUpStatus: DOUBLE_EXIT, inContextDrawMatchUps, drawDefinition, matchUpsMap, structure },
    drawDefinition,
    matchUpsMap,
    stack,
  });
  if (served?.error) return decorateResult({ result: served, stack });
  return decorateResult({ result: { ...SUCCESS }, stack });
}

/** what a convergence's loser-link serving reads from the cascade that converged it */
type CascadeParams = {
  inContextDrawMatchUps: HydratedMatchUp[];
  matchUpStatus?: MatchUpStatusUnion;
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  structure?: Structure;
  event?: Event;
};

/** a convergence's loser target, where its seat holds nothing yet, is given what a double exit's loser target gets */
function serveConvergedLoserLink({
  convergedMatchUp,
  drawDefinition,
  matchUpsMap,
  params,
  stack,
}: {
  convergedMatchUp: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  params: CascadeParams;
  stack: string;
}): ResultType | undefined {
  const refreshed = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
  const targetData = positionTargets({
    matchUpId: convergedMatchUp.matchUpId,
    inContextDrawMatchUps: refreshed,
    drawDefinition,
  });
  if (targetData.error) return decorateResult({ result: targetData, stack });
  const { loserMatchUp, loserTargetDrawPosition } = targetData.targetMatchUps ?? {};
  const { loserTargetLink } = targetData.targetLinks ?? {};
  if (!loserMatchUp || loserTargetDrawPosition === undefined || !loserTargetLink) return undefined;
  // a decider is fed by the final's winner link too, which has served it; `reconcileDecider` owns its seats (census R11)
  if (targetData.targetMatchUps?.winnerMatchUp?.matchUpId === loserMatchUp.matchUpId) return undefined;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: loserMatchUp.structureId });
  const seat = positionAssignments?.find((a) => a.drawPosition === loserTargetDrawPosition);
  /**
   * The converged matchUp's FIRST carrier, sent on as its loser when their exit alone decided it (RULE 2), no longer
   * loses anything: a double exit has no loser. Released, so the seat is served as forward play serves it — the order
   * the two exits were recorded in does not change the draw (census run-17 baseline, COMPASS 16/13 seed 20632071,
   * policy off: `East|1|2`'s walkover then `East|1|4`'s double walkover left d4e82f in `Southwest|1|1`, where the other
   * order leaves the convergence's produced exit).
   */
  // under the policy off a double exit's loser seat shows the exit it produced, so a propagated BYE there gives way to it,
  // as it does for a double exit entered directly (`reclaimSingleExitBye`). A fed-in seat
  // keeps its BYE, and a BYE the draw placed at generation is settled.
  const byeGivesWay =
    !!seat?.bye &&
    !!seat.byeFromPropagation &&
    !loserMatchUp.hasFedDrawPosition &&
    !propagatesByeOnDoubleExit(params.appliedPolicies);
  if (byeGivesWay) {
    removeDirectedBye({
      tournamentRecord: params.tournamentRecord,
      drawPosition: loserTargetDrawPosition,
      targetLink: loserTargetLink,
      inContextDrawMatchUps: refreshed,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    return serveConvergedLoserLink({ convergedMatchUp, drawDefinition, matchUpsMap, params, stack });
  }
  const carrier = seat?.participantId;
  const convergedSides = convergedMatchUp.sides ?? [];
  if (carrier && convergedSides.some((side) => side?.participantId === carrier)) {
    const released = releaseCarrier({
      loserTargetDrawPosition,
      drawDefinition,
      loserMatchUp,
      matchUpsMap,
      params,
      seat,
    });
    if (released?.error) return decorateResult({ result: released, stack });
  } else if (seat?.participantId || seat?.bye || seat?.qualifier) return undefined;
  // already served: the seat's side records an exit from this convergence
  const storedLoser = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === loserMatchUp.matchUpId);
  const alreadyServed = Object.values(getSideExitProvenance({ matchUp: storedLoser }) ?? {}).some(
    (entry) => entry?.sourceMatchUpId === convergedMatchUp.matchUpId,
  );
  if (alreadyServed) return undefined;

  const sourceMatchUp = refreshed.find((candidate) => candidate.matchUpId === convergedMatchUp.matchUpId);
  const loserMatchUpIsEmptyExit =
    isExit(loserMatchUp.matchUpStatus) && !loserMatchUp.sides?.some((side) => side.participantId);
  return handleLoserMatchUp({
    loserMatchUpIsDoubleExit: isDoubleExit(loserMatchUp.matchUpStatus),
    appliedPolicies: params.appliedPolicies,
    tournamentRecord: params.tournamentRecord,
    targetLinks: targetData.targetLinks,
    loserMatchUpIsEmptyExit,
    loserTargetDrawPosition,
    event: params.event,
    drawDefinition,
    sourceMatchUp,
    loserMatchUp,
    matchUpsMap,
    params,
    stack,
  });
}

/**
 * Take the converged matchUp's first carrier back out of its loser seat. Where nothing has been PLAYED there — the seat's
 * matchUp is undecided, or decided only by the exits carried into it — nobody advanced out of it on a result of theirs,
 * so the participant leaves and the seat stays, to be served as the convergence's loser target. A position clear refuses
 * that seat as active once the exits there have awarded it (census s14 policy off, COMPASS 32/27 seeds 20517704 and
 * 20521746: `West|2|3` and `West|2|4`'s carriers converged in `Southwest|1|2`; `East|1|13`'s double default then
 * converged at `West|2|4`, whose withdrawn exit left the walkover there awarded to its carrier, and the clear was refused
 * ERR_ACTIVE_DRAW_POSITION after the draw had moved). A carrier who went on from the seat only as a carrier is released
 * with everything the carry decided (`carriedOnByExitsOnly`). A seat whose matchUp has a played result, or whose carrier
 * went on from it by one, is cleared as before.
 */
function releaseCarrier({
  loserTargetDrawPosition,
  drawDefinition,
  loserMatchUp,
  matchUpsMap,
  params,
  seat,
}: {
  params: { tournamentRecord?: Tournament; event?: Event };
  loserTargetDrawPosition: number;
  drawDefinition: DrawDefinition;
  loserMatchUp: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  seat: { participantId?: string };
}): ResultType | undefined {
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === loserMatchUp.matchUpId);
  const decidedByExitsOnly =
    !!stored && isAnyExit(stored.matchUpStatus) && !checkScoreHasValue({ score: stored.score });
  // and they went no further: a carrier the exits there sent on is taken back by the clear, which unwinds that
  const onward =
    getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap }).matchUps?.filter(
      (candidate) =>
        candidate.structureId === loserMatchUp.structureId &&
        (candidate.roundNumber ?? 0) > (loserMatchUp.roundNumber ?? 0) &&
        candidate.sides?.some((side) => side?.participantId === seat.participantId),
    ) ?? [];
  const wentOn = onward.length > 0;
  if (wentOn && carriedOnByExitsOnly({ seatMatchUp: stored, onward })) {
    const removed = drawPositionRemovals({
      drawPosition: loserTargetDrawPosition,
      structureId: loserMatchUp.structureId,
      tournamentRecord: params.tournamentRecord,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    if (removed.error) return removed;
    const { structure } = findStructure({ drawDefinition, structureId: loserMatchUp.structureId });
    modifyPositionAssignmentsNotice({
      tournamentId: params.tournamentRecord?.tournamentId,
      event: params.event,
      drawDefinition,
      structure,
    });
    return undefined;
  }
  if (!decidedByExitsOnly || wentOn) {
    return clearDrawPosition({
      drawPosition: loserTargetDrawPosition,
      structureId: loserMatchUp.structureId,
      tournamentRecord: params.tournamentRecord,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
  }
  const carrierSide = loserMatchUp.sides?.find((side) => side?.participantId === seat.participantId)?.sideNumber;
  delete seat.participantId;
  if (stored.winningSide && stored.winningSide === carrierSide) delete stored.winningSide;
  const { structure } = findStructure({ drawDefinition, structureId: loserMatchUp.structureId });
  modifyPositionAssignmentsNotice({
    tournamentId: params.tournamentRecord?.tournamentId,
    event: params.event,
    drawDefinition,
    structure,
  });
  return undefined;
}

/**
 * The carrier went on from its seat only AS a carrier: past a BYE, or out of a matchUp its exit decided, into matchUps
 * where nothing was played and every decision is one a carried exit made. Nobody won anything there, so the release
 * takes the whole carry back with it, as the position clear would, without the clear's refusal of a position that an
 * exit's award made active (census COMPASS 32/27 21155795 and 32/30 21063079: `West|2|4` converged after its
 * carrier had gone past `Southwest|1|2`'s BYE and been awarded `Southwest|2|1` by its opponent's carried default, and
 * the call was refused ERR_ACTIVE_DRAW_POSITION after the draw had moved; `aCarrierPastAByeIsReleasedWhenItsExitConverges`).
 */
function carriedOnByExitsOnly({ seatMatchUp, onward }: { seatMatchUp?: MatchUp; onward: HydratedMatchUp[] }): boolean {
  if (!seatMatchUp || checkScoreHasValue({ score: seatMatchUp.score })) return false;
  if (seatMatchUp.matchUpStatus !== BYE && !isAnyExit(seatMatchUp.matchUpStatus)) return false;
  return onward.every((matchUp) => {
    if (checkScoreHasValue({ score: matchUp.score })) return false;
    if (matchUp.matchUpStatus === BYE || (!matchUp.winningSide && !isAnyExit(matchUp.matchUpStatus))) return true;
    // decided: only by an exit carried into it
    const entries = Object.values(getSideExitProvenance({ matchUp }) ?? {});
    return isAnyExit(matchUp.matchUpStatus) && entries.some((entry) => !!entry && carriedExitStatus(entry));
  });
}

function directExitWinnerAcrossLink({
  drawPositionToAdvance,
  inContextDrawMatchUps,
  sourceStructureId,
  drawDefinition,
  sourceMatchUp,
  matchUpsMap,
  targetData,
  params,
}: {
  drawPositionToAdvance?: number;
  inContextDrawMatchUps: HydratedMatchUp[];
  sourceStructureId?: string;
  drawDefinition: DrawDefinition;
  sourceMatchUp: MatchUp;
  matchUpsMap: MatchUpsMap;
  targetData: PositionTargets;
  params: CascadeParams;
}) {
  const { winnerMatchUp } = targetData.targetMatchUps;
  const { winnerTargetLink } = targetData.targetLinks;
  if (!winnerMatchUp || !winnerTargetLink) return;
  if (winnerMatchUp.structureId === sourceStructureId) return;

  const { structure } = findStructure({ drawDefinition, structureId: sourceStructureId });
  const { positionAssignments } = getPositionAssignments({ structure });
  const assignment = positionAssignments?.find(({ drawPosition }) => drawPosition === drawPositionToAdvance);
  if (!assignment?.participantId || assignment.bye) return;

  directWinner({
    winnerMatchUpDrawPositionIndex: targetData.targetMatchUps.winnerMatchUpDrawPositionIndex,
    sourceMatchUpStatus: sourceMatchUp.matchUpStatus,
    winningDrawPosition: drawPositionToAdvance,
    sourceMatchUpId: sourceMatchUp.matchUpId,
    tournamentRecord: params.tournamentRecord,
    projectedWinningSide: undefined,
    dualMatchUp: undefined,
    inContextDrawMatchUps,
    winnerTargetLink,
    drawDefinition,
    winnerMatchUp,
    matchUpsMap,
    event: params.event,
  });
}

function advanceByeToLoserMatchUp(
  params: Pick<CascadeParams, 'drawDefinition' | 'matchUpsMap' | 'tournamentRecord' | 'event'> & {
    loserTargetLink?: DrawLink;
    loserTargetDrawPosition?: number;
    loserSourceMatchUp?: HydratedMatchUp;
    sourceMatchUp?: HydratedMatchUp;
    loserMatchUp?: HydratedMatchUp;
  },
) {
  const {
    loserTargetDrawPosition,
    tournamentRecord,
    loserTargetLink,
    drawDefinition,
    matchUpsMap,
    event,
    loserMatchUp,
  } = params;
  const structureId = loserTargetLink?.target?.structureId;
  const { structure } = findStructure({ drawDefinition, structureId });
  if (!structure) return { error: MISSING_STRUCTURE };
  // a loser matchUp that lists no seat for this side (a record that stores fewer drawPositions than the matchUp has
  // sides) gives the BYE nowhere to go: refuse rather than write an assignment without a drawPosition
  if (!isDrawPosition(loserTargetDrawPosition))
    return decorateResult({ result: { error: MISSING_DRAW_POSITION }, stack: 'advanceByeToLoserMatchUp' });

  // writes go to the RAW matchUp: the in-context copy is detached from `drawDefinition.structures` (#4816)
  const noContextLoserMatchUp = (matchUpsMap?.drawMatchUps ?? []).find(
    (candidate) => candidate.matchUpId === loserMatchUp?.matchUpId,
  );

  /**
   * A SEAT THAT BECOMES A BYE KEEPS NOTHING IT WAS AWARDED. A BYE is never won, yet a seat its occupant
   * has just left can still stand a round on, advanced there by a produced exit awarded to it, and `assignDrawPositionBye`
   * places the BYE at the position's furthest advancement: that matchUp read BYE in front of the seat owed to its other
   * feeder, and the fed matchUp kept the award. So the advancement goes first, as an exit's own does (`withdrawingExit`),
   * and the BYE lands in the fed matchUp beside the exit it now holds. A BYE advancement is still never released
   * (`releaseAdvancedDrawPosition`). Census run 18, MODIFIED_FEED_IN_CHAMPIONSHIP 32/29 under `doubleExitPropagateBye:
   * false` (20655968): `Main|2|1` re-scored to a double default left its loser's dp 8 in `Consolation|3|4` as a BYE.
   */
  const vacated = getPositionAssignments({ structure }).positionAssignments?.find(
    (assignment) => assignment.drawPosition === loserTargetDrawPosition,
  );
  const awardedToVacated =
    !!noContextLoserMatchUp &&
    getWinningSideDrawPosition({ drawDefinition, structureId, matchUp: noContextLoserMatchUp }) ===
      loserTargetDrawPosition;
  if (vacated && !vacated.participantId && !vacated.bye && awardedToVacated && loserMatchUp?.roundNumber) {
    releaseAdvancedDrawPositionAcrossLinks({
      clearDrawPosition,
      fromRoundNumber: loserMatchUp.roundNumber + 1,
      drawPosition: loserTargetDrawPosition,
      withdrawingExit: true,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      structureId,
      event,
    } as Parameters<typeof releaseAdvancedDrawPositionAcrossLinks>[0]);
  }

  return assignDrawPositionBye({
    // this cascade is placing the BYE, so it says so rather than leaving assignDrawPositionBye to
    // infer it from upstream statuses it cannot classify
    byeFromPropagation: true,
    drawPosition: loserTargetDrawPosition,
    tournamentRecord,
    drawDefinition,
    structureId,
    matchUpsMap,
    loserMatchUp,
    event,
  });
}

/**
 * AN EXIT HELD IN A MATCHUP THAT CAN PRODUCE NOBODY IS SENT ON — asked of the draw, once it settles.
 *
 * `carryExitOnward` walks an exit through every BYE it meets, and it was only ever launched by an
 * exit ARRIVING. Each of its decisions is taken on the draw as it stands at that moment, and two of
 * them go stale:
 *
 * - **The BYE comes second.** The exit arrives opposite an open seat and rests there, pending an
 *   opponent. The seat is then given a BYE — the loser of a later double exit, or of a matchUp that
 *   had none to send — and nothing launches the carry again.
 * - **The opponent comes second.** The carry is refused because no opponent could arrive — *"the
 *   `winningSide` written below is the side yet to arrive, and that claim is only true while
 *   somebody still can"* — and then somebody does.
 *
 * TRACED 2026-09-29 with `doubleExitPropagateBye: false`, which is where exits are produced:
 *
 *     DOUBLE_ELIMINATION 8/7, seed 77      `Backdraw|2|2` holds an exit; its fed seat becomes a BYE
 *     FIRST_MATCH_LOSER_CONSOLATION 8/5    `Consolation|2|1`, the same, the BYE placed by another path
 *     FEED_IN_CHAMPIONSHIP 8/7, seed 377   refused at `Consolation|3|1`, whose opponent then arrived
 *
 * In each a participant waited on a matchUp holding a BYE and an exit. Of 137 stalls measured over
 * the 600 matrix cells with the policy off, 69 were fed by a matchUp in that state and 58 more by
 * one of those.
 *
 * The rule: *"a propagated exit encountering a BYE should be advanced. In both cases the BYE
 * remains a BYE."* And of these: *"repair should be done"*.
 *
 * So the question is asked of the STATE rather than of the events that led to it, which is the
 * shape `reconcileDeciders` takes for the same reason. The carrier is unchanged and so is every
 * refusal in it; this only asks it again.
 *
 * The exit travels as ITSELF — its own status and the origin it already carries.
 */
export function settleHeldExits({
  onByeCrossing,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  event,
}: {
  onByeCrossing: typeof carryAcrossByeLink;
  appliedPolicies?: PolicyDefinitions;
  drawDefinition?: DrawDefinition;
  tournamentRecord?: Tournament;
  event?: Event;
}) {
  if (!drawDefinition) return { ...SUCCESS };
  const matchUpsMap = getMatchUpsMap({ drawDefinition });
  // nothing held, stranded, crossing or beside a BYE on the structural index: the pass's hydrations would find the
  // same, and write nothing
  return settleUnlessIdle({
    run: () =>
      settleHeldExitsPass({ onByeCrossing, tournamentRecord, appliedPolicies, drawDefinition, matchUpsMap, event }),
    detect: (inContextDrawMatchUps) =>
      hasHeldExitWork({
        context: { tournamentRecord, appliedPolicies, event },
        inContextDrawMatchUps,
        drawDefinition,
        matchUpsMap,
      }),
    idle: { ...SUCCESS } as ResultType & { produced?: boolean },
    site: 'settleHeldExits',
    drawDefinition,
  });
}

function settleHeldExitsPass({
  onByeCrossing,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUpsMap,
  event,
}: {
  onByeCrossing: typeof carryAcrossByeLink;
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  event?: Event;
}): ResultType & { produced?: boolean } {
  const stack = 'settleHeldExits';
  // under EITHER policy: a produced exit can come to rest beside a seat that becomes a BYE only later, whichever policy
  // placed it ("BYE holder, exit sent on"; matrix cell 337)
  const sent = sendHeldExitsOn({
    onByeCrossing,
    tournamentRecord,
    appliedPolicies,
    drawDefinition,
    matchUpsMap,
    event,
    stack,
  });
  if (sent.error) return sent;

  // a convergence written by an arrival produces onward as one written by a carried exit does
  const produced = produceStrandedConvergences({
    tournamentRecord,
    appliedPolicies,
    drawDefinition,
    matchUpsMap,
    event,
  });
  if (produced?.error) return decorateResult({ result: produced, stack });
  // a production advances whoever stood in its winner target, through BYEs, possibly to a link's source round: the
  // crossing asked above was asked of the draw before it (census DOUBLE_ELIMINATION 16/11, 21138954)
  if (produced?.produced) {
    const crossed = crossLinksThroughByes({
      onByeCrossing,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
      stack,
    });
    if (crossed.error) return decorateResult({ result: crossed, stack });
  }

  // under either policy, an exit label left beside a BYE with nobody in it is the BYE it holds
  const relabelled = settleHoldersToBye({ drawDefinition, matchUpsMap, params: { appliedPolicies } });
  if (relabelled?.error) return decorateResult({ result: relabelled, stack });

  return { ...SUCCESS, ...(produced?.produced ? { produced: true } : {}) };
}

/**
 * A CONVERGENCE PRODUCES AN EXIT FOR ITS WINNER TARGET, whichever route wrote it.
 *
 * `convergeCarriedExit` and the double-exit routes end in `advanceConvergedWinner`. A participant carrying an exit who
 * comes through a BYE into a matchUp holding a pending exit converges there too (`advanceWinner`'s
 * `standingExitStatus`, RULE 4), but that route only writes the status: the double exit produced nothing, and whoever
 * stood in its winner target waited on nobody. Census 20080614 (FEED_IN_CHAMPIONSHIP 16/11, `doubleExitPropagateBye:
 * false`): `Main|1|2`'s double default sent its carrier through a BYE into `Consolation|3|2`, opposite `Main|1|5`'s
 * produced WALKOVER; the DOUBLE_WALKOVER there never reached `Consolation|4|2`, where the Main semifinal's loser stood.
 *
 * Asked of the settled draw: a double exit whose two sides each record a carried exit, with a winner target holding
 * nothing from it and no result.
 */
function produceStrandedConvergences({
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUpsMap,
  event,
}: {
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  event?: Event;
}): (ResultType & { produced?: boolean }) | undefined {
  const produced = new Set<string>();
  const context = { tournamentRecord, appliedPolicies, event };
  const done = () => (produced.size ? { ...SUCCESS, produced: true } : undefined);
  const nextStranded = () => {
    const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    const stranded = inContextDrawMatchUps.find(
      (matchUp) =>
        !produced.has(matchUp.matchUpId) &&
        strandsItsExit({ inContextDrawMatchUps, drawDefinition, matchUpsMap, matchUp, context }),
    );
    return { inContextDrawMatchUps, stranded };
  };
  for (let pass = 0; pass < SETTLE_PASS_LIMITS.strandedConvergences; pass++) {
    const { inContextDrawMatchUps, stranded } = nextStranded();
    if (!stranded) return done();
    produced.add(stranded.matchUpId);
    const result = produceConvergence({
      tournamentRecord,
      appliedPolicies,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
      stranded,
      event,
    });
    if (result?.error) return result;
  }
  // at the bound: refused only if a convergence is still stranded, and recorded for the census
  if (!nextStranded().stranded) return done();
  recordSettleEvent({ kind: 'bound', site: 'produceStrandedConvergences', detail: `${produced.size} produced` });
  return { error: SETTLE_BOUND_REACHED, info: 'produceStrandedConvergences' };
}

/** one stranded convergence, produced: what it sent on as a single exit withdrawn, its exit produced, its loser link served */
function produceConvergence({
  inContextDrawMatchUps,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUpsMap,
  stranded,
  event,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  stranded: HydratedMatchUp;
  event?: Event;
}): ResultType | undefined {
  // what it sent on as a single exit, before an arrival converged it, is withdrawn first, as `convergeCarriedExit` does
  applyWithdrawnExits({
    withdrawnExits: withdrawProducedExits({
      mappedMatchUps: matchUpsMap.mappedMatchUps,
      sourceMatchUpId: stranded.matchUpId,
      drawDefinition,
    }),
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
  });
  const { structure } = findStructure({ drawDefinition, structureId: stranded.structureId });
  const result = advanceConvergedWinner({
    params: {
      tournamentRecord,
      appliedPolicies,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
      structure,
      event,
    },
    DOUBLE_EXIT: stranded.matchUpStatus,
    convergedMatchUp: stranded,
    stack: 'settleHeldExits',
    drawDefinition,
    matchUpsMap,
  });
  if (result?.error) return result;
  // ...and serves its loser link as a convergence does: an arrival that converged a single exit awarded to its seat
  // had already sent the first carrier on as that exit's loser, and a double exit has no loser (census
  // COMPASS 16/16 20672521: `West|2|1`'s first carrier stayed in `Southwest|1|1` when the second came through a BYE;
  // `aByeRecordsNoArrivalByResult`)
  const served = serveConvergedLoserLink({
    params: {
      matchUpStatus: stranded.matchUpStatus,
      tournamentRecord,
      appliedPolicies,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
      structure,
      event,
    },
    convergedMatchUp: stranded,
    stack: 'settleHeldExits',
    drawDefinition,
    matchUpsMap,
  });
  return served?.error ? served : undefined;
}

/** what a production is made with besides the draw: read by `strandsItsExit` only to ask `productionMoves` */
type StrandContext = { tournamentRecord?: Tournament; appliedPolicies?: PolicyDefinitions; event?: Event };

/**
 * WHETHER PRODUCING A CONVERGENCE WOULD MOVE ANYTHING, asked on a copy of the draw: the production itself
 * (`produceConvergence`) run there, and the copy read again, stamps apart. What it announces is discarded with the
 * copy (`withDraftWrites`). An error is the production's own to return, on the draw.
 */
function productionMoves({
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUp,
  event,
}: StrandContext & { drawDefinition: DrawDefinition; matchUp: HydratedMatchUp }): boolean {
  return withDraftWrites(() => {
    const copy: DrawDefinition = structuredClone(drawDefinition);
    const matchUpsMap = getMatchUpsMap({ drawDefinition: copy });
    // stamps apart: a stamp also removes a matchUp's pre-8.0.0 positional codes (`dropLegacyStatusCodes`), which no
    // decision reads, so on an older record that removal alone is not a move
    const read = () =>
      JSON.stringify(copy, (key, value) => (key === 'updatedAt' || removedByStamp(key) ? undefined : value));
    const before = read();
    const inContextDrawMatchUps =
      getAllDrawMatchUps({ inContext: true, drawDefinition: copy, matchUpsMap })?.matchUps ?? [];
    const stranded = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
    if (!stranded) return true;
    const result = produceConvergence({
      drawDefinition: copy,
      inContextDrawMatchUps,
      tournamentRecord,
      appliedPolicies,
      matchUpsMap,
      stranded,
      event,
    });
    return !!result?.error || read() !== before;
  });
}

function strandsItsExit({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  matchUp,
  context,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  matchUp: HydratedMatchUp;
  context?: StrandContext;
}): boolean {
  if (matchUp.collectionId || !isDoubleExit(matchUp.matchUpStatus) || !matchUp.winnerMatchUpId) return false;
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
  const provenance = currentSideReceipts(stored, matchUp, drawDefinition);
  if (!carriedExitStatus(provenance?.[1]) || !carriedExitStatus(provenance?.[2])) return false;
  const target = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.winnerMatchUpId);
  if (!target) return false;
  // A TARGET THAT IS THE BYE IT HOLDS, WITH NOBODY IN IT AND NOWHERE ON, IS OWED ONLY WHAT A PRODUCTION WOULD MOVE. A
  // BYE does not always record the exit produced into it (a DOUBLE_ELIMINATION Decider, reached across the Main
  // final's link, records none), so such a convergence never read as having produced, and every later call's settle
  // produced there again: the BYE written over itself value for value, announced and stamped each time, on any call
  // anywhere in the draw (measured 2026-11-18; `aSettledByeTargetIsNotProducedAgain.test.ts`). Where the BYE does record
  // it (FEED_IN_CHAMPIONSHIP's consolation final, `aCarryArrivingBesideALoneSeatTakesItsOwnSide`) the first production
  // moves the record and the second does not. So the production is asked, on a copy: what moves nothing is not owed.
  if (settledByeEnd(target, matchUpsMap) && !productionMoves({ ...context, drawDefinition, matchUp })) return false;
  // a target decided only by an exit awarded to the seat this convergence feeds is still owed its produced exit: the
  // two meet there (RULE 4), as when the convergence came first (census s16 DOUBLE_ELIMINATION 16/11, 20605236:
  // `Backdraw|4|2` held `Main|3|1`'s carried walkover, awarded to the seat `Backdraw|3|2` feeds, and stalled)
  if (target.winningSide && !awardedToFedSeat({ inContextDrawMatchUps, feeder: matchUp, target })) return false;
  const storedTarget = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  const targetProvenance = getSideExitProvenance({ matchUp: storedTarget }) ?? {};
  return !Object.values(targetProvenance).some((entry) => entry?.sourceMatchUpId === matchUp.matchUpId);
}

/** a BYE as it stands (no winner, no score), nobody in it, and no winner or loser target beyond it */
function settledByeEnd(target: HydratedMatchUp, matchUpsMap: MatchUpsMap): boolean {
  if (target.winnerMatchUpId || target.loserMatchUpId || target.sides?.some((side) => side?.participantId))
    return false;
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  return stored?.matchUpStatus === BYE && !stored.winningSide && !checkScoreHasValue({ score: stored.score });
}

/** the target is decided only by an exit awarded to the side `feeder` delivers to, and nobody sits there */
function awardedToFedSeat({
  inContextDrawMatchUps,
  feeder,
  target,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  feeder: HydratedMatchUp;
  target: HydratedMatchUp;
}): boolean {
  if (!isExit(target.matchUpStatus) || checkScoreHasValue({ score: target.score })) return false;
  const arrivalSideNumber = getExitArrivalSideNumber({
    nextWinnerMatchUp: target,
    sourceMatchUp: feeder,
    inContextDrawMatchUps,
  });
  if (!arrivalSideNumber || target.winningSide !== arrivalSideNumber) return false;
  const seat = target.sides?.find((side) => side.sideNumber === arrivalSideNumber);
  return !seat?.participantId && !seat?.bye;
}

function sendHeldExitsOn({
  onByeCrossing,
  tournamentRecord,
  appliedPolicies,
  drawDefinition,
  matchUpsMap,
  event,
  stack,
}: {
  onByeCrossing: typeof carryAcrossByeLink;
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  event?: Event;
  stack: string;
}) {
  const carried = new Set<string>();
  // the view the last pass found nothing to carry in — nothing has been written since it was taken
  let settledDrawMatchUps: HydratedMatchUp[] | undefined;

  const nextHeld = () => {
    const inContextDrawMatchUps = getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? [];
    let held: HeldExit | undefined;
    for (const matchUp of inContextDrawMatchUps) {
      if (carried.has(matchUp.matchUpId)) continue;
      held = getHeldExit({ inContextDrawMatchUps, drawDefinition, matchUpsMap, matchUp });
      if (held) break;
    }
    return { inContextDrawMatchUps, held };
  };

  // each pass can make the next matchUp along a holder in its turn; a matchUp is carried from once
  let pass = 0;
  for (; pass < SETTLE_PASS_LIMITS.heldExits; pass++) {
    const { inContextDrawMatchUps, held } = nextHeld();
    if (!held) {
      settledDrawMatchUps = inContextDrawMatchUps;
      break;
    }
    carried.add(held.holder.matchUpId);

    const params = {
      matchUpStatus: held.origin.previousMatchUpStatus ?? held.origin.matchUpStatus,
      tournamentRecord,
      appliedPolicies,
      drawDefinition,
      matchUpsMap,
      event,
    };

    const result = carryExitOnward({
      originMatchUpId: held.origin.sourceMatchUpId,
      EXIT: held.origin.matchUpStatus,
      fromMatchUp: held.holder,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
      params,
      stack,
    });
    if (result?.error) return decorateResult({ result, stack });
  }
  // a `break` leaves the counter short of the bound. At it, refused only if a held exit is still found, and
  // recorded for the census; the view asked is then the settled one the crossing below reads
  if (pass === SETTLE_PASS_LIMITS.heldExits) {
    const last = nextHeld();
    if (last.held) {
      recordSettleEvent({ kind: 'bound', site: 'sendHeldExitsOn' });
      return { error: SETTLE_BOUND_REACHED, info: 'sendHeldExitsOn' };
    }
    settledDrawMatchUps = last.inContextDrawMatchUps;
  }

  const crossed = crossLinksThroughByes({
    onByeCrossing,
    settledDrawMatchUps,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    event,
    stack,
  });
  if (crossed.error) return decorateResult({ result: crossed, stack });

  return { ...SUCCESS };
}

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

function crossLinksThroughByes({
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
      logAdvancement(stack, {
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
      logAdvancement(stack, {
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

    logAdvancement(stack, {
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

/**
 * A matchUp holding a BYE, an exit and nobody else, whose winner target has not had that exit AND
 * CAN BE SETTLED NOW.
 *
 * DELIVERED is read from the target: the side this matchUp feeds already records an origin, or
 * somebody is sitting on it, or the target is decided. Any of those and there is nothing to send.
 *
 * SETTLED NOW is read from the target's OTHER side. It holds a participant, who wins; or a BYE, and
 * the exit keeps walking. While that side is still open nothing is sent, because an exit set down
 * to wait is exactly the state that goes stale. This runs again after the next mutation, when there
 * may be something to decide.
 *
 * A target whose other side holds an EXIT is a convergence, and it is NOT settled here. It was
 * built and measured on 2026-09-29: it closed four more cells and stopped twenty others from
 * playing out, because an exit on a fed seat does not mean nobody can still arrive there.
 */
/**
 * THE HOLDER IS A BYE once its exit is sent on: *"a propagated exit encountering a BYE should be advanced … the
 * BYE remains a BYE"*; and on a second path: *"BYE holder, exit sent on"*.
 *
 * The exit can come to rest beside a seat that becomes a BYE only later: a produced exit lands PENDING opposite
 * a reserved seat nobody has reached, and the seat is then given a BYE. `carryExitOnward` sends the exit on, as
 * it always did; the holder kept the exit's label beside a BYE with nobody in it (matrix cell 337,
 * FEED_IN_CHAMPIONSHIP_TO_SF 16, `Consolation|4|2`). It is written as the BYE it is, with no winner, and keeps
 * the provenance that records where the exit came from — the write blanks it, so it is restored after.
 */
/** a seat holding a participant or a BYE; a BYE keeps its own handling (`targetHoldsBye`), only an EMPTY reserved seat is held back */
function isOccupiedSeat({ structure, drawPosition }: { structure?: Structure; drawPosition?: number }): boolean {
  const assignment = getPositionAssignments({ structure })?.positionAssignments?.find(
    (candidate) => candidate.drawPosition === drawPosition,
  );
  return !!(assignment?.participantId || assignment?.bye);
}

function settleHoldersToBye({
  drawDefinition,
  matchUpsMap,
  params,
}: {
  params: { appliedPolicies?: PolicyDefinitions };
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
}) {
  // a winningSide does not exempt a holder: a BYE is never won, and with nobody present there is nobody to win it.
  // Under `doubleExitPropagateBye: false` a convergence's produced walkover was written into a BYE-held seat as
  // `WALKOVER ws=2` and stood there decided, past this net (census w2 9100211, FMLC 32/32, `Consolation|2|4`, read by
  // the outcome pipeline's invariant on the checkpoint differential, #5341)
  const holders = (getAllDrawMatchUps({ inContext: true, drawDefinition, matchUpsMap })?.matchUps ?? []).filter(
    (matchUp) => isHolderBesideBye({ drawDefinition, matchUp }),
  );
  for (const { matchUpId } of holders) {
    const result = settleHolderToBye({ holderMatchUpId: matchUpId, drawDefinition, matchUpsMap, params });
    if (result?.error) return result;
  }
  return undefined;
}

/** an exit label left beside a BYE with nobody in it: the BYE it holds (`settleHoldersToBye`) */
function isHolderBesideBye({
  drawDefinition,
  assignmentsOf,
  matchUp,
}: {
  drawDefinition: DrawDefinition;
  assignmentsOf?: AssignmentsOf;
  matchUp: HydratedMatchUp;
}) {
  return (
    isExit(matchUp.matchUpStatus) &&
    !matchUp.collectionId &&
    !matchUp.sides?.some((side) => side?.participantId) &&
    matchUpHoldsBye({ drawDefinition, matchUp, assignmentsOf })
  );
}

/**
 * THE DETECTOR OF `settleHeldExits`' FOUR SUB-PASSES, asked of one hydration: a held exit to send on, a convergence
 * stranding its exit, a BYE advancement owed across a winner link, or an exit holder beside a BYE. v2's has-work
 * predicate (`outcome/settleWork.ts`) asks it of the working view; each sub-pass reads the same rule from here.
 */
export function hasHeldExitWork({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  context,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  /** what the pass's production is made with (`strandsItsExit` asks it on a copy of the draw) */
  context?: StrandContext;
}): boolean {
  // the sweep writes nothing: each structure's assignments and the array's index are read once for it
  const assignmentsOf = sweepAssignments(drawDefinition);
  let targetIndex: TargetIndex | undefined;
  const crossing = (matchUp: HydratedMatchUp) => {
    targetIndex ??= buildTargetIndex(inContextDrawMatchUps);
    return getByeCrossing({ inContextDrawMatchUps, drawDefinition, assignmentsOf, targetIndex, matchUp, reads: true });
  };
  return inContextDrawMatchUps.some(
    (matchUp) =>
      !!getHeldExit({ inContextDrawMatchUps, drawDefinition, assignmentsOf, matchUpsMap, matchUp }) ||
      strandsItsExit({ inContextDrawMatchUps, drawDefinition, matchUpsMap, matchUp, context }) ||
      !!crossing(matchUp) ||
      !!getByeOnlyCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }) ||
      !!getStaleByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }) ||
      isHolderBesideBye({ drawDefinition, assignmentsOf, matchUp }),
  );
}

function settleHolderToBye({
  holderMatchUpId,
  drawDefinition,
  matchUpsMap,
  params,
}: {
  params: { appliedPolicies?: PolicyDefinitions };
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  holderMatchUpId: string;
}) {
  const holder = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === holderMatchUpId);
  if (!holder || !isAnyExit(holder.matchUpStatus)) return undefined;
  const provenance = getSideExitProvenance({ matchUp: holder });
  const result = modifyMatchUpScore({
    retainedStatusCodes: { matchUpId: holder.matchUpId },
    appliedPolicies: params.appliedPolicies,
    matchUpId: holder.matchUpId,
    context: 'settleHeldExits',
    removeWinningSide: true,
    matchUpStatus: BYE,
    removeScore: true,
    matchUp: holder,
    drawDefinition,
  });
  if (result.error) return result;
  if (provenance) mergeSideExitProvenance({ matchUp: holder, provenance });
  return undefined;
}

/**
 * TWO HELD EXITS FEEDING ONE MATCHUP MEET THERE (RULE 4), so each is settled by the other.
 *
 * A held exit is sent on once its target is settled: somebody, a BYE or an exit stands opposite. Where the OTHER feeder
 * of the target is a holder too — a BYE with nobody in it and an exit on record — neither side of the target is ever
 * filled until one of them moves, and each waited on the other: two exits carried past one BYE each, a round short of
 * meeting, and everything downstream of their convergence stalled. The first is carried in pending; the next pass sees
 * it standing and the second converges with it. Census 20068753 (FEED_IN_CHAMPIONSHIP 8/6) and 20099337
 * (DOUBLE_ELIMINATION 8/6), `doubleExitPropagateBye: false`, two first-round double exits and nothing else: the
 * consolation and Backdraw finals waited on nobody.
 */
function opponentFeederHoldsAnExit({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  holder,
  target,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  holder: HydratedMatchUp;
  target: HydratedMatchUp;
}): boolean {
  const feeders = inContextDrawMatchUps.filter(
    (candidate) => candidate.winnerMatchUpId === target.matchUpId && candidate.matchUpId !== holder.matchUpId,
  );
  return (
    feeders.length === 1 &&
    feeders.every((feeder) => {
      if (feeder.winningSide || feeder.sides?.some((side) => side.participantId)) return false;
      if (!matchUpHoldsBye({ drawDefinition, matchUp: feeder })) return false;
      const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === feeder.matchUpId);
      const receipts = currentSideReceipts(stored, feeder, drawDefinition);
      const [first] = exitReceiptSides(receipts);
      return !!first && isExit(receipts?.[first]?.matchUpStatus);
    })
  );
}

type HeldExit = { holder: HydratedMatchUp; origin: SideExitProvenanceEntry };
/** the held entry's origin is, right now, a double exit: what it produced is still owed onward */
function originStillProduces({ origin, matchUpsMap }: { origin: SideExitProvenanceEntry; matchUpsMap: MatchUpsMap }) {
  const source = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === origin.sourceMatchUpId);
  return isDoubleExit(source?.matchUpStatus);
}

/** the holder's occupant now stands at the target's arrival seat, and records no exit of their own there */
function passedCarryingNothing({
  arrivalSideNumber,
  drawDefinition,
  matchUpsMap,
  occupantId,
  target,
}: {
  arrivalSideNumber: number;
  drawDefinition: DrawDefinition;
  target: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  occupantId: string;
}): boolean {
  const seated = target.sides?.find((side) => side.sideNumber === arrivalSideNumber)?.participantId;
  if (seated !== occupantId) return false;
  const storedTarget = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  return !carriedExitStatus(currentSideReceipts(storedTarget, target, drawDefinition)?.[arrivalSideNumber]);
}

function getHeldExit({
  inContextDrawMatchUps,
  drawDefinition,
  assignmentsOf,
  matchUpsMap,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  /** a detector's one reading of the assignments (`sweepAssignments`) */
  assignmentsOf?: AssignmentsOf;
  matchUpsMap: MatchUpsMap;
  matchUp: HydratedMatchUp;
}): HeldExit | undefined {
  if (matchUp.collectionId || matchUp.winningSide || !matchUp.winnerMatchUpId) return undefined;
  const occupantId = matchUp.sides?.find((side) => side.participantId)?.participantId;
  if (!matchUpHoldsBye({ drawDefinition, matchUp, assignmentsOf })) return undefined;

  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
  const receipts = currentSideReceipts(stored, matchUp, drawDefinition);
  const [exitSideNumber] = exitReceiptSides(receipts);
  const origin = receipts?.[exitSideNumber];
  if (!origin?.sourceMatchUpId || !isExit(origin.matchUpStatus)) return undefined;

  const target = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.winnerMatchUpId);
  if (!target) return undefined;

  const arrivalSideNumber = getExitArrivalSideNumber({
    nextWinnerMatchUp: target,
    sourceMatchUp: matchUp,
    inContextDrawMatchUps,
  });
  if (!arrivalSideNumber) return undefined;
  const seated = target.sides?.find((side) => side.sideNumber === arrivalSideNumber)?.participantId;
  // A participant who has already passed the BYE carrying no exit of their own takes the held exit with them: the BYE
  // stays and the exit travels to the seat, whoever reaches it first ("the BYE stays; the exit travels"). Declined,
  // the order of arrival decided the draw: a carry that passed the BYE and was later withdrawn took the held exit's
  // place at the seat, and the exit never travelled (census policy-off 20500008, COMPASS 16/16 `South|1|2`: River's
  // default relabelled as played left `South|2|1` a single WALKOVER where entering the win directly converges it).
  if (occupantId && !passedCarryingNothing({ target, arrivalSideNumber, occupantId, matchUpsMap, drawDefinition }))
    return undefined;
  // ...and what travels with them is a double exit's produced exit, still produced: an entry the occupant's own carry
  // left beside the BYE names an origin of theirs, and once that origin is played it is nothing to relay (census
  // 20267598, `aLateByesCarryNamesItsOrigin`: Evelyn's withdrawn walkover re-converged `Consolation|3|2`)
  if (occupantId && !originStillProduces({ origin, matchUpsMap })) return undefined;
  if (seated && seated !== occupantId) return undefined;
  // A target already decided is not this exit's — except one decided only by an exit AWARDING the seat the held exit
  // travels to: a carrier who arrived first and won nobody (census policy-off 20161035 and 20117658,
  // FIRST_MATCH_LOSER_CONSOLATION 16/11), or a produced exit standing opposite with nobody behind it (20147820,
  // DOUBLE_ELIMINATION 16/11, once a correction dissolved the convergence there). The held exit arriving there meets
  // that exit, and the two converge (RULE 4). Declined, the exit stayed held and the final waited on the empty seat's
  // "winner". What it meets is `settledNow`'s question below, as for an undecided target.
  if (target.winningSide) return undefined;

  const storedTarget = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  const targetProvenance = currentSideReceipts(storedTarget, target, drawDefinition);
  // an exit that has ALREADY reached the target is not owed to it again: the relay past the holder recorded it there,
  // on whichever side it landed, and a target decided by that same exit is not one the holder's copy may meet —
  // it would converge with itself (frozen census de 9303366, DOUBLE_ELIMINATION 8/8: `Backdraw|3|1` was made a
  // DOUBLE_WALKOVER by the walkover it already held, and the result then recorded at `4|1` was never applied)
  const alreadyThere = Object.values(targetProvenance ?? {}).some(
    (entry) => !!entry?.sourceMatchUpId && entry.sourceMatchUpId === origin.sourceMatchUpId && carriedExitStatus(entry),
  );
  if (alreadyThere) return undefined;
  // the holder's own advancement records an arrival from it carrying no exit — by BYE, or the empty seat moved on while
  // the holder still read its pending exit (census policy-off 20147820, DOUBLE_ELIMINATION 16/11: `Backdraw|2|1`'s seat
  // reached `3|1` recorded as `DEFAULTED` from the holder); that is the seat the exit travels to, not a delivery
  // standing in its way (COMPASS and PLAYOFF 16/13, policy off: `West|2|1`, the last six stalled cells). Nobody stands
  // on that side (checked above), so an entry from the holder can only be the seat.
  const arrivalEntry = targetProvenance?.[arrivalSideNumber];
  const byeArrivalFromHolder =
    !!arrivalEntry &&
    !carriedExitStatus(arrivalEntry) &&
    (!arrivalEntry.sourceMatchUpId || arrivalEntry.sourceMatchUpId === matchUp.matchUpId);
  if (arrivalEntry && !byeArrivalFromHolder) return undefined;

  const opponentSide = target.sides?.find((side) => side.sideNumber === 3 - arrivalSideNumber);
  // an entry on a side that is itself a BYE is no exit waiting there: its carrier went home when the BYE took the seat
  const exitSideIsBye = !!matchUp.sides?.find((side) => side.sideNumber === exitSideNumber)?.bye;
  // A PARTICIPANT'S OWN CARRY on that side is no held exit at all (2026-10-17). A BYE matchUp records the carry of
  // a carrier who passed it (RULE 1, `recordCarryBesideBye`), and the entry stays when a correction makes the carrier's
  // origin a double exit and gives their seat to a BYE. It names nobody now. Sent on, it met the produced exit that
  // double exit sent to the next matchUp and made that BYE matchUp a double walkover (census s14, COMPASS 32/27 seed
  // 20521366, `South|3|1` from `South|2|1`, round by round: `theWholeDrawIsTheSameInEveryOrder`). A double exit's
  // produced exit on a BYE side is still asked of below, as before.
  if (exitSideIsBye && !isDoubleExit(origin.previousMatchUpStatus)) return undefined;
  // an exit standing on the other side is settled too: the held exit meets it, and they converge (RULE 4;
  // `convergesAtTarget` in the carrier). Declining here was the policy-off stall budget's whole population.
  // judged on the target as it stands once the holder's BYE arrival is taken back out (`releaseHoldersByeFromTarget`):
  // what the other side left there, a pending exit the held one converges with, or nothing
  const withoutArrival = byeArrivalFromHolder ? { ...targetProvenance } : targetProvenance;
  if (byeArrivalFromHolder && withoutArrival) delete withoutArrival[arrivalSideNumber];
  const derivedStatus = byeArrivalFromHolder
    ? (deriveExitStateFromProvenance(withoutArrival)?.matchUpStatus ?? TO_BE_PLAYED)
    : target.matchUpStatus;
  const settledNow =
    !!opponentSide?.participantId ||
    !!opponentSide?.bye ||
    convergesAtTarget({
      nextWinnerMatchUp: { ...target, sideExitProvenance: withoutArrival, matchUpStatus: derivedStatus },
      arrivalSideNumber,
    }) ||
    opponentFeederHoldsAnExit({ inContextDrawMatchUps, drawDefinition, matchUpsMap, holder: matchUp, target }) ||
    (!exitSideIsBye && opponentFeederAwaitsArrival({ inContextDrawMatchUps, holder: matchUp, target })) ||
    (!exitSideIsBye &&
      opponentFeederCanDeliver({ inContextDrawMatchUps, nextWinnerMatchUp: target, sourceMatchUp: matchUp }));
  if (!settledNow) return undefined;

  return { holder: matchUp, origin };
}
