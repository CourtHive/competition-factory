import { isActiveMatchUp } from '@Query/matchUp/activeMatchUp';
import { unplayedLine } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { hasEarnedResult, standingMatchUp } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { addFinishingRounds } from '@Query/structure/addFinishingRounds';
import { byeMatchUpsHoldingResults } from '@Mutate/matchUps/matchUpStatus/reconcileByeResults';
import { exitScoreLines, teamDecisionStands } from '@Query/matchUps/exitScoreLines';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { callStatusReasons } from '@Mutate/matchUps/matchUpStatus/sideStatusCodes';
import { takeAdmittedCarry, withPendingCarry, withdrawsEarlierCarry, type CarrySource } from './plan/pendingCarry';
import { obsoleteOpponentExit, settledWinnerReentry, standingWinnerClaims } from './plan/settledWinnerReentry';
import { carriedExitStatus, exitCarriedFrom, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import {
  collapseDoubleExitStatus,
  deriveExitStateFromProvenance,
} from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { relabelFeed, relabelsDoubleExit, relabelledAward, retainedReservation } from './plan/relabelDoubleExit';
import { linkedByeOps } from './plan/reservationSettle';
import { notesReason, scheduleOps, scheduleReason, schedulesUnplayed } from './plan/schedulePlan';
import { producedRelayAfterOps, unwoundOps, unwoundPath, unwoundView } from './plan/unwindPath';
import { standaloneBareWinnerOps, standaloneCarriedWinnerOps } from './plan/standaloneIndirect';
import { linkedRoundResults, releaseUnearnedSeats } from './plan/linkedRoundResults';
import {
  directedPath,
  removeClaims,
  waitingOnSameFeeder,
  reopensPlay,
  supersededLoss,
  vacantAward,
  withdrawnClaims,
} from './plan/withdrawal';
import { producedExitOps, producedReason, staysInGroup } from './plan/producedConvergence';
import { positionAssignmentsOf, matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { retainedCarriedAwardOps, terminalOccupiedWinnerOps } from './plan/terminalAward';
import { needsTallyWithdrawal, unadvancedDoubleExit } from './plan/unadvancedDoubleExit';
import { qualifyingArrival, qualifyingDoubleExit } from './plan/qualifyingArrival';
import { feederReceiptKey, hasPositionalReceipts } from '@Helpers/drawTopology/feederReceipts';
import { linkedLoserTarget, linkedDepartureSeat } from './plan/linkedWinner';
import { heldExitSentOps, keepHeldScoredTime } from './plan/heldExitSentOn';
import { reportClearedLine, reportStandingsLinks } from './plan/standings';
import { autoCalcWrite, resultOps, writtenScore } from './plan/resultOps';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { planDirection, relabelledLoserElsewhere } from './direction';
import { relabelKeepsReservation } from './plan/standingReservation';
import { doubleExitSeatOps, keptOutByeChain, firstMatchReservationOps } from './plan/byeChain';
import { waitsForOtherLoser, entersCarriedLoss, pendingExitOps, unawardedExit } from './plan/pendingExit';
import { reservePendingSeat, restoredReservation } from './plan/restoredReservation';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { changedCarriedExit } from './plan/changedCarriedExit';
import { enteredFrom, heldByEnteredResult } from './plan/heldByEnteredResult';
import { isAnyExit, isDoubleExit } from '@Validators/isExit';
import { awardeePlayedOn } from './plan/unchangedExitClaims';
import { convergedReason } from './plan/carriedConvergence';
import { newlyCarriedLoss } from './plan/newlyCarriedLoss';
import { replacementAfterExit } from './plan/replacedExit';
import { firstLossAfterSwap, openSwap, swappedFeed, withdrawFreePass } from './plan/swappedFeed';
import { groupTally, writtenLine } from './plan/tallyOps';
import { plansSourceReceipt } from './plan/sourceReceipt';
import { firstLossFeed, loserReservedBye, unnamedLoserBye } from './plan/firstMatchBye';
import { heldLoserByeClaims } from './plan/heldLoserBye';
import { withFinishingOrder } from './finishingOrderOps';
import { clearedMeeting } from './plan/clearedMeeting';
import { pairedCarriers } from './plan/pairedCarriers';
import { claimAssignment, claimEdges, earnedWhenOpen, holdsPosition } from './plan/placementClaims';
import { noScoreSubmitted } from './noScoreSubmitted';
import {
  dissolvedConvergence,
  enteredPastConvergence,
  publishedReentry,
  publishedRemoval,
} from './plan/dissolvedConvergence';
import {
  awardedLoserOps,
  carriedReason,
  crossingCarryOps,
  heldByeCarryWithdrawal,
  correctHeldCarry,
  retainedByeCarry,
} from './plan/carriedExit';
import {
  APPLY_VALUES,
  CLEAR_SCORE,
  DOUBLE_EXIT,
  LINE_SCORE,
  REMOVE_DIRECTED,
  RESULT_TO_DOUBLE_EXIT,
  SINGLE_EXITS,
  bareResultRequest,
  exitWriteIsV1s,
  changesWinner,
  deciderSeats,
  directsElsewhere,
  propagatesSingleExit,
  isSettleWrite,
  indexed,
  teamWaits,
  calledOffTeamWaits,
  calledOffArrival,
  unplacedDoubleExit,
  openSource,
  loserByeArrival,
  heldByeLoser,
  reentersWinner,
  relabelsWhereWinnerStands,
  satisfiedDoubleExit,
  openWinnerTarget,
  seatBye,
  scoreless,
  sideDrawPosition,
  storedLoserId,
  structureStamps,
  positionsOf,
  winnerStandsPastUndecided,
  feedsOnStandings,
} from './plan/planShared';
import {
  givenWinnerReason,
  retainedRelayDirection,
  unwoundArrivalOps,
  unwoundCarriedFor,
  unwoundConvergedFor,
  unwoundKeptOutOps,
  unwoundThrough,
  withdrawnCarryThrough,
} from './plan/givenWinner';
import {
  carriedDualLanding,
  clearedLineOps,
  clearedTallyLines,
  departedLineUpOps,
  reopenTeamAward,
  reopenedWinnerSides,
  decidedAfterWithdrawal,
  carriedByeDualSides,
  confirmedWinnerLineUp,
  arrivedLineUpOps,
  calledOffPointsOps,
  recordsLineAlone,
  dualLineUpOps,
  seatedLineUp,
  initialRelayLineUpOps,
  dualTallyOps,
  lineValidToScore,
  lineUpCarry,
  withKeptLineUps,
  winnerAssignmentLineUps,
  deciderLineUpOps,
  loserLineUpBeyond,
  loserLineUpCarry,
  quietOnwardLineUps,
  teamReason,
} from './plan/teamPlan';
import {
  applyValuesReason,
  awaitsLoserSelection,
  clearedSingleExit,
  correctedSingleExit,
  relabelledExit,
  changedWinnerReason,
  directionReason,
  bareTeamNotPlayed,
  scoredTeamNotPlayed,
  localReason,
  localUnplayedSet,
  reenteredReason,
  removalReason,
  swapReason,
} from './plan/directionReasons';
import {
  clearedLoserByes,
  deciderSettleOps,
  refreshedArrivalOps,
  refreshWinnerReceipts,
  linkedArrivalOps,
  linkedWinnerStamp,
  producedLoserArrivalOps,
  arrivalReturnOps,
  emptyScore,
  planDoubleExitArrivals,
  priorExitArrivals,
  planWinnerArrivals,
  remainingExitArrival,
  repeatedLoserArrival,
  seatedDecider,
  strandedDoubleExit,
  placedDirection,
  removalOps,
  removedOps,
  replacedLoserOps,
  swapOps,
  waitingLoserOps,
  winnerPlacementOps,
} from './plan/directionOps';

// constants and types
import type { DrawDefinition, MatchUpStatusUnion, Score } from '@Types/tournamentTypes';
import { DOUBLE_ELIMINATION, LOSER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from './ops';
import {
  ABANDONED,
  AWAITING_RESULT,
  CANCELLED,
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DEFAULTED,
  INCOMPLETE,
  IN_PROGRESS,
  NOT_PLAYED,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import type {
  AbstainReason,
  DirectionPlan,
  DualCall,
  ExitReasonArgs,
  MatchUpWrite,
  OutcomePlan,
  OutcomeView,
  PlanArgs,
  SeatObligation,
} from './types';

/**
 * The outcome pipeline, v2: `planOutcome`, the plan as ops behind a fail-closed allowlist (executor plan § 3.7).
 *
 * A plan is COMPLETE only when every write the call makes is an op v2 holds. Otherwise `planOutcome` ABSTAINS, naming
 * why, and the call stays v1's whole (fail-closed). Planning writes nothing: a complete plan is shadow-applied in
 * `differential` and compared with what v1 wrote (`shadow.ts`). The allowlist grows by slice; each reason below is a
 * shape a later slice takes on, and the abstention tally (`abstain:<reason>`) is the work list.
 *
 * holds two shapes, both without an exit, without anything the score write clears or attributes, and without a
 * tally:
 *  - the LOCAL write: the matchUp's own result is the only write, with no winner before or after;
 *  - the FIRST DIRECTION: a played result naming a winner where none stood, whose only consequence is the winner's
 *    drawPosition in the next matchUp of the same structure (no loser link, nothing waiting there to send them on).
 */

const HELD_LOSER = 'held-loser';
const ONLY_SCORE = 'only-score';

const openOrDoubleExit = (matchUpStatus?: MatchUpStatusUnion) =>
  matchUpStatus === TO_BE_PLAYED || matchUpStatus === IN_PROGRESS || isDoubleExit(matchUpStatus);

/**
 * A lucky draw's double exit produces no downstream entrant (`doubleExitAdvancement`). A line sends nobody on in any draw.
 */
const luckyDoubleExit = ({ view, request }: Pick<PlanArgs, 'view' | 'request'>): boolean =>
  !!view.draw.luckyBased &&
  !view.line &&
  (isDoubleExit(request.matchUpStatus) || isDoubleExit(view.existing.matchUpStatus));

const unstampedTeamExit = ({ view, request, route }: Pick<PlanArgs, 'view' | 'request' | 'route'>): boolean =>
  !!(view.isTeam || view.line) && satisfiedDoubleExit(view, request, route) && !view.existing.scoredTime;

function openForSingleExit({ view, direction }: ExitReasonArgs): boolean {
  const { matchUpStatus, winningSide } = view.existing;
  if (winningSide) return false;
  if (matchUpStatus === TO_BE_PLAYED) return true;
  // a team match drawn in a round robin
  if (matchUpStatus === COMPLETED && view.group) return true;
  if (matchUpStatus !== IN_PROGRESS && matchUpStatus !== ABANDONED) return false;
  // A loser kept out of a FIRST_MATCHUP feed leaves a BYE. Sending the opponent through it can
  // delete an undefined winningSide left by a correction, which the planned advance preserves.
  const loser = direction?.loser;
  return !(loser?.bye && !loser.arrives && view.targets.loserTargetSeat?.opponentHeld);
}

type Relabel = { kind: 'linked-relabel'; refresh: OutcomeOp[] };

function relabelDecision(args: ExitReasonArgs): AbstainReason | Relabel | undefined {
  const mode = relabelledExit(args);
  if (!mode) return 'exit';
  const refresh = refreshedArrivalOps(args);
  if (!refresh) return 'exit';
  return mode === 'project' ? { kind: 'linked-relabel', refresh } : undefined;
}

// Project the arrival again if the waiting player has since completed
// their match. Two exits no longer meet in that seat.
function supersededArrival({ view, drawDefinition, direction }: ExitReasonArgs) {
  const loser = direction?.loser;
  if (!loser?.converged) return;
  const match = indexed(view, loser.matchUpId);
  const { inContextDrawMatchUps } = view;
  return (
    match &&
    drawDefinition &&
    inContextDrawMatchUps &&
    supersededLoss({ drawDefinition, inContextDrawMatchUps }, view, match)
  );
}

// A retirement supplied without a winner keeps the completed
// match's winner and points. Neither player is directed again.
function retirementInPlace({ route, view, request }: ExitReasonArgs) {
  return (
    route === ONLY_SCORE &&
    !view.isTeam &&
    !view.line &&
    view.existing.matchUpStatus === COMPLETED &&
    request.matchUpStatus === RETIRED &&
    !propagatesSingleExit(request)
  );
}

function keepsWinnerInPlace(args: ExitReasonArgs) {
  const { route, write, view } = args;
  return (
    (route === APPLY_VALUES || retirementInPlace(args)) &&
    !!write?.winningSide &&
    write.winningSide === view.existing.winningSide
  );
}

function exitReason(args: ExitReasonArgs): AbstainReason | SeatObligation | Relabel | undefined {
  const { request, view, route, write, direction } = args;
  const { existing } = view;
  // A non-propagating completion can leave a carried origin beside a BYE; the next correction still owes it.
  if (retainedByeCarry(args)) return relabelDecision(args);
  if (!isAnyExit(request.matchUpStatus) && !isAnyExit(existing.matchUpStatus) && !isAnyExit(write?.matchUpStatus))
    return undefined;
  if (seatedDecider(args)) return undefined;
  if (route === DOUBLE_EXIT)
    return producedReason(view, request, direction, write, {
      drawDefinition: args.drawDefinition,
      landing: args.landing,
    });
  if (satisfiedDoubleExit(view, request, route)) return undefined;
  // a line's double exit sent nobody anywhere
  if (route === 'winner' && isDoubleExit(existing.matchUpStatus))
    return view.line ? undefined : givenWinnerReason(args);
  if (route === CLEAR_SCORE && isDoubleExit(existing.matchUpStatus))
    return write?.matchUpStatus === TO_BE_PLAYED &&
      !direction &&
      unwoundPath(view, request.matchUpId, args.drawDefinition, true, true)
      ? undefined
      : 'exit';
  // a line's own exit is written where it stands, whatever its dual has directed
  if (view.line && route === APPLY_VALUES) return undefined;
  if (clearedSingleExit(view, route, write)) return undefined;
  if (correctedSingleExit(args)) return undefined;
  if (route === APPLY_VALUES || route === 'swap' || retirementInPlace(args)) return relabelDecision(args);
  // a TEAM line's own single exit: the line directs nothing of the draw's; v1 writes it as a line result, and what
  // it does to the dual is the dual's own call (`decidingLineOps`, `undecidingLineOps`)
  if (view.line) return undefined;
  if (route !== 'winner' || !write?.winningSide || !SINGLE_EXITS.has(write.matchUpStatus)) return 'exit';
  if (request.matchUpStatus !== write.matchUpStatus) return 'exit';
  if (!openForSingleExit(args)) return 'exit';
  if (exitWriteIsV1s(request, write)) return 'exit';
  const loser = direction?.loser;
  // a final's exit that does not propagate is directed into its Decider as a played result is (BATCH 1, A2); one that
  // would propagate puts every settle pass in reach (`predictSettleWork`), and stays v1's
  if (directsElsewhere(direction) && (propagatesSingleExit(request) || !deciderSeats(view, write, direction)))
    return 'exit';
  if (loser?.carriedPast || loser?.withdrawn || supersededArrival(args)) return 'exit';
  if (loser?.converged) return convergedReason(view, request, write, loser, undefined, args.drawDefinition);
  if (loser?.exit) return carriedReason(view, write);
  return undefined;
}

function projectsBothExits({ route, direction, view }: PlanArgs) {
  return route === DOUBLE_EXIT && !!direction?.converged && !view.draw.propagatesByeOnDoubleExit;
}

function plannedExitReason(args: PlanArgs): ReturnType<typeof exitReason> {
  const { view, request, route } = args;
  // With both links in play, project the pair together before choosing the landing's result.
  if (projectsBothExits(args) && (view.targets.loserLink || view.targets.loserMatchUpId)) return 'exit';
  if (!luckyDoubleExit(args)) return exitReason(args);
  // No entrant to withdraw. A new winner still needs replacedResult to settle any waiting award.
  // Clearing the codes with it changes nothing: they leave with the exit.
  const { statusReasons, ...cleared } = request;
  const plain = statusReasons?.input.submitted ? request : cleared;
  if (route === CLEAR_SCORE && !view.line && !args.direction && clearsToPlay(plain, args.write)) return undefined;
  // the points played go with the exit, and change nothing else
  if (view.line || !bareResultRequest({ ...request, score: undefined })) return 'exit';
  if (satisfiedDoubleExit(view, request, route)) return undefined;
  // A lucky draw advances nobody on a double exit. This includes changing the exit and
  // scoring it on the open match left by a removal. Giving the match a winner still owes direction.
  const doubleExitOnly =
    route === DOUBLE_EXIT &&
    openOrDoubleExit(view.existing.matchUpStatus) &&
    !view.existing.winningSide &&
    !request.winningSide &&
    isDoubleExit(request.matchUpStatus) &&
    !args.direction &&
    ((!view.targets.loserMatchUpId && !view.targets.loserLink) || view.targets.loserTargetSeat?.free) &&
    !view.targets.byeTarget;
  return doubleExitOnly ? undefined : 'exit';
}

/**
 * Shapes the factory never makes, which a record converted from elsewhere may hold (record soak 2026-11-18): the call is
 * v1's whole there, read off its write on a copy.
 */
function convertedShapeReason({ request, view, write, route }: PlanArgs): AbstainReason | undefined {
  // a relabel whose loser does not stand where their link sends them: v1 settles them where they stand, or seats them
  if (route === APPLY_VALUES && relabelledLoserElsewhere(request, view)) return 'loser';
  // a winner taken away or changed, who stands beyond an undecided next matchUp: v1's removal reaches every later round
  const takenBack = !!view.existing.winningSide && write?.winningSide !== view.existing.winningSide;
  return takenBack && !view.line && winnerStandsPastUndecided(view) ? 'winner' : undefined;
}

type ArrivalProgram = { kind: 'winner-arrivals'; ops: OutcomeOp[] } | { kind: 'qualification'; ops: OutcomeOp[] };

/** A stored winner this call takes away. In a group no direction goes with them. */
function heldWinner(args: PlanArgs): AbstainReason | ArrivalProgram | undefined {
  const { route, view } = args;
  // An unfinished score withdraws the qualifier just like a clear, but
  // the source retains the points already played.
  if (route === 'existing-winner-removed' && view.targets.qualifierRound) return qualifyingArrival(args) ?? 'winner';
  if (
    route === APPLY_VALUES &&
    !view.isTeam &&
    staysInGroup(view) &&
    args.write?.matchUpStatus === COMPLETED &&
    args.write.removesWinningSide
  )
    return undefined;
  return route === DOUBLE_EXIT && staysInGroup(view) ? undefined : 'winner';
}

function abstainReason(args: PlanArgs): AbstainReason | ArrivalProgram | SeatObligation | Relabel | undefined {
  const { request, view, write, direction } = args;
  const team = teamReason(args);
  if (team) return team;
  const converted = convertedShapeReason(args);
  if (converted) return converted;
  if (scheduleReason(args)) return 'schedule';
  if (notesReason(request)) return 'notes';
  // planWithReasons already tried this result without the submitted reasons.
  // Reasons describe a placement. They cannot make a failed placement possible.
  if (request.statusReasons?.input.submitted) return 'status-codes';
  if (view.line?.autoCalcDisabled || recordsLineAlone(view)) return undefined;
  // a TEAM line's double exit (`only-score`), written as it stands: it directs nothing of its own, its targets being
  // its dual's, and its dual is tallied without it.
  if (view.line && isDoubleExit(request.matchUpStatus)) return undefined;
  if (!request.winningSide && unawardedExit(args)) return undefined;
  if (unstampedTeamExit(args)) return 'exit';
  const exit = qualifyingDoubleExit(args) ?? plannedExitReason(args);
  if (typeof exit === 'string' || exit?.kind === 'qualification') return exit;
  if (satisfiedDoubleExit(view, request, args.route)) return undefined;
  // a score changed beneath an active downstream keeps its winner and re-directs nothing (`apply-values`)
  const sameWinner = keepsWinnerInPlace(args);
  // the same winner entered again with nothing downstream active, re-directed where they already stand
  const reentered = reentersWinner(view, args.route, write);
  // another winner with nothing downstream active: the old direction taken back, the new one made
  const changing = changesWinner(view, args.route, write);
  // a swap, the two participants' paths exchanged in their structure
  const swapping = args.route === 'swap';
  // a decided result cleared while its downstream is untouched takes back what it directed (`remove-directed`)
  const removing = args.route === REMOVE_DIRECTED && !!view.existing.winningSide && !write?.winningSide;
  if ((removing || changing) && feedsOnStandings(view) && !args.outerDual) return 'link';
  // a TEAM line directs nothing, its targets being its dual's: its result removed or corrected takes back and re-enters
  // nothing (no re-entered or changed winner), its dual's tally re-read (`teamReason`)
  if (removing) {
    // A replacement's private clear has no step of its own. It must
    // prove the whole replacement, including any new loser placement.
    const waiting = args.step && !direction && awaitsLoserSelection(view);
    const removal = view.line || waiting ? undefined : removalReason(view, direction, carryOf(args), true);
    if (removal) return arrivalDecision(args, removal);
  } else if (view.existing.winningSide && !view.line && !sameWinner && !reentered && !changing && !swapping)
    return heldWinner(args);
  const shape = shapeReason(args, { sameWinner, reentered, changing, swapping });
  if (shape) return arrivalDecision(args, shape);
  if ((view.existing.hasSideExitProvenance || view.existing.carriedExit) && !plansSourceReceipt(args))
    return 'provenance';
  // a round robin group's tally is planned (`setParticipantResults`; a TEAM group's); an ad hoc or lucky tally
  // that `view.group` does not hold is not yet
  if (view.draw.tallied && !view.group) return 'tallied';
  return exit;
}

function arrivalDecision(args: PlanArgs, shape: AbstainReason): AbstainReason | ArrivalProgram {
  const qualifier = shape === 'link' || (shape === 'route' && args.route !== REMOVE_DIRECTED);
  if (qualifier && args.view.targets.qualifierRound) return qualifyingArrival(args) ?? shape;
  if (shape !== 'cascade' || args.route !== 'winner') return shape;
  const ops = planWinnerArrivals(args);
  return ops ? { kind: 'winner-arrivals', ops } : shape;
}

/** the reason the call's own shape is not planned, by the shape `abstainReason` found it to be */
function shapeReason(
  args: PlanArgs,
  shape: { sameWinner: boolean; reentered: boolean; changing: boolean; swapping: boolean },
): AbstainReason | undefined {
  const { request, view, write, direction } = args;
  // Calling off the last line can decide a dual without awarding the line.
  if (view.line?.teamsSeated && args.dual && args.route === 'winner' && !request.winningSide && unplayedLine(request))
    return;
  if (shape.sameWinner) return applyValuesReason(args);
  if (shape.reentered) {
    const reason = reenteredReason(args);
    return reason === 'cascade' && settledWinnerReentry(args) ? undefined : reason;
  }
  if (shape.changing) return changedWinnerReason(view, write, direction, carryOf(args));
  if (shape.swapping) return swapReason(view, write);
  // a double exit's produced exit, vetted by `producedReason`
  if (args.route === DOUBLE_EXIT) return undefined;
  const directing = !!(request.winningSide || write?.winningSide || direction);
  return directing ? directionReason(args) : localReason(args);
}

/**
 * The ops of a complete plan for `request`, or the reason there is none. `write` and `direction` are what `planWrite`
 * and `planDirection` already decided; this re-states a complete one as ops and adds the stamps (F2 (i): the matchUp,
 * its structure and the draw, each once).
 */
/**
 * a decided result turned into a double exit (the `completed-to-double-exit` route). v1 takes back what the result
 * directed (`removeDirectedParticipants`: the winner's position out of the next matchUp, the loser out of the seat their
 * link fed), then writes the double exit and advances it as a fresh one. So the plan is the removal, planned on the draw
 * as the call found it (`resultRemovalReason`), then the double exit, planned on the draw as the removal leaves it: the
 * removal and the matchUp left with no result are folded into the working view, which is read again (`rebuild`), and the
 * double exit is planned there as on a matchUp holding no result. The write is the route's own: a DOUBLE_WALKOVER blanks
 * the score, a DOUBLE_DEFAULT keeps it.
 */
function resultToDoubleExit(args: PlanArgs): OutcomePlan {
  const { view, request, rebuild } = args;
  if (staysInGroup(view)) return planOps({ ...args, route: DOUBLE_EXIT });
  const carry = carryOf(args);
  const removing = resultRemovalReason(view, carry);
  if (
    removing === 'loser' &&
    view.drawType === DOUBLE_ELIMINATION &&
    !view.draw.propagatesByeOnDoubleExit &&
    view.targets.winnerMatchUpId &&
    view.targets.winnerMatchUpId === view.targets.loserMatchUpId &&
    !view.activeDownstream
  )
    return redirectedResult(args, removing) ?? { abstain: removing };
  if (removing) return { abstain: removing };
  // C27: a carry the result left pending is withdrawn first, as v1's removal withdraws it
  const removed = withPendingCarry(view, carry, () => removalOps(view, request.matchUpId), {
    reproduced: true,
  });
  // This route performs its own REMOVE_DIRECTED step. Read each departing team's side
  // while its position is still held, before rebuilding the draw for the double exit.
  const departing =
    view.isTeam && args.drawDefinition
      ? departedLineUpOps({ ...args, route: REMOVE_DIRECTED }, args.drawDefinition, removed)
      : [];
  const removal = departing.length ? [...departing, ...removed] : removed;
  const undecided: OutcomeOp = {
    op: 'setMatchUpResult',
    matchUpId: request.matchUpId as string,
    matchUpStatus: TO_BE_PLAYED,
  };
  const after = rebuild?.([...removal, undecided], DOUBLE_EXIT);
  if (!after) return { abstain: 'exit' };
  const next: PlanArgs = {
    ...args,
    view: after.view,
    direction: after.direction,
    route: DOUBLE_EXIT,
    project: args.project ? (prefix) => args.project?.([...removal, undecided, ...prefix]) : undefined,
  };
  const original = planOps(next);
  const produced = original.abstain === 'exit' ? (reenterPaths(next, removal) ?? original) : original;
  if (!produced.ops) return produced;
  // When the vacancy becomes a BYE the BYE writer names the dual's keyed notice.
  for (const op of departing) {
    if (
      op.op === 'setSideLineUp' &&
      produced.ops.some((next) => next.op === 'setMatchUpBye' && next.matchUpId === op.matchUpId)
    )
      op.quiet = true;
  }
  // C21: the BYE entry's removal writes are placed after the source result, as v1 announces them. C28: so are those
  // of the entry a carry was withdrawn from as it passed the BYE (`heldByeCarryWithdrawal`)
  const held =
    heldByeLoser(view) ??
    (heldByeCarryWithdrawal(view, request.matchUpId)
      ? { entry: indexed(view, view.targets.loserMatchUpId) }
      : undefined);
  const entryId = held?.entry?.matchUpId;
  if (entryId) {
    const ownResult = produced.ops.findIndex(
      (op) => op.op === 'setMatchUpResult' && op.matchUpId === request.matchUpId,
    );
    const ownStamp = produced.ops.findIndex(
      (op, index) =>
        index > ownResult && op.op === 'stampUpdatedAt' && op.entity === 'matchUp' && op.id === request.matchUpId,
    );
    if (ownResult < 0 || ownStamp < 0) return { abstain: 'exit' };
    // A quiet produced write on that entry keeps the identity of an earlier notice the removal gave it in v1 (the
    // withdrawn carry's provenance); with no such notice the quiet write's identity stands
    const announced = removal.some((op) => op.op !== 'stampUpdatedAt' && 'matchUpId' in op && op.matchUpId === entryId);
    const tail = produced.ops
      .slice(ownStamp + 1)
      .map((op): OutcomeOp =>
        announced && op.op === 'setMatchUpResult' && op.matchUpId === entryId && op.announcesContext === false
          ? { ...op, restoresNoticeIdentity: true }
          : op,
      );
    return {
      ops: [...produced.ops.slice(0, ownStamp + 1), ...removal, ...tail],
      shape: produced.shape,
    };
  }
  return { ops: [...removal, ...produced.ops], shape: produced.shape };
}

/**
 * A changed winner where the old one went on past the next matchUp by the award of a waiting exit
 * (`directedPath`). v1 takes the old direction back, then directs the new winner, who goes the same way. Planned as a
 * result turned into a double exit is: the removal first, then the result as a first entry on the draw the removal
 * leaves. Undefined for any other call, which `planOps` reads. Stay v1's, where the new result is an exit: one opposite
 * a participant who carried the waiting exit there (v1 records the arrival's origin), and one whose loser carries it past
 * a BYE into the matchUp the old result's carry is withdrawn from (v1 keeps that matchUp's first `scoredTime`).
 */
function changedPath(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, route, write, rebuild } = args;
  if (!changesWinner(view, route, write)) return undefined;
  const path = directedPath(view, request.matchUpId);
  const linked =
    view.targets.winnerLink &&
    !view.targets.loserMatchUpId &&
    !view.isTeam &&
    !view.activeDownstream &&
    linkedDepartureSeat(view);
  if (!path && !linked) return undefined;
  const exiting = isAnyExit(write?.matchUpStatus);
  if (exiting && (path?.carrier || heldByeCarryWithdrawal(view, request.matchUpId))) return { abstain: 'cascade' };
  const removing = resultRemovalReason(view, carryOf(args), !!linked);
  if (
    removing === 'loser' &&
    view.drawType === DOUBLE_ELIMINATION &&
    !view.draw.propagatesByeOnDoubleExit &&
    view.targets.winnerMatchUpId &&
    view.targets.winnerMatchUpId === view.targets.loserMatchUpId &&
    !view.activeDownstream
  )
    return redirectedResult(args, removing) ?? { abstain: removing };
  if (removing) return { abstain: removing };
  const removal = withPendingCarry(view, carryOf(args), () => removalOps(view, request.matchUpId));
  const undecided: OutcomeOp = {
    op: 'setMatchUpResult',
    matchUpId: request.matchUpId as string,
    matchUpStatus: TO_BE_PLAYED,
  };
  const after = rebuild?.([...removal, undecided], 'winner');
  if (!after) return { abstain: 'exit' };
  const entered = planOps({
    ...args,
    view: after.view,
    direction: after.direction,
    project: args.project ? (prefix) => args.project?.([...removal, undecided, ...prefix]) : undefined,
  });
  return entered.ops ? { ops: [...removal, ...entered.ops], shape: entered.shape } : entered;
}

/**
 * The result's direction taken back as a cleared result's is (`removalReason`): the winner alone in a clean
 * next matchUp of the same structure, the loser, if a link took them, on the seat it fed in a matchUp they have not
 * played. Not a result in a group (its tally), a WIN_RATIO structure, nor one with side provenance or a carried exit.
 */
function resultRemovalReason(view: OutcomeView, carry?: CarrySource, linked = false): AbstainReason | undefined {
  if (!view.existing.winningSide) return 'exit';
  if (view.group || view.draw.tallied) return 'tallied';
  if (view.draw.winRatio) return 'link';
  if (view.existing.hasSideExitProvenance || view.existing.carriedExit) return 'provenance';
  return removalReason(view, undefined, carry, linked);
}

/** C27's carry source: the call's draw and matchUp */
const carryOf = (args: PlanArgs): CarrySource => ({
  matchUpStatus: args.request.matchUpStatus,
  drawDefinition: args.drawDefinition,
  matchUpId: args.request.matchUpId,
});

/**
 * A double exit given a winner who is awarded the exit its unwind leaves pending (`dissolvedConvergence`): the unwind
 * first, then the result as a first entry on the draw the unwind leaves. Asked only where the call's own plan abstains.
 */
function pastDissolvedConvergence(args: PlanArgs): OutcomePlan | undefined {
  const replacement = replacementAfterExit(args);
  if (replacement) return replacement;
  const unwound = dissolvedConvergence(args);
  if (!unwound) return undefined;
  const { after, removal: prefixOps, undecided, deferred } = unwound;
  const entered = planOps({
    ...args,
    view: after.view,
    direction: after.direction,
    project: args.project ? (prefix) => args.project?.([...prefixOps, undecided, ...prefix]) : undefined,
  });
  if (!entered.ops) return undefined;
  const entry = enteredPastConvergence(entered.ops, deferred);
  const ops = unwound.fresh ? publishedReentry(args, prefixOps, entry) : [...prefixOps, ...entry];
  return { ops, shape: entered.shape };
}

/**
 * A different double exit with two pending receipts. The winner's path stops at an independent
 * exit and the loser link has no occupant. Read both targets again on the open draw. Only the
 * replacement scores are published, preserving each pending result's original scored time.
 */
function switchedExit(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, drawDefinition, rebuild, route } = args;
  if (
    route !== DOUBLE_EXIT ||
    !isDoubleExit(view.existing.matchUpStatus) ||
    view.existing.matchUpStatus === request.matchUpStatus
  )
    return undefined;
  if (
    !request.matchUpId ||
    !rebuild ||
    view.line ||
    view.isTeam ||
    view.group ||
    view.existing.hasSideExitProvenance ||
    view.existing.carriedExit
  )
    return undefined;
  if (view.draw.propagatesByeOnDoubleExit || !bareResultRequest(request)) return undefined;
  const seat = indexed(view, view.targets.loserMatchUpId);
  if (
    !seat ||
    seat.winningSide ||
    !seat.winnerMatchUpId ||
    !Object.values(seat.sideExitProvenance ?? {}).some((origin) => origin.sourceMatchUpId === request.matchUpId) ||
    Object.keys(seat.sideExitProvenance ?? {}).length !== 1 ||
    seat.sides?.some((side) => side.bye || side.participantId || side.qualifier)
  )
    return undefined;
  const levels = unwoundPath(view, request.matchUpId, drawDefinition, true, true);
  if (levels?.length !== 2 || levels[1].rederived) return undefined;
  const entry = indexed(view, levels[1].matchUpId);
  const beyond = indexed(view, entry?.winnerMatchUpId);
  if (
    !entry ||
    entry.winningSide ||
    !beyond ||
    beyond.winningSide ||
    !Object.keys(beyond.sideExitProvenance ?? {}).length
  )
    return undefined;
  const { ops, reannounced } = unwoundOps(view, request, CLEAR_SCORE, drawDefinition);
  if (reannounced.length) return undefined;
  const undecided: OutcomeOp = { op: 'setMatchUpResult', matchUpId: request.matchUpId, matchUpStatus: TO_BE_PLAYED };
  const prefix = [...ops, undecided];
  const after = rebuild(prefix, route);
  if (!after) return undefined;
  const next = planOps({
    ...args,
    view: after.view,
    direction: after.direction,
    project: args.project ? (tail) => args.project?.([...prefix, ...tail]) : undefined,
  });
  if (!next.ops) return undefined;
  const pending = new Set([entry.matchUpId, seat.matchUpId]);
  if (![...pending].every((id) => next.ops?.some((op) => op.op === 'setMatchUpResult' && op.matchUpId === id)))
    return undefined;
  const removal = ops.filter((op) => op.op !== 'setMatchUpResult' || !pending.has(op.matchUpId));
  return { ops: [...removal, ...next.ops], shape: next.shape };
}

// When a directed result is removed, both claims must be proved on
// the draw with those seats vacated. Certify the combined program on
// the original record. The intermediate undecided state is never written.
function reenterPaths(args: PlanArgs, removal: OutcomeOp[], before?: OutcomeView) {
  if ((!before && args.view.drawType !== DOUBLE_ELIMINATION) || args.view.line) return undefined;
  if (args.view.isTeam && args.route !== DOUBLE_EXIT) return undefined;
  const settles = (tail: OutcomeOp[]) => args.settles?.([...removal, ...tail]) ?? false;
  const next = { ...args, drawDefinition: args.view.drawDefinition, settles };
  if (args.route === DOUBLE_EXIT) return firstDoubleExit(next, before);
  const arrivals = planWinnerArrivals(next, before);
  if (!arrivals || !releaseUnneededBye(args, removal, arrivals)) return undefined;
  return arrivalProgram(next, arrivals, 'direction', before);
}

// The champion can change without disturbing the Decider's existing BYE.
// Only a reopened final with two actual players can now send a loser.
function releaseUnneededBye({ view, project }: PlanArgs, removal: OutcomeOp[], arrivals: OutcomeOp[]) {
  const final = view.inContextDrawMatchUps?.find((m) => m.winnerMatchUpId && m.winnerMatchUpId === m.loserMatchUpId);
  const decider = indexed(view, final?.winnerMatchUpId);
  if (!final || decider?.matchUpStatus !== BYE) return true;
  const { structureId, matchUpId } = decider;
  if (!removal.some((op) => op.op === 'clearPosition' && op.structureId === structureId)) return true;
  if (arrivals.some((op) => op.op === 'assignPosition' && op.structureId === structureId)) return true;
  const reopened = project?.(arrivals)?.inContextDrawMatchUps.find((m) => m.matchUpId === final.matchUpId);
  const drawPosition = decider.sides?.find((s) => s.bye)?.drawPosition;
  if (
    !drawPosition ||
    reopened?.matchUpStatus !== TO_BE_PLAYED ||
    reopened.sides?.filter((s) => s.participantId).length !== 2
  )
    return false;
  arrivals.push(
    { op: 'withdrawBye', structureId, drawPosition, announcesAssignments: false },
    { op: 'clearMatchUpBye', matchUpId, drawPosition },
  );
  return true;
}

// Re-entering an award cannot change the feeder's choice to carry an exit.
// If the loser has travelled further, require the same player and receipt.
function repeatsAward({ view, request, write }: PlanArgs, linked = false) {
  const { existing, targets } = view;
  const side = existing.winningSide as 1 | 2;
  if (!side || !bareResultRequest(request)) return false;
  const source = indexed(view, request.matchUpId);
  const peer = indexed(view, targets.winnerMatchUpId);
  if (
    !source ||
    existing.scoreHasValue ||
    write?.winningSide !== side ||
    write.matchUpStatus !== existing.matchUpStatus
  )
    return false;
  // The feeder's double exit left no player to send down this link.
  // The corresponding propagated BYE already occupies that seat.
  const seat = targets.loserTargetSeat;
  const retainedBye =
    linked &&
    !view.isTeam &&
    !view.line &&
    !targets.sideParticipantIds[side === 1 ? 2 : 1] &&
    seat?.bye &&
    seat.byeFromPropagation &&
    !seat.participantId &&
    indexed(view, targets.loserMatchUpId)?.matchUpStatus === BYE;
  if (targets.loserMatchUpId && !retainedBye) {
    if (!linked) return false;
    const receiver = indexed(view, targets.loserMatchUpId);
    const id = targets.sideParticipantIds[side === 1 ? 2 : 1];
    if (
      !receiver ||
      !id ||
      targets.loserTargetSeat?.participantId !== id ||
      !holdsPosition(receiver, id, targets.loserTargetDrawPosition)
    )
      return false;
    const key = receiver.sides?.find((s) => s.participantId === id)?.sideNumber;
    const receipt = key && receiver.sideExitProvenance?.[key];
    if (
      !receipt ||
      receipt.sourceMatchUpId !== source.matchUpId ||
      receipt.matchUpStatus !== write.matchUpStatus ||
      receipt.previousMatchUpStatus !== write.matchUpStatus
    )
      return false;
  }
  return (
    (write.matchUpStatus === WALKOVER || write.matchUpStatus === DEFAULTED) &&
    source.sideExitProvenance?.[3 - side]?.matchUpStatus === write.matchUpStatus &&
    !!view.retainedReceiptKey?.(source, 3 - side) &&
    holdsPosition(peer, targets.sideParticipantIds[side], sideDrawPosition(view, side))
  );
}

// A double exit beside a feed BYE can close both links out of the final.
// Replacing it must first release the rematch reservation it produced.
function reopenedFinalClaims({ view, request, drawDefinition }: PlanArgs) {
  if (
    !view.draw.propagatesByeOnDoubleExit ||
    view.targets.loserMatchUpId ||
    view.activeDownstream ||
    view.group ||
    !isDoubleExit(view.existing.matchUpStatus)
  )
    return;
  const feed = indexed(view, view.targets.winnerMatchUpId);
  const final = indexed(view, feed?.winnerMatchUpId);
  const rematch = indexed(view, final?.winnerMatchUpId);
  if (
    feed?.matchUpStatus !== BYE ||
    !final ||
    !isDoubleExit(final.matchUpStatus) ||
    !rematch ||
    final.loserMatchUpId !== rematch.matchUpId ||
    rematch.matchUpStatus !== BYE
  )
    return;
  const { ops, reannounced } = unwoundOps(view, request, CLEAR_SCORE, drawDefinition);
  if (!ops.some((op) => op.op === 'clearMatchUpBye' && op.matchUpId === rematch.matchUpId)) return;
  // Only the independent exit at the final survives. Its receipt and
  // pending award are already in the unwind, ready for the new winner.
  const [kept, other] = reannounced;
  if (other || kept?.op !== 'setMatchUpResult' || kept.matchUpId !== final.matchUpId) return;
  return enteredPastConvergence(ops, reannounced);
}

function previousClaims(args: PlanArgs) {
  const reopened = reopenedFinalClaims(args);
  if (reopened) return reopened;
  const { view, request } = args;
  const carry = carryOf(args);
  const reason = resultRemovalReason(view, carry);
  if (!reason) return withPendingCarry(view, carry, () => removalOps(view, request.matchUpId));
  if (view.activeDownstream || view.group) return undefined;
  if (reason === 'cascade') return withdrawnClaims(args);
  if (!isDoubleExit(view.existing.matchUpStatus) || !view.draw.propagatesByeOnDoubleExit) return undefined;
  if (!args.write?.winningSide || request.matchUpStatus || !bareResultRequest(request)) return undefined;
  return withdrawnClaims(args);
}

// A held loser seat is the actual participant the earlier result sent.
// Standing reservations and unrelated, already played results stay out.
function heldLoser({ view, route, request, write }: PlanArgs) {
  const { targets, existing, draw } = view;
  if (!existing.winningSide || !targets.loserTargetSeat?.participantId || targets.loserMatchUpStatus === TO_BE_PLAYED)
    return false;
  if (view.group || draw.tallied || draw.winRatio || view.activeDownstream || targets.byeTarget || !write) return false;
  if (route !== REMOVE_DIRECTED) return route === 'winner' || route === RESULT_TO_DOUBLE_EXIT;
  return clearsToPlay(request, write);
}

function clearsToPlay(request: PlanArgs['request'], write?: MatchUpWrite) {
  const { score: _score, ...result } = request;
  return write?.matchUpStatus === TO_BE_PLAYED && !write.winningSide && bareResultRequest(result);
}

// The previous winner advanced through the other feeder's double
// exit. Withdraw both players before deciding whether anyone still
// comes through the other structure to the rematch final.
function correctingAward({ route, view }: PlanArgs, reason: AbstainReason) {
  const { targets } = view;
  if (
    route !== RESULT_TO_DOUBLE_EXIT ||
    (reason !== 'exit' && reason !== 'cascade') ||
    view.activeDownstream ||
    !targets.loserTargetSeat?.participantId ||
    (targets.loserMatchUpStatus !== BYE && targets.loserMatchUpStatus !== TO_BE_PLAYED)
  )
    return false;
  const award = indexed(view, targets.winnerMatchUpId);
  if (!award?.winningSide || !award.winnerMatchUpId) return false;
  const opposite = award.sideExitProvenance?.[3 - award.winningSide];
  if (!isDoubleExit(opposite?.previousMatchUpStatus)) return false;
  const final = indexed(view, award.winnerMatchUpId);
  return !!final?.winnerMatchUpId && final.winnerMatchUpId === final.loserMatchUpId;
}

// A double exit can send an exit down each link or send a BYE down
// the loser link. Release the two claims together before either branch
// decides which downstream BYEs are still owed.
function linkedRemoval(args: PlanArgs) {
  const { view, route, request, write } = args;
  if (route !== CLEAR_SCORE && route !== REMOVE_DIRECTED) return false;
  const { statusReasons, ...result } = request;
  if (
    statusReasons?.input.submitted ||
    !clearsToPlay(result, write) ||
    view.activeDownstream ||
    view.group ||
    view.draw.tallied ||
    !view.targets.winnerMatchUpId
  )
    return false;
  if (route === CLEAR_SCORE && isDoubleExit(view.existing.matchUpStatus) && !view.existing.scoreHasValue) {
    // When a pair of exits has met on both links, each resulting
    // single exit can still owe a BYE of its own. Two awards are
    // already handled together in enteredPlan.
    const winner = indexed(view, view.targets.winnerMatchUpId);
    const loser = indexed(view, view.targets.loserMatchUpId);
    if (winner?.winningSide && loser?.winningSide) return false;
    if (!isDoubleExit(winner?.matchUpStatus) || !isDoubleExit(loser?.matchUpStatus)) return true;
  }
  // The linked loser can have won an automatic award or lost to a
  // player who advanced. Withdraw both directions of that award too.
  // A double exit can create a fresh loser BYE when it splits.
  if (
    route === REMOVE_DIRECTED &&
    !isDoubleExit(view.targets.loserMatchUpStatus) &&
    heldLoser({ ...args, request: result })
  )
    return true;
  if (!view.draw.propagatesByeOnDoubleExit || view.targets.loserMatchUpStatus !== BYE || !view.targets.loserMatchUpId)
    return false;
  let next = indexed(view, view.targets.winnerMatchUpId);
  const seen = new Set<string>();
  while (next?.winnerMatchUpId && next.winnerMatchUpId !== next.loserMatchUpId) {
    if (seen.has(next.matchUpId)) return false;
    seen.add(next.matchUpId);
    next = indexed(view, next.winnerMatchUpId);
  }
  return !!next?.winnerMatchUpId;
}

// Re-entering with the same winner keeps both positions. Refresh the
// winner's receipt and follow the losing player's carry through the BYEs.
function correctedByeLoser(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write, route } = args;
  const { targets, existing } = view;
  if (
    !reentersWinner(view, route, write) ||
    !heldLoser(args) ||
    !view.draw.storesEdges ||
    existing.hasSideExitProvenance ||
    targets.loserMatchUpStatus !== BYE ||
    !targets.loserTargetSeat?.opponentBye ||
    !args.direction?.loser?.arrives ||
    args.direction.loser.participantId !== targets.loserTargetSeat.participantId ||
    request.statusReasons?.input.submitted
  )
    return;
  const refresh = refreshWinnerReceipts(args);
  if (!refresh) return;
  const held = correctHeldCarry(args);
  if (held) return firstResultProgram(args, [...refresh, ...held], 'direction', view);
  const carries = view.inContextDrawMatchUps?.some((m) =>
    Object.values(m.sideExitProvenance ?? {}).some(
      (r) => r.sourceMatchUpId === request.matchUpId && carriedExitStatus(r),
    ),
  );
  if (!carries && !propagatesSingleExit(request)) return firstResultProgram(args, refresh, 'direction', view);
  // A terminal BYE has just a receipt. Beyond it a relabel must keep
  // the original award time, so require an in-place correction above.
  if (carries && propagatesSingleExit(request) && indexed(view, targets.loserMatchUpId)?.winnerMatchUpId) return;
  return replaceHeldCarry(args, refresh);
}

function replaceHeldCarry(args: PlanArgs, refresh: OutcomeOp[], shape: 'local' | 'direction' = 'direction') {
  const removal = withdrawnClaims(args, HELD_LOSER);
  if (!removal?.length) return;
  return replaceLoser(args, [...removal, ...refresh], shape, true);
}

// Two exits met on the loser's match. The played result withdraws
// just this feeder's exit. Its loser keeps the same seat and now wins
// against the surviving exit, including one relayed through a BYE.
function withdrawConvergedCarry(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, route, write, direction } = args;
  const { targets, existing } = view;
  const loser = direction?.loser;
  const side = request.winningSide;
  if (
    !loser?.withdrawn?.loserWins ||
    request.matchUpStatus !== undefined ||
    !reentersWinner(view, route, write) ||
    write?.matchUpStatus !== COMPLETED ||
    (existing.matchUpStatus !== WALKOVER && existing.matchUpStatus !== DEFAULTED) ||
    !heldLoser(args) ||
    view.isTeam ||
    !view.draw.storesEdges ||
    existing.hasSideExitProvenance ||
    existing.carriedExit ||
    direction?.decider ||
    targets.winnerLink ||
    targets.loserTargetSeat?.participantId !== loser.participantId ||
    (side !== 1 && side !== 2)
  )
    return;
  const { score, ...result } = request;
  if (!bareResultRequest(result) || (score && !checkScoreHasValue({ score }))) return;
  if (targets.winnerMatchUpId) {
    const winner = indexed(view, targets.winnerMatchUpId);
    if (!holdsPosition(winner, targets.sideParticipantIds[side], sideDrawPosition(view, side))) return;
  }
  if (args.drawDefinition?.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return;

  const refresh = refreshWinnerReceipts(args);
  return refresh && replaceHeldCarry(args, refresh);
}

// A played win can reopen a propagated BYE. A new exit or a carry
// on both links needs its own re-entry plan.
function doubleReplacement(
  { route, view, request }: PlanArgs,
  reason: AbstainReason,
  rematch: boolean,
  carriesThroughBye?: boolean,
) {
  if (carriesThroughBye && !rematch) return;
  if (route !== 'winner' || reason !== 'exit' || !isDoubleExit(view.existing.matchUpStatus) || view.activeDownstream)
    return;
  if (
    !request.matchUpStatus &&
    !view.existing.scoreHasValue &&
    (!view.targets.loserMatchUpId || view.targets.loserMatchUpStatus === BYE)
  )
    return 'played';
  return rematch || !request.score ? 'winner' : undefined;
}

// A different winner also changes who carries the new exit. Release both
// old paths before seating either player. An independent result blocks it.
function replacedExitWinner({ view, request, route, write }: PlanArgs) {
  if (!changesWinner(view, route, write)) return false;
  const { existing, targets, draw } = view;
  const { score, ...result } = request;
  if (
    (request.matchUpStatus !== WALKOVER && request.matchUpStatus !== DEFAULTED) ||
    !request.flags.propagateExitStatus ||
    !bareResultRequest(result) ||
    (score && checkScoreHasValue({ score })) ||
    view.group ||
    draw.tallied ||
    draw.winRatio ||
    view.activeDownstream ||
    existing.hasSideExitProvenance ||
    existing.carriedExit ||
    targets.byeTarget ||
    targets.winnerLink ||
    targets.winner?.matchUpStatus !== TO_BE_PLAYED ||
    !targets.loserTargetSeat?.participantId
  )
    return false;
  return true;
}

const LINKED_CLEAR = 'linked-clear';

function redirectedClaims(
  args: PlanArgs,
  finalWinner: boolean,
  linked: boolean,
  double: ReturnType<typeof doubleReplacement>,
) {
  // Keep the existing final and paired-BYE path first. A produced exit
  // on each branch can also be withdrawn by its own two receipts.
  let removal = finalWinner ? previousClaims(args) : withdrawnClaims(args, linked ? LINKED_CLEAR : undefined);
  if (finalWinner && !removal && double && !args.view.draw.propagatesByeOnDoubleExit) removal = withdrawnClaims(args);
  if (!removal && double === 'played') removal = withdrawnClaims(args, LINKED_CLEAR);
  return removal;
}

function clearDirectedDual(args: PlanArgs, reason: AbstainReason): OutcomePlan | undefined {
  const { drawDefinition, view, route } = args;
  if (reason !== 'cascade' || route !== REMOVE_DIRECTED || !drawDefinition || !args.write) return;
  // The seats are withdrawn as on a clear, even when other lines leave the dual in progress.
  const withdrawal: PlanArgs = args.outerDual
    ? { ...args, write: { ...args.write, matchUpStatus: TO_BE_PLAYED } }
    : args;
  if (!linkedRemoval(withdrawal)) return;
  const removed = withdrawnClaims(withdrawal, LINKED_CLEAR);
  if (!removed?.length) return;
  const lines = withFinishingOrder(clearedLineOps(args, drawDefinition), drawDefinition);
  return firstResultProgram(args, dualDepartures(args, drawDefinition, removed), 'local', view, lines);
}

// Only teams losing a place take their line-ups. Read those sides before
// changing the positions, after cancelling any temporary seat releases.
function dualDepartures(args: PlanArgs, drawDefinition: DrawDefinition, removed: OutcomeOp[]) {
  const departing = departedLineUpOps({ ...args, route: REMOVE_DIRECTED }, drawDefinition, removed);
  for (const op of removed) {
    if (op.op === 'setMatchUpResult' && op.withdrawsCarry && op.matchUpStatus === TO_BE_PLAYED)
      op.restoreDualSides = true;
    if (op.op === 'setMatchUpDrawPositions') op.restoreDualSides = true;
  }
  return [...departing, ...removed];
}

function redirectedResult(args: PlanArgs, reason: AbstainReason): OutcomePlan | undefined {
  const { view, route, request } = args;
  if (view.line || !view.draw.storesEdges || !request.matchUpId) return;
  if (view.isTeam) return clearDirectedDual(args, reason);
  const finalPaths = view.drawType === DOUBLE_ELIMINATION;
  // When the two paths meet at the final, the loser's exit can
  // return through a structural BYE to face the winner again.
  const final =
    finalPaths && !view.draw.propagatesByeOnDoubleExit ? indexed(view, view.targets.winnerMatchUpId) : undefined;
  const rematch =
    final?.winnerMatchUpId &&
    final.winnerMatchUpId === final.loserMatchUpId &&
    indexed(view, view.targets.loserMatchUpId)?.winnerMatchUpId === final.matchUpId;
  const carriesThroughBye =
    view.targets.loserTargetSeat?.opponentBye && request.flags.propagateExitStatus && isAnyExit(request.matchUpStatus);
  const double = doubleReplacement(args, reason, !!rematch, carriesThroughBye);
  const clearing =
    finalPaths &&
    route === CLEAR_SCORE &&
    reason === 'exit' &&
    isDoubleExit(view.existing.matchUpStatus) &&
    !view.activeDownstream &&
    !view.draw.propagatesByeOnDoubleExit &&
    clearsToPlay(request, args.write);
  const relabel =
    route === DOUBLE_EXIT &&
    reason === 'exit' &&
    final &&
    isDoubleExit(view.existing.matchUpStatus) &&
    request.matchUpStatus !== view.existing.matchUpStatus &&
    !view.activeDownstream &&
    bareResultRequest(request) &&
    // Rebuild the closed rematch from both routes. The Backdraw can
    // carry an independent exit, so the final need not change label.
    (rematch && isDoubleExit(final.matchUpStatus)
      ? indexed(view, final.winnerMatchUpId)?.matchUpStatus === DEAD_RUBBER
      : final.matchUpId === view.targets.loserMatchUpId && final.matchUpStatus === DEAD_RUBBER);
  const linkedClear = linkedRemoval(args);
  const finalWinner = finalPaths && route === 'winner';
  const changed = !finalWinner && reason === 'exit' && replacedExitWinner(args);
  if (
    reason !== 'loser' &&
    !linkedClear &&
    !changed &&
    !correctingAward(args, reason) &&
    !finalWinner &&
    !clearing &&
    !double &&
    !relabel &&
    (reason !== 'cascade' || !heldLoser(args))
  )
    return;
  if (view.existing.hasSideExitProvenance) {
    if (!finalPaths || view.activeDownstream || !repeatsAward(args)) return;
    return firstResultProgram(args, [], 'direction');
  }
  const removal = redirectedClaims(args, finalWinner, linkedClear || changed, double);
  if (!removal?.length) return;
  if (clearing || linkedClear || route === REMOVE_DIRECTED) {
    // The remaining feeder can still owe a bye when two exits split.
    const split = route === CLEAR_SCORE && removal.some((op) => splitsDoubleExit(args, op));
    return (split ? clearedResult(args) : undefined) ?? firstResultProgram(args, removal, 'local', view);
  }
  const nextRoute = route === RESULT_TO_DOUBLE_EXIT || relabel ? DOUBLE_EXIT : 'winner';
  const prefix: OutcomeOp[] = [
    ...removal,
    {
      op: 'setMatchUpResult',
      matchUpId: request.matchUpId,
      matchUpStatus: TO_BE_PLAYED,
      removesWinningSide: true,
      initializesScore: true,
    },
  ];
  const after = args.rebuild?.(prefix, nextRoute);
  if (!after) return undefined;
  // Bind both returning players against the new winner and count
  // this loss when deciding whether the rematch is needed.
  const projected: OutcomeOp[] =
    rematch &&
    double &&
    carriesThroughBye &&
    args.write?.matchUpStatus &&
    (args.write.winningSide === 1 || args.write.winningSide === 2)
      ? [
          ...removal,
          {
            op: 'setMatchUpResult',
            matchUpId: request.matchUpId,
            matchUpStatus: args.write.matchUpStatus,
            winningSide: args.write.winningSide,
          },
        ]
      : prefix;
  const next = reenterPaths(
    {
      ...args,
      ...after,
      route: nextRoute,
      project: (tail) => args.project?.([...projected, ...tail]),
      landing: (tail, id, status) => args.landing?.([...projected, ...tail], id, status),
    },
    removal,
    view,
  );
  if (!next?.ops) return;
  // The new loser can take over a pending exit. The provisional opening
  // must not restart its score clock.
  const published = changed
    ? publishedRemoval(view, removal, next.ops, { continuingReceiver: view.targets.loserMatchUpId })
    : removal;
  // The re-entry was checked on the reopened draw. Check the published
  // steps together so any reserved seats follow the removal too.
  const entered = next.ops;
  const ops = [...published.filter((op) => !restoresPairedBye(view, op, entered)), ...entered];
  return args.settles?.(ops) ? undefined : { ...next, ops };
}

// Opening one side of two byes can temporarily change which position
// advances. If the same bye returns, the original position still stands.
function restoresPairedBye(view: OutcomeView, op: OutcomeOp, arrivals: OutcomeOp[]) {
  if (op.op !== 'setMatchUpDrawPositions' || !op.removedDrawPosition || op.drawPositions.length !== 1) return false;
  const prior = indexed(view, op.matchUpId);
  if (
    prior?.matchUpStatus !== BYE ||
    prior.winnerMatchUpId ||
    prior.loserMatchUpId ||
    !prior.sides?.some((s) => s.drawPosition === op.removedDrawPosition && s.bye)
  )
    return false;
  return (
    arrivals.some((a) => a.op === 'setMatchUpBye' && a.matchUpId === op.matchUpId) &&
    arrivals.some(
      (a) => a.op === 'assignBye' && a.structureId === prior.structureId && op.drawPositions.includes(a.drawPosition),
    )
  );
}

// The swap exchanges participants, not the feeder or the winner of
// an unchanged award. A new exit returns direction context only
// when the carry can travel beyond a terminal BYE.
function relabelEffect({ view, request, write, route }: PlanArgs) {
  const matchUpStatus = request.matchUpStatus ?? write?.matchUpStatus;
  if (!propagatesSingleExit({ ...request, matchUpStatus })) return 'local';
  const { targets } = view;
  const match = indexed(view, targets.loserMatchUpId);
  const prior = Object.values(match?.sideExitProvenance ?? {}).find((r) => r.sourceMatchUpId === request.matchUpId);
  const status = matchUpStatus === RETIRED ? WALKOVER : matchUpStatus;
  if (carriedExitStatus(prior) !== status)
    return match?.matchUpStatus === BYE && !match.winnerMatchUpId ? 'local' : 'direction';
  if (
    route !== 'swap' ||
    prior?.previousMatchUpStatus !== matchUpStatus ||
    view.existing.matchUpStatus !== matchUpStatus
  )
    return 'local';
  const held = targets.swap?.relabels?.some(
    (r) =>
      r.structureId === match?.structureId &&
      r.drawPosition === targets.loserTargetDrawPosition &&
      r.participantId === targets.sideParticipantIds[view.existing.winningSide as 1 | 2],
  );
  return held ? 'held' : 'local';
}

// A swap exchanges earned positions. A position we release here will
// instead take its new participant from the arriving claim, exactly once.
function relabelResult(args: PlanArgs, refresh: OutcomeOp[]) {
  const { request, view, write } = args;
  const { score, ...result } = request;
  if (!write || !bareResultRequest(result)) return undefined;
  // An explicitly cleared played score leaves no blank score object.
  const source = score && !checkScoreHasValue({ score }) ? { ...write, resetsScore: true as const } : write;
  const playedOn = awardeePlayedOn(args);
  // Keeping the earned position does not freeze the label of a carried loss.
  if (playedOn && args.route === APPLY_VALUES) {
    const retained = standingReentry(args);
    if (retained) return retained;
  }
  const effect = playedOn ? 'held' : relabelEffect(args);
  const swaps = swapOps(view, args.route);
  if (effect === 'held') return firstResultProgram({ ...args, write: source }, [...swaps, ...refresh], 'local', view);
  // The projected draw no longer contains the receipts we withdrew.
  // Check the original feed keys before trusting that projection.
  if (args.drawDefinition?.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return undefined;
  const removal = withdrawnClaims(args, 'loser-only');
  if (!removal?.length) return undefined;
  const swap = remainingRelabels(swaps, removal);
  const stays = args.route === APPLY_VALUES && view.targets.loserMatchUpStatus === TO_BE_PLAYED;
  return replaceLoser({ ...args, write: source }, [...removal, ...swap, ...refresh], effect, stays);
}

/** A team's exit entered again with a word on carrying it: whatever it carried before, the word now decides. */
function repeatedTeamExit(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write } = args;
  const { matchUpStatus, winningSide } = view.existing;
  if (!view.isTeam || typeof request.flags.propagateExitStatus !== 'boolean') return undefined;
  if (!winningSide || winningSide !== request.winningSide || matchUpStatus !== write?.matchUpStatus) return undefined;
  if (!SINGLE_EXITS.has(matchUpStatus)) return undefined;
  const replaced = replacedResult(args);
  if (replaced) return replaced;
  // Where the winner has played on, only the loser's exit is taken back.
  const { matchUpId, flags } = request;
  const carries = view.inContextDrawMatchUps?.some((m) => exitCarriedFrom({ sourceMatchUpId: matchUpId, matchUp: m }));
  if (flags.propagateExitStatus || !carries || !relabelsWhereWinnerStands(view, args.route, write)) return undefined;
  const refresh = refreshWinnerReceipts(args);
  return refresh && replaceHeldCarry(args, refresh, 'local');
}

function individualReentry(args: PlanArgs) {
  const { view, route, request, write } = args;
  const side = request.winningSide;
  if (
    (route !== 'winner' && route !== APPLY_VALUES) ||
    (side !== 1 && side !== 2) ||
    side !== view.existing.winningSide ||
    side !== write?.winningSide ||
    (write.matchUpStatus !== COMPLETED && !SINGLE_EXITS.has(write.matchUpStatus)) ||
    view.line ||
    view.group ||
    view.draw.tallied ||
    !view.draw.storesEdges ||
    view.matchUpTieId ||
    view.targets.winnerLink ||
    view.targets.byeTarget ||
    args.direction?.decider
  )
    return;
  return side;
}

/** A team match entered again with its winner writes both teams' line-ups where they stand, as its first entry of the
 * same winner does. */
function withTeamsLineUps(args: PlanArgs, entered: OutcomePlan | undefined): OutcomePlan | undefined {
  const { view } = args;
  if (!entered?.ops || !view.isTeam) return entered;
  // an exit entered again without saying whether it is carried stays carried, which these programs do not read for a team
  const { matchUpStatus, flags, matchUpId } = args.request;
  const undecided = flags.propagateExitStatus === undefined && !!matchUpStatus && SINGLE_EXITS.has(matchUpStatus);
  const carries = view.inContextDrawMatchUps?.some((m) => exitCarriedFrom({ sourceMatchUpId: matchUpId, matchUp: m }));
  return undecided && carries ? undefined : addLineUps(args, entered);
}

function addLineUps(args: PlanArgs, entered: OutcomePlan | undefined): OutcomePlan | undefined {
  const { direction, drawDefinition } = args;
  const lineUps = entered?.ops && drawDefinition && dualLineUpOps({ ...args, drawDefinition }, direction?.loser);
  return entered?.ops && lineUps ? { ...entered, ops: [...entered.ops, ...lineUps] } : undefined;
}

/** The team is where the result sent them: across the link in the seat it feeds, or kept out of that seat by a BYE. */
function losingTeamStands({ view, direction }: PlanArgs, id?: string) {
  const { targets } = view;
  if (!targets.loserMatchUpId) return !targets.loserLink && !direction?.loser;
  if (targets.loserTargetSeat?.participantId === id)
    return holdsPosition(indexed(view, targets.loserMatchUpId), id, targets.loserTargetDrawPosition);
  return !!direction?.loser?.bye && !!targets.loserTargetSeat?.bye;
}

/** A team already sent on past its next match has its line-up, where it has one, in every match it stands in. */
function onwardLineUps({ view, drawDefinition }: PlanArgs, next?: HydratedMatchUp, id?: string, position?: number) {
  if (!drawDefinition || !next || !id || !position) return [];
  return (view.inContextDrawMatchUps ?? [])
    .filter((m) => m.structureId === next.structureId && m.matchUpId !== next.matchUpId)
    .filter((m) => (m.roundNumber ?? 0) > (next.roundNumber ?? 0) && holdsPosition(m, id, position))
    .flatMap((m) => seatedLineUp(drawDefinition, m, position, id))
    .filter((op) => op.op === 'setSideLineUp' && 'lineUp' in op && !!op.lineUp);
}

/**
 * A team result entered again as it stands: the same winner and status, both teams where it sent them, and an exit
 * that is carried still carried. Nothing moves, whatever has met the two teams there since.
 */
function repeatedTeamResult(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write } = args;
  const { existing, targets } = view;
  const side = individualReentry(args);
  if (!side || !view.isTeam || write?.matchUpStatus !== existing.matchUpStatus) return;
  if (existing.hasSideExitProvenance || existing.carriedExit) return;
  const carried = view.inContextDrawMatchUps?.some((matchUp) =>
    exitCarriedFrom({ sourceMatchUpId: request.matchUpId, matchUp }),
  );
  const seated = !!targets.loserTargetSeat?.participantId;
  if (carried ? request.flags.propagateExitStatus === false : seated && propagatesSingleExit(request)) return;
  const { [side]: winner, [side === 1 ? 2 : 1]: loser } = targets.sideParticipantIds;
  const next = indexed(view, targets.winnerMatchUpId);
  if (next && !holdsPosition(next, winner, sideDrawPosition(view, side))) return;
  if (!losingTeamStands(args, loser)) return;
  const repeated = addLineUps(args, firstResultProgram(args, [], 'local'));
  if (!repeated?.ops) return;
  return { ...repeated, ops: [...repeated.ops, ...onwardLineUps(args, next, winner, sideDrawPosition(view, side))] };
}

