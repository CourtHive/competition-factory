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
import { deriveExitStateFromProvenance } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { buildTargetIndex, type TargetIndex } from '@Query/matchUp/targetIndex';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { currentSideReceipts } from '@Query/matchUps/exitReceiptSides';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';

// constants and types
import type { SideExitProvenanceEntry, DrawDefinition, MatchUp } from '@Types/tournamentTypes';
import { BYE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import type { MatchUpsMap } from '@Types/factoryTypes';

export type ExitArrivalArgs = {
  inContextDrawMatchUps: HydratedMatchUp[];
  nextWinnerMatchUp: HydratedMatchUp;
  sourceMatchUp: HydratedMatchUp;
};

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
export function opponentFeederCanDeliver({ inContextDrawMatchUps, nextWinnerMatchUp, sourceMatchUp }: ExitArrivalArgs) {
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

/** an exit already awarded to a seat nobody has reached yet: whoever reaches that seat is delivered onward */
export function awardsASeatAwaitingArrival(feeder: HydratedMatchUp): boolean {
  const awaitedWinner = feeder.sides?.find((side) => side.sideNumber === feeder.winningSide);
  return isExit(feeder.matchUpStatus) && !!awaitedWinner && !awaitedWinner.participantId && !awaitedWinner.bye;
}

/**
 * A PENDING exit whose other seat nobody has reached yet: whoever reaches it wins the exit and goes on. Until then the
 * exit has no winner (a produced exit awards no empty seat), but it delivers just as an awarded one does.
 */
export function pendingExitAwaitsArrival(feeder: HydratedMatchUp): boolean {
  if (!isExit(feeder.matchUpStatus) || feeder.winningSide) return false;
  const exitSides = getExitSides({ matchUp: feeder });
  if (!exitSides.length) return false;
  return !!feeder.sides?.some(
    (side) => !!side?.sideNumber && !exitSides.includes(side.sideNumber) && !side.participantId && !side.bye,
  );
}

/** the target's other feeder is an exit awarded to a seat nobody has reached: the held exit goes on to wait for them */
export function opponentFeederAwaitsArrival({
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
export function convergesAtTarget({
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

export function strandsItsExit({
  inContextDrawMatchUps,
  drawDefinition,
  matchUpsMap,
  matchUp,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  matchUp: HydratedMatchUp;
}): boolean {
  if (matchUp.collectionId || !isDoubleExit(matchUp.matchUpStatus) || !matchUp.winnerMatchUpId) return false;
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
  const provenance = currentSideReceipts(stored, matchUp, drawDefinition);
  if (!carriedExitStatus(provenance?.[1]) || !carriedExitStatus(provenance?.[2])) return false;
  const target = inContextDrawMatchUps.find((candidate) => candidate.matchUpId === matchUp.winnerMatchUpId);
  if (!target) return false;
  // A BYE AT THE END OF THE DRAW, REACHED ACROSS A LINK, IS OWED NOTHING. It records no exit produced into it (a
  // DOUBLE_ELIMINATION Decider, across the Main final's link), so it would read as owed one on every later call, and be
  // written over itself, announced and stamped (`aSettledByeTargetIsNotProducedAgain.test.ts`). In the same structure
  // the BYE does record it (FEED_IN_CHAMPIONSHIP's consolation final), and is asked for that record below.
  if (target.structureId !== matchUp.structureId && settledByeEnd(target, matchUpsMap)) return false;
  // a target decided only by an exit awarded to the seat this convergence feeds is still owed its produced exit: the
  // two meet there (RULE 4), as when the convergence came first (census s16 DOUBLE_ELIMINATION 16/11, 20605236:
  // `Backdraw|4|2` held `Main|3|1`'s carried walkover, awarded to the seat `Backdraw|3|2` feeds, and stalled)
  if (target.winningSide && !awardedToFedSeat({ inContextDrawMatchUps, feeder: matchUp, target })) return false;
  const storedTarget = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  const targetProvenance = getSideExitProvenance({ matchUp: storedTarget }) ?? {};
  return !Object.values(targetProvenance).some((entry) => entry?.sourceMatchUpId === matchUp.matchUpId);
}

/** a BYE as it stands (no winner, no score), nobody in it, and no winner or loser target beyond it */
export function settledByeEnd(target: HydratedMatchUp, matchUpsMap: MatchUpsMap): boolean {
  if (target.winnerMatchUpId || target.loserMatchUpId || target.sides?.some((side) => side?.participantId))
    return false;
  const stored = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === target.matchUpId);
  return stored?.matchUpStatus === BYE && !stored.winningSide && !checkScoreHasValue({ score: stored.score });
}

/** the target is decided only by an exit awarded to the side `feeder` delivers to, and nobody sits there */
export function awardedToFedSeat({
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

/** an exit label left beside a BYE with nobody in it: the BYE it holds (`settleHoldersToBye`) */
export function isHolderBesideBye({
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
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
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
      strandsItsExit({ inContextDrawMatchUps, drawDefinition, matchUpsMap, matchUp }) ||
      !!crossing(matchUp) ||
      !!getByeOnlyCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }) ||
      !!getStaleByeCrossing({ inContextDrawMatchUps, drawDefinition, matchUp }) ||
      isHolderBesideBye({ drawDefinition, assignmentsOf, matchUp }),
  );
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
export function opponentFeederHoldsAnExit({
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

export type HeldExit = { holder: HydratedMatchUp; origin: SideExitProvenanceEntry };

/** the held entry's origin is, right now, a double exit: what it produced is still owed onward */
export function originStillProduces({
  origin,
  matchUpsMap,
}: {
  origin: SideExitProvenanceEntry;
  matchUpsMap: MatchUpsMap;
}) {
  const source = matchUpsMap.drawMatchUps.find((candidate) => candidate.matchUpId === origin.sourceMatchUpId);
  return isDoubleExit(source?.matchUpStatus);
}

/** the holder's occupant now stands at the target's arrival seat, and records no exit of their own there */
export function passedCarryingNothing({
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

export function getHeldExit({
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
