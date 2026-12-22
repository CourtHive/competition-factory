import { removeDirectedBye, removeDirectedWinner } from '@Mutate/matchUps/drawPositions/removeDirectedParticipants';
import { propagateUnfillableLoserBye } from '@Mutate/matchUps/drawPositions/propagateUnfillableLoserBye';
import { getSideExitProvenance, carriedExitStatus } from '@Helpers/drawTopology/sideExitProvenance';
import { firstRoundFeedersWon } from '@Mutate/matchUps/drawPositions/drawPositionPlacement';
import { propagatesByeOnDoubleExit } from '@Query/drawDefinition/propagatesByeOnDoubleExit';
import { currentReceiptKey, currentSideReceipts } from '@Query/matchUps/exitReceiptSides';
import { structureAssignedDrawPositions } from '@Query/drawDefinition/positionsGetter';
import { getPairedPreviousMatchUp } from '@Query/matchUps/getPairedPreviousMatchup';
import { withdrawByeSeats } from '@Mutate/matchUps/matchUpStatus/withdrawByeSeats';
import { getWinningSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { clearDrawPosition } from '@Mutate/matchUps/drawPositions/positionClear';
import { modifyMatchUpScore } from '@Mutate/matchUps/score/modifyMatchUpScore';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { omitUnsetResultFields } from '@Mutate/matchUps/score/clearResult';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { byeSeatStands } from '@Query/drawDefinition/feederSendsNobody';
import { seatedIn } from '@Mutate/matchUps/drawPositions/awardStands';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { decorateResult } from '@Functions/global/decorateResult';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { findStructure } from '@Acquire/findStructure';
import { intersection, overlap } from '@Tools/arrays';
import {
  deriveExitStateFromProvenance,
  retainForeignProvenance,
  setSideExitProvenance,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';

// constants and types
import { MATCHUP_NOT_FOUND, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { MatchUpsMap, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import type { PositionTargets } from '@Query/matchUp/positionTargets';
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import type {
  SideExitProvenanceEntry,
  MatchUpStatusUnion,
  SideExitProvenance,
  DrawDefinition,
  Tournament,
  Structure,
  DrawLink,
  MatchUp,
  Event,
} from '@Types/tournamentTypes';
import {
  BYE,
  completedMatchUpStatuses,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const keyColors = {
  drawPositionToRemove: 'green',
  iteration: 'brightred',
  winner: 'green',
  loser: 'brightred',
};

/** what the unwind reads: the double exit being left, its targets, and the draw they are read from */
export type RemoveDoubleExitArgs = {
  inContextDrawMatchUps: HydratedMatchUp[];
  appliedPolicies?: PolicyDefinitions;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  matchUpsMap: MatchUpsMap;
  targetData: PositionTargets;
  /** the results this unwind takes back, accumulated down its recursion */
  withdrawnSourceIds?: Set<string>;
  structure: Structure;
  /** the matchUp's own exit stands: only the winner it sent on is taken back */
  winnerOnly?: boolean;
  iteration?: number;
  matchUp: MatchUp;
  event?: Event;
};

/** one level down the unwind: the record and event are named, whatever the first level was given */
type UnwindLevelArgs = RemoveDoubleExitArgs & {
  tournamentRecord: Tournament | undefined;
  event: Event | undefined;
};

type ConditionallyRemoveDrawPositionArgs = Omit<RemoveDoubleExitArgs, 'targetData' | 'matchUp'> & {
  targetMatchUp: HydratedMatchUp;
  sourceMatchUp?: MatchUp;
};

export function removeDoubleExit(params: RemoveDoubleExitArgs): ResultType {
  const { inContextDrawMatchUps, appliedPolicies, drawDefinition, matchUpsMap, targetData, matchUp } = params;
  const { matchUpId } = matchUp;

  let { iteration = 0 } = params;
  iteration += 1;

  const stack = 'removeDoubleExit';

  // A LUCKY DRAW'S DOUBLE EXIT PRODUCED NOTHING (`doubleExitAdvancement`), so there is nothing to take
  // back: visiting its targets wrote a status, codes and a score onto matchUps nobody had reached. A record whose
  // double exit did produce one, before that change, names this matchUp as the exit's source and is unwound as ever
  const producedHere = (matchUpsMap?.drawMatchUps ?? []).some((candidate: MatchUp) =>
    Object.values(getSideExitProvenance({ matchUp: candidate }) ?? {}).some(
      (entry) => entry?.sourceMatchUpId === matchUpId,
    ),
  );
  if (iteration === 1 && isLuckyBasedDraw(drawDefinition?.drawType) && !producedHere)
    return decorateResult({ result: { ...SUCCESS }, stack });

  // WHOSE RESULT IS GOING AWAY. The unwind cascades, so by the time it reaches a convergence target
  // several upstream results may have been taken back, and a target can hold an origin from an
  // upstream this cascade has NOT touched. That origin is still true. Accumulating the ids down the
  // recursion is what lets the reset below ask the identity question `withdrawProducedExits` asks —
  // "did THIS source produce it" — rather than blanking the field wholesale.
  const withdrawnSourceIds: Set<string> = params.withdrawnSourceIds ?? new Set<string>();
  if (matchUpId) withdrawnSourceIds.add(matchUpId);
  Object.assign(params, { withdrawnSourceIds });

  pushGlobalLog({
    color: 'brightyellow',
    method: stack,
    matchUpId,
    iteration,
    keyColors,
  });

  const {
    targetMatchUps: { loserMatchUp, winnerMatchUp, loserTargetDrawPosition },
    targetLinks: { loserTargetLink },
  } = targetData;

  // the loser target is read from the hydrated draw below; one missing there is refused before anything is written
  const inContextLoserMatchUp =
    loserMatchUp &&
    inContextDrawMatchUps?.find(({ matchUpId }: HydratedMatchUp) => matchUpId === loserMatchUp.matchUpId);
  if (loserMatchUp && !params.winnerOnly && !inContextLoserMatchUp) {
    return decorateResult({
      info: 'loser target matchUp is not in the hydrated draw',
      context: { matchUpId: loserMatchUp.matchUpId },
      result: { error: MATCHUP_NOT_FOUND },
      stack,
    });
  }
  // and its structure, found from the hydrated draw it was read in, before anything is written
  const loser = loserStructureOf({ drawDefinition, inContextLoserMatchUp, winnerOnly: params.winnerOnly, stack });
  if (loser.error) return loser;
  const { loserStructure } = loser;

  // A BYE WINNER TARGET IS VISITED, and that is new. It used to be skipped outright, which was
  // sound only while the forward cascade never wrote to it. It does now: a converged double exit
  // records its produced exit on the BYE matchUp's own side. Skipping the target on the way back
  // left those codes standing, and `DO_UNDO_IDENTITY` reported the residue on 12 cells across four
  // draw types — the matchUp correctly still `BYE`, its drawPositions untouched, and
  // `matchUpStatusCodes` holding an exit the clear had just withdrawn.
  //
  // Visiting it does NOT change its status: `getUnwoundState` returns `BYE` for a BYE-held matchUp
  // before it considers anything else, so the visit only withdraws what this cascade wrote.
  if (winnerMatchUp) {
    const { stage, roundNumber, roundPosition, structureName } = winnerMatchUp;
    pushGlobalLog({
      winner: 'winner',
      roundPosition,
      structureName,
      roundNumber,
      keyColors,
      stage,
    });
    // and its result is READ: a failed write on the winner target used to be walked past, the
    // loser target visited anyway, and the caller told the unwind succeeded
    // (`cascadeWriteErrorsReachTheCaller.test.ts`, 2026-10-01)
    const winnerResult = conditionallyRemoveDrawPosition({
      ...params,
      targetMatchUp: winnerMatchUp,
      sourceMatchUp: matchUp,
      iteration,
    });
    if (winnerResult?.error) return decorateResult({ result: winnerResult, stack });
  }

  // A RESULT THAT STANDS KEEPS WHAT IT SENT OVER ITS LOSER LINK. The walk reached this matchUp only to take back the
  // winner it sent on (`sentOnThrough`); its own exit is untouched by this unwind, so the loser it directed, and the
  // exit that loser carries, stand (census A1 int2 prov: COMPASS `West|2|1`'s carried walkover, its winner the probe's,
  // its loser carrying the walkover into `Southwest|1|1`, which the clear reset to TO_BE_PLAYED).
  if (params.winnerOnly) return decorateResult({ result: { ...SUCCESS }, stack });

  // Did this cascade place the BYE that is sitting on the loserMatchUp?
  //
  // `assignDrawPositionBye` records the answer on the positionAssignment as `byeFromPropagation`, and
  // that record is authoritative — including when it is absent, which is the case the previous
  // inference could not express.
  //
  // What it replaced:
  //     loserMatchUp?.matchUpStatus === BYE && (loserMatchUp?.feedRound || loserMatchUp?.roundNumber === 1)
  //
  // "it is a BYE and it sits on a feed round or in round 1, therefore I placed it" — a structural
  // proxy of exactly the kind that produced #4778. It cannot distinguish a BYE this cascade
  // created from one that was already there, so unwinding over-cleared: an FMLC consolation BYE
  // placed by `propagateConsolationBye` (which fires when the first-round matchUps completed
  // NORMALLY) satisfies it and was claimed.
  //
  // A draw persisted before `byeFromPropagation` existed carries no marker, so unwinding a double
  // exit in one will not remove the BYEs its cascade placed. That is a DECISION, not an oversight:
  // no backfill is being pursued on pre-existing tournaments/events/draws/structures. Behaviour is
  // correct for anything this engine touches and inert for stored draws that predate it.
  const byeProvenance = findPropagatedBye({ drawDefinition, loserMatchUp, loserTargetDrawPosition });

  const byePropagatedToLoserMatchUp =
    loserMatchUp?.matchUpStatus === BYE && !!byeProvenance && !reservationStands({ params, loserTargetLink });

  /**
   * THE FMLC "PAIRED ROUND-1 DOUBLE EXIT" TEST THAT STOOD HERE IS GONE. It asked whether the BYE on
   * the loser target had been propagated by two double exits by pairing the source's roundPosition
   * with the ROUND-1 matchUps of its structure — a topological proxy for the question the
   * draw-derived `byeSeatStands` below answers. For a round-2 source it collected no matchUps at
   * all, and `[].every(...)` is `true`, so it returned SUCCESS having withdrawn nothing.
   *
   * Measured 2026-09-30 in TMX on FIRST_MATCH_LOSER_CONSOLATION 8/5: `Main|2|1` a
   * DOUBLE_WALKOVER, its BYE propagated to Consolation drawPosition 1 and on into the consolation
   * final; removing the double walkover left both in place. *"the BYE propagated to dp1 /
   * CONSOLATION|2|1 should have been withdrawn as well as its advance to the consolation final and
   * Marshall Yeats should have been left as the sole participant in a TO_BE_PLAYED matchUp."*
   */
  // the hydrated loser target and its structure are in hand: their absence was refused above
  if (
    loserMatchUp &&
    inContextLoserMatchUp &&
    loserStructure &&
    (loserMatchUp.matchUpStatus !== BYE || byePropagatedToLoserMatchUp)
  ) {
    const { stage, roundNumber, roundPosition, feedRound, structureName } = loserMatchUp;
    pushGlobalLog({
      loser: 'loser',
      roundPosition,
      structureName,
      roundNumber,
      keyColors,
      feedRound,
      stage,
    });

    /**
     * A BYE survives while ANOTHER live cascade still claims it.
     *
     * The unwind removes the BYE at ITS OWN loser target without asking who put it there. Two double
     * exits can claim the same drawPosition — measured in COMPASS, CURTIS_CONSOLATION, OLYMPIC,
     * DOUBLE_ELIMINATION and MODIFIED_FEED_IN_CHAMPIONSHIP, where the disputed BYE has exactly two
     * claimants and exactly one survives — so correcting one destroyed a BYE the other still owed,
     * and a matchUp that should read BYE read TO_BE_PLAYED against an opponent who can never arrive.
     *
     * The ledger is consulted rather than the topology. An earlier attempt generalised the
     * FMLC-shaped "is the paired round-1 matchUp also a double exit" test to every draw type; it
     * reached the same count but OVER-RETAINED, because round-1 pairing is not how a backdraw feeds
     * and it cannot see a claimant that is a cascade continuation.
     */
    // read from the draw (`byeSeatStands`): its feeder, judged as the unwind will leave it, still sends nobody and the
    // policy shows that with a BYE. A BYE matchUp's loser seat keeps its BYE this way too (census A1 wave 4, COMPASS
    // 16/15 21036395: `aByeMatchUpsLoserSeatKeepsItsBye`).
    const seat = (positionAssignmentsOf(loserStructure) ?? []).find(
      (assignment) => assignment.drawPosition === loserTargetDrawPosition,
    );
    const byeStands =
      !!seat?.bye &&
      !!seat.byeFromPropagation &&
      byeSeatStands({
        structureId: inContextLoserMatchUp.structureId,
        drawPosition: loserTargetDrawPosition,
        withdrawn: withdrawnSourceIds,
        appliedPolicies,
        drawDefinition,
        matchUpsMap,
      });
    if (byeStands) {
      return decorateResult({ result: { ...SUCCESS }, stack });
    }

    const withdrawBye = propagatesByeOnDoubleExit(appliedPolicies) || byePropagatedToLoserMatchUp;
    const result = withdrawBye
      ? removeLoserTargetBye({ params, loserTargetLink, loserTargetDrawPosition })
      : conditionallyRemoveDrawPosition({
          ...params,
          targetMatchUp: loserMatchUp,
          structure: loserStructure,
          iteration,
        });
    if (result.error) return decorateResult({ result, stack });
  } else if (loserMatchUp?.matchUpStatus === BYE) {
    /**
     * A LOSER TARGET THAT HOLDS A DRAW BYE IS VISITED TOO — to WITHDRAW, and only that.
     *
     * The guard above is the unwind's half of the symmetry `doubleExitAdvancement` had on the
     * forward path: a loser target already reading `BYE` was skipped, which was sound only while
     * nothing wrote to it. Something does now — the produced exit is recorded on the drawPosition
     * the loser link named, and carried onward through however many BYEs stand between it and a
     * matchUp that can hold it. Skipping the target on the way back left all of that standing.
     *
     * Reported 2026-09-20: *"When I remove it the consolation R1P1 matchUpStatusCodes don't clear and
     * the WALKOVER remains advanced to consolation R3P1."* Measured on
     * FIRST_MATCH_LOSER_CONSOLATION 8: THREE consolation matchUps kept residue, not one —
     * `CONSOLATION|1|1`, `CONSOLATION|2|1` and `CONSOLATION|3|1`.
     *
     * `conditionallyRemoveDrawPosition` is deliberately NOT used here, and that is the whole reason
     * this is a separate path. It would compute a `drawPositionToRemove` by intersecting the
     * target's drawPositions with the next winner's — drawPosition 4 in the scenario above — and
     * take it back out. But dp4 reached `CONSOLATION|2|1` through the DRAW's own BYE cascade at
     * generation time, long before the double walkover; removing it would unpick a placement this
     * cascade never made. Nothing was advanced here, so nothing is un-advanced: only the record of
     * the exit comes back out.
     */
    const result = withdrawExitFromByeChain({
      fromMatchUp: loserMatchUp,
      inContextDrawMatchUps,
      withdrawnSourceIds,
      drawDefinition,
      matchUpsMap,
      stack,
    });
    if (result.error) return decorateResult({ result, stack });
  }

  return decorateResult({ result: { ...SUCCESS }, stack });
}

/**
 * The BYE this cascade sent to the loser target, taken back. A loser target is reached over a loser link; a seat it does
 * not name is not cleared (`clearDrawPosition` refuses a missing drawPosition before it writes). A refused clear is the
 * unwind's answer, never walked past.
 *
 * A SEAT THE TARGET STRUCTURE DOES NOT HOLD HAS NO BYE TO TAKE BACK. A stored COMPASS or FEED_IN_CHAMPIONSHIP_TO_QF
 * record can name a loser target drawPosition that has no positionAssignment at all. `clearDrawPosition` finds nothing
 * to empty there and refuses with DRAW_POSITION_NOT_CLEARED, which refused the whole clear of the double exit; before
 * the refusal was returned it was dropped and the clear went through. The withdrawal is already done, so it is
 * success. Only an absent seat is skipped: a seat the structure holds still goes to `clearDrawPosition`, and its
 * refusal (an active position, a structure the draw does not hold) is still the unwind's answer.
 */
function removeLoserTargetBye({
  loserTargetDrawPosition,
  loserTargetLink,
  params,
}: {
  loserTargetDrawPosition?: number;
  loserTargetLink?: DrawLink;
  params: RemoveDoubleExitArgs;
}): ResultType {
  if (!loserTargetLink || loserTargetDrawPosition === undefined) return { ...SUCCESS };
  const { inContextDrawMatchUps, drawDefinition, matchUpsMap } = params;
  const target = structureAssignedDrawPositions({ drawDefinition, structureId: loserTargetLink.target.structureId });
  const seatHeld = target.positionAssignments.some(({ drawPosition }) => drawPosition === loserTargetDrawPosition);
  if (!target.error && !seatHeld) return { ...SUCCESS };
  return removeDirectedBye({
    drawPosition: loserTargetDrawPosition,
    targetLink: loserTargetLink,
    inContextDrawMatchUps,
    drawDefinition,
    matchUpsMap,
  });
}

/** the loser target's structure; one the draw does not hold is refused unless only the winner is taken back */
function loserStructureOf({
  inContextLoserMatchUp,
  drawDefinition,
  winnerOnly,
  stack,
}: {
  inContextLoserMatchUp?: HydratedMatchUp;
  drawDefinition: DrawDefinition;
  winnerOnly?: boolean;
  stack: string;
}): ResultType & { loserStructure?: Structure } {
  if (!inContextLoserMatchUp) return {};
  const { structureId } = inContextLoserMatchUp;
  const loserStructure = findStructure({ drawDefinition, structureId }).structure;
  if (loserStructure || winnerOnly) return { loserStructure };
  return decorateResult({
    info: 'loser target structure is not in the draw',
    result: { error: STRUCTURE_NOT_FOUND },
    context: { structureId },
    stack,
  });
}

/** Does this matchUp carry an origin written by one of the results being taken back? */
function carriesWithdrawnOrigin(matchUp: MatchUp | undefined, withdrawnSourceIds: Set<string>): boolean {
  const provenance = getSideExitProvenance({ matchUp });
  if (!provenance) return false;
  return Object.values(provenance).some((entry) => {
    const sourceMatchUpId = entry?.sourceMatchUpId;
    return !!sourceMatchUpId && withdrawnSourceIds.has(sourceMatchUpId);
  });
}

/**
 * Does this matchUp carry an exit PRODUCED by a convergence this unwind dissolves? Such a convergence is a double exit
 * one of whose own origins is being taken back. The walk has not reached it yet (a matchUp's loser target is visited
 * after its winner target), so its id is not among the withdrawn ones, but the exit it produced goes with its origin.
 *
 * Census run 20 policy-off, DOUBLE_ELIMINATION 8/4 (20994634) and 8/5 (20932043): `Main|2|1`'s DOUBLE_DEFAULT
 * converged in `Backdraw|3|1` with a loser's carry and produced a DEFAULTED onward, past the Backdraw final's BYE into
 * the Main final. Re-scoring `Main|2|1` as a played win dissolves that convergence. The walk reached the Main final
 * from `Main|3|1`, read its origin as `Backdraw|3|1`, untouched, and stopped, keeping a result whose exit was gone: the
 * participant who then came through the Backdraw passed on into the Decider, and the next result was refused after
 * a write (ERR_OCCUPIED_DRAW_POSITION).
 */
function carriesDissolvedConvergence(
  matchUp: MatchUp | undefined,
  withdrawnSourceIds: Set<string>,
  matchUpsMap?: MatchUpsMap,
  visited = new Set<string>(),
): boolean {
  const provenance = getSideExitProvenance({ matchUp });
  if (!provenance) return false;
  return Object.values(provenance).some((entry) => {
    const sourceMatchUpId = entry?.sourceMatchUpId;
    if (!sourceMatchUpId || visited.has(sourceMatchUpId)) return false;
    visited.add(sourceMatchUpId);
    const source = matchUpsMap?.drawMatchUps.find((candidate) => candidate.matchUpId === sourceMatchUpId);
    if (!source || !isDoubleExit(source.matchUpStatus)) return false;
    return (
      carriesWithdrawnOrigin(source, withdrawnSourceIds) ||
      carriesDissolvedConvergence(source, withdrawnSourceIds, matchUpsMap, visited)
    );
  });
}

type PositionedMatchUp =
  | {
      drawPositions?: (number | undefined)[];
      sides?: { drawPosition?: number; participantId?: string }[];
      structureId?: string;
    }
  | undefined;

/**
 * Did the participant this unwind takes back out of `targetMatchUp` go on through it? A drawPosition that came from the
 * source and sits in the target was sent on by the target's result as its winner if it has also reached the target's
 * next winner matchUp. The target's exit can stand while that advance cannot: the walk goes on to take it back.
 *
 * Under `doubleExitPropagateBye: false`, DOUBLE_ELIMINATION 8/6 (20590443): `Main|1|3`'s double walkover let the participant past
 * `Main|1|4`'s BYE win `Main|2|2`, then `Main|3|1` on `Main|2|1`'s produced walkover, then the Main final, and so into
 * the Decider. Re-scoring `Main|1|3` as a played win reached `Main|3|1`, whose walkover is `Main|2|1`'s and stands, and
 * stopped: the participant stayed in the Decider, and the next Main final result was refused after a write.
 *
 * Across a link the next winner matchUp numbers its positions in its own structure, so there the participant is
 * followed instead (under `allowChangePropagation`, DOUBLE_ELIMINATION 8/6, 20701264: the walk stopped at the Main
 * final, whose walkover had sent the participant the unwind takes back on into the Decider).
 */
function sentOnThrough({
  nextWinnerMatchUp,
  sourceMatchUp,
  targetMatchUp,
}: {
  nextWinnerMatchUp: PositionedMatchUp;
  sourceMatchUp: PositionedMatchUp;
  targetMatchUp: PositionedMatchUp;
}): boolean {
  const sourceDrawPositions = sourceMatchUp?.drawPositions?.filter(Boolean) ?? [];
  const passing = (targetMatchUp?.drawPositions?.filter(Boolean) ?? []).filter((drawPosition) =>
    sourceDrawPositions.includes(drawPosition),
  );
  if (!passing.length || !nextWinnerMatchUp) return false;
  if (!nextWinnerMatchUp.structureId || nextWinnerMatchUp.structureId === targetMatchUp?.structureId) {
    return (nextWinnerMatchUp.drawPositions ?? []).some(
      (drawPosition) => !!drawPosition && passing.includes(drawPosition),
    );
  }
  const passingParticipantIds = (targetMatchUp?.sides ?? [])
    .filter((side) => side?.drawPosition && passing.includes(side.drawPosition) && side.participantId)
    .map((side) => side.participantId);
  return (nextWinnerMatchUp.sides ?? []).some(
    (side) => !!side?.participantId && passingParticipantIds.includes(side.participantId),
  );
}

/**
 * Take back an exit that was carried through BYE-held matchUps, following the same chain out.
 *
 * The mirror of `doubleExitAdvancement`'s `carryExitOnward`, and it exists for the reason that file
 * says: forward and unwind must walk the same ground or a do/undo leaves residue. It withdraws by
 * IDENTITY — an origin whose `sourceMatchUpId` is not among the results being taken back is still
 * true and stays — so a matchUp carrying nothing from this cascade is left untouched, and that is
 * also what ends the walk.
 *
 * `getUnwoundState` decides each matchUp's new state, rather than a second derivation of those
 * rules living here: it already returns `BYE` for a BYE-held matchUp before considering anything
 * else, and `TO_BE_PLAYED` for one whose last origin has just been withdrawn.
 */
function withdrawExitFromByeChain({
  inContextDrawMatchUps,
  withdrawnSourceIds,
  drawDefinition,
  matchUpsMap,
  fromMatchUp,
  visited,
  stack,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  withdrawnSourceIds: Set<string>;
  drawDefinition: DrawDefinition;
  fromMatchUp: HydratedMatchUp;
  matchUpsMap: MatchUpsMap;
  visited?: Set<string>;
  stack: string;
}): ResultType {
  const seen: Set<string> = visited ?? new Set<string>();
  if (!fromMatchUp?.matchUpId || seen.has(fromMatchUp.matchUpId)) return { ...SUCCESS };
  seen.add(fromMatchUp.matchUpId);

  const noContextTargetMatchUp = matchUpsMap?.drawMatchUps.find(
    (candidate) => candidate.matchUpId === fromMatchUp.matchUpId,
  );
  // nothing of this cascade's here, so there is nothing to take back and nowhere further to go
  if (!noContextTargetMatchUp || !carriesWithdrawnOrigin(noContextTargetMatchUp, withdrawnSourceIds)) {
    return { ...SUCCESS };
  }

  /**
   * The drawPosition this matchUp ADVANCED, captured before the reset blanks it.
   *
   * Read structurally: a lone position's side is not its index (`documentation/docs/concepts/draw-positions.md`).
   */
  const advancedDrawPosition = getWinningSideDrawPosition({
    matchUp: { ...noContextTargetMatchUp, sides: undefined },
    structureId: fromMatchUp.structureId,
    drawDefinition,
  });

  const unwound = getUnwoundState({
    pairedPreviousDoubleExit: false,
    noContextTargetMatchUp,
    targetMatchUp: fromMatchUp,
    withdrawnSourceIds,
    drawDefinition,
  });

  pushGlobalLog({
    method: 'withdrawExitFromByeChain',
    color: 'brightcyan',
    matchUpId: fromMatchUp.matchUpId,
    structureName: fromMatchUp.structureName,
    unwoundStatus: unwound.matchUpStatus,
    keyColors,
  });

  const result = modifyMatchUpScore({
    retainedStatusCodes: { matchUpId: noContextTargetMatchUp.matchUpId },
    removeWinningSide: unwound.winningSide === undefined,
    matchUpStatus: unwound.matchUpStatus,
    matchUpId: fromMatchUp.matchUpId,
    matchUp: noContextTargetMatchUp,
    winningSide: unwound.winningSide,
    context: 'withdrawExitFromByeChain',
    removeScore: true,
    drawDefinition,
    score: {
      scoreStringSide1: '',
      scoreStringSide2: '',
    },
  });
  if (result.error) return decorateResult({ result, stack });

  // the write goes through the `toBePlayed` fixture, which blanks `sideExitProvenance` and then
  // restores what the matchUp HELD — including the entry just withdrawn — so the retained subset is
  // stamped explicitly rather than inferred from what survived. Same reason as
  // `conditionallyRemoveDrawPosition`'s own stamp.
  setSideExitProvenance({ provenance: unwound.provenance, matchUp: noContextTargetMatchUp });

  /**
   * A matchUp the withdrawal leaves UNDECIDED produces no loser, so the BYE it claimed at its loser target for the exit
   * it was won over is no longer owed (`propagateUnfillableLoserBye`). Census run-17 baseline, COMPASS 16/13 seeds
   * 20653852, 20633592, 20650012 and 20660566, policy off: `West|2|2`, won by WALKOVER over the exit `East|1|5`'s double
   * walkover carried past `West|1|3`'s BYE, claimed `Southwest|1|1`'s seat; `East|1|5` corrected to a single WALKOVER
   * withdrew the exit here, and the BYE stood where forward play has a seat waiting on `West|2|2`'s loser.
   */
  if (unwound.winningSide === undefined && !isAnyExit(unwound.matchUpStatus)) {
    withdrawByeSeats({ clearDrawPosition, claimantMatchUpId: fromMatchUp.matchUpId, drawDefinition, matchUpsMap });
  }

  const fromTargets = positionTargets({
    matchUpId: fromMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
  });
  if (fromTargets.error) return decorateResult({ result: fromTargets, stack });
  const nextWinnerMatchUp = fromTargets.targetMatchUps?.winnerMatchUp;
  if (!nextWinnerMatchUp?.matchUpId) return { ...SUCCESS };

  /**
   * TAKE BACK WHAT THIS MATCHUP ADVANCED, or the withdrawal leaves somebody a round ahead of a
   * result that no longer exists.
   *
   * The recursion below cannot do it: it opens on `carriesWithdrawnOrigin`, and the NEXT matchUp
   * carries no provenance of its own — it merely HOLDS the participant this one advanced. So the walk
   * stopped here, the winner was cleared, and the participant stayed in the later round.
   *
   * Measured on COMPASS 16/14 (2026-09-25): clearing `East|1|2` reset `West|2|1` correctly and
   * left `West|3|1` holding `drawPositions: [3]` and its occupant, with `getDrawInconsistencies`
   * still reporting `valid: true`. Clearing `West|2|1` DIRECTLY unwinds correctly, which is what
   * localised the gap to this path.
   *
   * Same-structure only. Across a link the take-back must be resolved by IDENTITY rather than by
   * drawPosition number — `removeLinkedWinner` exists for exactly that, and intersecting positions
   * across a link is the defect its docblock records (census seed 9100555).
   */
  if (advancedDrawPosition && nextWinnerMatchUp.structureId === fromMatchUp.structureId) {
    pushGlobalLog({
      method: 'withdrawExitFromByeChain',
      decision: 'take_back_advanced_winner',
      nextWinnerMatchUpId: nextWinnerMatchUp.matchUpId,
      advancedDrawPosition,
      color: 'brightcyan',
      keyColors,
    });
    removeDirectedWinner({
      winningDrawPosition: advancedDrawPosition,
      winnerMatchUp: nextWinnerMatchUp,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
    });
  }

  return withdrawExitFromByeChain({
    fromMatchUp: nextWinnerMatchUp,
    inContextDrawMatchUps,
    withdrawnSourceIds,
    drawDefinition,
    matchUpsMap,
    visited: seen,
    stack,
  });
}

// A played line can leave the paired BYE feeder in progress. Use the produced award's
// recorded origins to identify the winner it advanced before that award is withdrawn.
function withdrawnAwardPosition({
  drawDefinition,
  targetMatchUp,
  noContextTargetMatchUp,
  pairedPreviousMatchUp,
  nextWinnerMatchUp,
  withdrawnSourceIds,
}: {
  drawDefinition: DrawDefinition;
  targetMatchUp: HydratedMatchUp;
  noContextTargetMatchUp?: MatchUp;
  pairedPreviousMatchUp?: MatchUp;
  nextWinnerMatchUp?: MatchUp;
  withdrawnSourceIds: Set<string>;
}): number | undefined {
  const { winningSide } = targetMatchUp;
  if (!winningSide || !pairedPreviousMatchUp || !nextWinnerMatchUp) return undefined;
  const origins = currentSideReceipts(noContextTargetMatchUp, targetMatchUp, drawDefinition);
  const pairedOrigin = origins?.[winningSide];
  const exitOrigin = origins?.[3 - winningSide];
  if (
    pairedOrigin?.sourceMatchUpId !== pairedPreviousMatchUp.matchUpId ||
    exitOrigin?.sourceMatchUpId === undefined ||
    !withdrawnSourceIds.has(exitOrigin.sourceMatchUpId)
  )
    return undefined;
  const winner = getWinningSideDrawPosition({
    drawDefinition,
    structureId: targetMatchUp.structureId,
    matchUp: targetMatchUp,
  });
  return winner && nextWinnerMatchUp.drawPositions?.includes(winner) ? winner : undefined;
}

// The first link reopens the dead rubber. On the second visit the
// stored result is already open. Require the original receipt so an
// occupied dead rubber keeps its own reset.
// An empty, unscored TEAM dual with the same withdrawn receipt also
// has no score to reset. The draw type is deliberately unrestricted.
function reopensUnscoredDecider(
  before: HydratedMatchUp,
  stored: MatchUp,
  withdrawn: Set<string>,
  next: MatchUpStatusUnion,
  source?: MatchUp,
) {
  if (stored.score) return false;
  // A propagated BYE can still be in place when the final's two
  // links are withdrawn. Neither supplied a score on the empty rematch.
  if (next === BYE)
    return (
      before.matchUpStatus === BYE &&
      !before.winningSide &&
      !before.sides?.some((side) => side.participantId || side.qualifier) &&
      source?.winnerMatchUpId === before.matchUpId &&
      source.loserMatchUpId === before.matchUpId &&
      carriesWithdrawnOrigin(source, withdrawn)
    );
  if (next !== TO_BE_PLAYED) return false;
  if (stored.matchUpStatus === DEAD_RUBBER) return true;
  return (
    stored.matchUpStatus === TO_BE_PLAYED &&
    before.matchUpStatus === DEAD_RUBBER &&
    !before.winningSide &&
    !before.score &&
    !before.sides?.some((s) => s.participantId || s.bye || s.qualifier) &&
    Object.values(before.sideExitProvenance ?? {}).some(
      (r) => r.sourceMatchUpId && withdrawn.has(r.sourceMatchUpId) && isDoubleExit(r.previousMatchUpStatus),
    )
  );
}

export function conditionallyRemoveDrawPosition(params: ConditionallyRemoveDrawPositionArgs): ResultType {
  const {
    withdrawnSourceIds = new Set<string>(),
    inContextDrawMatchUps,
    appliedPolicies,
    drawDefinition,
    sourceMatchUp,
    targetMatchUp,
    matchUpsMap,
    structure,
    iteration,
  } = params;

  const stack = 'conditionallyRemoveDrawPosition';
  pushGlobalLog({ method: stack, structureName: structure?.structureName, iteration });

  // only handles winnerMatchUps in the same structure
  const nextTargetData = positionTargets({
    matchUpId: targetMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
  });
  if (nextTargetData.error) return decorateResult({ result: nextTargetData, stack });

  const {
    targetMatchUps: { winnerMatchUp: nextWinnerMatchUp },
  } = nextTargetData;

  const noContextTargetMatchUp = matchUpsMap.drawMatchUps.find(
    (matchUp: MatchUp) => matchUp.matchUpId === targetMatchUp.matchUpId,
  );
  // the target was read from the hydrated draw, so it is stored there too; refused before this visit writes
  if (!noContextTargetMatchUp)
    return decorateResult({
      info: 'target matchUp is not in the draw',
      context: { matchUpId: targetMatchUp.matchUpId },
      result: { error: MATCHUP_NOT_FOUND },
      stack,
    });

  let pairedPreviousDoubleExit;
  let pairedPreviousMatchUp;
  let drawPositionToRemove;

  // targetMatchUp has context
  if (targetMatchUp.feedRound) {
    /**
     * `drawPositions` is OPTIONAL on a matchUp, and a feed round is where it is most often absent.
     *
     * This branch asks "which of the next winner's positions does the target already hold?", and a
     * matchUp holding none holds none of them — `undefined`, which is exactly what
     * `drawPositionToRemove` means everywhere it is read: the single consumer below is
     * `if (nextWinnerMatchUp && drawPositionToRemove)`. So the guard changes no behaviour; it only
     * stops the read from throwing.
     *
     * Reached on DOUBLE_ELIMINATION: the Main final is a feed round that holds nobody until both
     * sides arrive, and `removeDoubleExit` recurses onto it while unwinding
     * (`conditionallyRemoveDrawPosition` <-> `removeDoubleExit`, measured at iteration 3). Without
     * the guard this is a `TypeError: Cannot read properties of undefined (reading 'includes')`
     * rather than a refusal — 300 shapes in the propagateExitStatus:false population of the 480k
     * sweep, and it holds that population's 3-step minimum reproduction.
     *
     * The two sibling branches immediately below already guard the same property on the same object
     * (`targetMatchUp?.drawPositions ?? []` and `targetMatchUp.drawPositions?.filter(Boolean)`).
     * This one was the outlier.
     */
    const nextWinnerDrawPositions = nextWinnerMatchUp?.drawPositions?.filter(Boolean);
    drawPositionToRemove = nextWinnerDrawPositions?.find((drawPosition) =>
      targetMatchUp.drawPositions?.includes(drawPosition),
    );
  } else if (sourceMatchUp == null) {
    drawPositionToRemove = intersection(
      targetMatchUp?.drawPositions ?? [],
      nextWinnerMatchUp?.drawPositions ?? [],
    )?.[0];
  } else {
    pairedPreviousMatchUp = getPairedPreviousMatchUp({
      structureId: structure.structureId,
      matchUp: sourceMatchUp,
      matchUpsMap,
    })?.pairedPreviousMatchUp;

    pairedPreviousDoubleExit = [DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(pairedPreviousMatchUp?.matchUpStatus);

    let pairedPreviousDrawPositions = pairedPreviousMatchUp?.drawPositions?.filter(Boolean) ?? [];

    const pairedPreviousMatchUpComplete =
      [...completedMatchUpStatuses, BYE].includes(pairedPreviousMatchUp?.matchUpStatus) ||
      pairedPreviousMatchUp?.winningSide;

    if (pairedPreviousMatchUpComplete) {
      const sourceDrawPositions = sourceMatchUp.drawPositions ?? [];
      let targetDrawPositions = targetMatchUp.drawPositions?.filter(Boolean);
      if (overlap(sourceDrawPositions, targetDrawPositions)) {
        targetDrawPositions = targetDrawPositions?.filter(
          (drawPosition: number) => !sourceDrawPositions.includes(drawPosition),
        );
      }

      const possibleBranchDrawPositions = sourceDrawPositions.concat(pairedPreviousDrawPositions);
      drawPositionToRemove = possibleBranchDrawPositions.find((drawPosition: number) =>
        targetDrawPositions?.includes(drawPosition),
      );
    } else {
      drawPositionToRemove = withdrawnAwardPosition({
        drawDefinition,
        targetMatchUp,
        noContextTargetMatchUp,
        pairedPreviousMatchUp,
        nextWinnerMatchUp,
        withdrawnSourceIds,
      });
    }
  }

  if (nextWinnerMatchUp && nextWinnerMatchUp.structureId !== targetMatchUp.structureId) {
    removeLinkedWinner({
      winnerTargetLink: nextTargetData.targetLinks?.winnerTargetLink,
      inContextDrawMatchUps,
      nextWinnerMatchUp,
      drawDefinition,
      targetMatchUp,
      matchUpsMap,
    });
  } else if (nextWinnerMatchUp && drawPositionToRemove) {
    const { stage, roundNumber, roundPosition, structureName } = nextWinnerMatchUp;
    pushGlobalLog({
      method: 'removeDirectedWinner',
      drawPositionToRemove,
      color: 'brightgreen',
      roundPosition,
      structureName,
      roundNumber,
      keyColors,
      stage,
    });
    removeDirectedWinner({
      winningDrawPosition: drawPositionToRemove,
      winnerMatchUp: nextWinnerMatchUp,
      inContextDrawMatchUps,
      drawDefinition,
      matchUpsMap,
    });
  }

  // The recursion continues FROM `targetMatchUp`, so it carries targetMatchUp's structure — not the
  // one this call was given, which is the SOURCE's. They differ whenever the unwind has crossed a
  // link, and `getPairedPreviousMatchUp` below then looked up a Main roundPosition in the Backdraw.
  const { structure: targetStructure } = findStructure({ drawDefinition, structureId: targetMatchUp.structureId });
  // read before the walk goes on: a matchUp holding only origins this unwind is not withdrawing keeps its own result
  // (below), so nothing it sent on is this unwind's either
  const ownResultStands =
    !!getSideExitProvenance({ matchUp: noContextTargetMatchUp }) &&
    !carriesWithdrawnOrigin(noContextTargetMatchUp, withdrawnSourceIds) &&
    !carriesDissolvedConvergence(noContextTargetMatchUp, withdrawnSourceIds, matchUpsMap);
  const keepsOwnResult = ownResultStands && !sentOnThrough({ sourceMatchUp, targetMatchUp, nextWinnerMatchUp });
  if (keepsOwnResult) {
    pushGlobalLog({
      method: stack,
      color: 'brightyellow',
      decision: 'RETAIN_untouched_origin',
      matchUpId: targetMatchUp.matchUpId,
      keyColors,
    });
    return { ...SUCCESS };
  }
  // the record and event go down every level: the writes below read them at any depth, as at the first
  const next: UnwindLevelArgs = {
    structure: targetStructure ?? structure,
    tournamentRecord: params.tournamentRecord,
    targetData: nextTargetData,
    // its exit stands and only the winner it sent on is taken back: the walk follows that winner, not its loser
    winnerOnly: ownResultStands,
    matchUp: targetMatchUp,
    inContextDrawMatchUps,
    event: params.event,
    withdrawnSourceIds,
    appliedPolicies,
    drawDefinition,
    matchUpsMap,
    iteration,
  };
  let result = removeDoubleExit(next);
  if (result.error) return decorateResult({ result, stack });

  /**
   * NOTHING OF THIS CASCADE'S IS HERE, SO NOTHING OF THIS CASCADE'S COMES OUT.
   *
   * A matchUp whose provenance names only origins this clear is NOT withdrawing is an exit produced
   * by something still standing. Resetting it destroys a record that is still true, and the reset
   * below is unconditional: `getUnwoundState`'s final fallthrough returns `TO_BE_PLAYED` and drops
   * `retained` on the floor.
   *
   * The report, 2026-09-20, reading the reproduction: *"when the [...] DOUBLE_WALKOVER is removed the
   * provenance of the sideNumber: 1 matchUpStatus: WALKOVER is lost... that's the bug."*
   *
   * Measured on FIRST_MATCH_LOSER_CONSOLATION 8/8 (`nonRandom: 61`), clearing `Consolation|1|2`:
   *
   *     Consolation|3|1  before  WALKOVER      prov {1: … sourceMatchUpId: Consolation|1|1}
   *                      after   TO_BE_PLAYED  prov null
   *
   * `Consolation|1|1` is a DOUBLE_WALKOVER that this clear never touches. Its exit is still true and
   * still produced that walkover.
   *
   * THE ENGINE ALREADY CONTRADICTS ITSELF HERE, which is what makes the identity test the right
   * spelling rather than a new idea: in the same run `Consolation|2|2` KEEPS an entry from the very
   * same origin, because the BYE branch above retains by identity. One branch withdraws by identity
   * and the other blanks wholesale.
   *
   * This does NOT loosen the restriction the fallthrough exists for. That one is about entries the
   * SAME cascade wrote — `buildSideExitProvenance` stamps a convergence as a PAIR, so withdrawing
   * one side leaves a sibling that was written by the withdrawal rather than before it (measured: 10
   * cells across three draw types). Such a matchUp always carries at least one withdrawn entry, so
   * it fails the test below and reaches `getUnwoundState` exactly as before.
   */
  const carriesSomethingOfThisCascade = carriesWithdrawnOrigin(noContextTargetMatchUp, withdrawnSourceIds);
  const holdsProvenance = !!getSideExitProvenance({ matchUp: noContextTargetMatchUp });
  if (holdsProvenance && !carriesSomethingOfThisCascade) {
    pushGlobalLog({
      method: stack,
      color: 'brightyellow',
      decision: 'RETAIN_untouched_origin',
      matchUpId: targetMatchUp.matchUpId,
      keyColors,
    });
    return { ...SUCCESS };
  }

  const unwound = getUnwoundState({
    pairedPreviousDoubleExit,
    noContextTargetMatchUp,
    withdrawnSourceIds,
    drawDefinition,
    targetMatchUp,
  });

  const reopening = reopensUnscoredDecider(
    targetMatchUp,
    noContextTargetMatchUp,
    withdrawnSourceIds,
    unwound.matchUpStatus,
    sourceMatchUp,
  );
  if (reopening) omitUnsetResultFields(noContextTargetMatchUp);
  const removeScore = !pairedPreviousDoubleExit && !reopening;
  result = modifyMatchUpScore({
    ...params,
    retainedStatusCodes: { matchUpId: noContextTargetMatchUp.matchUpId },
    removeWinningSide: unwound.winningSide === undefined,
    matchUpId: targetMatchUp.matchUpId,
    matchUp: noContextTargetMatchUp,
    matchUpStatus: unwound.matchUpStatus,
    winningSide: unwound.winningSide,
    context: stack,
    removeScore,
    score: reopening ? undefined : { scoreStringSide1: '', scoreStringSide2: '' },
  });

  if (result.error) return decorateResult({ result, stack });

  // The write above goes through the `toBePlayed` fixture, which blanks `sideExitProvenance`. Its
  // `survivingProvenance` rescue puts back what the matchUp HELD, which still includes the entry
  // this unwind has just withdrawn — so the retained subset is stamped explicitly rather than
  // inferred from what survived the reset.
  if (unwound.provenance) setSideExitProvenance({ provenance: unwound.provenance, matchUp: noContextTargetMatchUp });

  // RE-DERIVED TO AN AWARDED SINGLE EXIT, the matchUp has nobody for a loser, and sends its loser seat the BYE forward
  // play gives it (the BYE an unfillable loser seat is sent). The convergence's claim on that BYE was withdrawn on the
  // way down, which left the BYE to go with it (census A1 wave 4, COMPASS 32/27 21034527:
  // `aDissolvedConvergenceSendsItsSingleExitsBye`).
  if (unwound.winningSide && isExit(unwound.matchUpStatus)) {
    const propagated = propagateUnfillableLoserBye({
      tournamentRecord: params.tournamentRecord,
      matchUpId: targetMatchUp.matchUpId,
      event: params.event,
      drawDefinition,
      matchUpsMap,
    });
    if (propagated?.error) return decorateResult({ result: propagated, stack });
  }

  return { ...SUCCESS };
}

/**
 * Does a drawPosition of this matchUp carry a BYE assignment?
 *
 * The positionAssignment is the DURABLE record; the matchUp's own `matchUpStatus` is not, because
 * by the time the unwind reaches here the cascade has already overwritten a BYE matchUp with the
 * exit it propagated (measured: `BYE` -> `WALKOVER` on apply). Asking the status therefore asks a
 * field the cascade has clobbered, while the assignment still says `bye: true`.
 *
 * This is the same rule `advanceWinner` applies when it places a matchUp:
 * `drawPositionIsBye || pairedDrawPositionIsBye ? BYE : TO_BE_PLAYED`.
 */
function targetDrawPositionIsBye({
  drawDefinition,
  noContextTargetMatchUp,
  targetMatchUp,
}: {
  drawDefinition: DrawDefinition;
  noContextTargetMatchUp?: MatchUp;
  targetMatchUp?: HydratedMatchUp;
}): boolean {
  const drawPositions = noContextTargetMatchUp?.drawPositions?.filter(Boolean) ?? [];
  // structureId comes from the IN-CONTEXT matchUp: a no-context matchUp does not carry one, and
  // reading it there silently yields undefined -> no structure -> a false negative.
  const structureId = targetMatchUp?.structureId;
  if (!drawPositions.length || !structureId) return false;

  const { structure: targetStructure } = findStructure({ drawDefinition, structureId });
  return !!positionAssignmentsOf(targetStructure)?.some(
    (assignment) => drawPositions.includes(assignment.drawPosition) && assignment.bye,
  );
}

/**
 * Take back the participant `targetMatchUp` advanced ACROSS A LINK into `nextWinnerMatchUp`.
 *
 * The same-structure branch of `conditionallyRemoveDrawPosition` finds that participant by
 * intersecting the two matchUps' drawPositions. That is only meaningful inside one structure: a
 * drawPosition is a number in ONE structure, and DOUBLE_ELIMINATION's Backdraw numbers from 1 as Main
 * does. Intersected across `Backdraw r4 --WINNER--> Main r4` it matched Backdraw 1 — a BYE — with
 * Main 1, the Main-draw winner, and removed the Main-draw winner from the Main final while unwinding
 * a Backdraw double walkover that had advanced nobody (census seed 9100555, WINNER_NOT_ADVANCED).
 *
 * Across a link the question is asked of IDENTITY: which participant assigned in targetMatchUp's
 * structure is also assigned in nextWinnerMatchUp's? `removeDirectedWinner` is then given the link,
 * so it locates them by their own position in the target structure.
 */
function removeLinkedWinner({
  inContextDrawMatchUps,
  nextWinnerMatchUp,
  winnerTargetLink,
  drawDefinition,
  targetMatchUp,
  matchUpsMap,
}: Pick<
  Parameters<typeof removeDirectedWinner>[0],
  'inContextDrawMatchUps' | 'winnerTargetLink' | 'drawDefinition' | 'matchUpsMap'
> & { nextWinnerMatchUp: HydratedMatchUp; targetMatchUp: HydratedMatchUp }) {
  if (!winnerTargetLink) return;
  const participantsIn = (matchUp: HydratedMatchUp) => {
    const { structure } = findStructure({ drawDefinition, structureId: matchUp.structureId });
    const positions = (matchUp.drawPositions ?? []).filter(Boolean);
    return (positionAssignmentsOf(structure) ?? [])
      .filter((assignment) => assignment.participantId && positions.includes(assignment.drawPosition))
      .map(({ participantId, drawPosition }) => ({ participantId, drawPosition }));
  };
  const nextParticipantIds = participantsIn(nextWinnerMatchUp).map(({ participantId }) => participantId);
  const advanced = participantsIn(targetMatchUp).find(({ participantId }) =>
    nextParticipantIds.includes(participantId),
  );
  if (!advanced) return;

  removeDirectedWinner({
    winningDrawPosition: advanced.drawPosition,
    winnerParticipantId: advanced.participantId,
    winnerMatchUp: nextWinnerMatchUp,
    inContextDrawMatchUps,
    winnerTargetLink,
    drawDefinition,
    matchUpsMap,
  });
}

/**
 * The state a matchUp must hold once this cascade has taken its origin back.
 *
 * Ordered, and the order is the whole content of the function:
 *
 *  1. **BYE wins outright.** A BYE-held drawPosition reverts to `BYE` whatever provenance survives —
 *     an attempt at this fix that tested provenance first turned a `BYE` into a `WALKOVER`, which
 *     `doubleExitUnwindRestoresBye` pins. The status field cannot answer "was this a BYE?" because
 *     the cascade being unwound has already overwritten it (measured: `BYE` -> `WALKOVER` on apply),
 *     so the durable `positionAssignment` is asked instead.
 *  2. **A still-live paired double exit keeps its produced exit** — unchanged, and checked before the
 *     assignment test because a BYE-held drawPosition legitimately carries a propagated exit while
 *     one is outstanding (measured: a Consolation matchUp reads `DEFAULTED` on a BYE drawPosition
 *     mid-cascade, and must stay that way).
 *  3. **RE-DERIVE from the origins that REMAIN.** This is the change. A convergence target can hold
 *     an origin carried by a DIFFERENT feeder, and that origin is still true; resetting the matchUp
 *     wholesale destroyed it, so a re-score of one feeder silently deleted the other feeder's fact
 *     and left an exit awarded to a slot nobody can fill. What remains is decided by IDENTITY —
 *     `sourceMatchUpId` against the ids this cascade has withdrawn — never by how the entry looks,
 *     and it is read from the NATIVE field alone, because the legacy array is deliberately not
 *     rewritten by a withdrawal and would answer "an origin survived" for a matchUp with none.
 *  4. **Nothing derived remains** — the matchUp reverts, exactly as before.
 *
 * Returns `provenance` only in case 3, and the caller writes it back: what survives the reset
 * downstream is what the matchUp HELD, which still includes the entry being withdrawn.
 */
function getUnwoundState({
  pairedPreviousDoubleExit,
  noContextTargetMatchUp,
  withdrawnSourceIds,
  drawDefinition,
  targetMatchUp,
}: {
  pairedPreviousDoubleExit: boolean;
  withdrawnSourceIds: Set<string>;
  drawDefinition: DrawDefinition;
  targetMatchUp: HydratedMatchUp;
  noContextTargetMatchUp: MatchUp;
}): { matchUpStatus: MatchUpStatusUnion; winningSide?: number; provenance?: SideExitProvenance } {
  // A BYE STAYS A BYE — the status is never re-derived — but the codes are. The cascade records a
  // produced exit on a BYE matchUp's side, and an unwind that left the status alone AND the codes
  // alone would keep an exit that no longer exists. Retaining by source identity is what keeps the
  // BYE's OWN origin (`{ previousMatchUpStatus: BYE, matchUpStatus: BYE }`, written by the bye
  // propagation, not by this cascade) while dropping the withdrawn one.
  //
  // ...but only while the exit opposite it stands. A BYE-origin entry is written as the PAIR of a produced exit meeting
  // the BYE (`buildSideExitProvenance` with a BYE paired status), and lives exactly as long as that exit: withdrawn with
  // it here, so the BYE matchUp reads as it did before the exit arrived (census A1 case 22, FEED_IN_CHAMPIONSHIP 16/11
  // 20532286: `Consolation|2|2`'s double walkover entered and cleared left `Consolation|3|1` a BYE holding the BYE
  // origin and nothing opposite). Provenance "records where each side came from" (exit-propagation.md): the pair
  // explained an exit meeting the BYE, and with no exit there is nothing for it to explain.
  const stored = getSideExitProvenance({ matchUp: noContextTargetMatchUp });
  const current = currentSideReceipts(noContextTargetMatchUp, targetMatchUp, drawDefinition);
  const retained = retainForeignProvenance(stored, withdrawnSourceIds);
  const onCurrentSides = current === stored ? retained : retainForeignProvenance(current, withdrawnSourceIds);
  const keyOfSide = (side: number) => currentReceiptKey(noContextTargetMatchUp, targetMatchUp, drawDefinition, side);
  if (noContextTargetMatchUp.matchUpStatus === BYE) {
    return {
      matchUpStatus: BYE,
      provenance: retainByeOriginsBesideExits(retained, current, withdrawnSourceIds, keyOfSide),
    };
  }
  if (pairedPreviousDoubleExit) {
    // The STATUS here is unchanged — a still-live paired double exit keeps its produced exit — but
    // the provenance that describes it is carried through rather than blanked. Writing
    // `matchUpStatusCodes: []` onto a matchUp that is still an exit is the residue the rule
    // forbids: "RE-DERIVE the codes on unwind from the current upstream state instead of writing
    // []". See `knownFailures.ts`, DOUBLE_EXIT_STATUS_CODES_RESIDUE.
    //
    // The label is the KEPT exit's, read from what it retains: a mixed convergence is stored as a DOUBLE_WALKOVER
    // (the weaker claim), so reading the stored status relabelled a DOUBLE_DEFAULT's produced DEFAULTED as a WALKOVER
    // once the walkover side was withdrawn (seed 20521366, COMPASS 32/27: `East|2|4`). The stored status
    // decides only where nothing is retained.
    const status = noContextTargetMatchUp.matchUpStatus;
    const kept = deriveExitStateFromProvenance(onCurrentSides)?.matchUpStatus;
    const fallback = status === DOUBLE_DEFAULT || status === DEFAULTED ? DEFAULTED : WALKOVER;
    return { matchUpStatus: kept && isExit(kept) ? kept : fallback, provenance: retained };
  }
  if (targetDrawPositionIsBye({ drawDefinition, noContextTargetMatchUp, targetMatchUp })) {
    return {
      matchUpStatus: BYE,
      provenance: retainByeOriginsBesideExits(retained, current, withdrawnSourceIds, keyOfSide),
    };
  }

  // ONLY a matchUp being reset FROM a double exit can have an origin left standing, and that
  // restriction is load-bearing rather than cautious.
  //
  // A double exit is the one shape in which TWO origins are simultaneously true, so it is the only
  // shape where withdrawing one of them leaves one behind. Everywhere else, provenance on the
  // matchUp names origins the SAME cascade has just written: `buildSideExitProvenance` stamps a
  // convergence as a pair, source and paired-previous together, and it does so when the convergence
  // forms — which can be long after the paired-previous matchUp itself became an exit. Measured on
  // MODIFIED_FEED_IN_CHAMPIONSHIP 8/8: applying a DOUBLE_WALKOVER at `Consolation|1|2` stamps
  // `Consolation|2|2` on BOTH sides, one of them naming a `Consolation|1|1` that had been a double
  // exit since before the apply. That entry is not older than the withdrawal — it was written by it
  // — and retaining it turned an undecided matchUp into a `WALKOVER` on the CLEAR, in 10 cells
  // across three draw types.
  //
  // The paired-previous relation itself cannot separate the two cases: in the reproduction this
  // change exists for, the surviving origin's source IS the paired previous of the withdrawn
  // matchUp. What separates them is the shape being taken apart.
  if (isDoubleExit(noContextTargetMatchUp?.matchUpStatus)) {
    const rederived = deriveExitStateFromProvenance(
      onCurrentSides,
      seatedIn({ drawDefinition, structureId: targetMatchUp.structureId, matchUp: noContextTargetMatchUp }),
    );
    if (rederived) return { ...rederived, provenance: retained };
  }

  return { matchUpStatus: TO_BE_PLAYED };
}

/** a BYE's own origin: the pair a produced exit meeting the BYE writes opposite itself */
function isByeOrigin(entry?: SideExitProvenanceEntry): boolean {
  return entry?.matchUpStatus === BYE && entry?.previousMatchUpStatus === BYE;
}

/** `retainForeignProvenance`, and a BYE origin goes with the exit opposite it when that exit is withdrawn */
function retainByeOriginsBesideExits(
  retained: SideExitProvenance | undefined,
  current: SideExitProvenance | undefined,
  withdrawnSourceIds: Set<string>,
  keyOfSide: (side: number) => string | undefined,
): SideExitProvenance | undefined {
  if (!retained || !current) return retained;
  const kept = { ...retained };
  for (const side of [1, 2]) {
    const exit = current[3 - side];
    const bye = current[side];
    if (!isByeOrigin(bye) || !exit?.sourceMatchUpId || !withdrawnSourceIds.has(exit.sourceMatchUpId)) continue;
    if (!carriedExitStatus(exit)) continue;
    // Only the BYE resolved to this side is paired with the withdrawn exit. Preserve every unresolved receipt.
    const key = keyOfSide(side);
    if (key) delete kept[key];
  }
  return Object.keys(kept).length ? kept : undefined;
}

/**
 * Did the exit `sourceMatchUpId` sent to `targetMatchUpId` leave over the LOSER link?
 *
 * The first hop decides: from the source's loser target, follow winner targets (a BYE holder sends a held exit on
 * along them) until the target is reached or the walk runs out. A produced exit's first hop is the winner link, so
 * this walk never meets it.
 */
export function arrivedOverLoserLink({
  inContextDrawMatchUps,
  targetMatchUpId,
  sourceMatchUpId,
  drawDefinition,
}: {
  inContextDrawMatchUps: HydratedMatchUp[];
  drawDefinition: DrawDefinition;
  targetMatchUpId: string;
  sourceMatchUpId: string;
}): boolean {
  const targetsOf = (matchUpId: string) =>
    positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId }).targetMatchUps;
  const sourceTargets = targetsOf(sourceMatchUpId);
  // PROTOTYPE (census A1 int2 dpws): the target IS the source's winner target, so the exit's first hop was the winner
  // link. A DOUBLE_ELIMINATION Main final's loser path runs through the Backdraw and back to `Main|4|1` by winner links,
  // so the walk below also reaches it, and read the produced exit as one carried down the loser link.
  if (sourceTargets?.winnerMatchUp?.matchUpId === targetMatchUpId) return false;
  const visited = new Set<string>();
  let next = sourceTargets?.loserMatchUp;
  while (next && !visited.has(next.matchUpId)) {
    if (next.matchUpId === targetMatchUpId) return true;
    visited.add(next.matchUpId);
    next = targetsOf(next.matchUpId)?.winnerMatchUp;
  }
  return false;
}

/**
 * A marked BYE on the loser target that is a STANDING `FIRST_MATCHUP` reservation is not this double exit's to take back.
 *
 * `propagateConsolationBye` marks its reservation `byeFromPropagation` so that its own withdrawal can recognise it, and
 * the marker reads the same here as a BYE this cascade placed. The reservation is placed once both first-round feeders
 * have produced a scored win, before the round-2 matchUp holds any result, and nothing the double exit does changes
 * those feeders. Unwound, it was removed regardless, and `reconcileConsolationReservations` does not put it back
 * beside a standing exit: an FMLC `Main|2|2` re-entered from DOUBLE_DEFAULT to DOUBLE_WALKOVER left `Consolation|2|2`
 * waiting on a fed seat nobody can fill (census 20163074, FIRST_MATCH_LOSER_CONSOLATION 8/8, propagation off).
 */
function reservationStands({
  loserTargetLink,
  params,
}: {
  params: { inContextDrawMatchUps?: HydratedMatchUp[]; matchUpsMap: MatchUpsMap; matchUp: MatchUp };
  loserTargetLink?: DrawLink;
}): boolean {
  if (loserTargetLink?.linkCondition !== FIRST_MATCHUP) return false;
  const { inContextDrawMatchUps, matchUpsMap, matchUp } = params;
  const inContextMatchUp = inContextDrawMatchUps?.find((candidate) => candidate.matchUpId === matchUp.matchUpId);
  const drawPositions = (inContextMatchUp?.drawPositions ?? []).filter(Boolean);
  if (drawPositions.length !== 2 || !inContextMatchUp?.structureId) return false;
  return firstRoundFeedersWon({ structureId: inContextMatchUp.structureId, drawPositions, matchUpsMap });
}

/**
 * The `byeFromPropagation` marker on the loser target's positionAssignment.
 *
 * Returns undefined both when the drawPosition carries no BYE and when the BYE carries no marker;
 * the caller treats those alike, since neither is a positive statement that this cascade placed it.
 */
function findPropagatedBye({
  drawDefinition,
  loserMatchUp,
  loserTargetDrawPosition,
}: {
  drawDefinition: DrawDefinition;
  loserMatchUp?: HydratedMatchUp;
  loserTargetDrawPosition?: number;
}): boolean | undefined {
  if (!loserMatchUp?.structureId || loserTargetDrawPosition === undefined) return undefined;
  const { structure } = findStructure({ drawDefinition, structureId: loserMatchUp.structureId });
  const assignment = positionAssignmentsOf(structure)?.find(
    (candidate) => candidate.drawPosition === loserTargetDrawPosition,
  );
  return assignment?.bye ? assignment.byeFromPropagation : undefined;
}