function sameFinalists({ targets }: OutcomeView, next: HydratedMatchUp) {
  return ([1, 2] as const).every(
    (side) =>
      !!targets.sideParticipantIds[side] &&
      next.sides?.some((s) => s.participantId === targets.sideParticipantIds[side]),
  );
}

// The losing player still plays on. Their entered match may also be
// the rematch of these same two players, with the seats reversed.
function retirementStands(args: PlanArgs) {
  const { view, request, write } = args;
  const { targets, existing } = view;
  if (
    view.isTeam ||
    view.line ||
    write?.matchUpStatus !== RETIRED ||
    existing.matchUpStatus !== RETIRED ||
    propagatesSingleExit(request) ||
    targets.loserMatchUpCarriesSourceExit ||
    existing.hasSideExitProvenance
  )
    return false;
  const next = indexed(view, targets.loserMatchUpId);
  if (!next || !hasEarnedResult(next)) return false;
  if (targets.winnerMatchUpId !== next.matchUpId) return !!individualReentry(args);
  return (
    args.route === APPLY_VALUES &&
    !!write.winningSide &&
    write.winningSide === existing.winningSide &&
    request.winningSide === existing.winningSide &&
    sameFinalists(view, next)
  );
}

// A result entered on the winner's path keeps that path in place.
// The losing player can still return to play when the exit is withdrawn.
function withdrawRepeatedExit(args: PlanArgs) {
  const { view, request, route, write } = args;
  if (retirementStands(args)) return firstResultProgram(args, [], 'local');
  // An uncarried retirement still directs the same players. Withdraw the
  // old exit before the loser can be awarded a later match by mistake.
  if (
    !view.isTeam &&
    route === 'winner' &&
    write?.matchUpStatus === RETIRED &&
    !propagatesSingleExit(request) &&
    !request.flags.preserveExitDecision
  ) {
    const refresh = changedCarriedExit(args);
    return refresh && replaceHeldCarry(args, refresh);
  }
  if (route !== APPLY_VALUES) return;
  // A later match can hold the winner in place without holding the
  // loser's award. A retirement replaces the old exit even when the
  // propagation flag is omitted. Leave an entered dependency alone.
  if (
    !view.isTeam &&
    !view.line &&
    write?.matchUpStatus === RETIRED &&
    !propagatesSingleExit(request) &&
    view.targets.loserMatchUpCarriesSourceExit &&
    individualReentry(args)
  ) {
    // Older draws can already say RETIRED at the source while the
    // receiver still holds the original walkover. A retirement carried
    // in its own right has RETIRED on the receipt and must stay put.
    const receiver = indexed(view, view.targets.loserMatchUpId);
    const previous = view.existing.matchUpStatus;
    const staleWalkover =
      previous === RETIRED &&
      Object.values(receiver?.sideExitProvenance ?? {}).some(
        (r) =>
          r.sourceMatchUpId === request.matchUpId &&
          r.previousMatchUpStatus === WALKOVER &&
          r.matchUpStatus === WALKOVER,
      );
    if (!staleWalkover && previous !== WALKOVER && previous !== DEFAULTED) return;
    const refresh = refreshWinnerReceipts(args);
    return refresh && replaceHeldCarry(args, refresh, 'local');
  }
  const pastBye = view.targets.loserMatchUpStatus === BYE && view.targets.loserMatchUpCarriesSourceExit;
  const stale = !view.isTeam && pastBye && write?.matchUpStatus === COMPLETED;
  if (
    !stale &&
    (write?.matchUpStatus === view.existing.matchUpStatus ||
      (!SINGLE_EXITS.has(view.existing.matchUpStatus) && !withdrawsEarlierCarry(view, request)))
  )
    return;
  const side = individualReentry(args);
  const { existing, targets } = view;
  if (
    !side ||
    existing.hasSideExitProvenance ||
    existing.carriedExit ||
    !bareResultRequest({ ...request, score: undefined })
  )
    return;
  const winner = indexed(view, targets.winnerMatchUpId);
  if (
    !winner ||
    !(
      SINGLE_EXITS.has(winner.matchUpStatus) ||
      ((!view.isTeam || pastBye) && isDoubleExit(winner.matchUpStatus)) ||
      (!view.isTeam && pastBye && winner.winningSide)
    ) ||
    !holdsPosition(winner, targets.sideParticipantIds[side], sideDrawPosition(view, side))
  )
    return;
  const receiver = indexed(view, targets.loserMatchUpId);
  if (!exitCarriedFrom({ matchUp: receiver, sourceMatchUpId: request.matchUpId })) return;
  if (propagatesSingleExit(request)) return standingReentry(args);
  const refresh = refreshWinnerReceipts(args);
  return refresh && replaceHeldCarry(args, refresh, 'local');
}

function repeatExit(args: PlanArgs): OutcomePlan | undefined {
  const { view, request } = args;
  const repeat = view.repeatedCarry;
  if (!repeat) return withTeamsLineUps(args, withdrawRepeatedExit(args));
  const { score: _score, ...result } = request;
  if (!bareResultRequest(result)) return undefined;
  const shape = args.route === 'winner' ? 'direction' : 'local';
  // A corrected result keeps the same loser. Retract the old award and
  // follow that player again, including a retirement carried as a walkover.
  if (repeat.corrected) {
    const refresh = refreshWinnerReceipts(args);
    if (view.isTeam) {
      const removal = refresh && teamExitWithdrawal(args, refresh);
      if (removal) return firstResultProgram(args, [], shape, view, removal);
    }
    return refresh && replaceHeldCarry(args, refresh, shape);
  }
  if (repeat.next === repeat.carried) return firstResultProgram(args, [], shape);
  const removal = withdrawnClaims(args, 'loser-only');
  if (!removal?.length) return undefined;
  const stale = repeat.next && obsoleteOpponentExit(args);
  if (stale) {
    const [seat] = removal;
    if (seat.op !== 'clearPosition') return;
    return replaceLoser(
      args,
      [
        seat,
        {
          op: 'setMatchUpResult',
          matchUpId: stale,
          matchUpStatus: TO_BE_PLAYED,
          removesWinningSide: true,
          initializesScore: true,
        },
        { op: 'setSideExitProvenance', matchUpId: stale },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: stale },
      ],
      'direction',
      true,
    );
  }
  return replaceLoser(args, removal, shape);
}

// Keep the winning path. Resolve the loser against the vacated seat,
// then certify and return the same complete program on the original draw.
function replaceLoser(args: PlanArgs, prefix: OutcomeOp[], shape: 'local' | 'direction', keepSeat = false) {
  const after = args.rebuild?.(prefix, 'winner');
  if (!after) return undefined;
  const next: PlanArgs = {
    ...args,
    ...after,
    drawDefinition: after.view.drawDefinition,
    landing: (tail, id, status) => args.landing?.([...prefix, ...tail], id, status),
    project: (tail) => args.project?.([...prefix, ...tail]),
  };
  const arrivals = repeatedLoserArrival(next, args.view);
  if (!arrivals || !releaseUnneededBye(next, prefix, arrivals)) return undefined;
  // a team leaving a dual takes its line-up along
  const departing = (removal: OutcomeOp[]) =>
    args.view.isTeam && args.drawDefinition ? dualDepartures(args, args.drawDefinition, removal) : removal;
  if (keepSeat) {
    const release = prefix[0];
    if (release?.op !== 'clearPosition') return;
    const { structureId, drawPosition, participantId } = release;
    const placement = arrivals.find(
      (op) =>
        op.op === 'assignPosition' &&
        op.structureId === structureId &&
        op.drawPosition === drawPosition &&
        op.participantId === participantId,
    );
    const returns = arrivals.filter((op) => op.op === 'announcePositionAssignments' && op.structureId === structureId);
    if (!placement || returns.length !== 1) return;
    // The projection vacated the loser seat to prove its replacement.
    // The same player still owns it, so publish only the changed path.
    const changed = arrivals.filter((op) => op !== placement && op !== returns[0]);
    const removal = publishedRemoval(args.view, departing(prefix.slice(1)), changed);
    return withLineUps({ ...next, corrected: args.view }, firstResultProgram(next, changed, shape, args.view, removal));
  }
  const entered = firstResultProgram(next, arrivals, shape, args.view, departing(prefix));
  return withLineUps({ ...next, corrected: args.view }, entered);
}

/** Project both paths from one entry when the local writer cannot decide a landing alone. */
function enteredPlan(args: PlanArgs): OutcomePlan {
  if (args.view.releasedExit && args.view.group && args.write && args.drawDefinition) {
    return recordedPlanOps(args, args.drawDefinition);
  }
  if (args.route === APPLY_VALUES && args.view.activeDownstream && isDoubleExit(args.request.matchUpStatus)) {
    const award = relabelledAward(args);
    if (award) return firstResultProgram(args, award, 'local') ?? { abstain: 'exit' };
  }
  // If both arms awarded players, independent withdrawals can put
  // the other player's advance back. Project both before either writes.
  const { view } = args;
  if (
    args.route === CLEAR_SCORE &&
    !view.isTeam &&
    !view.line &&
    isDoubleExit(view.existing.matchUpStatus) &&
    indexed(view, view.targets.winnerMatchUpId)?.winningSide &&
    indexed(view, view.targets.loserMatchUpId)?.winningSide
  ) {
    const cleared = clearedResult(args);
    if (cleared) return cleared;
  }
  // A carried loss can wait beyond a BYE. Exchanging the players
  // alone would leave that receipt on the replacement player.
  if (
    args.route === 'swap' &&
    !view.isTeam &&
    !view.line &&
    view.targets.loserMatchUpCarriesSourceExit &&
    view.targets.loserMatchUpStatus === BYE &&
    args.request.flags.propagateExitStatus === false
  ) {
    const swapped = standingSwap(args);
    if (swapped) return swapped;
  }
  const plan = planOps(args);
  if (
    plan.abstain === 'link' &&
    !args.view.isTeam &&
    args.view.targets.winnerLink &&
    isRecordedHere(indexed(args.view, args.view.targets.winnerMatchUpId))
  )
    return enteredArrivals(args) ?? plan;
  if (plan.abstain !== 'exit') return plan;
  const existing = switchedExit(args) ?? pastDissolvedConvergence(args);
  if (existing) return existing;
  return enteredArrivals(args) ?? plan;
}

/** A result on an open draw, sent along both of its links. */
function enteredArrivals(args: PlanArgs): OutcomePlan | undefined {
  if (args.route === DOUBLE_EXIT) return firstDoubleExit(args);
  if (args.route !== 'winner' || !args.write || !args.drawDefinition) return undefined;
  const arrivals = planWinnerArrivals(args);
  return arrivals && arrivalProgram(args, arrivals, 'direction');
}

function firstDoubleExit(args: PlanArgs, before?: OutcomeView): OutcomePlan | undefined {
  const { request, view, write, drawDefinition } = args;
  if (!write || !drawDefinition || !request.matchUpId || !view.targets.source.structureId) return undefined;
  // A first double exit has no play to send along either link. Points sent with a double default stay on the match.
  const { score, ...unscored } = request;
  const points = !noScoreSubmitted(score);
  if (points && request.matchUpStatus !== DOUBLE_DEFAULT) return undefined;
  if (!points && score) {
    const played = !noScoreSubmitted((before ?? view).existing.score);
    if (played && (!before?.existing.winningSide || before.isTeam || before.line || !before.existing.scoreHasValue))
      return undefined;
    // An explicit empty score replaces played games, including on a double
    // default. With no score supplied the ordinary reset rule still applies.
    args = { ...args, request: unscored, write: played ? { ...write, resetsScore: true } : write };
  }
  const arrivals = planDoubleExitArrivals(args);
  if (!arrivals) return undefined;
  if (view.isTeam || view.line || before) return arrivalProgram(args, arrivals, 'local', before);
  const entered = firstResultProgram({ ...args, settles: undefined }, arrivals, 'local');
  if (!entered?.ops || !args.settles?.(entered.ops)) return entered;
  const tail = priorExitArrivals(args, entered.ops);
  return tail && firstResultProgram(args, [...arrivals, ...tail], 'local');
}

export function planOutcome(args: PlanArgs): OutcomePlan {
  takeAdmittedCarry(); // nothing an earlier call's plan left is this call's
  if (args.view.newExitScore) args = { ...args, request: { ...args.request, score: args.view.newExitScore } };
  const plan = planResult(args);
  if (!recordsLineAlone(args.view)) reportClearedLine(args, plan.ops);
  return plan;
}

// A call-off prepared the sides with one team missing. Seat the second
// team after its placement and line-up writes, whether a line or a team
// result sent it. The outer projection includes any preceding withdrawal.
function seatCalledOffWinner(args: PlanArgs, plan: OutcomePlan): OutcomePlan {
  const { view, direction } = args.dual ?? args;
  if (!view.isTeam || !plan.ops || plan.recordedResult) return plan;
  const matchUpId = direction?.winner?.matchUpId ?? view.targets.winnerMatchUpId;
  if (!matchUpId) return plan;
  const waiting = indexed(view, matchUpId);
  if (!waiting?.structureId || (waiting.matchUpStatus !== CANCELLED && waiting.matchUpStatus !== ABANDONED))
    return plan;
  // Across a link, only a placement in this plan brings the team in.
  const linked = waiting.structureId !== view.targets.source.structureId;
  if (linked && !plan.ops.some((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === matchUpId)) return plan;
  const reopens =
    !linked &&
    view.existing.winningSide &&
    plan.ops.some(
      (op) => op.op === 'setMatchUpResult' && op.matchUpId === matchUpId && op.matchUpStatus === TO_BE_PLAYED,
    );
  if (!reopens && (direction?.winner?.matchUpId !== matchUpId || !teamWaits(waiting))) return plan;
  // Only its seat and line-up determine the receiver's sides. Folding
  // a result here would also need a clock that a direct call has not read.
  const seat = plan.ops.filter(
    (op) => (op.op === 'setMatchUpDrawPositions' || op.op === 'setSideLineUp') && op.matchUpId === matchUpId,
  );
  if (!seat.some((op) => op.op === 'setMatchUpDrawPositions')) return plan;
  const after = args.project?.(seat);
  const arrived = after?.inContextDrawMatchUps.find((m) => m.matchUpId === matchUpId);
  if (!after || !arrived) return { abstain: 'team' };
  const sides =
    reopens && args.drawDefinition
      ? reopenedWinnerSides(view, args.drawDefinition, waiting, arrived, args.dual ? 'line' : 'dual')
      : carriedByeDualSides(after.drawDefinition, arrived);
  if (sides === undefined) return plan;
  // The new array needs its own settle pass. An earlier change of result
  // can still owe line or BYE updates on the other link.
  const ops: OutcomeOp[] = [
    ...plan.ops,
    { op: 'setSideLineUp', announcedAs: 'ensureSidLineUps', matchUpId, sides, quiet: true },
  ];
  return args.settles?.(ops) ? { abstain: 'settle' } : { ...plan, ops };
}

/** A team keeps its line-up in each match it is still in, though its place there was taken back and given again. */
function keepsLineUps(args: PlanArgs, plan: OutcomePlan): OutcomePlan {
  const { drawDefinition } = args;
  // A deciding line can withdraw and re-seat a team just as a correction on the dual can.
  const view = args.dual?.view ?? args.view;
  if (!view.isTeam || !plan.ops || plan.recordedResult || !drawDefinition) return plan;
  const takesBack = plan.ops.some(
    (op) => op.op === 'clearPosition' || (op.op === 'setMatchUpDrawPositions' && !!op.removedDrawPosition),
  );
  const ops = takesBack && withKeptLineUps({ ...args, view }, drawDefinition, plan.ops);
  return !ops || ops.length === plan.ops.length || args.settles?.(ops) ? plan : { ...plan, ops };
}

// A different winner replaces the decision. The old loser's exit
// cannot become the new loser's merely because the place is reused.
function releaseExchangedExit(args: PlanArgs) {
  const { view, route } = args;
  if (route !== 'swap') return;
  // A named loser leaves the linked seat when the other side was
  // still unnamed. There is nobody to relabel that seat to.
  const oldWinner = view.existing.winningSide as 1 | 2 | undefined;
  const openWinner = oldWinner && !view.targets.sideParticipantIds[oldWinner];
  if (!view.targets.loserMatchUpCarriesSourceExit) {
    if (!openWinner) return;
    // Two unnamed positions can exchange eligibility without moving a name.
    const loser = storedLoserId(view);
    const removal = loser ? withdrawnClaims(args, HELD_LOSER) : [];
    if (!removal || (loser && !removal.length)) return;
    const bye = unnamedLoserByeOps(args, removal);
    if (!removal.length && !bye.length) return;
    return firstResultProgram(args, [...removal, ...bye, ...swapOps(view, route)], 'local', view);
  }
  if (!args.request.matchUpStatus && !args.request.score) return;
  const source = indexed(view, args.request.matchUpId);
  const retirement =
    args.write?.matchUpStatus === RETIRED && !args.request.flags.propagateRetirementAsExit && !args.request.score;
  if (
    !source?.sideStatusCodes &&
    !args.request.statusReasons?.input.submitted &&
    args.write?.matchUpStatus !== COMPLETED &&
    !retirement &&
    !openWinner
  )
    return;
  if (
    view.activeDownstream &&
    args.write?.matchUpStatus !== COMPLETED &&
    args.write?.matchUpStatus !== WALKOVER &&
    args.write?.matchUpStatus !== DEFAULTED
  )
    return;
  if (view.activeDownstream) return standingSwap(args);
  return openSwap(args, replacedResult, relabelEffect) ?? standingSwap(args);
}

// A called-off match can take arrivals without deciding their claims.
// Clearing the pause lets those same receipts award it, in their seated order.
function resumeReceipts({ view, request, step }: PlanArgs): OutcomePlan | undefined {
  if (!view.existing.carriedExit || !isClearOutcome(request, view.matchUpTieId)) return;
  const match = indexed(view, request.matchUpId);
  if (!match || (match.matchUpStatus !== CANCELLED && match.matchUpStatus !== ABANDONED)) return;
  const decision = deriveExitStateFromProvenance(
    match.sideExitProvenance,
    (side) => !!match.sides?.some((s) => s.sideNumber === side && s.participantId),
  );
  if (!decision) return;
  const { matchUpId } = match;
  const { matchUpStatus, winningSide } = decision;
  const ops: OutcomeOp[] = [
    {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus,
      winningSide: winningSide === 1 || winningSide === 2 ? winningSide : undefined,
      clearsResult: true,
      retainedExitPlanned: true,
      statusReasons: callStatusReasons(matchUpId, { clear: true }, match),
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  ];
  if ((winningSide || isDoubleExit(matchUpStatus)) && (match.winnerMatchUpId || match.loserMatchUpId)) {
    const sent = step?.(
      [
        { op: 'setSideExitProvenance', matchUpId },
        {
          op: 'setMatchUpResult',
          matchUpId,
          matchUpStatus: TO_BE_PLAYED,
          clearsResult: true,
          statusReasons: callStatusReasons(matchUpId, { clear: true }, match),
        },
      ],
      {
        ...request,
        matchUpStatus,
        winningSide: winningSide === 1 || winningSide === 2 ? winningSide : undefined,
        score: undefined,
        statusReasons: undefined,
        flags: { ...request.flags, propagateExitStatus: true },
      },
    );
    if (!sent?.ops) return;
    ops.push(
      ...sent.ops.filter(
        (op) =>
          !('matchUpId' in op && op.matchUpId === matchUpId) && !(op.op === 'stampUpdatedAt' && op.id === matchUpId),
      ),
    );
  }
  return { ops, shape: 'local' };
}

function planResult(args: PlanArgs): OutcomePlan {
  const outerDual = args.outerDual;
  const plan =
    resumeReceipts(args) ??
    (outerDual ? undefined : linkedRoundProgram(args)) ??
    releaseExchangedExit(args) ??
    (args.route === RESULT_TO_DOUBLE_EXIT && !args.view.targets.qualifierRound
      ? resultToDoubleExit(args)
      : (repeatedTeamExit(args) ?? repeatExit(args) ?? changedPath(args) ?? enteredPlan(args)));
  // The outer line owns both finishing order and whole-call recording.
  if (outerDual) return carriedWhole(args, plan);
  const ordered = plan.ops ? { ...plan, ops: withFinishingOrder(plan.ops, args.drawDefinition) } : plan;
  const done = wholeCarry(args, ordered);
  const resumed = done.ops && !done.recordedResult ? { ...done, ops: decidedAfterWithdrawal(args, done.ops) } : done;
  const kept = seatCalledOffWinner(args, keepsLineUps(args, resumed));
  return switchedTeamResult(args, kept) ?? releasedTeamResult(args, kept) ?? withPlayedExits(args, kept);
}

// A team moving through the draw as an individual still owns the scoring
// switch. Keep the placement plan and its return, and use the standing
// lines alone for the dual's score and status.
function switchedTeamResult(args: PlanArgs, plan: OutcomePlan): OutcomePlan | undefined {
  const { view, request } = args;
  const tally = view.dualProjection;
  if (!tally?.switchStatus || !plan.ops || plan.recordedResult) return;
  const matchUpStatus = tally.switchStatus;
  const ops = plan.ops.map((op): OutcomeOp => {
    if (op.op !== 'setMatchUpResult' || op.matchUpId !== request.matchUpId) return op;
    return {
      ...op,
      matchUpStatus,
      disableAutoCalc: autoCalcWrite(request, view),
      score: tally.score,
      resetsScore: undefined,
      clearsResult: tally.unscored ? true : undefined,
    };
  });
  // Recheck the amended operations so the final write includes the
  // placements and line-ups settled for this result.
  return args.settles?.(ops) ? undefined : { ...plan, ops };
}

// A clear that counts the lines uses the same team format and line-ups as a deciding line.
function releasedTeamResult(args: PlanArgs, plan: OutcomePlan): OutcomePlan | undefined {
  const { view, drawDefinition } = args;
  if (!view.releasedExit || !drawDefinition || !plan.ops || plan.recordedResult) return;
  const {
    line,
    result: { winningSide },
  } = view.releasedExit;
  const ops = plan.ops.map((op): OutcomeOp =>
    op.op === 'setMatchUpResult' &&
    op.matchUpId === line.dualMatchUpId &&
    op.matchUpStatus === args.request.matchUpStatus
      ? {
          ...op,
          disableAutoCalc: autoCalcWrite(args.request, view),
          score: view.releasedExit?.result.score,
          dualTally: { sides: line.dualRewrite.sides, tieFormat: line.dualRewrite.tieFormat, unreturned: true },
        }
      : op,
  );
  if (winningSide === 1 || winningSide === 2) {
    const id = view.targets.sideParticipantIds[winningSide];
    const arrivals = arrivedLineUpOps(args, drawDefinition, ops, id);
    if (arrivals) ops.push(...arrivals);
    const carry = confirmedWinnerLineUp(line, args, drawDefinition);
    if (carry) ops.push(carry, { op: 'stampUpdatedAt', entity: 'matchUp', id: carry.matchUpId });
  }
  return args.settles?.(ops) ? undefined : { ...plan, ops };
}

/** Lines can confirm the team a carried exit had let win. Nothing moves then, and the exit goes all the same. */
function withPlayedExits({ view }: PlanArgs, plan: OutcomePlan): OutcomePlan {
  const { line } = view;
  if (!line || !plan.ops || plan.recordedResult || plan.ops.some((op) => op.op === 'setSideExitProvenance'))
    return plan;
  const matchUpStatus = line.keepsDualDecision ? line.dualMatchUpStatus : line.projectedStatus;
  const taken = matchUpStatus ? spentByeCarries(view, line.dualMatchUpId, matchUpStatus) : [];
  return taken.length ? { ...plan, ops: [...plan.ops, ...taken] } : plan;
}

/**
 * C27 owns a call whole or not at all. Its pending carry admitted where the removal refuses (`admitPendingCarry`), a call
 * the plan does not own, or whose ops leave a settle pass work, is given back that refusal: the reason it has without
 * C27, at the same point of the plan
 */
function wholeCarry(args: PlanArgs, plan: OutcomePlan): OutcomePlan {
  return recordedWhole(args, carriedWhole(args, plan));
}

/**
 * the abstentions a whole-call recording answers: an exit, a cascade or a loser seat the planners do not write; a route
 * or a link they do not plan; the client's positional codes; provenance on the matchUp; LEGACY or BRIDGE write mode; a
 * tally the planners do not write (a group's is among the group's own fields, which a recording carries); a TEAM dual
 * or line the planners do not write (a line's result, and the dual it decides, are planned);
 * a stored winner taken away by a call that names none (`winner`: what the correction planner does not plan);
 * a schedule `scheduleOps` does not plan (`schedule`: timeItems, the matchUp's own field);
 * notes the planners do not write (`notes`: a matchUp's own field wherever v1 writes them)
 */
const RECORDED_WHOLE = new Set<AbstainReason>([
  'exit',
  'cascade',
  'loser',
  'route',
  'link',
  'status-codes',
  'provenance',
  'tallied',
  'team',
  'winner',
  'schedule',
  'notes',
]);

/**
 * RECORDED, THE WHOLE CALL (batch 3, `plan/recordedCall.ts`): the call's own plan, where the planners abstain for one of
 * those reasons, or plan ops that leave a settle pass work (`settles`: the call would abstain `settle`), is read off
 * v1's whole write on a copy of the record. What its settle passes left owed on it is what they
 * leave owed on the stored record, so no settle predicate is asked of it (`asWritten`). Not for a dual planned in its
 * line's plan.
 */
function recordedWhole(args: PlanArgs, plan: OutcomePlan): OutcomePlan {
  // a refused call has no route: the refusal is its answer, and v1 on a copy would only return the same error
  if (!args.route) return plan;
  // planned ops that settle clean are the call's plan; the fold that asks is the one `finalizePlan` then takes
  const needsRecording = plan.ops ? args.settles?.(plan.ops) : RECORDED_WHOLE.has(plan.abstain);
  const released = releasesCalledOff(args) && withLinesAndLineUps(args, args.asPlayers?.());
  if (released) return released;
  if (!needsRecording) {
    // A linked placement can lose a player without changing its draw position.
    if (plan.ops?.some((op) => op.op === 'clearPosition')) return beforeUnfinishedMatch(args, plan) ?? plan;
    return plan;
  }
  const corrected =
    enteredOnUnfinished(args) ??
    beforeUnfinishedMatch(args) ??
    correctedResult(args, plan) ??
    movedAsPlayers(args) ??
    afterEarlierTeamExit(args) ??
    correctedDual(args) ??
    enteredOnReopenedMatch(args);
  // Releasing the other finalist is a direct call on the dual. A
  // corrected line still owns its reply, notices and finishing order.
  if (args.dual && args.view.line && releasesOtherFinalist(args.dual.view, corrected?.ops)) return plan;
  if (corrected) return corrected;
  const reserved = heldLoserCorrection(args);
  if (reserved) return reserved;
  const completed = finishHeldExit(args, plan);
  if (completed) return completed;
  // A correction held by an entered match has no downstream write.
  // Give finalizePlan the local change only when its existing check
  // will name that match and refuse the call before any write.
  const { view, request } = args;
  const withdrawingSwap =
    args.route === 'swap' && request.flags.propagateExitStatus === false && view.targets.loserMatchUpCarriesSourceExit;
  if (!view.isTeam && !request.flags.propagatingExit && (individualReentry(args) || withdrawingSwap)) {
    const local = firstResultProgram({ ...args, settles: undefined }, [], 'local');
    const after = local?.ops && args.project?.(local.ops);
    if (local && after && heldByEnteredResult(request, view, after.matchUpsMap.drawMatchUps)) return local;
  }
  const recorded = args.recordWhole?.();
  if (!recorded) return plan;
  return { ops: writtenProgram(recorded.ops), shape: 'local', recordedResult: recorded.written };
}

// A removal can leave two exits together without sending their result on.
// Settle that meeting first, before the new loser can join it at the receiver.
function afterEarlierTeamExit(args: PlanArgs): OutcomePlan | undefined {
  const { view, route, rebuild, project, settles } = args;
  if (!view.isTeam || view.group || view.line || route !== 'winner' || !rebuild || !project || !settles) return;
  if (!view.inContextDrawMatchUps?.some((m) => isDoubleExit(m.matchUpStatus) && m.sideExitProvenance)) return;
  const prefix = strandedDoubleExit(args);
  if (!prefix?.length) return;
  const after = rebuild(prefix, route);
  if (!after) return;
  const result = enteredPlan({
    ...args,
    ...after,
    drawDefinition: after.view.drawDefinition,
    landing: (tail, id, status) => args.landing?.([...prefix, ...tail], id, status),
    project: (ops) => project([...prefix, ...ops]),
    settles: (ops) => settles([...prefix, ...ops]),
  });
  if (!result.ops) return;
  const ops = [...prefix, ...result.ops];
  return settles(ops) ? undefined : { ...result, ops };
}

// Once the new pairing is known, a separate exit held behind a BYE
// can have an opponent. Finish both paths before publishing either.
function finishHeldExit(args: PlanArgs, plan: OutcomePlan): OutcomePlan | undefined {
  const { view } = args;
  if (
    (view.isTeam && !plan.ops) ||
    view.line ||
    view.group ||
    !args.settles ||
    !args.project ||
    !view.inContextDrawMatchUps?.some((m) => m.sideExitProvenance && m.sides?.some((s) => s.bye))
  )
    return;
  const open = { ...args, settles: undefined };
  const candidate = plan.ops ? plan : (correctedResult(open, plan) ?? enteredPlan(open));
  if (!candidate?.ops) return;
  // Keep the original team plan, including the line-ups on the match played.
  // A swap can leave a separate exit owed beyond a BYE.
  const tail = view.isTeam ? remainingExitArrival(args, candidate.ops) : priorExitArrivals(args, candidate.ops);
  if (!tail?.length) return;
  const ops = [...candidate.ops, ...tail];
  return args.settles(ops) ? undefined : { ...candidate, ops };
}

// Both links from a final reach the same rematch. A repeated win
// keeps both assignments, and a relabel of two exits keeps the BYE.
function unchangedRematch({ view, request, write, route }: PlanArgs) {
  const { targets, existing } = view;
  if (
    view.isTeam ||
    view.line ||
    !write ||
    !targets.winnerMatchUpId ||
    targets.winnerMatchUpId !== targets.loserMatchUpId ||
    !bareResultRequest(request) ||
    existing.hasSideExitProvenance ||
    existing.scoreHasValue ||
    view.activeDownstream
  )
    return false;
  const next = indexed(view, targets.winnerMatchUpId);
  if (
    !next ||
    next.tieMatchUps ||
    next.winningSide ||
    next.sideExitProvenance ||
    checkScoreHasValue({ score: next.score })
  )
    return false;
  if (route === DOUBLE_EXIT && isDoubleExit(existing.matchUpStatus) && isDoubleExit(write.matchUpStatus)) {
    return (
      view.draw.propagatesByeOnDoubleExit &&
      next.matchUpStatus === BYE &&
      targets.loserTargetSeat?.byeFromPropagation &&
      !next.sides?.some((side) => side.participantId)
    );
  }
  return (
    route === 'winner' &&
    existing.matchUpStatus === COMPLETED &&
    write.matchUpStatus === COMPLETED &&
    !!write.winningSide &&
    write.winningSide === existing.winningSide &&
    next.matchUpStatus === TO_BE_PLAYED &&
    sameFinalists(view, next)
  );
}

function directedBye(args: PlanArgs) {
  const { view, request, route } = args;
  if (view.isTeam || view.line || !request.matchUpId || !view.targets.loserMatchUpId) return;
  const placing = route === 'winner' && !view.existing.winningSide && args.write?.matchUpStatus === COMPLETED;
  if (!placing && !(route === REMOVE_DIRECTED && view.existing.matchUpStatus === COMPLETED)) return;
  // Prove the ordinary winner and loser moves first, then the separate BYE link.
  const ordinary = planOps({ ...args, view: { ...view, targets: { ...view.targets, byeTarget: false } } });
  const working = ordinary.ops && args.project?.(ordinary.ops);
  const bye = working && linkedByeOps(working, view, request.matchUpId, placing);
  if (!ordinary.ops || !bye) return;
  const ops = [...ordinary.ops, ...bye];
  return args.settles?.(ops) ? undefined : { ...ordinary, ops };
}

function correctedLoser(args: PlanArgs) {
  if (args.view.targets.byeTarget) return directedBye(args);
  const seat = args.view.targets.loserTargetSeat;
  if (!args.view.isTeam && !args.view.line && seat?.bye && !seat.byeFromPropagation) {
    // A later score for the same winner keeps the manually
    // closed seat and the player already advanced by this result.
    const { view, request, write } = args;
    const winner = write?.winningSide;
    if (
      args.route === 'winner' &&
      (winner === 1 || winner === 2) &&
      winner === view.existing.winningSide &&
      !view.existing.hasSideExitProvenance &&
      !view.existing.carriedExit &&
      !view.inContextDrawMatchUps?.some((matchUp) =>
        exitCarriedFrom({ matchUp, sourceMatchUpId: request.matchUpId }),
      ) &&
      indexed(view, view.targets.winnerMatchUpId)?.sides?.some(
        (s) => s.participantId && s.participantId === view.targets.sideParticipantIds[winner],
      )
    )
      return firstResultProgram(args, [], 'direction');
    const arrived = enteredArrivals(args);
    if (arrived) return arrived;
  }
  return withTeamsLineUps(args, correctedByeLoser(args));
}

function isExistingBye({ route, view, write }: PlanArgs) {
  return (
    route === 'bye' &&
    write?.matchUpStatus === BYE &&
    view.existing.matchUpStatus === BYE &&
    !view.isTeam &&
    !view.line &&
    !view.existing.winningSide &&
    !view.existing.scoreHasValue
  );
}

function repeatedExitSettlement(args: PlanArgs, plan: OutcomePlan) {
  const { view, request, route } = args;
  if (!plan.ops || view.isTeam || view.line || !satisfiedDoubleExit(view, request, route)) return;
  const tail = priorExitArrivals(args, plan.ops);
  if (!tail) return;
  const ops = [...plan.ops, ...tail];
  return args.settles?.(ops) ? undefined : { ...plan, ops };
}

// With the player's default gone, the double exit is again the
// only reason the occupied side won through the BYE.
function restoreEmptyExit(args: PlanArgs) {
  const { view, request, write } = args;
  if (
    view.isTeam ||
    view.line ||
    !write?.winningSide ||
    view.existing.winningSide !== write.winningSide ||
    write.matchUpStatus !== COMPLETED ||
    !request.matchUpId
  )
    return;
  const bye = indexed(view, view.targets.loserMatchUpId);
  const award = indexed(view, bye?.winnerMatchUpId);
  if (bye?.matchUpStatus !== BYE || !award?.winningSide || award.loserMatchUpId || !scoreless(award)) return;
  const side = award.winningSide === 1 ? 2 : 1;
  if (award.sideExitProvenance?.[side]?.sourceMatchUpId !== request.matchUpId) return;
  const own = bye.sideExitProvenance?.[1]?.sourceMatchUpId === request.matchUpId ? 1 : 2;
  const other = own === 1 ? 2 : 1;
  const mark = bye.sideExitProvenance?.[other];
  const status = carriedExitStatus(mark);
  if (
    !mark ||
    !status ||
    !isDoubleExit(mark.previousMatchUpStatus) ||
    bye.sideExitProvenance?.[own]?.sourceMatchUpId !== request.matchUpId
  )
    return;
  const hold = view.retainedReceiptKey?.(bye, other);
  const key = view.retainedReceiptKey?.(award, side);
  if (!hold || !key) return;
  const { matchUpId, winningSide } = award;
  return firstResultProgram(
    args,
    [
      { op: 'setSideExitProvenance', matchUpId: bye.matchUpId, provenance: { [hold]: mark }, blankExitSide: own },
      {
        op: 'setMatchUpResult',
        matchUpId,
        winningSide: winningSide === 1 ? 1 : 2,
        matchUpStatus: status,
        retainedExitPlanned: true,
      },
      { op: 'mergeSideExitProvenance', matchUpId, provenance: { [key]: mark } },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    ],
    'local',
    view,
  );
}

// An exit already carried with this player follows a changed label.
function changedStandingExit(args: PlanArgs) {
  const { view, request, write } = args;
  const status = write?.matchUpStatus;
  if (
    view.isTeam ||
    view.line ||
    !request.matchUpId ||
    !write?.winningSide ||
    write.winningSide !== view.existing.winningSide ||
    !view.targets.loserMatchUpCarriesSourceExit ||
    request.flags.propagateExitStatus === false ||
    status === view.existing.matchUpStatus ||
    (status !== DEFAULTED && status !== WALKOVER)
  )
    return;
  const loss = exchangedCarry(view, request.matchUpId, status);
  const refresh = refreshWinnerReceipts(args);
  if (loss && refresh)
    return firstResultProgram({ ...args, keepsLoserClaim: true }, [...loss, ...refresh], 'local', view);
  return undefined;
}

// The winner of an outside round can return to the original draw
// in their own position. A later entered score holds its sides.
function returnedWinnerSwap(args: PlanArgs) {
  const { view, write, route, request } = args;
  const { targets, existing } = view;
  if (
    route !== 'swap' ||
    view.isTeam ||
    view.line ||
    !request.flags.allowChangePropagation ||
    (write?.winningSide !== 1 && write?.winningSide !== 2) ||
    (existing.winningSide !== 1 && existing.winningSide !== 2) ||
    targets.loserMatchUpId ||
    !targets.winnerLink
  )
    return;
  const next = indexed(view, targets.winnerMatchUpId);
  const old = targets.sideParticipantIds[existing.winningSide];
  const incoming = targets.sideParticipantIds[write.winningSide];
  if (
    !old ||
    !incoming ||
    !next?.winningSide ||
    !next.structureId ||
    next.winnerMatchUpId !== next.loserMatchUpId ||
    next.sideExitProvenance
  )
    return;
  const ops = exchangeReturningWinner(view, next, old, incoming, targets.winnerLinkPositions?.[write.winningSide]);
  if (ops) return firstResultProgram(args, ops, 'local', view);
  return undefined;
}

// A returning winner takes the position already assigned to that player
// in the receiving draw. Only a separate rematch needs a new assignment.
function exchangeReturningWinner(view: OutcomeView, next: HydratedMatchUp, old: string, incoming: string, to?: number) {
  const from = next.sides?.find((s) => s.participantId === old)?.drawPosition;
  if (!from || !to || !next.structureId || !next.drawPositions?.includes(from) || next.drawPositions.includes(to))
    return;
  const ops: OutcomeOp[] = [
    {
      op: 'exchangeDrawPositions',
      matchUpId: next.matchUpId,
      structureId: next.structureId,
      positionA: from,
      positionB: to,
    },
  ];
  const rematch = indexed(view, next.winnerMatchUpId);
  if (rematch && next.winningSide) {
    const drawPosition = rematch.sides?.find((s) => s.participantId === old)?.drawPosition;
    if (!drawPosition || !rematch.structureId || rematch.sides?.some((s) => s.participantId === incoming)) return;
    ops.push({ op: 'relabelPosition', drawPosition, structureId: rematch.structureId, participantId: incoming });
  }
  return ops;
}

function localCorrection(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, route } = args;
  if (
    route === 'winner' &&
    args.write?.matchUpStatus === DEFAULTED &&
    openSource(view) &&
    unplacedDoubleExit(indexed(view, request.matchUpId))
  )
    return firstResultProgram(args, [], 'direction');
  const landing = indexed(view, view.targets.loserMatchUpId);
  if (
    route === APPLY_VALUES &&
    !view.isTeam &&
    !view.line &&
    !view.existing.hasSideExitProvenance &&
    !view.existing.carriedExit &&
    request.winningSide &&
    request.winningSide === view.existing.winningSide &&
    !propagatesSingleExit(request) &&
    landing &&
    hasEarnedResult(landing) &&
    !view.targets.loserMatchUpCarriesSourceExit
  )
    return firstResultProgram(args, [], 'local');
  if (
    route === DOUBLE_EXIT &&
    isDoubleExit(view.existing.matchUpStatus) &&
    view.targets.loserTargetSeat?.bye &&
    !view.targets.loserTargetSeat.byeFromPropagation &&
    !indexed(view, view.targets.winnerMatchUpId)?.sideExitProvenance &&
    !landing?.sideExitProvenance
  )
    return firstResultProgram(args, [], 'local');
  return undefined;
}

// Take back the old result and re-enter on the draw that remains.
function correctedResult(args: PlanArgs, plan: OutcomePlan): OutcomePlan | undefined {
  return localCorrection(args) ?? restoreEmptyExit(args) ?? returnedWinnerSwap(args) ?? otherCorrection(args, plan);
}

// A later round can send the exchanged player home, including through a BYE.
function exchangedLinks({ view }: PlanArgs): OutcomeOp[] {
  const { swap, sideParticipantIds } = view.targets;
  if (!swap || !view.existing.winningSide) return [];
  const side = view.existing.winningSide as 1 | 2;
  const old = sideParticipantIds[side];
  const player = sideParticipantIds[side === 1 ? 2 : 1];
  if (!old || !player || old === player) return [];
  for (const id of swap.pathMatchUpIds) {
    const before = indexed(view, id);
    const target = indexed(view, before?.winnerMatchUpId);
    if (
      !before ||
      !target?.structureId ||
      before.structureId === target.structureId ||
      target.winnerMatchUpId !== target.loserMatchUpId ||
      !before.drawPositions?.includes(swap.positionA)
    )
      continue;
    if (!before.winningSide && before.matchUpStatus !== BYE) continue;
    const structure = view.drawDefinition?.structures?.find((s) => s.structureId === target.structureId);
    const replacement = positionAssignmentsOf(structure)?.find((s) => s.participantId === player)?.drawPosition;
    return exchangeReturningWinner(view, target, old, player, replacement) ?? [];
  }
  return [];
}

// A closed or absent loser link takes no new entrant. The winner can
// still change places along the path whose positions belong to the draw.
function heldLoserCorrection(args: PlanArgs) {
  const { request, view, route, write } = args;
  const { targets, existing } = view;
  if (
    !write ||
    view.line ||
    view.group ||
    request.statusReasons?.input.submitted ||
    request.matchUpFormat ||
    request.carries?.notes ||
    request.carries?.schedule
  )
    return;
  const seat = targets.loserTargetSeat;
  if (
    route === DOUBLE_EXIT &&
    view.draw.luckyBased &&
    (seat?.bye || seat?.opponentBye) &&
    !existing.winningSide &&
    !existing.hasSideExitProvenance &&
    !targets.loserMatchUpCarriesSourceExit
  )
    return firstResultProgram(args, [], 'local');
  if (
    !view.isTeam &&
    route === 'swap' &&
    request.flags.allowChangePropagation &&
    targets.swap &&
    (!targets.loserMatchUpId || (targets.swap.relabels && !targets.swap.relabels.length && seat?.bye)) &&
    !targets.swap.changedFeed &&
    !targets.winnerLink
  ) {
    const exchanges = swapOps(view, route);
    const onward = exchangedLinks(args);
    return firstResultProgram(args, [...exchanges, ...onward], 'local', view);
  }
  if (
    route === APPLY_VALUES &&
    seat?.bye &&
    !seat.byeFromPropagation &&
    existing.winningSide &&
    request.winningSide === existing.winningSide &&
    !targets.loserMatchUpCarriesSourceExit &&
    !propagatesSingleExit(request)
  )
    return firstResultProgram(args, [], 'local');
  return undefined;
}

function otherCorrection(args: PlanArgs, plan: OutcomePlan) {
  const retained = isExistingBye(args)
    ? firstResultProgram(args, [], 'local')
    : (retainedLocalLoss(args) ?? repeatedExitSettlement(args, plan));
  if (retained) return retained;
  if (unchangedRematch(args)) return firstResultProgram(args, [], args.route === 'winner' ? 'direction' : 'local');
  // The seat program can leave a held exit unresolved. Try both claims
  // together and require the replacement to settle on its own.
  if (plan.ops && args.route === DOUBLE_EXIT) {
    const complete = firstDoubleExit(args);
    if (complete) return complete;
  }
  if (!plan.ops && plan.abstain === 'loser') {
    const correction = correctedLoser(args);
    if (correction) return correction;
    // An imported consolation can use a different mapping. A played
    // result with the same winner directs neither player a second time.
    if (
      args.route === APPLY_VALUES &&
      args.write?.winningSide === args.view.existing.winningSide &&
      args.view.existing.matchUpStatus === COMPLETED &&
      !propagatesSingleExit(args.request) &&
      relabelledLoserElsewhere(args.request, args.view)
    ) {
      return firstResultProgram(args, [], 'local');
    }
  }
  if (!plan.ops && (plan.abstain === 'exit' || plan.abstain === 'cascade' || plan.abstain === 'provenance')) {
    const redirected = redirectedResult(args, plan.abstain);
    if (redirected) return redirected;
    if (plan.abstain === 'exit') {
      const correction = withdrawConvergedCarry(args);
      if (correction) return correction;
    }
  }
  return replaceOrReenter(args, plan);
}

function replaceOrReenter(args: PlanArgs, plan: OutcomePlan) {
  const refresh = newlyCarriedLoss(args) ?? changedCarriedExit(args);
  const reservation = firstLossAfterSwap(args);
  const replaced =
    (reservation && replaceLoser(args, [...reservation, ...swapOps(args.view, args.route)], 'direction')) ??
    (refresh && replaceHeldCarry(args, refresh, args.route === APPLY_VALUES ? 'local' : 'direction')) ??
    replacedResult(args) ??
    clearedResult(args) ??
    swappedFeed(args, planOps) ??
    openSwap(args, replacedResult, relabelEffect);
  if (replaced) return replaced;
  const award = relabelledAward(args);
  const changed =
    (award && firstResultProgram(args, award, 'local')) ??
    withTeamsLineUps(args, standingReentry(args)) ??
    repeatedTeamResult(args);
  if (changed) return changed;
  return (
    enteredAfterClear(args) ??
    changedLossLabel(args) ??
    standingSwap(args) ??
    repeatedAward(args) ??
    releasedArrival(args) ??
    changedStandingExit(args) ??
    olderRecord(args, plan)
  );
}

function importedFinishingRounds(args: PlanArgs, source: HydratedMatchUp) {
  const { view, route, drawDefinition } = args;
  if (
    drawDefinition &&
    !view.group &&
    !source.roundNumber &&
    !source.drawPositions?.length &&
    route === 'winner' &&
    source.winningSide &&
    args.write?.winningSide === source.winningSide &&
    source.matchUpStatus === COMPLETED &&
    args.write.matchUpStatus === COMPLETED &&
    !view.targets.winnerMatchUpId &&
    !view.targets.loserMatchUpId
  ) {
    // Results-only imports can have a numbered final and no bracket.
    // Keep the finishing round the numbered results establish.
    const structure = drawDefinition.structures?.find((s) => s.structureId === source.structureId);
    const matches = matchUpsOf(structure);
    if (!matches?.length || matches.some((m) => m.drawPositions?.length || m.winnerMatchUpId || m.loserMatchUpId))
      return;
    const derived = addFinishingRounds({ matchUps: matches.map((m) => ({ ...m })) });
    if (!Array.isArray(derived)) return;
    const rounds: OutcomeOp[] = [];
    for (const m of derived)
      if (m.finishingRound)
        rounds.push({
          op: 'setFinishingRound',
          matchUpId: m.matchUpId,
          finishingRound: m.finishingRound,
          range: m.finishingPositionRange,
        });
    return firstResultProgram(args, rounds, 'local');
  }
  return undefined;
}

// A result imported beside a BYE cannot stand. A position beyond
// an unplayed round did not earn its place. Remove only the proven
// leftovers and reconsider the original request on that projection.
function olderRecord(args: PlanArgs, plan: OutcomePlan): OutcomePlan | undefined {
  const { view, request, route, step, drawDefinition } = args;
  if (view.isTeam || view.line || !drawDefinition || !step || !view.inContextDrawMatchUps) return;
  const source = indexed(view, request.matchUpId);
  if (!source) return;
  if (!plan.ops && plan.abstain === 'tallied') return importedFinishingRounds(args, source);
  const prefix: OutcomeOp[] = [];
  if (route === REMOVE_DIRECTED && source.winningSide && winnerStandsPastUndecided(view)) {
    const pos = sideDrawPosition(view, source.winningSide === 1 ? 1 : 2);
    let next = indexed(view, source.winnerMatchUpId);
    const seen = new Set<string>();
    while (pos && next?.winnerMatchUpId && next.structureId === source.structureId && !seen.has(next.matchUpId)) {
      seen.add(next.matchUpId);
      next = indexed(view, next.winnerMatchUpId);
      if (!next || next.structureId !== source.structureId || next.matchUpStatus !== TO_BE_PLAYED || next.winningSide)
        break;
      if (!next.drawPositions?.includes(pos)) continue;
      prefix.push(
        {
          op: 'setMatchUpDrawPositions',
          matchUpId: next.matchUpId,
          drawPositions: positionsOf(next).filter((p) => p !== pos),
          removedDrawPosition: pos,
        },
        { op: 'stampUpdatedAt', entity: 'matchUp', id: next.matchUpId },
      );
    }
  }
  if (route === 'winner' && (plan.ops || plan.abstain === 'cascade')) {
    const byes = byeMatchUpsHoldingResults({
      inContextDrawMatchUps: view.inContextDrawMatchUps,
      matchUpsMap: getMatchUpsMap({ drawDefinition }),
    });
    for (const m of byes)
      if (!m.tieMatchUps && m.matchUpId !== request.matchUpId)
        prefix.push({ op: 'setMatchUpBye', matchUpId: m.matchUpId, restoresBye: true });
  }
  if (!prefix.length) return;
  const entered = step(prefix, request);
  if (!entered?.ops) return;
  const ops = [...prefix, ...entered.ops];
  return args.settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

// An earlier exchange can leave an exit in a seat its loser no
// longer holds. A pending receipt has no award to withdraw. Remove
// it before considering the new claim from the other feeder.
function releasedArrival({ view, step, request, route, settles }: PlanArgs) {
  if (!step || route !== 'winner' || view.isTeam || view.line || view.existing.winningSide) return;
  const landing = indexed(view, view.targets.loserMatchUpId);
  if (!landing) return;
  const prefix: OutcomeOp[] = [];
  // The other arm can already have sent its player through a BYE.
  // Check both feeds to the meeting, leaving other receipts alone.
  const next = indexed(view, landing.winnerMatchUpId);
  if (!next || next.structureId !== landing.structureId) return;
  const feeders = view.inContextDrawMatchUps?.filter(
    (m) => m.winnerMatchUpId === next.matchUpId && m.matchUpStatus === BYE,
  );
  for (const match of [...(feeders ?? []), next]) {
    if (match.structureId !== landing.structureId || match.winningSide || !match.sideExitProvenance || match.score)
      continue;
    const entries = Object.values(match.sideExitProvenance);
    const [receipt] = entries;
    if (entries.length !== 1 || !receipt.sourceMatchUpId || !carriedExitStatus(receipt)) continue;
    const source = indexed(view, receipt.sourceMatchUpId);
    if (!source?.winningSide || !source.loserMatchUpId || source.matchUpStatus !== receipt.previousMatchUpStatus)
      continue;
    const carrier = source.sides?.find((s) => s.sideNumber === 3 - source.winningSide!)?.participantId;
    if (!carrier || match.sides?.some((s) => s.participantId === carrier)) continue;
    if (!removeClaims(view, { match, positions: new Set(), sources: new Set([source.matchUpId]) }, prefix, true))
      return;
  }
  if (!prefix.length) return;
  const entered = step(prefix, request);
  if (!entered?.ops) return;
  const ops = [...prefix, ...entered.ops];
  return settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

function repeatedAward(args: PlanArgs) {
  const { request, view, write } = args;
  if (
    (args.route !== APPLY_VALUES && args.route !== 'winner') ||
    view.line ||
    view.isTeam ||
    !write ||
    !noScoreSubmitted(request.score) ||
    !view.existing.carriedExit ||
    write.winningSide !== view.existing.winningSide ||
    write.matchUpStatus !== view.existing.matchUpStatus ||
    request.statusReasons?.input.submitted
  )
    return;
  const source = indexed(view, request.matchUpId);
  const side = write.winningSide && 3 - write.winningSide;
  if (
    !source ||
    !side ||
    !view.retainedReceiptKey?.(source, side) ||
    carriedExitStatus(source.sideExitProvenance?.[side]) !== write.matchUpStatus
  )
    return;
  return firstResultProgram(args, [], args.route === 'winner' ? 'direction' : 'local');
}

// A hand BYE can leave no seat for the loser. A player who passed
// the BYEs can also have a result of their own beyond them.
function lossStopsAtBye({ route, view, request, write }: PlanArgs) {
  const { targets, existing } = view;
  if (
    route !== APPLY_VALUES ||
    view.line ||
    view.isTeam ||
    !write?.winningSide ||
    existing.winningSide !== write.winningSide ||
    existing.matchUpStatus !== COMPLETED ||
    !propagatesSingleExit(request) ||
    targets.loserMatchUpStatus !== BYE ||
    !targets.loserTargetSeat?.opponentBye
  )
    return false;
  let match = indexed(view, targets.loserMatchUpId);
  if (!match || match.sideExitProvenance) return false;
  if (targets.loserTargetSeat.bye) return true;
  const loser = targets.sideParticipantIds[write.winningSide === 1 ? 2 : 1];
  if (!loser || targets.loserTargetSeat.participantId !== loser) return false;
  const seen = new Set<string>();
  while (match?.matchUpStatus === BYE && !match.sideExitProvenance && !seen.has(match.matchUpId)) {
    seen.add(match.matchUpId);
    match = indexed(view, match.winnerMatchUpId);
  }
  return (
    match?.matchUpStatus === INCOMPLETE &&
    !match.winningSide &&
    !match.sideExitProvenance &&
    match.sides?.some((s) => s.participantId === loser)
  );
}

// The player was already put out here by the director. Changing the
// feeder's carry does not withdraw that decision or create a second loss.
function retainedLocalLoss(args: PlanArgs) {
  if (lossStopsAtBye(args)) {
    const refresh = refreshWinnerReceipts(args);
    if (refresh)
      return firstResultProgram(
        { ...args, keepsLoserClaim: true },
        refresh,
        args.direction?.loser?.arrives ? 'direction' : 'local',
        args.view,
      );
  }
  const { view, request, write, route } = args;
  const { targets, existing } = view;
  const side = write?.winningSide;
  if (
    view.isTeam ||
    view.line ||
    view.group ||
    !side ||
    existing.winningSide !== side ||
    !request.matchUpId ||
    !bareResultRequest(request) ||
    (existing.scoreHasValue && write.matchUpStatus !== WALKOVER) ||
    existing.carriedExit ||
    existing.hasSideExitProvenance ||
    (route !== 'winner' && route !== APPLY_VALUES)
  )
    return;
  if (
    route === APPLY_VALUES &&
    args.direction?.loser?.bye &&
    targets.loserTargetSeat?.bye &&
    !targets.loserMatchUpCarriesSourceExit &&
    !propagatesSingleExit(request)
  )
    return firstResultProgram(args, [], 'local');
  const source = indexed(view, request.matchUpId);
  const target = indexed(view, targets.loserMatchUpId);
  const loser = targets.sideParticipantIds[side === 1 ? 2 : 1];
  if (
    !source?.structureId ||
    !target ||
    !loser ||
    targets.loserTargetSeat?.participantId !== loser ||
    !holdsPosition(target, loser, targets.loserTargetDrawPosition)
  )
    return;
  const loss = target.sides?.find((s) => s.participantId === loser)?.sideNumber;
  if (!loss) return;
  const mark = target.sideExitProvenance?.[loss];
  const key = feederReceiptKey('loser', source.structureId, source.matchUpId);
  const { matchUpId, matchUpStatus } = target;
  const refresh = refreshWinnerReceipts(args);
  if (!refresh) return;
  if (
    mark?.sourceMatchUpId === matchUpId &&
    view.retainedReceiptKey?.(target, loss) === key &&
    carriedExitStatus(mark)
  ) {
    if (target.winningSide || !(isDoubleExit(matchUpStatus) || isRecordedHere(target))) return;
  } else {
    if (!matchUpStatus || !vacantAward(view) || !propagatesSingleExit(request)) return;
    refresh.push(
      { op: 'setMatchUpResult', matchUpId, matchUpStatus, removesWinningSide: true, retainedExitPlanned: true },
      {
        op: 'mergeSideExitProvenance',
        matchUpId,
        provenance: { [key]: { matchUpStatus, previousMatchUpStatus: matchUpStatus, sourceMatchUpId: matchUpId } },
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
  }
  return firstResultProgram(
    { ...args, keepsLoserClaim: true },
    refresh,
    route === 'winner' ? 'direction' : 'local',
    view,
  );
}

// Relabel both the meeting and the exit it produced. A saved double
// with only one receipt has no second label to infer, so the caller
// updates just the known receipt in that case.
function relabelMeeting(
  view: OutcomeView,
  target: HydratedMatchUp,
  updated: MatchUpStatusUnion,
): OutcomeOp[] | undefined {
  if (updated === target.matchUpStatus) return [];
  const { matchUpId } = target;
  const ops: OutcomeOp[] = [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus: updated, retainedExitPlanned: true, removesWinningSide: true },
  ];
  const next = indexed(view, target.winnerMatchUpId);
  if (!next || !exitCarriedFrom({ sourceMatchUpId: matchUpId, matchUp: next })) return ops;
  const onward = relabelFeed(view, target, next, updated, new Set());
  return onward && [...ops, ...onward];
}

// The same loser seat can carry a different single exit while
// keeping its opponent's award, or both exits can still meet there.
function changedLossLabel(args: PlanArgs) {
  const { view, write, request, route } = args;
  if (
    view.isTeam ||
    view.line ||
    !write?.winningSide ||
    !request.matchUpId ||
    (route !== APPLY_VALUES && route !== 'swap' && route !== 'winner') ||
    (route === 'winner' &&
      (write.winningSide !== view.existing.winningSide || write.matchUpStatus !== view.existing.matchUpStatus)) ||
    !propagatesSingleExit(request) ||
    (write.matchUpStatus !== WALKOVER && write.matchUpStatus !== DEFAULTED)
  )
    return;
  if (route === 'swap' && !view.targets.swap?.relabels) return;
  const target = indexed(view, view.targets.loserMatchUpId);
  const claims = view.inContextDrawMatchUps?.filter((m) =>
    exitCarriedFrom({ sourceMatchUpId: request.matchUpId, matchUp: m }),
  );
  if (!target || claims?.length !== 1 || claims[0].matchUpId !== target.matchUpId || target.sideStatusCodes) return;
  const entry = Object.entries(target.sideExitProvenance ?? {}).find(
    ([, r]) => r.sourceMatchUpId === request.matchUpId,
  );
  if (!entry) return;
  const [side, mark] = entry;
  const key = view.retainedReceiptKey?.(target, Number(side));
  if (!key || !carriedExitStatus(mark)) return;
  if (write.matchUpStatus === view.existing.matchUpStatus && carriedExitStatus(mark) === write.matchUpStatus) return;
  const single = target.winningSide === 3 - Number(side) && target.matchUpStatus === carriedExitStatus(mark);
  const other = carriedExitStatus(target.sideExitProvenance?.[3 - Number(side)]);
  if (!single && !isDoubleExit(target.matchUpStatus)) return;
  const refresh = refreshWinnerReceipts(args);
  if (!refresh) return;
  const { matchUpId } = target;
  const ops = [...swapOps(view, route), ...refresh];
  const status = write.matchUpStatus;
  if (!single && other) {
    const updated = collapseDoubleExitStatus([status, other]);
    const onward = relabelMeeting(view, target, updated);
    if (!onward) return;
    ops.push(...onward);
  }
  if (single)
    ops.push({
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus: status,
      winningSide: side === '1' ? 2 : 1,
      retainedExitPlanned: true,
    });
  ops.push(
    {
      op: 'mergeSideExitProvenance',
      matchUpId,
      provenance: { [key]: { ...mark, matchUpStatus: status, previousMatchUpStatus: status } },
    },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
  );
  return firstResultProgram(args, ops, route === 'winner' ? 'direction' : 'local', view);
}

// A cleared position is assigned again when its new loser arrives.
function remainingRelabels(swaps: OutcomeOp[], removal: OutcomeOp[]) {
  return swaps.filter(
    (op) =>
      op.op !== 'relabelPosition' ||
      !removal.some(
        (c) => c.op === 'clearPosition' && c.structureId === op.structureId && c.drawPosition === op.drawPosition,
      ),
  );
}

// When taking away this award would unseat somebody who played on,
// do the exchange without sending a second exit into it.
function holdsExchangedPlace(view: OutcomeView, match: HydratedMatchUp) {
  // A BYE passes the same position to its first opponent.
  const player = view.targets.loserTargetSeat?.participantId;
  const award =
    match.matchUpStatus === BYE && player && match.structureId
      ? standingMatchUp(view.inContextDrawMatchUps, match.structureId, player)
      : match;
  if (award && match.matchUpStatus === BYE && hasEarnedResult(award)) return true;
  return (
    award?.winningSide &&
    award.sideExitProvenance &&
    award.sides?.some(
      (s) => s.sideNumber === award.winningSide && s.drawPosition === view.targets.loserTargetDrawPosition,
    ) &&
    enteredFrom(view, indexed(view, award.winnerMatchUpId))
  );
}

function exchangedAward(
  match: HydratedMatchUp,
  prior: MatchUpStatusUnion,
  status: typeof WALKOVER | typeof DEFAULTED,
  beyondBye: boolean,
  other?: MatchUpStatusUnion,
): OutcomeOp | undefined {
  const { matchUpStatus, matchUpId, winningSide } = match;
  // A hand BYE can leave the player's receipt waiting on its own beyond
  // the BYE. Give it the corrected status without awarding a winner.
  if (beyondBye && !other && !winningSide && matchUpStatus === TO_BE_PLAYED)
    return {
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus: status,
      removesWinningSide: true,
      retainedExitPlanned: true,
    };
  if (other ? !isDoubleExit(matchUpStatus) : matchUpStatus !== prior) return;
  const updated = other ? collapseDoubleExitStatus([other, status]) : status;
  if (other && updated !== matchUpStatus) return;
  return {
    op: 'setMatchUpResult',
    matchUpId,
    matchUpStatus: updated,
    winningSide: winningSide === 1 || winningSide === 2 ? winningSide : undefined,
    retainedExitPlanned: true,
  };
}

// Follow a carried loss through its BYEs and any subsequent loser
// link. Only a receipt from this path can change the next award.
function exchangedCarry(view: OutcomeView, sourceId: string, status: typeof WALKOVER | typeof DEFAULTED) {
  const ops: OutcomeOp[] = [];
  let match = indexed(view, view.targets.loserMatchUpId);
  let origin = sourceId;
  let beyondBye = false;
  const seen = new Set<string>();
  while (match && !seen.has(match.matchUpId)) {
    const { matchUpId, sideExitProvenance: exits, winningSide } = match;
    const side = ([1, 2] as const).find((n) => exits?.[n]?.sourceMatchUpId === origin);
    const prior = side && exits?.[side];
    const previous = carriedExitStatus(prior);
    if (!prior || !side || !previous) break;
    const key = view.retainedReceiptKey?.(match, side);
    if (!key || !scoreless(match) || side === winningSide) return;
    seen.add(matchUpId);
    const bye = match.matchUpStatus === BYE;
    const other = carriedExitStatus(exits?.[3 - side]);
    if (!bye) {
      const update = exchangedAward(match, previous, status, beyondBye, other);
      if (!update) return;
      ops.push(update);
    }
    ops.push(
      {
        op: 'mergeSideExitProvenance',
        matchUpId,
        provenance: { [key]: { ...prior, matchUpStatus: status, previousMatchUpStatus: status } },
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
    if (!bye && other) break;
    beyondBye = bye;
    if (!bye) origin = matchUpId;
    match = indexed(view, bye ? match.winnerMatchUpId : match.loserMatchUpId);
  }
  return ops.length ? ops : undefined;
}

// In an allowed exchange, later results belong to the positions they
// were entered on. Only the players move. A pending carry can leave
// without disturbing the player who advanced through a BYE.
function awardPlayedOn(view: OutcomeView, match: HydratedMatchUp, carried: HydratedMatchUp[]) {
  return (
    carried.length === 1 &&
    carried[0].matchUpId === match.matchUpId &&
    !!match.winningSide &&
    enteredFrom(view, indexed(view, match.winnerMatchUpId))
  );
}

function carryAfterSwap(args: PlanArgs, arrivals: OutcomeOp[], match: HydratedMatchUp) {
  const { loserTargetDrawPosition: drawPosition, loserTargetSeat: seat } = args.view.targets;
  const participantId = seat?.participantId;
  if (!participantId || !drawPosition || match.matchUpStatus !== TO_BE_PLAYED || match.sideExitProvenance) return;
  const removal: OutcomeOp[] = [{ op: 'clearPosition', structureId: match.structureId, drawPosition, participantId }];
  return replaceLoser(args, [...removal, ...remainingRelabels(arrivals, removal)], 'local');
}

function exchangesFrom(view: OutcomeView, origin: string) {
  return view.inContextDrawMatchUps?.filter((m) => exitCarriedFrom({ sourceMatchUpId: origin, matchUp: m })) ?? [];
}

function swapAward(args: PlanArgs, match: HydratedMatchUp, arrivals: OutcomeOp[], carried: HydratedMatchUp[]) {
  const { view, write } = args;
  if (write?.matchUpStatus === COMPLETED && awardPlayedOn(view, match, carried)) {
    const blankExitSide = match.winningSide === 1 ? 2 : 1;
    return firstResultProgram(
      args,
      [...arrivals, { op: 'setSideExitProvenance', matchUpId: match.matchUpId, blankExitSide }],
      'local',
      view,
    );
  }
  const removed = withdrawnClaims(args, HELD_LOSER);
  if (
    !removed?.length ||
    removed[0].op !== 'clearPosition' ||
    removed[0].structureId !== match.structureId ||
    removed[0].drawPosition !== view.targets.loserTargetDrawPosition
  )
    return;
  // The exchanged loser keeps this seat. A later seat earned only
  // by the withdrawn award is no longer theirs to exchange.
  const released = removed.slice(1);
  return firstResultProgram(args, [...released, ...remainingRelabels(arrivals, released)], 'local', view);
}

function standingSwap(args: PlanArgs) {
  const { request, view, write } = args;
  const { swap, loserMatchUpId } = view.targets;
  if (
    args.route !== 'swap' ||
    !swap?.relabels ||
    view.line ||
    view.isTeam ||
    !request.matchUpId ||
    !write?.winningSide ||
    !request.flags.allowChangePropagation ||
    args.direction?.decider
  )
    return;
  const match = indexed(view, loserMatchUpId);
  if (
    !match ||
    !swap.relabels.some(
      (r) => r.structureId === match.structureId && r.drawPosition === view.targets.loserTargetDrawPosition,
    )
  )
    return;
  const refresh = refreshWinnerReceipts(args);
  if (!refresh) return;
  const arrivals = [...swapOps(view, 'swap'), ...refresh];
  const origin = request.matchUpId;
  const carried = exchangesFrom(view, origin);
  const propagate = propagatesSingleExit({ ...request, matchUpStatus: write.matchUpStatus });
  if (!carried.length) {
    if (propagate && !hasEarnedResult(match) && !holdsExchangedPlace(view, match))
      return carryAfterSwap(args, arrivals, match);
  } else if (propagate) {
    if (write.matchUpStatus !== WALKOVER && write.matchUpStatus !== DEFAULTED) return;
    const updated = exchangedCarry(view, origin, write.matchUpStatus);
    if (!updated) return;
    return firstResultProgram(args, [...arrivals, ...updated], 'local', view);
  }
  if (isDoubleExit(match.matchUpStatus) && carried.length === 1 && carried[0].matchUpId === match.matchUpId) {
    const removal = withdrawnClaims(args, HELD_LOSER);
    if (!removal?.length) return;
    return replaceLoser(args, [...removal, ...remainingRelabels(arrivals, removal)], 'local');
  }
  if (carried.some((target) => target.winningSide)) {
    return swapAward(args, match, arrivals, carried);
  }
  for (const target of carried) {
    if (target.winningSide || target.score || (target.matchUpStatus !== BYE && !SINGLE_EXITS.has(target.matchUpStatus)))
      return;
    if (!removeClaims(view, { match: target, positions: new Set(), sources: new Set([origin]) }, arrivals, true))
      return;
  }
  const stated = { ...request, matchUpStatus: write.matchUpStatus };
  return firstResultProgram({ ...args, request: stated, keepsLoserClaim: true }, arrivals, 'local', view);
}

// Reconsider the result on the draw left by a complete clear. A
// downstream hold or an incomplete step rules out this composition.
function enteredAfterClear(args: PlanArgs, open: OutcomeOp[] = []): OutcomePlan | undefined {
  const { view, request, write, route, step } = args;
  if (!step || view.isTeam || view.line || !write || !request.matchUpId) return;
  if (indexed(view, request.matchUpId)?.tieMatchUps) return;
  if (
    !view.existing.winningSide &&
    !isDoubleExit(view.existing.matchUpStatus) &&
    view.existing.matchUpStatus !== ABANDONED
  )
    return;
  if (route === CLEAR_SCORE || route === REMOVE_DIRECTED || route === 'noop') return;
  // The same player still occupies the losing seat, so a separate
  // clear must not take back the award against that player.
  if (write.winningSide && write.winningSide === view.existing.winningSide && vacantAward(view)) return;
  const cleared = step(open, {
    matchUpId: request.matchUpId,
    matchUpStatus: TO_BE_PLAYED,
    score: { sets: [] },
    flags: { propagateRetirementAsExit: request.flags.propagateRetirementAsExit },
  });
  if (!cleared?.ops?.length) return;
  const entered = step([...open, ...cleared.ops], {
    ...request,
    matchUpStatus: write.matchUpStatus,
    flags: { ...request.flags, allowChangePropagation: false },
  });
  if (!entered?.ops) return;
  const ops = [...cleared.ops, ...withPointsPlayed(args, entered.ops, cleared.ops)];
  return args.settles?.(open.length ? [...open, ...ops] : ops) ? undefined : { ops, shape: entered.shape };
}

/**
 * The points already played stay with a status that keeps them, though the result they gave was taken back. A walkover,
 * also one of both sides, was not played and has none.
 */
function withPointsPlayed({ request, view, write }: PlanArgs, ops: OutcomeOp[], withdrawal?: OutcomeOp[]): OutcomeOp[] {
  const { score, scoreHasValue } = view.existing;
  // The first winner's seat is released on the projected clear. A
  // cancellation here keeps played points and creates no blank score.
  if (write?.matchUpStatus === CANCELLED && !request.score && releasesOtherFinalist(view, withdrawal)) {
    return ops.map((op) =>
      op.op === 'setMatchUpResult' && op.matchUpId === request.matchUpId
        ? { ...op, resetsScore: undefined, score: scoreHasValue ? score : undefined }
        : op,
    );
  }
  if (request.score || !score || !write) return ops;
  // A fresh cancellation drops the tally and keeps the played lines.
  if (view.teamWinnerFromLines && write.matchUpStatus === CANCELLED) return ops;
  const walkover = write.matchUpStatus === WALKOVER || write.matchUpStatus === DOUBLE_WALKOVER;
  if (!walkover && (!scoreHasValue || isDoubleExit(write.matchUpStatus) || write.resetsScore || write.omitsScore))
    return ops;
  // The temporary clear also removed the list of lines behind these points.
  // Restore it only when the same score is carried into a held decision.
  const team =
    view.isTeam && teamDecisionStands(view.existing.matchUpStatus) && teamDecisionStands(write.matchUpStatus)
      ? indexed(view, request.matchUpId)
      : undefined;
  const ids = team && exitScoreLines(team);
  const points = walkover
    ? { resetsScore: true as const }
    : { resetsScore: undefined, score, ...(ids && { exitScoreLines: ids }) };
  return ops.map((op) =>
    op.op === 'setMatchUpResult' && op.matchUpId === request.matchUpId ? { ...op, ...points } : op,
  );
}

const UNFINISHED = new Set<string | undefined>([INCOMPLETE, ABANDONED, CANCELLED, SUSPENDED]);

// A team that leaves a match called off, with none of its lines played, takes that label with it.
function releasesCalledOff({ view, write }: PlanArgs): boolean {
  if (!view.isTeam || !view.existing.winningSide || write?.winningSide === view.existing.winningSide) return false;
  const calledOff = (matchUpId?: string): boolean => {
    const target = indexed(view, matchUpId);
    if (target?.matchUpStatus === BYE) return calledOff(target.winnerMatchUpId);
    return target?.matchUpStatus === ABANDONED || target?.matchUpStatus === CANCELLED;
  };
  return calledOff(view.targets.winnerMatchUpId) || calledOff(view.targets.loserMatchUpId);
}

// An unfinished match without points holds neither place. Plan on the open places,
// but remove the label and its reason only if the players actually change.
function beforeUnfinishedMatch(args: PlanArgs, planned?: OutcomePlan): OutcomePlan | undefined {
  const { view, request, write, step, settles } = args;
  const double = isDoubleExit(view.existing.matchUpStatus);
  const arrival = write?.winningSide && openSource(view);
  if (
    !step ||
    (view.isTeam && !arrival) ||
    view.line ||
    !(view.existing.winningSide || double || write?.winningSide || isDoubleExit(write?.matchUpStatus))
  )
    return;
  const open: Extract<OutcomeOp, { op: 'setMatchUpResult' }>[] = [];
  const receivers = new Set([view.targets.winnerMatchUpId, view.targets.loserMatchUpId]);
  for (const id of receivers) {
    const target = indexed(view, id);
    // Removing an automatic award can take its winner out of a later
    // match even when the original winner stays in place.
    const award = target?.winningSide ? target.sideExitProvenance?.[3 - target.winningSide] : undefined;
    if (
      target &&
      (target.matchUpStatus === BYE ||
        (award?.sourceMatchUpId && award.sourceMatchUpId !== id && carriedExitStatus(award) === target.matchUpStatus))
    ) {
      receivers.add(target.winnerMatchUpId);
      continue;
    }
    if (
      !target ||
      (target.matchUpStatus !== ABANDONED &&
        target.matchUpStatus !== CANCELLED &&
        (target.matchUpStatus !== INCOMPLETE || view.existing.winningSide || double)) ||
      target.winningSide ||
      !scoreless(target)
    )
      continue;
    if (target.sideExitProvenance || (target.tieMatchUps && !arrival)) continue;
    const { matchUpId } = target;
    open.push({
      op: 'setMatchUpResult',
      matchUpId,
      matchUpStatus: TO_BE_PLAYED,
      clearsResult: true,
      statusReasons: callStatusReasons(matchUpId, { clear: true }, target),
    });
  }
  if (!open.length) return;
  let entered = planned ?? step(open, request);
  // A new winner may first need both feeds of the former double exit
  // cleared. The called-off match must be open for both steps.
  if (!entered?.ops && double && write?.winningSide) entered = enteredAfterClear(args, open);
  if (!entered?.ops) return;
  // Replacing an exit can take the winner back and immediately seat the same
  // player. Those two temporary moves must not cancel the receiver's own status.
  const sameWinner = !!view.existing.winningSide && write?.winningSide === view.existing.winningSide;
  // Changing only the label of a double exit also keeps the awarded winner.
  const relabel = double && isDoubleExit(request.matchUpStatus);
  const stays = new Set(
    open.filter((m) => relabel || (sameWinner && m.matchUpId === view.targets.winnerMatchUpId)).map((m) => m.matchUpId),
  );
  // A withdrawn award can temporarily unseat a player farther on. Keep the
  // entered result and score if both places survive and no exit reaches them.
  const final = sameWinner ? args.project?.(entered.ops)?.inContextDrawMatchUps : undefined;
  const moving = open.filter(({ matchUpId }) => {
    const after = final?.find((m) => m.matchUpId === matchUpId);
    const target = indexed(view, matchUpId)!;
    if (!after || after.sideExitProvenance || after.matchUpStatus !== target.matchUpStatus) return true;
    if (target.sides?.length !== 2 || !target.sides.every((s) => holdsPosition(after, s.participantId, s.drawPosition)))
      return true;
    stays.add(matchUpId);
    return false;
  });
  const steps = stays.size
    ? entered.ops.filter((op) => {
        if (op.op === 'setMatchUpDrawPositions') return !stays.has(op.matchUpId);
        return op.op !== 'stampUpdatedAt' || op.entity !== 'matchUp' || !stays.has(op.id);
      })
    : entered.ops;
  const waiting = new Set<string>();
  const reset = moving.filter(({ matchUpId }) => {
    const target = indexed(view, matchUpId)!;
    // A called-off match can take a new occupant or a carried exit.
    // A direct exchange leaves no vacancy to lift the status.
    if (target.matchUpStatus === ABANDONED || target.matchUpStatus === CANCELLED) {
      const carry = steps.some((op) => op.op === 'mergeSideExitProvenance' && op.matchUpId === matchUpId);
      const leaves = steps.some(
        (op) =>
          op.op === 'clearPosition' &&
          op.structureId === target.structureId &&
          target.sides?.some((side) => side.participantId === op.participantId),
      );
      const seats = steps.findLast((op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === matchUpId);
      // On a named draw only a new seat keeps the label. Any result
      // arriving with it is still written.
      if (!openSource(view)) {
        if (sameWinner && carry) return false;
        if (
          !leaves &&
          steps.some(
            (op) =>
              op.op === 'setMatchUpDrawPositions' &&
              op.matchUpId === matchUpId &&
              op.drawPositions.length > (target.drawPositions?.length ?? 0),
          )
        )
          return false;
      } else {
        const replaced =
          args.route === 'swap' && write?.winningSide && sideDrawPosition(view, write.winningSide as 1 | 2);
        const occupied =
          seats?.op === 'setMatchUpDrawPositions' &&
          (positionsOf(target).every((position) => seats.drawPositions.includes(position)) ||
            (replaced && seats.drawPositions.includes(replaced)));
        const link = matchUpId === view.targets.loserMatchUpId ? 'loser' : 'winner';
        const prior = view.existing.winningSide;
        const seat = view.targets.loserTargetDrawPosition;
        const exchangedLoss =
          link === 'loser' &&
          (prior === 1 || prior === 2) &&
          !!write?.winningSide &&
          !sameWinner &&
          !!seat &&
          positionsOf(target).includes(seat) &&
          (!firstLossFeed(view) || view.targets.priorWinsBefore[prior] === 0);
        const action = calledOffArrival({
          carry: carry ? link : undefined,
          sameWinner,
          // A name can leave a linked seat that the new loser still fills.
          leaves: leaves && !exchangedLoss,
          occupied: exchangedLoss || !!occupied,
        });
        if (action === 'wait') waiting.add(matchUpId);
        if (action !== 'release') return false;
      }
    }
    return steps.some((op) =>
      op.op === 'clearPosition'
        ? op.structureId === target.structureId && target.sides?.some((s) => s.participantId === op.participantId)
        : (op.op === 'setMatchUpDrawPositions' || op.op === 'setMatchUpResult' || op.op === 'setMatchUpBye') &&
          op.matchUpId === matchUpId,
    );
  });
  if (planned && !reset.length && !stays.size) return;

  const ops = [...reset, ...steps.filter((op) => op.op !== 'setMatchUpResult' || !waiting.has(op.matchUpId))];
  return settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

/**
 * A match called unfinished has no winner and has sent nobody on: a result on it, or on one of its lines, is planned as
 * on a match still to be played. The points and the lines it holds stay until that result replaces them.
 */
function enteredOnUnfinished(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write, step, route, settles, drawDefinition } = args;
  const matchUpId = view.line ? view.line.dualMatchUpId : request.matchUpId;
  const matchUp = indexed(view, matchUpId);
  if (!step || !write || !matchUp || matchUp.winningSide || view.line?.autoCalcDisabled || route === 'noop') return;
  const waiting = matchUp.matchUpStatus === NOT_PLAYED || matchUp.matchUpStatus === AWAITING_RESULT;
  if (waiting) {
    if (Object.keys(matchUp.sideExitProvenance ?? {}).length) return;
    if (!view.line && !write.winningSide && !isDoubleExit(write.matchUpStatus)) return;
  } else if (!UNFINISHED.has(matchUp.matchUpStatus) || UNFINISHED.has(write.matchUpStatus)) return;

  // An awaiting score is still play. Defaults and retirements keep it unless the caller supplies a replacement.
  const drops =
    !matchUp.tieMatchUps &&
    (waiting
      ? write.matchUpStatus === WALKOVER || write.matchUpStatus === DOUBLE_WALKOVER || noScoreSubmitted(matchUp.score)
      : isDoubleExit(write.matchUpStatus));
  // A score entered with NOT_PLAYED can hide the tally. The standing lines still count.
  const tally = waiting && !view.line && matchUp.tieMatchUps ? view.reopenedTally?.(matchUp) : undefined;
  const played =
    Boolean(tally) || Boolean(matchUp.score?.sets?.length) || matchUp.tieMatchUps?.some((line) => line.winningSide);
  const open: OutcomeOp[] = [
    {
      op: 'setMatchUpResult',
      ...(drops ? { clearsResult: true } : { omitUndefinedResultKeys: 'keepScore' }),
      ...(tally && { score: tally.score }),
      matchUpStatus: played && !drops ? IN_PROGRESS : TO_BE_PLAYED,
      matchUpId: matchUp.matchUpId,
    },
  ];
  const entered = step(open, request);
  if (!entered?.ops) return;
  const ops = [...open, ...entered.ops];
  // A winner already decided by the lines reaches the next match with its line-up.
  // A first win entered directly on the dual has no deciding line to carry it.
  const winner = tally?.winningSide;
  if (drawDefinition && (winner === 1 || winner === 2) && winner === write.winningSide) {
    const team = view.targets.sideParticipantIds[winner];
    const arrivals = arrivedLineUpOps(args, drawDefinition, ops, team);
    if (arrivals) ops.push(...arrivals);
  }
  return settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

/**
 * A decided team match is opened again with its lines as they are, and the call is then planned on the draw that leaves:
 * a result on the match, or on one of its lines. What the match had sent on is taken back once, and sent on once.
 */
function enteredOnReopenedMatch(args: PlanArgs): OutcomePlan | undefined {
  const { view, request, write, route, step } = args;
  const { line, existing } = view;
  if (!step || !write || !request.matchUpId || (!view.isTeam && !line) || line?.autoCalcDisabled) return;
  const decided = line
    ? line.dualWinningSide || isDoubleExit(line.dualMatchUpStatus)
    : existing.winningSide || isDoubleExit(existing.matchUpStatus);
  // a match that holds a third position is damaged: what belongs there is not read from this call
  if (view.inContextDrawMatchUps?.some((m) => (m.drawPositions?.filter(Boolean).length ?? 0) > 2)) return;
  // the match's own clear is the first step already
  if (!decided || (!line && (route === CLEAR_SCORE || route === REMOVE_DIRECTED || route === 'noop'))) return;
  const { flags } = request;
  const matchUpId = line ? line.dualMatchUpId : request.matchUpId;
  const reset = step([], {
    flags: { propagateRetirementAsExit: flags.propagateRetirementAsExit },
    matchUpStatus: TO_BE_PLAYED,
    score: { sets: [] },
    matchUpId,
  });
  const cleared = reset?.ops || !line ? reset : withoutCarries(args, matchUpId);
  // the match is opened, not reset: what a clear takes from its lines they keep
  const lines = new Set(indexed(view, matchUpId)?.tieMatchUps?.map((tieMatchUp) => tieMatchUp.matchUpId));
  const ofLine = (op: OutcomeOp) =>
    ('matchUpId' in op && !!op.matchUpId && lines.has(op.matchUpId)) ||
    (op.op === 'stampUpdatedAt' && op.entity === 'matchUp' && lines.has(op.id));
  // nor does it lose the format its lines were played in
  const played = (op: OutcomeOp): OutcomeOp =>
    op.op === 'setMatchUpResult' && op.matchUpId === matchUpId ? { ...op, clearsInheritedTieFormat: undefined } : op;
  const opened = cleared?.ops && { ops: cleared.ops.filter((op) => !ofLine(op)).map(played) };
  if (!opened?.ops?.length) return;
  const entered = step(
    opened.ops,
    line
      ? request
      : { ...request, matchUpStatus: write.matchUpStatus, flags: { ...flags, allowChangePropagation: false } },
  );
  if (!entered?.ops) return;
  const ops = [...opened.ops, ...(line ? entered.ops : withPointsPlayed(args, entered.ops))];
  return args.settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

/**
 * The exits carried into a match, taken back where each was entered: its result stands and is no longer carried on. That
 * is what a line played in the match does.
 */
function withoutCarries({ view, step, request }: PlanArgs, matchUpId?: string): OutcomePlan | undefined {
  const receipts = Object.values(indexed(view, matchUpId)?.sideExitProvenance ?? {});
  const sources = new Set(receipts.map((receipt) => receipt?.sourceMatchUpId));
  const ops: OutcomeOp[] = [];
  for (const id of sources) {
    const source = indexed(view, id);
    const winningSide = source?.winningSide as 1 | 2 | undefined;
    if (!step || !source || !winningSide) return;
    const { propagateRetirementAsExit } = request.flags;
    const flags = { propagateRetirementAsExit, propagateExitStatus: false };
    const withdrawn = step(ops, { matchUpStatus: source.matchUpStatus, winningSide, matchUpId: id, flags });
    if (!withdrawn?.ops) return;
    ops.push(...withdrawn.ops);
  }
  const ofSource = (op: OutcomeOp) =>
    ('matchUpId' in op && sources.has(op.matchUpId)) ||
    (op.op === 'stampUpdatedAt' && op.entity === 'matchUp' && sources.has(op.id));
  return { ops: ops.filter((op) => !ofSource(op)), shape: 'local' };
}

/**
 * A team moves through the draw as a player does. What a player's result would send on and take back is planned by the
 * same rules, and what only a team has is added: the lines of a cleared match, and the line-ups of the teams moved.
 */
function movedAsPlayers(args: PlanArgs): OutcomePlan | undefined {
  const { view, drawDefinition, route, write } = args;
  if (!view.isTeam || view.line || view.group || view.draw.tallied || !drawDefinition || !write) return;
  const { rebuild, landing } = args;
  const individual = (after: OutcomeView): OutcomeView => ({ ...after, isTeam: false, teamsAsPlayers: true });
  const next: PlanArgs = {
    ...args,
    view: individual(view),
    direction: route && planDirection(args.request, individual(view), route),
    outerDual: undefined,
    rebuild:
      rebuild &&
      ((ops, to) => {
        const after = rebuild(ops, to);
        const opened = after && individual(after.view);
        return opened && { view: opened, direction: planDirection(args.request, opened, to) };
      }),
    landing:
      landing &&
      ((...params) => {
        const after = landing(...params);
        return after && { ...after, view: individual(after.view) };
      }),
  };
  const plan =
    route === RESULT_TO_DOUBLE_EXIT
      ? resultToDoubleExit(next)
      : (repeatExit(next) ?? changedPath(next) ?? enteredPlan(next));
  const moved = plan.ops && !args.settles?.(plan.ops) ? plan : correctedResult(next, plan);
  // A retry without lines opens an in-progress dual. A carried exit
  // must see the entered receiver that the first plan considered.
  if (!moved?.ops && openSource(view) && next.direction?.loser?.exit && view.targets.loserMatchUpStatus === IN_PROGRESS)
    return;
  return withLinesAndLineUps(args, moved?.ops ? moved : args.asPlayers?.());
}

// The seat was taken back by treating the team as one player. Restore
// what the dual's own call says about the lines and their points.
function qualifyingDualResult({ view, route, request, write }: PlanArgs, ops: OutcomeOp[]): OutcomeOp[] {
  return ops.map((op) => {
    if (op.op !== 'setMatchUpResult' || op.matchUpId !== request.matchUpId) return op;
    if (op.clearsResult) return view.clearsInheritedTieFormat ? { ...op, clearsInheritedTieFormat: true } : op;
    if (route !== 'existing-winner-removed') return op;
    const result = view.dualSides ? { ...op, ensuredSides: view.dualSides } : op;
    if (op.matchUpStatus === ABANDONED && request.score) return { ...result, score: request.score };
    if (op.matchUpStatus === CANCELLED && view.teamWinnerFromLines && view.existing.scoreHasValue)
      return { ...result, resetsScore: undefined, score: view.existing.score };
    if (op.matchUpStatus === NOT_PLAYED && write?.matchUpStatus === IN_PROGRESS)
      return { ...result, matchUpStatus: IN_PROGRESS };
    return result;
  });
}

/** What only a team has: the lines of a match that is cleared, and the line-ups of the teams that moved. */
function withLinesAndLineUps(args: PlanArgs, moved?: OutcomePlan): OutcomePlan | undefined {
  const { view, drawDefinition, write } = args;
  if (!moved?.ops || !write || !drawDefinition) return;
  const clears = clearsToPlay({ ...args.request, statusReasons: undefined }, write);
  const lines = clears ? withFinishingOrder(clearedLineOps(args, drawDefinition), drawDefinition) : [];
  const departing = departedLineUpOps({ ...args, route: REMOVE_DIRECTED }, drawDefinition, moved.ops);
  const result = withPointsPlayed(args, moved.ops);
  const changes = releasesOtherFinalist(view, moved.ops) ? qualifyingDualResult(args, result) : result;
  const kept = withKeptLineUps(args, drawDefinition, [...lines, ...departing, ...changes]);
  if (!kept) return;
  const { winningSide } = write;
  // A carried exit places the teams but carries no deciding line to a waiting award.
  // A seat already assigned to that team still takes its line-up through arrivedLineUpOps.
  const next = args.request.flags.propagatingExit && indexed(view, view.targets.winnerMatchUpId);
  const waiting = next && !next.winningSide && next.matchUpStatus && SINGLE_EXITS.has(next.matchUpStatus);
  const winner = !waiting && winningSide && view.targets.sideParticipantIds[winningSide as 1 | 2];
  const arrived = arrivedLineUpOps(args, drawDefinition, kept, winner || undefined);
  const ops = arrived && [...kept, ...arrived];
  return !ops || args.settles?.(ops) ? undefined : { ops, shape: moved.shape };
}

/**
 * Lines played in a match that carried exits had decided take those exits back. Where an exit passed a BYE on its way
 * there its record goes from the BYE's match too: left standing, it would be carried on again over the lines.
 */
function playedExitOps({ view, write, request }: DualCall): OutcomeOp[] {
  return view.existing.hasSideExitProvenance && write
    ? spentByeCarries(view, request.matchUpId, write.matchUpStatus)
    : [];
}

function spentByeCarries(view: OutcomeView, dualMatchUpId?: string, matchUpStatus?: MatchUpStatusUnion): OutcomeOp[] {
  if (isAnyExit(matchUpStatus)) return [];
  const dual = indexed(view, dualMatchUpId);
  const sources = Object.values(dual?.sideExitProvenance ?? {}).flatMap((receipt) =>
    carriedExitStatus(receipt) && receipt.sourceMatchUpId ? [receipt.sourceMatchUpId] : [],
  );
  if (!sources.length) return [];
  return (view.inContextDrawMatchUps ?? []).flatMap((m): OutcomeOp[] => {
    if (m.matchUpStatus !== BYE || m.structureId !== dual?.structureId) return [];
    if (!sources.some((sourceMatchUpId) => exitCarriedFrom({ matchUp: m, sourceMatchUpId }))) return [];
    return [
      { op: 'setSideExitProvenance', matchUpId: m.matchUpId },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: m.matchUpId },
    ];
  });
}

/** What a match had sent on when its lines leave it undecided: taken back as on a clear, its lines kept as they are. */
function reopenedByLine(args: PlanArgs): OutcomePlan | undefined {
  const { request, route, view, write } = args;
  // exits carried here are taken back with the lines played over them (`playedExitOps`), and hold up no clear
  const carried = view.existing.hasSideExitProvenance && isDoubleExit(view.existing.matchUpStatus);
  if (!write || (route !== REMOVE_DIRECTED && !(carried && route === CLEAR_SCORE))) return;
  const { flags, matchUpId } = request;
  const existing = { ...view.existing, hasSideExitProvenance: false, carriedExit: false };
  return clearedResult({
    ...args,
    request: { flags, matchUpId, matchUpStatus: TO_BE_PLAYED },
    write: { ...write, matchUpStatus: TO_BE_PLAYED },
    view: carried ? { ...view, existing } : view,
    outerDual: true,
  });
}

function confirmedByLines(args: PlanArgs) {
  const { view, write, request } = args;
  if (
    !view.existing.hasSideExitProvenance ||
    !write?.winningSide ||
    write.winningSide !== view.existing.winningSide ||
    isAnyExit(write.matchUpStatus) ||
    !request.matchUpId
  )
    return;
  const receiver = indexed(view, view.targets.loserMatchUpId);
  if (
    !receiver ||
    receiver.matchUpStatus !== BYE ||
    !exitCarriedFrom({ matchUp: receiver, sourceMatchUpId: request.matchUpId })
  )
    return;
  const ops: OutcomeOp[] = [];
  if (!removeClaims(view, { match: receiver, positions: new Set(), sources: new Set([request.matchUpId]) }, ops, true))
    return;
  return firstResultProgram(args, ops, 'direction');
}

/** A line changes its team match as a call on that match would: the match's own correction, and the line's result. */
function correctedDual(args: PlanArgs): OutcomePlan | undefined {
  const { dual, view, write, request, drawDefinition } = args;
  const { line } = view;
  if (!dual || !line || !write || !drawDefinition || !request.matchUpId || line.autoCalcDisabled) return;
  if (!lineValidToScore(view, request)) return;
  // read as the match's own call, which writes both teams' line-ups where they stand
  const nested: PlanArgs = { ...nestedDual({ ...args, dual, drawDefinition }, line, write), outerDual: undefined };
  const undecided = !nested.write?.winningSide && line.projectedStatus;
  // left open, the match stands at the score of its other lines
  const [openTally] = undecided ? dualTallyOps(line, args.route) : [];
  const plan =
    correctedResult(nested, planOps(nested)) ??
    confirmedByLines(nested) ??
    movedAsPlayers(nested) ??
    (undecided ? reopenedByLine(nested) : undefined);
  if (!plan?.ops) return;
  const ops = [
    ...scheduleOps(args, request.matchUpId),
    ...lineResultOps(request, write, request.matchUpId),
    ...talliedOps(
      args,
      line,
      plan.ops.filter(
        (op) =>
          !(op.op === 'setMatchUpResult' && op.matchUpId === request.matchUpId && op.matchUpStatus === TO_BE_PLAYED),
      ),
    ).map((op): OutcomeOp =>
      openTally?.op === 'setMatchUpResult' && op.op === 'setMatchUpResult' && op.matchUpId === line.dualMatchUpId
        ? { ...openTally, removesWinningSide: true }
        : op,
    ),
  ];
  const { winningSide } = dual.request;
  const winner = winningSide && dual.view.targets.sideParticipantIds[winningSide as 1 | 2];
  const lineUps = arrivedLineUpOps(
    { project: args.project, view: dual.view },
    drawDefinition,
    ops,
    winner || undefined,
  );
  if (!lineUps) return;
  // this plan is made after the call's own was numbered, so its line takes its place in the order here
  const ordered = withFinishingOrder([...ops, ...lineUps, ...playedExitOps(dual)], drawDefinition);
  return args.settles?.(ordered)
    ? undefined
    : { ops: ordered, shape: args.route === APPLY_VALUES ? 'local' : plan.shape };
}

function standingReentry(args: PlanArgs) {
  const { view, route, request } = args;
  const winner = individualReentry(args);
  if (!winner) return;
  const shape = route === 'winner' ? 'direction' : 'local';
  // The receipt records an exit entered before the winner arrived.
  // Once both players are present a fresh submission spends it. Plan
  // that submission with all the later results and loser receipts intact.
  const source = indexed(view, request.matchUpId);
  if (!view.isTeam && source && isRecordedHere(source)) {
    const side = 3 - winner;
    const mark = source.sideExitProvenance?.[side];
    if (
      !mark ||
      Object.keys(source.sideExitProvenance ?? {}).length !== 1 ||
      mark.matchUpStatus !== view.existing.matchUpStatus ||
      mark.previousMatchUpStatus !== mark.matchUpStatus ||
      !view.retainedReceiptKey?.(source, side) ||
      !view.targets.sideParticipantIds[1] ||
      !view.targets.sideParticipantIds[2]
    )
      return;
    const spent: OutcomeOp = { op: 'setSideExitProvenance', matchUpId: source.matchUpId };
    const entered = args.step?.([spent], request);
    if (!entered?.ops) return;
    return { ops: [spent, ...entered.ops], shape } satisfies OutcomePlan;
  }
  const refresh = refreshWinnerReceipts(args);
  if (!refresh) return;
  if (view.existing.hasSideExitProvenance) {
    if (isRecordedHere(source) || !repeatsAward(args, true)) return;
  } else {
    const claims = standingWinnerClaims(args);
    if (!claims) return;
    refresh.push(...claims);
  }
  return firstResultProgram({ ...args, keepsLoserClaim: true }, refresh, shape, view);
}

/** the recorded program, marked as v1's write as it stands (`ops.ts` `announceRecorded.asWritten`) */
const writtenProgram = (ops: OutcomeOp[]): OutcomeOp[] =>
  ops.map((op) => (op.op === 'announceRecorded' ? { ...op, asWritten: true } : op));

function carriedWhole(args: PlanArgs, plan: OutcomePlan): OutcomePlan {
  if (takeAdmittedCarry() !== args.request.matchUpId) return plan;
  return plan.ops && !args.settles?.(plan.ops) ? plan : { abstain: 'cascade' };
}

/**
 * a line that decides its dual. v1 writes the line, then the dual (`updateTieMatchUpScore`: COMPLETED, its winner,
 * its tally), then directs the dual as any winner is directed (`directParticipants`), writing the winning team's
 * line-up onto its side of the next dual (`updateSideLineUp`). v2 plans the line's write, then the dual's own call as
 * a call (`planOps`, on the dual's view): its result op takes the dual's form (`dualTally`), and the
 * line-up is set on the next dual's side ahead of the placement, so the placement's `directWinner` is that matchUp's
 * last notice. A loser link out of the dual (its line-up carried onto a consolation seat) stays v1's until probed.
 */
/**
 * the dual's own call a line's result makes, planned from the view of the dual (`DualCall`) as any call is, and
 * re-stated as v1's tally writes the dual (`updateTieMatchUpScore`): no status codes, the sides and the
 * tieFormat the line's write ensures. A dual in a round robin is tallied in its group with the line in place among its
 * lines.
 */
function nestedDual(
  args: PlanArgs & { dual: DualCall; drawDefinition: DrawDefinition },
  line: NonNullable<OutcomeView['line']>,
  write: MatchUpWrite,
): PlanArgs {
  const { dual, request, drawDefinition } = args;
  const group = dual.view.group && {
    ...dual.view.group,
    matchUps: dual.view.group.matchUps.map((matchUp) =>
      matchUp.matchUpId === line.dualMatchUpId
        ? {
            ...matchUp,
            tieMatchUps: writtenLine(
              line.projectedTieMatchUps,
              request.matchUpId as string,
              writtenScore(request, write),
              args.view.existing.score as Score | undefined,
            ),
          }
        : matchUp,
    ),
  };
  // Lines that leave a group's dual level have drawn it, and its standings are read from that.
  const drawn = dual.write && !dual.write.winningSide && line.projectedStatus === COMPLETED;
  return {
    clockFree: args.clockFree,
    tournamentRecord: args.tournamentRecord,
    direction: dual.direction,
    request: dual.request,
    asPlayers: dual.asPlayers,
    rebuild: dual.rebuild,
    project: args.project,
    write: drawn && dual.write ? { ...dual.write, matchUpStatus: COMPLETED } : dual.write,
    route: dual.route,
    view: group ? { ...dual.view, group } : dual.view,
    drawDefinition,
    outerDual: true,
  };
}

function lineDualPlan(
  args: PlanArgs & { dual: DualCall; drawDefinition: DrawDefinition },
  line: NonNullable<OutcomeView['line']>,
  write: MatchUpWrite,
): OutcomePlan {
  const nested = nestedDual(args, line, write);
  const plan = planOps(nested);
  const dualPlan = plan.abstain === 'cascade' ? (clearDirectedDual(nested, plan.abstain) ?? plan) : plan;
  return dualPlan.ops ? { ...dualPlan, ops: talliedOps(args, line, dualPlan.ops) } : dualPlan;
}

/** the team match's own result is written as its tally */
function talliedOps(args: PlanArgs, line: NonNullable<OutcomeView['line']>, dualOps: OutcomeOp[]): OutcomeOp[] {
  return dualOps.map((op): OutcomeOp => {
    if (op.op !== 'setMatchUpResult' || op.matchUpId !== line.dualMatchUpId) return op;
    // the tally write is handed no reasons (`updateTieMatchUpScore`): none written, no kept reason deleted. A line's
    // call does not name the playoff its dual's group feeds
    const { statusReasons: _reasons, connectedStructures: _connected, ...result } = op;
    return {
      ...result,
      dualTally: {
        sides: line.dualRewrite.sides,
        tieFormat: line.dualRewrite.tieFormat,
        ...((args.route === CLEAR_SCORE || args.route === REMOVE_DIRECTED) && { unreturned: true as const }),
        ...(line.dualRewrite.clearsTieFormatId ? { clearsTieFormatId: true as const } : {}),
        ...(line.dualRewrite.clearsInitialScore ? { clearsInitialScore: true as const } : {}),
      },
    };
  });
}

/**
 * a line whose result leaves its decided dual's lines projecting no winner (`line-score`): v1 takes the dual's
 * winner back out of the next dual and writes its tally (`scoreModification`), so the plan is the line's result, then
 * the dual's own removal (`undecidedDualCall`, routed `remove-directed`) as v1's tally writes it. A removal that is not
 * clean abstains as any removal does (`removalReason`).
 */
function undecidingLineOps(args: PlanArgs & { dual: DualCall; drawDefinition: DrawDefinition }): OutcomePlan {
  const { dual, view, request } = args;
  const line = view.line;
  const write = args.write;
  if (!line || !write || dual.route !== REMOVE_DIRECTED) return { abstain: 'team' };
  const dualPlan = lineDualPlan(args, line, write);
  if (!dualPlan.ops) return dualPlan;
  // the dual's removal writes it as its tally leaves it (the projected score, no winner); `scoreModification` returns
  // no `tieMatchUpResult`
  const dualOps = dualPlan.ops.map((op): OutcomeOp =>
    op.op === 'setMatchUpResult' && op.matchUpId === line.dualMatchUpId
      ? {
          ...op,
          // the status is the tally's (`updateTieMatchUpScore`), not the removal's: a dual holding a line's result is in
          // progress though its score reads 0-0 (a doubles line that does not yet win its collection's point)
          ...(line.projectedStatus && !op.clearsResult ? { matchUpStatus: line.projectedStatus } : {}),
          // a line's double exit returns the tally it leaves. A corrected or cleared line returns none
          dualTally: { ...op.dualTally, ...(args.route !== 'only-score' && { unreturned: true as const }) },
        }
      : op,
  );

  // v1 takes the dual's direction back first (`removeDirectedParticipants`, through the line), then writes the line and
  // the dual: the next dual is announced before them
  // A line cleared by removing its winner may carry only the empty score strings.
  // Its resolved TO_BE_PLAYED status makes this the same clear as an explicit reset.
  const cleared = args.route === REMOVE_DIRECTED && write.matchUpStatus === TO_BE_PLAYED && !request.matchUpStatus;
  const lineRequest = cleared ? { ...request, matchUpStatus: write.matchUpStatus } : request;
  const ownsDual = (op: OutcomeOp) =>
    (op.op === 'setMatchUpResult' && op.matchUpId === line.dualMatchUpId) ||
    (op.op === 'stampUpdatedAt' && op.entity === 'matchUp' && op.id === line.dualMatchUpId);
  return {
    ops: [
      ...dualOps.filter((op) => !ownsDual(op)),
      ...scheduleOps(args, request.matchUpId as string),
      ...lineResultOps(lineRequest, write, request.matchUpId as string),
      ...dualOps.filter(ownsDual),
    ],
    shape: dualPlan.shape,
  };
}

// A line that becomes an unscored exit drops its old score, and leaves no blank one.
function dropsLineScore(op: OutcomeOp) {
  if (op.op !== 'setMatchUpResult' || !op.resetsScore || !isAnyExit(op.matchUpStatus)) return;
  delete op.resetsScore;
  delete op.score;
  op.initializesScore = true;
}

function lineResultOps(...args: Parameters<typeof resultOps>): OutcomeOp[] {
  const ops = resultOps(...args);
  dropsLineScore(ops[0]);
  return ops;
}

// A played result sends the very same team to the loser seat. The first
// release is only the proof of ownership. Keep the seat and its line-up,
// and take back the automatic award and the places it decided.
function teamExitWithdrawal(args: PlanArgs, refresh: OutcomeOp[]) {
  if (!args.drawDefinition) return;
  const removed = withdrawnClaims(args, HELD_LOSER);
  if (removed?.[0]?.op !== 'clearPosition') return;
  // An opposite claim at this seat needs a new award. Independent exits
  // farther down the path can simply return to pending.
  for (const op of removed) {
    if (op.op !== 'setMatchUpResult') continue;
    const target = indexed(args.view, op.matchUpId);
    const holdsExit = Object.values(target?.sideExitProvenance ?? {}).some(
      (r) => r.sourceMatchUpId === args.request.matchUpId && carriedExitStatus(r),
    );
    if (target && holdsExit && !reopenTeamAward(args.view, target, op)) return;
    // Another match's exit already decides this one, and both teams stay: so does its winner.
    const leaves = removed.some((o) => o.op === 'setMatchUpDrawPositions' && o.matchUpId === op.matchUpId);
    if (target?.winningSide && !holdsExit && !leaves && SINGLE_EXITS.has(op.matchUpStatus ?? ''))
      op.winningSide = target.winningSide === 1 ? 1 : 2;
  }
  return [...dualDepartures(args, args.drawDefinition, removed.slice(1)), ...refresh];
}

/** What clearing a team's double exit takes back, where it has given the next match an award. */
function clearedDouble(args: PlanArgs): OutcomeOp[] | undefined {
  const { request, view } = args;
  const { matchUpId, flags } = request;
  if (!view.isTeam || !isDoubleExit(view.existing.matchUpStatus) || view.existing.hasSideExitProvenance) return;
  const cleared = planOps({
    ...args,
    write: { matchUpStatus: TO_BE_PLAYED, removesWinningSide: true, resetsScore: true, scoredTime: false },
    request: { matchUpId, flags: { ...flags, enableAutoCalc: false }, matchUpStatus: TO_BE_PLAYED },
    direction: undefined,
    route: CLEAR_SCORE,
    dual: undefined,
  });
  // Clearing the dual would clear its lines. They keep what they hold.
  const lines = new Set(
    view.inContextDrawMatchUps?.flatMap((m) => (m.matchUpTieId === matchUpId ? [m.matchUpId] : [])),
  );
  return cleared.ops?.filter((op) => {
    if (op.op === 'stampUpdatedAt') return !lines.has(op.id);
    if (!('matchUpId' in op) || !op.matchUpId) return true;
    return !lines.has(op.matchUpId) && !(op.op === 'setMatchUpResult' && op.matchUpId === matchUpId);
  });
}

/** Each side came with an exit of its own, and the two made this double exit. Playing the match sets both aside. */
function bothBroughtExits({ existing, targets }: OutcomeView) {
  const [first, second] = [targets.sideParticipantIds[1], targets.sideParticipantIds[2]];
  return existing.hasSideExitProvenance && isDoubleExit(existing.matchUpStatus) && !!first && !!second;
}

// Take back what an earlier decision sent on, then read the draw as if
// the match were open. The interim reset stays private to that reading.
function releasedResult(args: PlanArgs, next: NonNullable<PlanArgs['route']> = 'winner') {
  const { drawDefinition, request, view } = args;
  const { winnerMatchUpId, loserMatchUpId, winnerLink, loserLink } = view.targets;
  if (!drawDefinition || !request.matchUpId) return;
  const write = { matchUpStatus: TO_BE_PLAYED, removesWinningSide: true, scoredTime: false } as const;
  const directed =
    !(args.route === 'winner' && unadvancedDoubleExit(view)) &&
    (winnerMatchUpId || loserMatchUpId || winnerLink || loserLink);
  const brought = bothBroughtExits(view) || replacesOwnAward(args);
  const own = brought ? { ...view, existing: { ...view.existing, hasSideExitProvenance: false } } : view;
  const claims = directed
    ? (withdrawnClaims({ ...args, view: own, route: REMOVE_DIRECTED, write }, LINKED_CLEAR) ?? clearedDouble(args))
    : [];
  if (!claims) return;
  const removal: OutcomeOp[] = brought
    ? [...claims, { op: 'setSideExitProvenance', matchUpId: request.matchUpId }]
    : claims;
  const departing = args.view.isTeam ? dualDepartures(args, drawDefinition, removal) : removal;
  const reset: OutcomeOp = {
    op: 'setMatchUpResult',
    matchUpId: request.matchUpId,
    matchUpStatus: TO_BE_PLAYED,
    removesWinningSide: true,
    initializesScore: true,
  };
  const after = args.rebuild?.([...departing, reset], next);
  const stored = after?.view.drawDefinition;
  return stored && { departing, reset, after, stored };
}

/** The same winner by another kind of result: an exit the loser carries comes, goes or changes its label. */
function changesExit({ request, view, write }: PlanArgs) {
  const before = view.existing.matchUpStatus;
  const after = write?.matchUpStatus;
  if (!before || !after) return false;
  // the same exit again, saying whether it is carried: what was carried before goes, and is decided anew
  const decides = typeof request.flags.propagateExitStatus === 'boolean' && SINGLE_EXITS.has(after);
  return before === after ? decides : SINGLE_EXITS.has(before) || SINGLE_EXITS.has(after);
}

/** A BYE placed in the rematch of a final, which both of the final's links reach. */
function closesRematch(view: OutcomeView, ops: OutcomeOp[]) {
  const final = view.inContextDrawMatchUps?.find((m) => m.winnerMatchUpId && m.winnerMatchUpId === m.loserMatchUpId);
  const structureId = indexed(view, final?.winnerMatchUpId)?.structureId;
  return !!structureId && ops.some((op) => op.op === 'assignBye' && op.structureId === structureId);
}

/** An exit entered on this match, and already awarded. Whoever arrives later cannot take it. */
function holdsEnteredAward(match?: HydratedMatchUp) {
  const origins = Object.values(match?.sideExitProvenance ?? {});
  return !!match?.winningSide && origins.some((origin) => origin.sourceMatchUpId === match.matchUpId);
}

// Two exits had met here and one stays. It can owe its own loser link a BYE, which this withdrawal does not place.
function splitsDoubleExit({ view, request }: PlanArgs, op: OutcomeOp) {
  if (op.op !== 'setMatchUpResult' || !SINGLE_EXITS.has(op.matchUpStatus!)) return false;
  const met = indexed(view, op.matchUpId);
  return !!met?.loserMatchUpId && isDoubleExit(met.matchUpStatus) && !pairedCarriers(view, met, request.matchUpId);
}

// The round sends its losers to two structures, a link further on is not stored, or a position stands further on than
// the next match can have sent it. One withdrawal follows none of these.
function leavesClaim({ drawDefinition, request, view }: PlanArgs, removed: OutcomeOp[]) {
  const source = indexed(view, request.matchUpId);
  const { drawPositions = [], roundNumber = 0, structureId } = source ?? {};
  const links = drawDefinition?.links?.filter(
    (link) => link.linkType === LOSER && link.source.structureId === structureId,
  );
  const sends = (round?: number) => links?.filter((link) => link.source.roundNumber === round).length ?? 0;
  if (sends(roundNumber) > 1) return true;
  const structure = drawDefinition?.structures?.find((candidate) => candidate.structureId === structureId);
  const later = (matchUpsOf(structure) ?? []).filter((m) => (m.roundNumber ?? 0) >= roundNumber);
  const last = Math.max(...later.map((m) => m.roundNumber ?? 0));
  const unlinked = (m: (typeof later)[number]) =>
    (sends(m.roundNumber) && !m.loserMatchUpId) || (m.roundNumber !== last && !m.winnerMatchUpId);
  if (later.some(unlinked)) return true;
  const written = new Set(removed.flatMap((op) => ('matchUpId' in op && op.matchUpId ? [op.matchUpId] : [])));
  return later.some(
    (m) =>
      m.roundNumber !== roundNumber &&
      !written.has(m.matchUpId) &&
      m.drawPositions?.some((position) => position && drawPositions.includes(position)),
  );
}

// With two outside feeders the seat on one path depends on the
// other arrival. Resolve them together before taking a local plan.
function linkedRoundProgram(args: PlanArgs) {
  const { route, request, view } = args;
  if (!route || request.carries?.notes !== undefined || request.carries?.schedule || request.matchUpFormat) return;
  const clearing =
    args.drawDefinition?.links?.length &&
    view.targets.source.roundNumber === 1 &&
    isClearOutcome(request, view.matchUpTieId);
  const release = clearing ? releaseUnearnedSeats(args) : undefined;
  if (!view.targets.winnerLink) return release && linkedEntry(args, release);
  const arrivals = linkedRoundResults(args);
  if (!arrivals || args.drawDefinition?.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return;
  if (release) return linkedEntry(args, [...release, ...arrivals]);
  if (
    route === 'swap' &&
    request.flags.allowChangePropagation &&
    (arrivals.some((op) => op.op === 'relabelPosition') ||
      UNFINISHED.has(indexed(view, view.targets.loserMatchUpId)?.matchUpStatus))
  )
    return linkedEntry(args, arrivals);
  if (route === CLEAR_SCORE || route === REMOVE_DIRECTED || reopensPlay(args)) return clearedResult(args, arrivals);
  if (
    route === RESULT_TO_DOUBLE_EXIT ||
    (route === DOUBLE_EXIT && isDoubleExit(view.existing.matchUpStatus)) ||
    (route === 'winner' &&
      (isDoubleExit(view.existing.matchUpStatus) ||
        (view.existing.winningSide && view.existing.winningSide !== request.winningSide)))
  )
    return replacedResult(args, arrivals);
  if (route !== 'winner' && route !== DOUBLE_EXIT && route !== APPLY_VALUES) return;
  return linkedEntry(args, arrivals);
}

function linkedEntry(args: PlanArgs, arrivals: OutcomeOp[]) {
  return firstResultProgram(
    { ...args, keepsLoserClaim: true, linkedExit: isDoubleExit(args.write?.matchUpStatus) },
    arrivals,
    args.route === 'winner' ? 'direction' : 'local',
    args.view,
  );
}

// A cleared result was never played. Everything it sent on is taken back, on both links.
function clearedResult(args: PlanArgs, linked?: OutcomeOp[]): OutcomePlan | undefined {
  const { drawDefinition, request, route, view, write } = args;
  const { existing } = view;
  if (view.line || !drawDefinition || !write) return;
  const { statusReasons, ...result } = request;
  if (route === CLEAR_SCORE || route === REMOVE_DIRECTED) {
    // Removing only the winner keeps the existing score in progress.
    const keepsPoints =
      route === REMOVE_DIRECTED &&
      !view.isTeam &&
      write.matchUpStatus === IN_PROGRESS &&
      !request.matchUpStatus &&
      !request.score &&
      !write.winningSide &&
      bareResultRequest(result);
    if (statusReasons?.input.submitted || !(keepsPoints || clearsToPlay(result, write))) return;
  } else if (!reopensPlay(args)) return;
  if (linked) return linkedEntry(args, linked);
  if (view.activeDownstream) return;
  const local =
    existing.hasSideExitProvenance && isRecordedHere(indexed(view, request.matchUpId)) && plansSourceReceipt(args);
  if (!local && (existing.hasSideExitProvenance || existing.carriedExit)) return;
  if (view.group || view.draw.tallied || !view.draw.storesEdges || request.flags.enableAutoCalc) return;
  if (drawDefinition.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return;
  const own = local ? { ...view, existing: { ...existing, hasSideExitProvenance: false } } : view;
  const removed = withdrawnClaims(
    { ...args, view: own, write: { ...write, matchUpStatus: TO_BE_PLAYED } },
    LINKED_CLEAR,
  );
  if (!removed || leavesClaim(args, removed)) return;
  const program = (steps: OutcomeOp[], before?: OutcomeView) => {
    if (!view.isTeam) return firstResultProgram(args, steps, 'local', before);
    const lines = withFinishingOrder(clearedLineOps(args, drawDefinition), drawDefinition);
    return firstResultProgram(args, dualDepartures(args, drawDefinition, steps), 'local', view, lines);
  };
  if (removed.some((op) => splitsDoubleExit(args, op))) {
    const steps = clearedMeeting(args, removed);
    return steps && program(steps);
  }
  const cleared = program(removed, view);
  if (cleared) return cleared;
  const restored = restoredReservation(args, removed);
  return restored && program([...removed, ...restored], view);
}

function replacesOwnAward({ view, route, request }: PlanArgs) {
  // The receipt identifies the player defaulted before the opponent
  // arrived. A new result with both players present supersedes it.
  if (route === 'winner' && !view.isTeam && !view.line && !view.targets.winnerMatchUpId && !view.targets.winnerLink) {
    const source = indexed(view, request.matchUpId);
    const winner = view.existing.winningSide;
    if (
      winner &&
      view.existing.matchUpStatus === DEFAULTED &&
      view.existing.scoreHasValue &&
      source?.sides?.filter((side) => side.participantId).length === 2 &&
      isRecordedHere(source) &&
      source.sideExitProvenance?.[3 - winner]?.matchUpStatus === DEFAULTED &&
      view.retainedReceiptKey?.(source, 3 - winner) &&
      !view.targets.loserMatchUpId &&
      !view.targets.loserLink
    )
      return true;
  }
  return (
    route === RESULT_TO_DOUBLE_EXIT &&
    !view.isTeam &&
    !view.line &&
    !!view.draw.luckyBased &&
    !view.targets.loserMatchUpId &&
    !view.targets.loserLink &&
    isRecordedHere(indexed(view, request.matchUpId))
  );
}

function canWithdrawResult(args: PlanArgs, localAward: boolean) {
  const { view, request } = args;
  if (view.activeDownstream || (view.existing.hasSideExitProvenance && !localAward) || view.existing.carriedExit)
    return false;
  return (
    !holdsEnteredAward(indexed(view, view.targets.loserMatchUpId)) &&
    !needsTallyWithdrawal(args) &&
    view.draw.storesEdges &&
    !request.flags.enableAutoCalc
  );
}

function canReplaceDouble(view: OutcomeView, localAward: boolean, relabel: boolean) {
  return (
    view.isTeam ||
    (!view.matchUpTieId && (view.targets.winnerMatchUpId || localAward) && (view.existing.winningSide || relabel))
  );
}

// An exit waiting in the next match is settled by this result, and its own loser link with it.
function enterReplacement(next: PlanArgs) {
  const waiting = indexed(next.view, next.view.targets.winnerMatchUpId)?.sideExitProvenance;
  const settled = waiting && Object.keys(waiting).length ? enteredArrivals(next) : undefined;
  if (settled?.ops) return settled;
  const entered = enteredPlan(next);
  // With an unnamed side there is no pair of entrants to project together.
  // The surviving exit still supplies a BYE on its own loser link.
  const before = next.corrected;
  if (!entered.ops || !waiting || !before || !isDoubleExit(before.existing.matchUpStatus)) return entered;
  const byes = clearedLoserByes(next, before);
  return byes?.length ? { ...entered, ops: [...entered.ops, ...byes] } : entered;
}

// Withdraw both placements before replacing the decision. An independent result still blocks it.
function replacedResult(args: PlanArgs, linked?: OutcomeOp[]): OutcomePlan | undefined {
  const { view, route, request, drawDefinition } = args;
  const { existing } = view;
  const { winningSide } = request;
  const relabel = route === DOUBLE_EXIT && relabelsDoubleExit(args);
  const double = route === RESULT_TO_DOUBLE_EXIT || relabel;
  const localAward = replacesOwnAward(args);
  if (view.line || !drawDefinition || !(double || route === 'winner')) return;
  if (double && !canReplaceDouble(view, localAward, relabel)) return;
  if (!double && winningSide !== 1 && winningSide !== 2) return;
  if (!existing.winningSide && !isDoubleExit(existing.matchUpStatus)) return;
  if (!relabel && !localAward && existing.winningSide === winningSide && !changesExit(args)) return;
  if (linked) return linkedEntry(args, linked);
  if (!canWithdrawResult(args, localAward)) return;
  if (drawDefinition.structures?.some((s) => matchUpsOf(s)?.some(hasPositionalReceipts))) return;

  const nextRoute = double ? DOUBLE_EXIT : 'winner';
  const released = releasedResult(args, nextRoute);
  if (!released) return;
  const { departing, reset, after, stored } = released;
  const projected = [...departing, reset];
  const next: PlanArgs = {
    ...args,
    ...after,
    route: nextRoute,
    corrected: view,
    drawDefinition: stored,
    project: (tail) => args.project?.([...projected, ...tail]),
    landing: (tail, id, status) => args.landing?.([...projected, ...tail], id, status),
    settles: (tail) => args.settles?.([...departing, ...tail]) ?? false,
  };
  let entered: OutcomePlan | undefined;
  if (double && !view.isTeam) {
    // Only the original view can tell us whether the double exit must discard a played score.
    entered = localAward ? planOps(next) : firstDoubleExit(next, view);
  } else {
    entered = enterReplacement(next);
  }
  if (!entered?.ops || (double && closesRematch(view, entered.ops))) return;
  // an exit that waits as it did before is not written again, and keeps its time
  const sameWinner = !view.isTeam && !!winningSide && winningSide === existing.winningSide;
  const waitingReceiver = waitingOnSameFeeder(view, entered.ops, winningSide);
  const removal = publishedRemoval(view, departing, entered.ops, { sameWinner, waitingReceiver });
  const replaced = [...removal, ...replacesDoubleExit(entered.ops, view, request.matchUpId!)];
  // A withdrawn BYE may expose a standing exit with one open position.
  // Reserve it on the completed replacement, after both feeds have moved.
  if (winningSide && openSource(view) && replaced.some((op) => op.op === 'clearMatchUpBye')) {
    const working = args.project?.(replaced);
    const seat = working && reservePendingSeat(working, view, replaced);
    if (seat) replaced.push(...seat);
  }
  const changes = retainedReservation(view, replaced, relabel);
  const ops = changes && withKeptLineUps(args, drawDefinition, changes);
  return !ops || args.settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

// The previous double exit has already been unwound on both
// paths. The new decision replaces that origin.
function replacesDoubleExit(ops: OutcomeOp[], view: OutcomeView, matchUpId: string) {
  if (isDoubleExit(view.existing.matchUpStatus))
    for (const op of ops) if (op.op === 'setMatchUpResult' && op.matchUpId === matchUpId) op.retainedExitPlanned = true;
  return ops;
}

/** A line can undo the decision, make the first decision, or replace it with the opposite winner. */
function lineDualOps(args: PlanArgs & { dual: DualCall; drawDefinition: DrawDefinition }): OutcomePlan {
  const { dual, drawDefinition } = args;
  if (dual.route === REMOVE_DIRECTED) return undecidingLineOps(args);
  const { view, request } = dual;
  const { existing } = view;
  if (!existing.winningSide && !isDoubleExit(existing.matchUpStatus)) return decidingLineOps(args);
  const carried = existing.hasSideExitProvenance && !bothBroughtExits(view);
  if (dual.route !== 'winner' || !request.matchUpId || view.activeDownstream || carried) return { abstain: 'team' };

  const released = releasedResult({ ...dual, drawDefinition });
  if (!released) return { abstain: 'team' };
  const { departing, after, stored } = released;
  // a correction leaves an exit entered further on with the team it was entered for, which arrivals alone cannot tell
  const corrected = { ...args, project: undefined, dual: { ...dual, ...after }, drawDefinition: stored };
  const entered = decidingLineOps(corrected);
  if (!entered.ops) return entered;
  return {
    ops: [...departing, ...replacesDoubleExit(entered.ops, view, request.matchUpId)],
    shape: args.route === CLEAR_SCORE ? 'local' : entered.shape,
  };
}

/** takes the dual plan's Decider settle (`deciderSettleOps`, its last ops) out of `ops`, to be written after the line-ups */
function settledDeciderOps(ops: OutcomeOp[], dual: DualCall): OutcomeOp[] {
  const settle = deciderSettleOps(dual.view, dual.route, dual.write as MatchUpWrite, dual.direction);
  const [result] = settle;
  if (result?.op !== 'setMatchUpResult') return [];
  const at = ops.findLastIndex(
    (op) =>
      op.op === 'setMatchUpResult' && op.matchUpId === result.matchUpId && op.resetsScore && op.removesWinningSide,
  );
  return at < 0 ? [] : ops.splice(at, settle.length);
}

/** A team arriving beside an exit takes the draw's line-up for it, unless the line's own carry brings the one it played. */
function withoutCarried(ops: OutcomeOp[], carried: (OutcomeOp | undefined)[], dualMatchUpId: string): OutcomeOp[] {
  const brings = new Set(carried.flatMap((op) => (op?.op === 'setSideLineUp' ? [op.matchUpId] : [])));
  return ops.filter((op) => op.op !== 'setSideLineUp' || op.matchUpId === dualMatchUpId || !brings.has(op.matchUpId));
}

function decidingLineOps(args: PlanArgs & { dual: DualCall; drawDefinition: DrawDefinition }): OutcomePlan {
  const { dual, view, request, drawDefinition } = args;
  const line = view.line;
  const write = args.write;
  const winningSide = dual.request.winningSide as 1 | 2;
  if (!line || !write || dual.route !== 'winner') return { abstain: 'team' };
  const dualPlan = lineDualPlan(args, line, write);
  if (!dualPlan.ops) return dualPlan;
  const dualOps = dualPlan.ops;
  const carry = lineUpCarry({ line, winningSide, dual });
  const loserCarry = loserLineUpCarry({ line, winningSide, dual });
  const beyond = loserLineUpBeyond({ dual, drawDefinition });
  if (carry === false || loserCarry === false || beyond === false) return { abstain: 'team' };
  const assignments = winnerAssignmentLineUps(dual, drawDefinition, winningSide);
  const ops = withoutCarried(dualOps, [carry, loserCarry, ...(beyond ?? []), ...assignments], line.dualMatchUpId);
  // after the winner's placement, as v1 carries it once the position has joined the next dual
  const placement = ops.findIndex(
    (op) => op.op === 'setMatchUpDrawPositions' && op.matchUpId === dual.direction?.winner?.matchUpId,
  );
  if (carry || assignments.length) {
    const afterPlacement = placement < 0 ? ops.length : carriedAfter(ops, placement, dual);
    // The carry follows the assignment and any reservation it made.
    if (carry) ops.splice(Math.max(afterPlacement, reservedAfter(ops, dual)), 0, carry);
    ops.splice(afterPlacement, 0, ...assignments);
  }
  // the dual the loser lands in, otherwise untouched (the arrival is written on its structure's assignments), is stamped
  // by the carry's notice
  // past a BYE, the dual beyond takes the losing team's line-up first (its assignment's), as v1 announces the two
  if (beyond) {
    const assignmentReturn = ops.findLastIndex(
      (op) => op.op === 'announcePositionAssignments' && op.structureId === dual.view.targets.loserStructureId,
    );
    ops.splice(assignmentReturn < 0 ? ops.length : assignmentReturn, 0, ...beyond);
  }
  const seated = deciderLineUpOps({ dual, drawDefinition });
  if (!seated) return { abstain: 'team' };
  // v1 settles the Decider last (`reconcileDeciders`), after both line-ups are on it
  const settled = settledDeciderOps(ops, dual);
  ops.push(...seated);
  if (loserCarry) {
    // Finish the incoming team's line-up before announcing the departure
    // of the opponent whose exit has just been awarded.
    const next = dual.view.targets.carryLevels?.levels[0];
    const onward =
      next?.fromMatchUpId === loserCarry.matchUpId
        ? ops.findIndex((op) => op.op === 'assignPosition' && op.structureId === next.structureId)
        : -1;
    ops.splice(onward < 0 ? ops.length : onward, 0, loserCarry, {
      op: 'stampUpdatedAt',
      entity: 'matchUp',
      id: loserCarry.matchUpId,
    });
  }
  ops.push(...settled);
  const lineId = request.matchUpId as string;
  return {
    ops: [...scheduleOps(args, lineId), ...lineResultOps(request, write, lineId), ...ops],
    // a drawn line directs nobody, whatever its dual does
    shape: args.route === APPLY_VALUES ? 'local' : dualPlan.shape,
  };
}

/**
 * Where the winning team's line-up is carried onto the next dual: after the placement, and past a BYE after the
 * passage on. v1's `propagateLineUp` runs once `assignDrawPosition` has returned, the BYE's advancement into the
 * matchUp beyond among it, so the next dual's `directWinner` notice follows the matchUp beyond's assignment (2026-11-19,
 * FIRST_MATCH_LOSER_CONSOLATION 8, a consolation dual decided by its line, its next dual a BYE)
 */
function carriedAfter(ops: OutcomeOp[], placement: number, dual: DualCall): number {
  const inContext = dual.view.inContextDrawMatchUps;
  const stampOf = (at: number, matchUpId: string) => {
    const op = ops[at];
    return op?.op === 'stampUpdatedAt' && op.entity === 'matchUp' && op.id === matchUpId;
  };
  let at = placement + 1;
  let held = (ops[placement] as { matchUpId: string }).matchUpId;
  if (stampOf(at, held)) at += 1;
  let passed = false;
  for (;;) {
    const onward = inContext?.find((matchUp) => matchUp.matchUpId === held)?.winnerMatchUpId;
    const op = ops[at];
    if (!onward || op?.op !== 'setMatchUpDrawPositions' || op.matchUpId !== onward) break;
    passed = true;
    held = onward;
    at += 1;
    if (stampOf(at, held)) at += 1;
  }
  return passed ? at : placement + 1;
}

/**
 * Past the FIRST_MATCHUP reservation the winner's arrival makes: v1's `propagateConsolationBye` runs within
 * `assignMatchUpDrawPosition`, before `directWinner` carries the line-up, so the consolation BYE dual's
 * `setMatchUpStatusBye` notice precedes the next dual's `directWinner` (2026-11-20, FIRST_MATCH_LOSER_CONSOLATION 8,
 * a Main dual decided by its line beside a first-round feeder already decided). v2 writes the reservation among the
 * loser's arrival, after the placement; the carry follows it. Without a reservation, nothing moves (0).
 */
function reservedAfter(ops: OutcomeOp[], dual: DualCall): number {
  const reservation = dual.view.targets.reservations?.[dual.request.winningSide as 1 | 2];
  if (reservation?.kind !== 'reserve') return 0;
  const bye = ops.findIndex((op) => op.op === 'setMatchUpBye' && op.matchUpId === reservation.matchUpId);
  if (bye < 0) return 0;
  const stamp = ops[bye + 1];
  const stamped = stamp?.op === 'stampUpdatedAt' && stamp.entity === 'matchUp' && stamp.id === reservation.matchUpId;
  return bye + (stamped ? 2 : 1);
}

/** a direct WALKOVER or DEFAULTED awarded to the unreached side opposite the one participant present */
function recordsPendingExit({ request, view, direction }: PlanArgs): boolean {
  const { matchUpStatus, winningSide, flags } = request;
  return (
    !direction?.winner &&
    !flags.propagatingExit &&
    !!winningSide &&
    // the award that waits belongs to a match; a line is scored as a line, and its dual tallies it
    !view.line &&
    (matchUpStatus === WALKOVER || matchUpStatus === DEFAULTED) &&
    view.participants.count === 1 &&
    !earnedWhenOpen(view, indexed(view, request.matchUpId), sideDrawPosition(view, winningSide as 1 | 2)) &&
    (view.participants.exitAwardable || waitsForOtherLoser(view, request))
  );
}

/** the pending exit as ops where every write it makes is the matchUp's own; any other is read off v1's write */
function pendingExitPlan(args: PlanArgs): OutcomePlan {
  const { request, view, drawDefinition } = args;
  const walled =
    !drawDefinition ||
    !view.draw.storesEdges ||
    convertedShapeReason(args) ||
    scheduleReason(args) ||
    notesReason(request) ||
    (request.statusReasons?.input.submitted && view.isTeam);
  const ops = walled || !drawDefinition ? undefined : pendingExitOps(args, drawDefinition);
  // with exit propagation on, v1 reaches the same write through `directParticipants`, whose return carries a context
  return ops ? { ops, shape: request.flags.propagateExitStatus ? 'direction' : 'local' } : { abstain: 'exit' };
}

/** A result entered on an open draw. Teams take their line-ups to the duals they reach. */
function arrivalProgram(args: PlanArgs, arrivals: OutcomeOp[], shape: 'direction' | 'local', before?: OutcomeView) {
  return withLineUps(args, firstResultProgram(args, arrivals, shape, before));
}

function withLineUps(args: PlanArgs, entered: OutcomePlan | undefined): OutcomePlan | undefined {
  const { view, drawDefinition } = args;
  if (!entered?.ops || !view.isTeam || !drawDefinition) return entered;
  const lineUps = arrivedLineUpOps(args, drawDefinition, entered.ops);
  if (!lineUps) return undefined;
  const ops = [...entered.ops, ...lineUps];
  return args.settles?.(ops) ? undefined : { ops, shape: entered.shape };
}

// A fresh exit has no points to reset. Reopening play preserves an
// explicitly submitted empty score, just as a first unfinished score does.
function omitsSubmittedScore(args: PlanArgs, blank: boolean, reset?: boolean) {
  return reset || (blank && !reopensPlay(args));
}

function sameReceiver({ targets }: OutcomeView) {
  return targets.winnerMatchUpId && targets.winnerMatchUpId === targets.loserMatchUpId;
}

function firstWrite(view: OutcomeView, write: MatchUpWrite) {
  // Cancelling a decided dual writes the same empty tally as cancelling one still in play.
  if (view.teamWinnerFromLines && write.matchUpStatus === CANCELLED) return write;
  const { resetsScore: _reset, ...result } = write;
  return result;
}

function firstResultProgram(
  args: PlanArgs & { keepsLoserClaim?: true; linkedExit?: boolean },
  arrivals: OutcomeOp[],
  shape: 'direction' | 'local',
  before?: OutcomeView,
  prefix?: OutcomeOp[],
): OutcomePlan | undefined {
  const { request, view, drawDefinition } = args;
  if (!drawDefinition || !args.write) return undefined;
  const id = request.matchUpId!;
  const structureId = view.targets.source.structureId!;
  const { resetsScore } = args.write;
  const result = firstWrite(view, args.write);
  const blank = !!request.score && !checkScoreHasValue({ score: request.score });
  if (request.score && omitsSubmittedScore(args, blank, resetsScore)) {
    const { score: _score, ...unscored } = request;
    args = { ...args, request: unscored };
  }
  const ops: OutcomeOp[] = [
    ...(args.route === 'winner' && !view.isTeam ? scheduleOps(args, id) : []),
    ...ownResultOps(args, result, id, shape === 'direction' ? arrivals : undefined),
    ...arrivals,
    ...structureStamps(arrivals, structureId, drawDefinition),
    { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
  ];
  for (const op of ops) {
    if (before && (view.drawType !== DOUBLE_ELIMINATION || args.route === DOUBLE_EXIT)) {
      if (view.isTeam && op.op === 'assignBye') op.omitsParticipant = true;
      // Seating the winner completes a pending award. Its old reset
      // strings cannot describe the result just awarded.
      if (op.op === 'setMatchUpDrawPositions' && op.awardedSide && emptyScore(indexed(view, op.matchUpId)))
        op.clearsScore = true;
    }
    if (op.op === 'setMatchUpResult' || op.op === 'mergeSideExitProvenance' || op.op === 'setMatchUpDrawPositions')
      op.omitUndefinedResultKeys ??= true;
    // A played score survives a re-entry unless this result asks to reset it, or submits an empty one.
    // A correction plans on the reopened draw, where that score is already gone.
    const scored = (before ?? args.corrected ?? view).existing.scoreHasValue;
    if (op.op === 'setMatchUpResult' && op.matchUpId === id && (resetsScore || blank) && scored)
      op.initializesScore = true;
    // The final's linked seats and status are explicit. No independent
    // carry is due on top of those assignments.
    if (op.op === 'setMatchUpResult' && op.matchUpId === id && (args.linkedExit || sameReceiver(view)))
      op.retainedExitPlanned = true;
  }
  if (prefix) ops.unshift(...prefix);
  // A standing result can still owe independent settlement.
  return args.settles?.(ops) ? undefined : { ops, shape };
}

/** The same double exit entered again, saying who scores the dual from now on. Nothing else about it changes. */
function autoCalcOps({ request, view, drawDefinition }: PlanArgs): OutcomeOp[] {
  const disableAutoCalc = autoCalcWrite(request, view);
  const { matchUpStatus } = view.existing;
  const matchUpId = request.matchUpId;
  if (disableAutoCalc === undefined || !matchUpId || !matchUpStatus || !drawDefinition) return [];
  return [
    { op: 'setMatchUpResult', matchUpId, matchUpStatus, disableAutoCalc },
    { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
  ];
}

/** Changing a line under manual scoring neither retallies the dual nor changes what it directed. */
function manualLinePlan(args: PlanArgs, drawDefinition: DrawDefinition): OutcomePlan {
  const { request, view, write } = args;
  const matchUpId = request.matchUpId;
  const structureId = view.group?.containerStructureId ?? view.targets.source.structureId;
  if (!write || !view.line || !matchUpId || !structureId) return { abstain: 'route' };
  const result = ownResultOps(args, write, matchUpId);
  const { dualMatchUpId, dualRewrite } = view.line;
  // A request to resume scoring keeps the usual winner or withdrawal reply.
  // Only the standing team score can be reported. No team moves on a line call.
  const resume = request.flags.disableAutoCalc === false;
  const direction = (recordsLineAlone(view) || resume) && args.route === 'winner';
  if (result[0].op === 'setMatchUpResult') {
    result[0].manualDualId = dualMatchUpId;
    if (dualRewrite.scoreReported || recordsLineAlone(view) || direction || (resume && args.route === REMOVE_DIRECTED))
      result[0].reportsDualScore = true;
  }
  const refresh = args.route === APPLY_VALUES || args.route === LINE_SCORE || args.route === ONLY_SCORE;
  if (refresh && !recordsLineAlone(view) && dualRewrite.sides) {
    result.push(
      { op: 'setSideLineUp', matchUpId: dualMatchUpId, announcedAs: 'ensureSidLineUps', sides: dualRewrite.sides },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: dualMatchUpId },
    );
  }
  const points = calledOffPointsOps(view, drawDefinition, matchUpId);
  result.push(...points);
  const held = points[0];
  if (view.group) {
    // A saved group may still include lines played under a held decision.
    // Refresh even on a repeat. An uncounted line leaves the team's contribution
    // as it was, while manual scoring counts the line without changing the team.
    const recount = held?.op === 'setMatchUpResult' && held.initializesScore;
    const tieMatchUps =
      view.line.autoCalcDisabled || recount
        ? writtenLine(
            view.line.projectedTieMatchUps,
            matchUpId,
            writtenScore(request, write),
            view.existing.score as Score | undefined,
          )
        : undefined;
    const tally = groupTally(view.group, {
      matchUpId: dualMatchUpId,
      matchUpWrite: {
        matchUpStatus: view.line.dualMatchUpStatus,
        winningSide: view.line.dualWinningSide,
      } as MatchUpWrite,
      // A manual tally has the same raw tie fields as a fresh team result.
      ...(recount && { keepsDecision: true, recountsLines: true, score: held.score }),
      tieMatchUps,
    });
    if (!tally) return { abstain: 'tallied' };
    result.push(...tally);
  }
  return {
    ops: [
      ...scheduleOps(args, matchUpId),
      ...result,
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    ],
    shape: direction ? 'direction' : 'local',
  };
}

function holdsByeCodes({ view, request }: PlanArgs) {
  const match = indexed(view, request.matchUpId);
  return !match || !!match.sideStatusCodes || !!match.matchUpStatusCode;
}

// A BYE or a line of a BYE dual has no result to clear. The route
// already excludes scores with games. A schedule and a dual's own
// side line-ups are independent of the result.
function clearByePlan(args: PlanArgs): OutcomePlan | undefined {
  const { request, view } = args;
  const { matchUpId, flags } = request;
  if (
    !matchUpId ||
    !args.drawDefinition ||
    request.matchUpFormat ||
    request.carries?.notes !== undefined ||
    request.statusReasons?.input.submitted ||
    (request.statusReasons?.input.clear && holdsByeCodes(args)) ||
    flags.enableAutoCalc ||
    flags.disableAutoCalc !== undefined ||
    scheduleReason(args)
  )
    return;
  const ops: OutcomeOp[] = scheduleOps(args, matchUpId);
  if (view.dualSides && !isClearOutcome(request, view.matchUpTieId)) {
    const id = view.targets.source.structureId;
    if (!id) return;
    ops.push(
      { op: 'setSideLineUp', matchUpId, announcedAs: 'ensureSidLineUps', sides: view.dualSides },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
      { op: 'stampUpdatedAt', entity: 'structure', id },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: args.drawDefinition.drawId },
    );
  }
  return { ops, shape: 'local' };
}

function plansManualLine({ view, request, route }: PlanArgs) {
  // Only the manual repeat keeps the line untouched. Under an automatic
  // team's own award the line still returns the standing team tally.
  const resume = request.flags.enableAutoCalc || request.flags.disableAutoCalc === false;
  const manualRepeat = view.line?.autoCalcDisabled && resume && satisfiedDoubleExit(view, request, route);
  return !manualRepeat && (view.line?.autoCalcDisabled || recordsLineAlone(view));
}

/** the call's plan as ops, or the reason it is v1's */
function planOps(args: PlanArgs): OutcomePlan {
  if (args.view.targets.winnerLink && args.route === 'winner') args = linkedLoserTarget(args);
  if (
    args.route === 'noop' &&
    (args.view.existing.matchUpStatus === BYE || args.view.line?.dualMatchUpStatus === BYE)
  ) {
    const clear = clearByePlan(args);
    if (clear) return clear;
  }
  // a director's single exit beside an unreached seat lands pending, v1's to write
  if (recordsPendingExit(args) || entersCarriedLoss(args.request, args.view)) return pendingExitPlan(args);
  const reason = abstainReason(args);
  if (typeof reason === 'string') return { abstain: reason };
  const { request, view, drawDefinition } = args;
  if (!drawDefinition) return { abstain: 'no-record' };
  if (plansManualLine(args)) return manualLinePlan(args, drawDefinition);
  if (args.dual) {
    const plan = lineDualOps({ ...args, dual: args.dual, drawDefinition });
    return plan.ops ? { ...plan, ops: [...plan.ops, ...playedExitOps(args.dual)] } : plan;
  }
  // A repeat preserves the stored result. An older record may lack
  // only its scored time. Supply that without announcing another result.
  if (satisfiedDoubleExit(view, request, args.route)) {
    const id = request.matchUpId;
    const ops: OutcomeOp[] = id ? [...autoCalcOps(args), ...scheduleOps(args, id)] : [];
    if (id && !view.existing.scoredTime) ops.push({ op: 'initializeMatchUpScoredTime', matchUpId: id });
    return { ops, shape: 'local' };
  }
  // a refused call has no route and no write (the differential plans it beside its refusal): nothing to state as ops,
  // as `recordedWhole` records nothing for it. A line's double exit is the one shape no reason above stops without one
  if (!args.route || !args.write) return { abstain: 'route' };
  if (reason?.kind === 'linked-relabel') return relabelResult(args, reason.refresh) ?? { abstain: 'exit' };
  if (reason?.kind === 'winner-arrivals')
    return arrivalProgram(args, reason.ops, 'direction') ?? { abstain: 'cascade' };
  if (reason?.kind === 'qualification') {
    const { matchUpId } = request;
    const { structureId } = view.targets.source;
    if (!matchUpId || !structureId) return { abstain: 'link' };
    const ops: OutcomeOp[] = [
      ...scheduleOps(args, matchUpId),
      ...ownResultOps(args, args.write, matchUpId, reason.ops),
      ...reason.ops,
      ...structureStamps(reason.ops, structureId),
      { op: 'stampUpdatedAt', entity: 'structure', id: structureId },
      { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
    ];
    return { shape: args.route === 'winner' ? 'direction' : 'local', ops };
  }
  const planned = recordedPlanOps(args, drawDefinition, reason);
  // a team an award sends on into a dual that already sides its position takes its line-up there (`quietOnwardLineUps`)
  return view.isTeam && planned.ops
    ? { ...planned, ops: quietOnwardLineUps(view, drawDefinition, planned.ops) }
    : planned;
}

/** A propagated relabel returns the direction context even when its source previously held a played result. */
function carriedDirectionContext(args: PlanArgs, landing: OutcomeOp[]): boolean {
  // Repairing a BYE receipt alone does not send the loser anywhere.
  if (
    landing.some((op) => op.op === 'setSideExitProvenance' && op.announcedAs === 'relabelLoserExit' && op.provenance) &&
    !landing.some((op) => op.op === 'setMatchUpResult')
  )
    return false;
  return (
    (args.route === APPLY_VALUES || args.route === 'swap') &&
    (!!args.direction?.loser?.exit ||
      (retainedByeCarry(args) &&
        (args.request.matchUpStatus === WALKOVER || args.request.matchUpStatus === DEFAULTED))) &&
    landing.length > 0
  );
}

/** Every deferred seat obligation is discharged before an executable plan can leave the builder. */
function certifiedSeatProgram(args: PlanArgs, prefix: OutcomeOp[], obligation?: SeatObligation) {
  if (args.route !== DOUBLE_EXIT) return obligation ? undefined : { ops: [], after: [] };
  // a convergence certifies its own seats (`doubleExitSeatOps` asks no seat of it): nothing follows them
  const following = args.direction?.converged
    ? []
    : producedExitOps(args.view, args.request, args.write!, args.direction, { drawDefinition: args.drawDefinition });
  if (!following) return undefined;
  const seats = doubleExitSeatOps(args.view, args.request, args.direction, args.project, prefix, following);
  if (!seats) return undefined;
  if (obligation && (seats.kind !== 'planned' || seats.targetMatchUpId !== obligation.targetMatchUpId))
    return undefined;
  return seats;
}

/** a double exit's produced exit, read on the cursor the program before it leaves */
function routedProducedOps(args: PlanArgs, drawDefinition: DrawDefinition, prefix: OutcomeOp[]) {
  if (args.route !== DOUBLE_EXIT) return [];
  const context = { prefix, landing: args.landing, drawDefinition };
  return producedExitOps(args.view, args.request, args.write!, args.direction, context);
}

// A double exit entered before either position arrived had no loser
// to reserve for. Its first position now leaves that linked seat a BYE.
function firstPositionBye({ view, request, drawDefinition }: PlanArgs): OutcomeOp[] {
  if (view.existing.matchUpStatus !== TO_BE_PLAYED || !isDoubleExit(view.targets.winner?.matchUpStatus)) return [];
  const next = openWinnerTarget(view, request);
  if (!next?.loserMatchUpId || positionsOf(next).length) return [];
  if (!drawDefinition || !view.inContextDrawMatchUps) return [];
  const draw = { drawDefinition, inContextDrawMatchUps: view.inContextDrawMatchUps };
  const edges = claimEdges(draw, next).targetMatchUps;
  const target = edges?.loserMatchUp;
  const position = edges?.loserTargetDrawPosition;
  if (
    !position ||
    !target?.structureId ||
    target.matchUpId !== next.loserMatchUpId ||
    target.matchUpStatus !== TO_BE_PLAYED ||
    target.sides?.some((s) => s.participantId || s.bye || s.qualifier)
  )
    return [];
  const seat = claimAssignment(draw, target, position);
  if (!seat || seat.participantId || seat.bye || seat.qualifier) return [];
  return seatBye({ structureId: target.structureId, matchUpId: target.matchUpId, drawPosition: position });
}

/** An unnamed loser with a prior win still owes a first-loss BYE.
 * Read the reservation after the former loser has vacated the seat. */
function unnamedLoserByeOps(args: PlanArgs, removal: OutcomeOp[]) {
  const view = removal.length
    ? args.view.targets.loserMatchUpStatus === TO_BE_PLAYED && args.rebuild?.(removal, 'winner')?.view
    : args.view;
  if (!view) return [];
  const seat = unnamedLoserBye(view, args.write?.winningSide);
  const { loserMatchUpId } = view.targets;
  return seat && loserMatchUpId ? keptOutSeatOps(view, { ...seat, matchUpId: loserMatchUpId }) : [];
}

/** a kept-out loser's BYE on the seat the link feeds (v1's `directLoser`), unless a reservation placed it already */
function keptOutByeOps(
  args: PlanArgs,
  seatProgram: OutcomeOp[],
  removal: OutcomeOp[],
  loser?: DirectionPlan['loser'],
): OutcomeOp[] {
  if (!loser && args.route === 'winner') return unnamedLoserByeOps(args, removal);
  const { view } = args;
  const { loserMatchUpId } = view.targets;
  const keptOut = loser?.bye && !loser.arrives && !view.targets.loserTargetSeat?.bye ? loser.bye : undefined;
  return (
    unwoundKeptOutOps(view, seatProgram, loser, loser?.bye ? unwoundView(args)?.view : undefined) ??
    (keptOut && loserMatchUpId ? keptOutSeatOps(view, { ...keptOut, matchUpId: loserMatchUpId }) : [])
  );
}

/** the kept-out BYE alone in its matchUp (`seatBye`), or sending on whoever stands opposite (`keptOutByeChain`) */
function keptOutSeatOps(view: OutcomeView, seat: { structureId: string; drawPosition: number; matchUpId: string }) {
  if (!view.targets.loserTargetSeat?.opponentHeld) {
    const match = indexed(view, seat.matchUpId);
    const other = match?.drawPositions?.find((p) => p && p !== seat.drawPosition);
    if (!earnedWhenOpen(view, match, other)) return seatBye(seat);
  }
  const chain = keptOutByeChain(view, seat);
  if (!chain) return [];
  const ops = [...chain.assigns, ...chain.writes];
  const { matchUpId } = seat;
  const waiting = indexed(view, matchUpId);
  if (!waiting || !calledOffTeamWaits(waiting)) return ops;
  // The BYE replaces the call-off and its code. The waiting team
  // keeps the line-up it brought or the one the director chose here.
  for (const op of ops) {
    if (op.op === 'setMatchUpBye' && op.matchUpId === matchUpId) op.restoresBye = true;
  }
  const sides = view.drawDefinition && reopenedWinnerSides(view, view.drawDefinition, waiting, waiting, 'bye');
  if (sides !== undefined)
    ops.push({ op: 'setSideLineUp', announcedAs: 'ensureSidLineUps', matchUpId, sides, quiet: true });
  return ops;
}

/**
 * The matchUp a loser seated opposite a BYE goes on into: the clean one beyond (`loserThroughBye`), a passage's end, or
 * where the unwind left their position standing (`unwoundThrough`); otherwise where the call withdraws the old loser's
 * carry and their position still stands (`withdrawnCarryThrough`, C28), returned as `withdrawnThrough` too
 */
function loserThroughBye(
  view: OutcomeView,
  loser: DirectionPlan['loser'] | undefined,
  plainPassage: ReturnType<typeof loserByeArrival>,
  unwound: OutcomeOp[],
  ops: OutcomeOp[],
  sourceMatchUpId?: string,
) {
  if (!loser?.arrives || !view.targets.loserTargetSeat?.opponentBye) return {};
  const standing =
    view.targets.loserThroughBye ??
    view.targets.loserByePassage?.through ??
    plainPassage?.through ??
    unwoundThrough(view, unwound, sourceMatchUpId);
  if (standing) return { loserThrough: standing };
  const withdrawnThrough = withdrawnCarryThrough(view, ops);
  return { loserThrough: withdrawnThrough, withdrawnThrough };
}

/**
 * The line-up the new loser's assignment writes on the matchUp beyond the BYE whose withdrawn carry v1's settle pass
 * re-derives after the call (`reconcileScoredTimes`): that pass is the matchUp's last writer and names its notice, so the
 * line-up's write announces nothing of its own (C28, a changed winner)
 */
function quietUnderReconcile(
  lineUps: OutcomeOp[] | false,
  through: { matchUpId: string } | undefined,
  ops: OutcomeOp[],
): OutcomeOp[] | false {
  const reconciled =
    through &&
    ops.some(
      (op) =>
        op.op === 'setMatchUpResult' &&
        op.matchUpId === through.matchUpId &&
        op.withdrawsCarry &&
        op.announcedAs === 'reconcileScoredTimes',
    );
  if (!lineUps || !reconciled) return lineUps;
  return lineUps.map((op) =>
    op.op === 'setSideLineUp' && op.matchUpId === through.matchUpId ? { ...op, quiet: true as const } : op,
  );
}

/** A player who has already won is ineligible for first-match consolation.
 * Only the BYE on this exact loser link discharges the claim. */
function assignsLoserBye({ direction, view }: PlanArgs, arrivals?: OutcomeOp[]) {
  const loser = direction?.loser;
  if (!loser?.bye) return false;
  if (
    !view.isTeam &&
    !view.line &&
    view.targets.loserTargetSeat?.bye &&
    view.targets.loserTargetDrawPosition === loser.bye.drawPosition &&
    !loser.arrives &&
    view.targets.loserMatchUpStatus === BYE &&
    indexed(view, loser.matchUpId)?.structureId === loser.bye.structureId
  )
    return true;
  if (!arrivals) return false;
  const structureId = indexed(view, loser.matchUpId)?.structureId;
  return arrivals.some(
    (op) =>
      op.op === 'assignBye' &&
      op.drawPosition === view.targets.loserTargetDrawPosition &&
      op.structureId === structureId,
  );
}

// A line can lose its score without losing the dual's own decision.
// The reset strings inform the projected tally but have no place in storage.
function lineResult(op: OutcomeOp, line: OutcomeView['line']) {
  if (op.op !== 'setMatchUpResult' || !line?.keepsDualDecision) return;
  op.omitUndefinedResultKeys ??= true;
  if (!op.resetsScore && !emptyScore(op)) return;
  delete op.resetsScore;
  delete op.score;
  op.initializesScore = true;
}

function ownResultOps(
  args: PlanArgs & { keepsLoserClaim?: true },
  write: MatchUpWrite,
  matchUpId: string,
  arrivals?: OutcomeOp[],
) {
  const { request, view } = args;
  const ops = resultOps(
    request,
    write,
    matchUpId,
    view.dualSides,
    autoCalcWrite(request, view),
    returnsQualifierRemoved(args, arrivals),
  );
  const result = ops[0];
  reportStandingsLinks(args, result);
  lineResult(result, view.line);
  if (view.line) dropsLineScore(result);
  else if (result.op === 'setMatchUpResult' && bareTeamNotPlayed(args) && noScoreSubmitted(view.existing.score))
    result.initializesScore = true;
  if (result.op === 'setMatchUpResult' && view.isTeam && scoredTeamNotPlayed(args)) {
    const dual = indexed(view, matchUpId);
    const ids = dual && exitScoreLines(dual);
    if (ids) result.exitScoreLines = ids;
  }
  if (result.op === 'setMatchUpResult' && view.clearsInheritedTieFormat) result.clearsInheritedTieFormat = true;
  if (
    result.op === 'setMatchUpResult' &&
    propagatesSingleExit(request) &&
    (args.keepsLoserClaim ||
      // The local winner can advance even when there is no loser to carry.
      (args.route === 'winner' &&
        args.direction?.winner &&
        !args.direction.loser &&
        !!view.targets.loserMatchUpId &&
        !view.targets.winnerLink &&
        !view.targets.sideParticipantIds[write.winningSide === 1 ? 2 : 1]) ||
      heldLoserByeClaims(args) ||
      awardeePlayedOn(args) ||
      relabelKeepsReservation(args) ||
      assignsLoserBye(args, arrivals))
  )
    result.keepsLoserClaim = true;
  return ops;
}

/** the dual tallied again with the line's result in it */
function lineTallyOps(args: PlanArgs) {
  const {
    view: { line },
    request,
    write,
    route,
  } = args;
  if (!line) return [];
  // A discarded set cannot start the dual. Count the other lines and
  // the score this line actually stores, as the group tally does.
  const scored = scoredTeamNotPlayed(args);
  if (write && request.matchUpId && (localUnplayedSet(args) || scored)) {
    const projectedTieMatchUps = writtenLine(
      line.projectedTieMatchUps,
      request.matchUpId,
      writtenScore(request, write),
    );
    const active = isActiveMatchUp({
      tieMatchUps: projectedTieMatchUps,
      matchUpStatus: line.dualMatchUpStatus,
      score: line.projectedScore as Score,
      winningSide: line.dualWinningSide,
    });
    const projectedStatus = !active && line.projectedStatus === IN_PROGRESS ? TO_BE_PLAYED : line.projectedStatus;
    return dualTallyOps({ ...line, projectedTieMatchUps, projectedStatus }, route, { scored, returnUnplayed: scored });
  }
  return dualTallyOps(line, route, {
    schedulesOnly: schedulesUnplayed(args),
    returnUnplayed: bareTeamNotPlayed(args),
  });
}

// For a player who already won, the reserved bye discharges the whole
// loser claim. No exit should follow the player into that position.
function playerByeClaims(view: OutcomeView, byes: OutcomeOp[]) {
  return view.isTeam || view.line ? undefined : byes;
}

function clearPastBye(args: PlanArgs, unwound: OutcomeOp[]) {
  const { view } = args;
  // A produced exit may have reached a BYE supplied by an independent
  // link. Withdraw the receipt without reopening the occupied seat.
  if (
    !view.isTeam &&
    !view.line &&
    args.route === CLEAR_SCORE &&
    isDoubleExit(view.existing.matchUpStatus) &&
    unwound.some(
      (op) =>
        op.op === 'setMatchUpResult' &&
        op.matchUpStatus === TO_BE_PLAYED &&
        indexed(view, op.matchUpId)?.matchUpStatus === BYE &&
        !unwound.some((other) => other.op === 'clearMatchUpBye' && other.matchUpId === op.matchUpId),
    )
  )
    return clearedResult(args);
  return undefined;
}

// The FIRST_MATCHUP reservation the winner's arrival makes.
function winnerReservationOps(view: OutcomeView, write: MatchUpWrite) {
  const reservation = write.winningSide ? view.targets.reservations?.[write.winningSide as 1 | 2] : undefined;
  return reservation?.kind === 'reserve' ? firstMatchReservationOps(view, reservation) : [];
}

// An eligible loser replaces the free pass that stood for the previous
// loser. Take back the advance before placing the new player.
function beforeLoserArrival({ view, route, write }: PlanArgs, arrival: boolean, loser?: DirectionPlan['loser']) {
  const { loserTargetSeat, loserTargetDrawPosition, loserMatchUpId } = view.targets;
  if (!openSource(view) || !loserTargetSeat?.byeFromPropagation || !loserTargetDrawPosition) return [];
  // A position can reclaim its seat without a participant assignment.
  const eligible = loser
    ? arrival && loser.arrives
    : route === 'winner' &&
      write?.winningSide &&
      write.winningSide !== view.existing.winningSide &&
      firstLossFeed(view) &&
      loserReservedBye(view);
  if (!eligible) return [];
  const receiver = indexed(view, loserMatchUpId);
  if (receiver?.matchUpStatus !== BYE || receiver.sideExitProvenance) return [];
  // The arriving player still passes the opposite BYE.
  if (receiver.sides?.some((side) => side.bye && side.drawPosition !== loserTargetDrawPosition)) return [];
  return withdrawFreePass(view, receiver, loserTargetDrawPosition);
}

/** A recorded single-call plan after the shared refusal, dual and no-op gates. */
function recordedPlanOps(args: PlanArgs, drawDefinition: DrawDefinition, seatObligation?: SeatObligation): OutcomePlan {
  const { request, view } = args;
  const write = args.write!;
  const matchUpId = request.matchUpId as string;
  const structureId = view.targets.source.structureId;
  if (!structureId) return { abstain: 'route' };

  const standaloneWinner =
    standaloneBareWinnerOps(args) ?? standaloneCarriedWinnerOps(args) ?? terminalOccupiedWinnerOps(args);
  if (standaloneWinner) return { ops: standaloneWinner, shape: 'direction' };
  const score = writtenScore(request, write);
  // a cleared double exit's unwind, announced before the clear's own write, as v1 makes it first
  const { ops: unwound, reannounced, seatPrograms } = unwoundOps(view, request, args.route, drawDefinition);
  const cleared = clearPastBye(args, unwound);
  if (cleared) return cleared;
  const retainedAward = retainedCarriedAwardOps(args, unwound);
  if (!retainedAward) return { abstain: 'exit' };
  // the first direction: the winner's position joins the next matchUp's, which v1 stores ascending
  const placing = placedDirection(view, args.route, write, retainedRelayDirection(args, unwound));
  const loser = placing?.loser;
  const removal = replacedLoserOps(view, args.route, write, carryOf(args));
  const keptOutBye = keptOutByeOps(args, seatPrograms[0] ?? [], removal, loser);
  const ops: OutcomeOp[] = [
    // a dual cleared by its own call: its lines lose their results first, as v1 clears them
    ...clearedLineOps(args, drawDefinition),
    ...swapOps(view, args.route),
    ...removal,
    ...unwound,
    // a dual's own call writes its sides first; for the dual a line decides they are its line's (`dualTally`), by the
    // same rule (`ensuredDualSides`)
    // a schedule the call carries, written before the result as v1 writes it before `applyScoredTime`
    ...scheduleOps(args, matchUpId),
    ...ownResultOps(args, write, matchUpId, playerByeClaims(view, keptOutBye)),
    ...(refreshedArrivalOps(args) ?? []),
    // a convergence the unwind dissolved, re-announced by v1's settle pass after the call's own write
    ...reannounced,
    ...lineTallyOps(args),
  ];
  const winner = placing?.winner;
  // a recorded exit waiting for this winner is awarded here
  const placed = winnerPlacementOps(view, args.route, write, winner, true);
  const linkedStamp = linkedWinnerStamp(view, placed);
  // the awarded exit's own loser crosses their link in v1's settle pass, after this call's loser is placed
  const crossing = waitingLoserOps(view, args.route, write, winner, true);
  const crossingCarry = crossingCarryOps(view, write, crossing, request.flags.propagateExitStatus);
  if (!crossingCarry) return { abstain: 'exit' };
  const removed = removedOps(view, args.route, write, carryOf(args));
  // a team taken back takes the line-ups stored for it where it went
  ops.push(...placed, ...departedLineUpOps(args, drawDefinition, removed), ...removed);
  // a plain loser arrival: the loser on the seat the link feeds. The matchUp they land in is not stamped: its stored
  // object does not change (the write is on the structure's assignments), so it is not a touched entity (F2 (i), and v1).
  // The structure whose assignments change is stamped below (v1's `modifyPositionAssignmentsNotice`).
  const arrival = linkedArrivalOps(view, args.route, write, args.direction, loser);
  const withdrawn = beforeLoserArrival(args, !!arrival.length, loser);
  if (!withdrawn) return { abstain: 'loser' };
  ops.push(...withdrawn);
  const plainPassage = loserByeArrival(view, loser, args.route, write);
  // a participant placed opposite a BYE goes on through it, a loser fed onto the seat or a winner into a BYE-held
  // target: their position joins the next matchUp, which is stamped
  const { loserThrough, withdrawnThrough } = loserThroughBye(
    view,
    loser,
    plainPassage,
    unwound,
    ops,
    request.matchUpId,
  );
  // the loser's own position, where the unwind left it standing in the matchUp beyond (`unwoundThrough`). Not a carry
  // this call withdraws there (`withdrawnCarryThrough`): the withdrawal deleted the winner's key, and the re-keyed
  // positions leave it deleted, as v1's assignment does
  const placedThrough =
    loserThrough &&
    !withdrawnThrough &&
    !view.targets.loserThroughBye &&
    !view.targets.loserByePassage?.through &&
    !plainPassage?.through;
  const winnerThrough =
    winner && view.targets.winner?.hasBye ? view.targets.winnerThroughBye?.[write.winningSide as 1 | 2] : undefined;
  // a dual's own call: its loser's assignment writes the team's line-up where it lands
  const dualCall = view.isTeam && !view.line && !args.outerDual;
  const lineUps = dualCall
    ? quietUnderReconcile(dualLineUpOps({ ...args, drawDefinition }, loser, loserThrough), withdrawnThrough, ops)
    : [];
  if (!lineUps) return { abstain: 'team' };
  // a carried exit's write on the matchUp the loser lands in
  // The carrier's assignment returns before progressExitStatus announces its provenance beside the BYE.
  const carried = unwoundCarriedFor(view, args, loser);
  const landing = dualCall ? carriedDualLanding(view, drawDefinition, carried.landing, loser) : carried.landing;
  // a carry this writer cannot place on a dual: the arrivals of the draw place it
  if (!landing) return { abstain: 'exit' };
  const awardCarry = view.isTeam ? awardedLoserOps(view, drawDefinition, loser) : [];
  if (!awardCarry) return { abstain: 'team' };
  const initialLineUps = initialRelayLineUpOps(lineUps, carried.relay);
  const plainRelays =
    plainPassage?.byes.map((matchUpId) => ({
      matchUpId,
      drawPositions: view.inContextDrawMatchUps?.find((m) => m.matchUpId === matchUpId)?.drawPositions ?? [],
    })) ?? [];
  const throughBye = [...plainRelays, loserThrough, ...(loserThrough?.onward ?? []), winnerThrough].flatMap(
    (through): OutcomeOp[] =>
      through
        ? [
            {
              op: 'setMatchUpDrawPositions',
              matchUpId: through.matchUpId,
              drawPositions: through.drawPositions,
              ...(through !== winnerThrough && !(placedThrough && through === loserThrough)
                ? { preservesWinningSide: true as const }
                : {}),
              ...(placedThrough && through === loserThrough
                ? { placedDrawPosition: view.targets.loserTargetDrawPosition }
                : {}),
            },
            { op: 'stampUpdatedAt', entity: 'matchUp', id: through.matchUpId },
          ]
        : [],
  );
  // seated beside a carried exit whose carrier the unwind released back, awarded it and sent on
  const seated = [
    ...arrival,
    ...producedLoserArrivalOps(view, loser),
    ...unwoundArrivalOps(view, unwound, loser),
    ...keptOutBye,
    ...firstPositionBye(args),
    ...winnerReservationOps(view, write),
  ];
  // two exits meeting where the loser lands (RULE 4), and what the double exit they make produces
  const convergence = unwoundConvergedFor(view, args, loser);
  if (!convergence) return { abstain: 'exit' };
  const converging = convergence.ops;
  // The linked seats read the state after the literal prefix emitted below, never positional guesses.
  const seatOps = certifiedSeatProgram(
    args,
    [...ops, ...seated, ...initialLineUps, ...throughBye, ...lineUps, ...carried.relay, ...landing, ...converging],
    seatObligation,
  );
  if (!seatOps) return { abstain: 'exit' };
  const doubleExitSeated = seatOps?.ops ?? [];
  const producedExit = routedProducedOps(args, drawDefinition, [
    ...ops,
    ...seated,
    ...initialLineUps,
    ...throughBye,
    ...lineUps,
    ...carried.relay,
    ...landing,
    ...converging,
    ...doubleExitSeated,
  ]);
  if (!producedExit) return { abstain: 'exit' };
  const line = view.line;
  // a TEAM line's group is its dual's: the dual is tallied with the line's result in place, its lines and its tally
  const tallied = line
    ? {
        matchUpId: line.dualMatchUpId,
        matchUpWrite: {
          matchUpStatus: line.keepsDualDecision ? line.dualMatchUpStatus : line.projectedStatus,
          winningSide: line.projectedWinningSide,
        } as MatchUpWrite,
        keepsDecision: line.keepsDualDecision,
        score: line.keepsDualDecision ? undefined : (line.projectedScore as Score | undefined),
        tieMatchUps: writtenLine(line.projectedTieMatchUps, matchUpId, score, view.existing.score as Score | undefined),
      }
    : {
        matchUpId,
        matchUpWrite: write,
        disableAutoCalc: autoCalcWrite(request, view),
        // A clear can leave a completed draw. Tally the score releasedTeamResult stores.
        score: view.releasedExit?.result.score ?? score,
        matchUpFormat: request.matchUpFormat,
        // a dual its own call clears is tallied with its lines cleared
        tieMatchUps: clearedTallyLines(view, matchUpId, ops),
      };
  const tally = view.group ? groupTally(view.group, tallied) : [];
  if (!tally) return { abstain: 'tallied' };
  // v1's tally announces the draw with no structure named (`updateAssignmentParticipantResults` → `modifyDrawNotice`),
  // which stamps every top-level structure: a round robin with playoffs stamps its playoff structures too
  const tallyStamps: OutcomeOp[] = view.group
    ? (drawDefinition.structures ?? [])
        .map(({ structureId: id }) => id)
        .filter((id) => id !== (view.group?.containerStructureId ?? structureId))
        .map((id) => ({ op: 'stampUpdatedAt', entity: 'structure', id }))
    : [];
  const arrivalReturns = arrivalReturnOps(arrival);
  // an exit held beside a BYE this call places is sent on with its position in v1's settle pass
  const heldSent = heldExitSentOps(
    view,
    () => [...ops, ...seated, ...doubleExitSeated, ...producedExit],
    request.matchUpStatus,
  );
  ops.push(
    ...seated.filter((op) => op.op !== 'announcePositionAssignments'),
    ...initialLineUps,
    ...throughBye,
    ...lineUps,
    ...seated.filter((op) => op.op === 'announcePositionAssignments'),
    ...arrivalReturns,
    ...crossing,
    ...crossingCarry,
    ...awardCarry,
    ...carried.relay,
    ...landing,
    ...converging,
    ...doubleExitSeated,
    ...producedExit,
    ...(seatOps?.after ?? []),
    ...heldSent.ops,
    ...linkedStamp,
    ...structureStamps(
      [...unwound, ...seated, ...awardCarry, ...carried.landing, ...converging, ...doubleExitSeated, ...producedExit],
      structureId,
    ),
    ...tally,
    // the top-level structure: a round robin group's container, as v1 stamps it
    { op: 'stampUpdatedAt', entity: 'structure', id: view.group?.containerStructureId ?? structureId },
    ...tallyStamps,
    { op: 'stampUpdatedAt', entity: 'drawDefinition', id: drawDefinition.drawId },
  );
  // the BYE placed beside the exit sent on keeps the exit's scored time for v1's `reconcileScoredTimes`
  keepHeldScoredTime(ops, heldSent.holderId);
  // a relabel where the winner stands whose carry proceeds returns v1's direction context too (`relabelWithoutDirection`)
  const carriedOn = carriedDirectionContext(args, carried.landing);
  // The convergence writes a fresh produced exit into the released landing. v1's scored-time reconciliation then
  // leaves that exit standing, including its existing stamp, rather than resetting the emptied award it replaced.
  const convergedWrites = new Set(converging.filter((op) => op.op === 'setMatchUpResult').map((op) => op.matchUpId));
  // A later convergence leaves this matchUp scored and supersedes its withdrawal.
  const superseded = new Set(reannounced.filter((op) => isSettleWrite(op) && convergedWrites.has(op.matchUpId)));
  // Keep the original scored time when the very same carry is awarded again in place.
  const reset = replacedCarryReset(view, unwound, landing);
  if (reset) superseded.add(reset);
  const relayAfter = producedRelayAfterOps(view, unwound, loser, seatPrograms, convergence.superseded);
  const delayedReturns = awardedAssignmentReturns(view, [...relayAfter, ...(seatOps?.after ?? [])], arrivalReturns);
  const writes = ops.filter((op) => !superseded.has(op) && !delayedReturns.has(op));
  return {
    ops: [
      ...writes,
      ...returnedRelayOps(view, relayAfter, delayedReturns),
      ...retainedAward,
      ...deciderSettleOps(view, args.route, write, args.direction),
    ],
    shape: args.route === 'winner' || carriedOn ? 'direction' : 'local',
  };
}

/** A missing edge can leave the awardee standing beyond the carry during the unwind.
 * Keep the provenance change, but omit the transient reset if the same side keeps the same result. */
function replacedCarryReset(view: OutcomeView, unwound: OutcomeOp[], landing: OutcomeOp[]) {
  if (!unwound.length || !landing.length) return;
  const target = indexed(view, view.targets.loserMatchUpId);
  if (!target?.winningSide || target.winnerMatchUpId) return;
  const retained = landing.some(
    (op) =>
      op.op === 'setMatchUpResult' &&
      op.matchUpId === target.matchUpId &&
      op.matchUpStatus === target.matchUpStatus &&
      op.winningSide === target.winningSide,
  );
  if (!retained) return undefined;
  return unwound.find(
    (op) => op.op === 'setMatchUpResult' && op.matchUpId === target.matchUpId && op.matchUpStatus === TO_BE_PLAYED,
  );
}

/** A linked winner's later cleanup follows the assignment return in the originating structure. */
function returnedRelayOps(view: OutcomeView, ops: OutcomeOp[], returns: Set<OutcomeOp>): OutcomeOp[] {
  const cleanup = ops.findIndex(
    (op) => op.op === 'setMatchUpDrawPositions' && !!op.releasedDrawPosition && crossesWinnerLink(view, op.matchUpId),
  );
  const boundary = cleanup < 0 ? ops.length : cleanup;
  return [...ops.slice(0, boundary), ...returns, ...ops.slice(boundary)];
}

function crossesWinnerLink(view: OutcomeView, matchUpId: string): boolean {
  const source = indexed(view, matchUpId);
  const target = indexed(view, source?.winnerMatchUpId);
  return !!source && !!target && source.structureId !== target.structureId;
}

/** A produced exit is awarded inside assignDrawPosition, before that assignment returns. */
function awardedAssignmentReturns(view: OutcomeView, awards: OutcomeOp[], returns: OutcomeOp[]): Set<OutcomeOp> {
  const structures = new Set(
    awards.flatMap((op) =>
      op.op === 'setMatchUpResult' && op.announcedAs === 'assignMatchUpDrawPosition'
        ? [indexed(view, op.matchUpId)?.structureId]
        : [],
    ),
  );
  return new Set(returns.filter((op) => op.op === 'announcePositionAssignments' && structures.has(op.structureId)));
}

/** Automatic removal reports an own undefined field if no draw was linked or the seat held the other finalist. */
function returnsQualifierRemoved({ route, view }: PlanArgs, arrivals?: OutcomeOp[]): true | undefined {
  if (route !== REMOVE_DIRECTED) return;
  return view.draw.unlinkedQualifierRemoval || releasesOtherFinalist(view, arrivals) ? true : undefined;
}

function releasesOtherFinalist(view: OutcomeView, arrivals?: OutcomeOp[]) {
  return (
    view.targets.qualifierRound &&
    view.draw.autoRemovesQualifiers &&
    arrivals?.some((op) => op.op === 'clearPosition' && op.releasedWinnerMatchUpId)
  );
}
