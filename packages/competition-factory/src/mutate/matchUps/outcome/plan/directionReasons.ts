import { heldCarryCorrectionOps, heldByeCarryWithdrawal, relabelCarryReason, withdrawnReason } from './carriedExit';
import { awardeePlayedOn, retirementClaimsStand, uncarriedRetirementEdit } from './unchangedExitClaims';
import { standingLoserAward, standingLinkedWinner, standingReservation } from './settledWinnerReentry';
import { admitPendingCarry, pendingCarryWithdrawal, type CarrySource } from './pendingCarry';
import { linkedArrivalSeat, linkedDepartureSeat } from './linkedWinner';
import { awaitsPlacement, hasSourceOrigin, holdsPosition, unnamedLocalLoser } from './placementClaims';
import { relabelKeepsReservation } from './standingReservation';
import { firstMatchBye } from './firstMatchBye';
import { firstMatchRemoval } from './firstMatchRemoval';
import { heldLoserByeClaims } from './heldLoserBye';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { isDoubleExit } from '@Validators/isExit';
import { arrivalSeed } from './seededArrival';
import { freshByeCarry } from '../direction';
import { directedPath } from './withdrawal';
import {
  APPLY_VALUES,
  REMOVE_DIRECTED,
  SINGLE_EXITS,
  exitWriteIsV1s,
  DIRECTED_STATUSES,
  LINE_SCORE,
  LOCAL_ROUTES,
  LOCAL_STATUSES,
  cleanWinnerTarget,
  awardedArrival,
  openWinnerTarget,
  plainByeArrival,
  heldByeLoser,
  directedBothSides,
  enteredLoserExit,
  entersDrawnResult,
  directsElsewhere,
  producedLoserArrival,
  storedLoserId,
  unreachedWinner,
  linkedWinnerPosition,
  propagatesSingleExit,
  deciderSeats,
  unstatusedTarget,
  teamWaits,
  indexed,
} from './planShared';

// constants and types
import { keptOutByeChain } from './byeChain';
import {
  NOT_PLAYED,
  CHALLENGED,
  DEAD_RUBBER,
  BYE,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  COMPLETED,
} from '@Constants/matchUpStatusConstants';
import type {
  ExitReasonArgs,
  AbstainReason,
  DirectionPlan,
  MatchUpWrite,
  OutcomeRequest,
  OutcomeView,
  PlanArgs,
  Route,
} from '../types';

/**
 * The detectors of the plain shapes: a first direction, a plain loser arrival, a FIRST_MATCHUP reservation or
 * kept-out loser, a cleared result taken back, the same winner re-entered, a changed winner, a swap, and values applied
 * beneath an active downstream.
 */

type LocalCall = Pick<PlanArgs, 'view' | 'request' | 'write' | 'route' | 'step'>;

// A set discarded on entry is local. Overturning a decided dual or a
// played line also changes the order in which the results are announced.
export function localUnplayedSet({ view, request, route, write, step }: LocalCall) {
  if (
    route !== REMOVE_DIRECTED ||
    write?.matchUpStatus !== NOT_PLAYED ||
    !write.resetsScore ||
    !request.score?.sets?.length
  )
    return false;
  if (view.line) {
    // Without line-ups the removal also prepares the sides. Replacing
    // an existing dual score announces the dual before the line.
    const dual = indexed(view, view.line.dualMatchUpId);
    const sides = view.line.dualRewrite.sides;
    if (!dual || dual.score || !sides?.every((side) => (side as { lineUp?: unknown }).lineUp)) return false;
    // A line projected inside a correction sees the reopened dual.
    // Only its own call can check whether the dual was already decided.
    return (
      // A set or game tally needs a new score projection as well.
      !view.line.talliedByScore &&
      !!step &&
      !view.line.dualWinningSide &&
      (view.existing.matchUpStatus === TO_BE_PLAYED || view.existing.matchUpStatus === NOT_PLAYED)
    );
  }
  // A direct dual can change the line receipts even without a winner.
  // Removing a result beside an exit can rewrite the other match's receipts.
  if (view.isTeam || view.teamsAsPlayers) return false;
  return !view.targets.winner?.carriesExit && !view.targets.loserMatchUpCarriesExit;
}

// Without a score, NOT_PLAYED leaves the other lines in place. A
// line uses the tally already projected for its team.
export function bareTeamNotPlayed({ request, view, route, write, step }: LocalCall): boolean {
  // A withdrawal can re-enter this status on a temporarily empty match.
  // Only the caller's own view has the standing score and decision.
  if (!step) return false;
  if (write?.matchUpStatus !== NOT_PLAYED || request.matchUpStatus !== NOT_PLAYED || request.score) return false;
  if (view.line) return route === 'only-score' && !view.line.autoCalcDisabled;
  // A projected score can hide the submitted score on enable. A bare
  // NOT_PLAYED on a dual must not switch scoring off on disable.
  return route === 'clear' && !!view.isTeam && !request.flags.enableAutoCalc && !request.flags.disableAutoCalc;
}

// A set takes the removal path, while score text alone may stay on the
// line. Only the caller can choose between them from the submitted score.
export function scoredTeamNotPlayed(args: LocalCall): boolean {
  const { request, view, route, write, step } = args;
  if (!step || request.matchUpStatus !== NOT_PLAYED || write?.matchUpStatus !== NOT_PLAYED) return false;
  const score = view.dualProjection ? view.dualProjection.submittedScore : request.score;
  if (!score?.sets?.length && !score?.scoreStringSide1 && !score?.scoreStringSide2) return false;
  const discarded = route === REMOVE_DIRECTED && !!write.resetsScore;
  if (view.line)
    return (
      !view.line.autoCalcDisabled &&
      !view.line.dualWinningSide &&
      !localUnplayedSet(args) &&
      (discarded || route === 'only-score')
    );
  if (!view.isTeam) return false;
  // A switch without a tally has its own clear path. Turning scoring off
  // with score text on an automatic team also needs its existing score.
  if (route === 'clear') {
    if (request.flags.enableAutoCalc && !view.group) return false;
    if (request.flags.disableAutoCalc && !indexed(view, request.matchUpId)?.disableAutoCalc) return false;
  }
  // A receipt from this team on a later match can need withdrawal.
  if (
    !view.existing.winningSide &&
    [view.targets.winnerMatchUpId, view.targets.loserMatchUpId].some((id) =>
      Object.values(indexed(view, id)?.sideExitProvenance ?? {}).some(
        (mark) => mark?.sourceMatchUpId === request.matchUpId,
      ),
    )
  )
    return false;
  return discarded || route === 'clear';
}

export function localReason(args: LocalCall): AbstainReason | undefined {
  const { route, write, view } = args;
  if (entersDrawnResult(view, route, write)) return undefined;
  // a line sends nobody on: its values are applied where it stands, whatever its dual has directed
  const local = LOCAL_ROUTES.has(route!) || (!!view.line && route === APPLY_VALUES);
  if (!route || !write || !local) return 'route';
  // A submitted set routes NOT_PLAYED through removal. The planned
  // reset already supplies the empty score, and removal owns the reply.
  if (localUnplayedSet(args) || bareTeamNotPlayed(args) || scoredTeamNotPlayed(args)) return;
  // These statuses belong to the match itself. Only a decider can be
  // marked unnecessary outside a dual.
  if (
    route === 'clear' &&
    !view.isTeam &&
    !view.line &&
    (write.matchUpStatus === NOT_PLAYED ||
      (write.matchUpStatus === DEAD_RUBBER && view.isDeciderMatchUp) ||
      (write.matchUpStatus === CHALLENGED && view.existing.matchUpStatus === CHALLENGED))
  )
    return;
  // a line that is not needed any more is written where it stands, and its dual counted without it
  const unneeded = !!view.line && write.matchUpStatus === DEAD_RUBBER;
  if (!unneeded && !LOCAL_STATUSES.has(write.matchUpStatus)) return 'route';
  return undefined;
}

/**
 * A loser fed across a link joins the first direction only as a plain arrival: placed on a free seat, carrying
 * nothing, into a matchUp holding no result, exit or BYE beside it. The FMLC feed into round 2 is included: the seat
 * `positionTargets` reports is the one `directLoser` takes (no FIRST_MATCHUP test file in the suite differs, 2026-10-26).
 */
export function plainLoserReason(
  view: OutcomeView,
  direction: DirectionPlan,
  propagating = false,
): AbstainReason | undefined {
  const { targets } = view;
  const loser = direction.loser;
  // A local winner needs no placement for an unnamed loser. A linked winner still needs both edges checked.
  if (!loser) return targets.loserMatchUpId && targets.winnerLink ? 'loser' : undefined;
  if (loser.bye && !loser.arrives) return keptOutReason(view, loser.bye, propagating);
  // a carried exit reaches here only as `exitReason` admits it (`carriedReason`), a convergence (`convergedReason`)
  if (loser.arrives && loser.converged) return undefined;
  if (!loser.arrives || loser.carriedPast || loser.bye || loser.withdrawn) return 'loser';
  if (targets.byeTarget) return 'loser';
  if (!targets.loserStructureId || !targets.loserTargetDrawPosition || !targets.loserTargetSeat?.free) return 'loser';
  if (targets.seededParticipantIds?.includes(loser.participantId) && !arrivalSeed(view, loser)) return 'loser';
  const waits = !loser.exit && teamWaits(indexed(view, targets.loserMatchUpId));
  if ((targets.loserMatchUpHasResult && !waits) || targets.loserMatchUpCarriesExit)
    // C29: a double exit's produced exit pending beside the free seat is awarded to the arrival (`producedLoserArrival`).
    // A produced exit is never awarded to a free seat before its arrival: it waits there, pending
    return producedLoserArrival(view, loser) ? undefined : 'cascade';
  // opposite a BYE the loser goes on at once: planned when the matchUp they go on into is clean (`loserThroughBye`), or a
  // carried exit's loser goes on through the BYE-held matchUps past it (`loserByePassage`)
  if (
    targets.loserTargetSeat.opponentBye &&
    !targets.loserThroughBye &&
    !(loser.exit && targets.loserByePassage) &&
    !plainByeArrival(view, loser)
  )
    return 'cascade';
  return undefined;
}

// One of the four FIRST_MATCHUP reservation readers kept apart on purpose (see `standingReservationSeat` in
// `standingReservation.ts`): any BYE on the fed seat is nothing to place, as v1's `assignDrawPositionBye` no-ops on
// any BYE.
/**
 * A loser an FMLC feed keeps out (they have won before) leaves a BYE on the seat they would have taken, as v1's
 * `directLoser` places it. Planned on the seat the link feeds when it is already that BYE (a reservation placed it) or is
 * free in a matchUp nobody else is in and that holds no result or exit; anything else is v1's.
 */
function keptOutReason(
  view: OutcomeView,
  bye: { structureId: string; drawPosition: number },
  propagating: boolean,
): AbstainReason | undefined {
  const { targets } = view;
  const seat = targets.loserTargetSeat;
  if (targets.loserStructureId !== bye.structureId || targets.loserTargetDrawPosition !== bye.drawPosition || !seat)
    return 'loser';
  if (seat.bye) return undefined;
  if (!seat.free || targets.loserMatchUpHasResult || targets.loserMatchUpCarriesExit) return 'cascade';
  // somebody opposite goes on through the BYE (BATCH 1, B); under an exit that would propagate, every settle pass is in
  // reach (`predictSettleWork`), and the call stays v1's
  if (seat.opponentHeld && (propagating || !keptOutByeChain(view, bye))) return 'cascade';
  return undefined;
}

/**
 * A FIRST_MATCHUP reservation is planned only as a seat filled with a BYE in a matchUp nobody else is in: a reservation
 * the view could not plan, or one this call's own loser would meet (placed in the same consolation matchUp), is v1's.
 */
function reservationReason(view: OutcomeView, winningSide: 1 | 2): boolean {
  const reservation = view.targets.reservations?.[winningSide];
  if (reservation?.kind === 'abstain') return true;
  if (reservation?.kind !== 'reserve') return false;
  const { loserStructureId, loserTargetDrawPosition } = view.targets;
  return (
    loserStructureId === reservation.structureId &&
    !!loserTargetDrawPosition &&
    (reservation.drawPositions.includes(loserTargetDrawPosition) ||
      loserTargetDrawPosition === reservation.drawPosition)
  );
}

// Before selection neither player has moved. After selection the loser can be
// placed with the winners instead, so an empty seat on the loser link isn't enough.
export function awaitsLoserSelection(view: OutcomeView): boolean {
  const { targets, inContextDrawMatchUps } = view;
  if (!targets.luckyPreFeed || view.isTeam || view.teamsAsPlayers || view.line) return false;
  if (targets.winnerMatchUpId || targets.winnerLink || targets.winner || targets.byeTarget) return false;
  const { source, loserStructureId, loserTargetSeat } = targets;
  const { structureId, roundNumber } = source;
  if (!structureId || !roundNumber || !inContextDrawMatchUps?.length) return false;
  if (!targets.loserMatchUpId || targets.loserMatchUpHasResult || targets.loserMatchUpCarriesExit) return false;
  if (!targets.loserLink || targets.loserLink.linkCondition || !loserStructureId || !loserTargetSeat?.free)
    return false;
  return !inContextDrawMatchUps.some(
    (match) =>
      (match.structureId === loserStructureId ||
        (match.structureId === structureId && (match.roundNumber ?? 0) > roundNumber)) &&
      match.sides?.some((side) => !!side.participantId),
  );
}

// Three "a direction taken back" rules are kept apart on purpose. This one and `resultRemovalReason` (`plan.ts`) will
// share the op builder but not their walls: this route walls `tallied` as `tallied && !group` with a dual exempt from
// `link`, the other as `group || tallied` with no exemption, and the two name `link` and `tallied` in opposite order,
// so one reason would move the `abstain:<reason>` tally. `pendingAwardRemoval` (`unwindPath.ts`) is v1's
// `removeDoubleExit` through `removeDirectedWinner` with no record: it edits `winningSide` on a matchUp holding an
// award, which both removals here refuse (`cascade`), announces with no tournament, and leaves a propagated BYE on
// the fed seat where these empty a participant. Verified: a COMPLETED feeder cleared under a standing award
// (SINGLE_ELIMINATION 8) and a loser's seat emptied under a carried award (FEED_IN_CHAMPIONSHIP 8, policy off) both
// abstain `cascade` here; v1 drops the first award and keeps the second's `winningSide` over the empty seat.
/**
 * Prove both departures. A linked first-round seat and its onward award are released by identity.
 * A winner within the same structure leaves the position they earned along their path. Only plans
 * that actually withdraw the old assignment can admit the cross-structure departure.
 */
export function removalReason(
  view: OutcomeView,
  direction?: DirectionPlan,
  carry?: CarrySource,
  takingBack = false,
): AbstainReason | undefined {
  const { targets, existing } = view;
  if (direction) return 'loser';
  const loserReason = removedLoserReason(view, carry);
  if (loserReason) return loserReason;
  // a BYE-only target beside a playoff link (FMLC with a playoff): v1 takes back the BYE it placed there (`removeDirectedBye`)
  if (targets.byeTarget) return 'loser';
  const target = targets.winner;
  if (!target) return targets.winnerLink ? 'link' : undefined;
  if (takingBack && targets.winnerLink && linkedDepartureSeat(view)) return undefined;
  const reason = cleanWinnerTarget(view, target, existing.winningSide as 1 | 2);
  return reason === 'cascade' && directedPath(view, carry?.matchUpId) ? undefined : reason;
}

/**
 * A loser a cleared result had placed across a link, taken back out (v1's `removeDirectedLoser`): planned only where they
 * still hold the seat the link fed, in a matchUp they have not played, with nobody gone on through a BYE beside them, no
 * exit or provenance there, and no codes but none or an empty list (which v1 re-derives as `[]`). Across a FIRST_MATCHUP
 * link, only where the removal takes no BYE back (`firstMatchRemoval`).
 */
function removedLoserReason(view: OutcomeView, carry?: CarrySource): AbstainReason | undefined {
  const { targets } = view;
  if (!targets.loserMatchUpId && !targets.loserLink) return undefined;
  const loserId = storedLoserId(view);
  if (!loserId) return unnamedLocalLoser(view) && !firstMatchBye(view) ? undefined : 'loser';
  if (!targets.loserMatchUpId) return 'loser';
  if (targets.loserLink?.linkCondition) {
    const left = firstMatchRemoval(view, carry);
    if (left !== 'vacated') return left === 'reserved' ? undefined : 'loser';
  }
  const seat = targets.loserTargetSeat;
  if (!targets.loserStructureId || !targets.loserTargetDrawPosition || seat?.participantId !== loserId) return 'loser';
  if (seat.opponentBye || targets.loserMatchUpStatus !== TO_BE_PLAYED) {
    if (heldByeLoser(view)) return undefined;
    // C28: the carry the loser took through the held BYE, pending where it landed, withdrawn with it (`withPendingCarry`)
    if (heldByeCarryWithdrawal(view, carry?.matchUpId)) {
      admitPendingCarry(carry?.matchUpId, carry);
      return undefined;
    }
    // C27: a cleared exit's carry still pending on the loser matchUp is withdrawn with it (`pendingCarryWithdrawal`);
    // admitted, it is recorded, so a call planned past it but not owned keeps this refusal (`wholeCarry`)
    return admitPendingCarry(pendingCarryWithdrawal(view, carry), carry) ? undefined : 'cascade';
  }
  if (targets.loserMatchUpHasResult || targets.loserMatchUpCarriesExit) return 'cascade';
  const record = targets.loserMatchUpRecord;
  if (!record || record.provenance || record.reasons) return 'provenance';
  return undefined;
}

/**
 * Re-entering the same winner keeps both placements. Check the loser's
 * feed or reservation and any change to the exit it took there, then
 * check that the winner has no new seat to take.
 */
export function reenteredReason({ view, write, direction, request }: ExitReasonArgs): AbstainReason | undefined {
  const { matchUpId: sourceId } = request;
  const { targets } = view;
  // a single exit that carried nothing is re-entered as a played result is. A status that changes is refreshed on
  // the arrivals the first entry sent on (v1's `refreshArrivals`), and an arrival records it only beside a double
  // exit's produced exit, where the target carries an exit (`cascade` below)
  if (!directedBothSides(view, write)) return 'route';
  if (directsElsewhere(direction)) return 'route';
  const loser = direction?.loser;
  if (loser?.bye && standingReservation(view, loser, sourceId)) {
    const target = targets.winner;
    return target ? cleanWinnerTarget(view, target, write.winningSide as 1 | 2) : 'link';
  }
  const reason = reenteredLoserReason(view, write, loser, request);
  if (reason) return reason;
  const target = targets.winner;
  // A qualifying winner advanced by a separate progression call cannot draw a seat on re-entry.
  if (
    !target &&
    view.existing.matchUpStatus === COMPLETED &&
    write.matchUpStatus === COMPLETED &&
    targets.qualifierRound &&
    !targets.winnerMatchUpId &&
    !view.draw.autoPlacesQualifiers &&
    !targets.loserLink &&
    !direction?.winner &&
    !loser &&
    !targets.byeTarget
  )
    return undefined;
  if (!target) return targets.winnerLink || direction?.winner ? 'link' : undefined;
  if (!loser && targets.winnerLink && standingLinkedWinner(view, write.winningSide as 1 | 2, sourceId))
    return undefined;
  return cleanWinnerTarget(view, target, write.winningSide as 1 | 2);
}

function reenteredLoserReason(
  view: OutcomeView,
  write: MatchUpWrite,
  loser: DirectionPlan['loser'],
  request: OutcomeRequest,
): AbstainReason | undefined {
  const { matchUpId: sourceId } = request;
  const { targets } = view;
  if (!loser) {
    if (!targets.loserMatchUpId || awaitsLoserSelection(view)) return undefined;
    // An unnamed loser cannot use the link. Where a winning team is already
    // seated, the repeat must also preserve the line-up that stands there.
    const winner = view.existing.winningSide;
    const winningTeam = view.isTeam && (winner === 1 || winner === 2) && targets.sideParticipantIds[winner];
    if (!winningTeam && !targets.selectionMade && !targets.winnerLink && !storedLoserId(view)) return undefined;
    // Selection owns those seats. An exit already sent by this match still
    // belongs to the result and may need to change or be withdrawn.
    if (
      targets.selectionMade &&
      sourceId &&
      view.inContextDrawMatchUps &&
      !hasSourceOrigin(view.inContextDrawMatchUps, sourceId)
    )
      return undefined;
    return 'loser';
  }
  const seat = targets.loserTargetSeat;
  if (!loser.arrives || loser.bye || loser.carriedPast || loser.converged) return 'loser';
  if (!seat || seat.participantId !== loser.participantId) return 'loser';
  // The same loser can keep a seat beside a BYE. An exit issued by this source can have
  // travelled beyond that BYE and still need withdrawal, even if the seat itself is unchanged.
  if (
    seat.opponentBye &&
    (!loser.participantId ||
      loser.exit ||
      loser.withdrawn ||
      loser.retainedCarry ||
      !sourceId ||
      !view.inContextDrawMatchUps ||
      hasSourceOrigin(view.inContextDrawMatchUps, sourceId))
  )
    return 'loser';
  // A result entered on the loser link stands when the same player
  // keeps that seat and the correction sends no exit down the link.
  if (
    !loser.exit &&
    !loser.withdrawn &&
    !propagatesSingleExit(request) &&
    sourceId &&
    view.inContextDrawMatchUps &&
    enteredLoserExit(view) === loser.matchUpId &&
    holdsPosition(indexed(view, loser.matchUpId), loser.participantId, targets.loserTargetDrawPosition) &&
    !hasSourceOrigin(view.inContextDrawMatchUps, sourceId)
  )
    return undefined;
  if (loser.withdrawn) {
    const withdrawn = withdrawnReason(view, loser.withdrawn);
    if (withdrawn) return withdrawn;
  } else if (
    (targets.loserMatchUpHasResult || targets.loserMatchUpCarriesExit) &&
    !targets.loserMatchUpCarryHeld &&
    !loser.retainedCarry &&
    // An exit sent down this same path must still meet the other feeder's exit.
    (propagatesSingleExit(request) || !standingLoserAward(view, loser, sourceId))
  )
    return 'cascade'; // but this matchUp's own carry, standing alone, which `relabelCarryReason` vets (S6 tail)
  return loser.exit ? relabelCarryReason(view, write) : undefined;
}

/**
 * A played result's winner changed while nothing downstream is active (the `winner` route, the other side). v1 takes
 * back what the old result directed (`removeDirectedParticipants`) and directs the new one (`directParticipants`), so it
 * is planned where both halves are clean: the old direction as a removal would take it back (`removalReason`), and the
 * new winner into the same next matchUp, the new loser onto the seat the old one leaves, carrying nothing. Anything else
 * is v1's. Either result may be a single exit that carries nothing on (`correctedSingleExit`).
 */
export function changedWinnerReason(
  view: OutcomeView,
  write?: MatchUpWrite,
  direction?: DirectionPlan,
  carry?: CarrySource,
): AbstainReason | undefined {
  const { targets } = view;
  if (!directedBothSides(view, write)) return 'route';
  if (directsElsewhere(direction)) return 'route';
  const removal = removalReason(view, undefined, carry);
  if (removal) return removal;
  // the old winner went on past the next matchUp: planned as a removal and a first entry (`changedPath`)
  if (directedPath(view, carry?.matchUpId)) return 'cascade';
  if (targets.winner ? !direction?.winner : direction?.winner) return 'route';
  if (!targets.loserMatchUpId) return undefined;
  const loser = direction?.loser;
  // A missing direction does not prove the new loser is unnamed. A named
  // loser must also take their line-up to the seat the old loser leaves.
  if (!loser)
    return targets.winnerLink || targets.sideParticipantIds[write.winningSide === 1 ? 2 : 1] ? 'loser' : undefined;
  // the new loser had won before too: kept out, as the old one was, by the BYE that stands
  if (loser.bye && firstMatchRemoval(view, carry) === 'reserved') return undefined;
  if (!loser.arrives || loser.exit || loser.bye || loser.carriedPast || loser.withdrawn || loser.converged)
    return 'loser';
  // v1's `propagateLoserSeed` writes a seeded loser's seed into the structure they are placed in: not an op yet
  if (!loser.participantId || targets.seededParticipantIds?.includes(loser.participantId)) return 'loser';
  return undefined;
}

/**
 * A swap (`allowChangePropagation` with the other side winning) is a relabel, v1's `swapWinnerLoser`: in the source
 * structure the two positions are exchanged in every later round that holds either, a decided matchUp's winner carried
 * across the re-sort, and nothing is placed or removed. Planned where that is all there is: a played result before and
 * after, and a structure with no link out of it (so nothing downstream is relabelled and no FIRST_MATCHUP feed
 * reconciled). An exit or an exit's receipt on the path is relabelled with it. Anything else is v1's.
 */
export function swapReason(view: OutcomeView, write?: MatchUpWrite): AbstainReason | undefined {
  const swap = view.targets.swap;
  if (!write?.winningSide || !DIRECTED_STATUSES.has(write.matchUpStatus)) return 'route';
  if (!DIRECTED_STATUSES.has(view.existing.matchUpStatus)) return 'route';
  if (!swap) return 'route';
  if (swap.linkedOut && !swap.relabels) return 'link';
  return undefined;
}

// A correction of a single exit still needs the ordinary removal or
// changed-winner proof after its own claims have been checked.
export function clearedSingleExit(view: OutcomeView, route?: Route, write?: MatchUpWrite): boolean {
  const { existing } = view;
  // a dual decided by its own exit, un-decided by a line (`undecidingLineOps`): v1's tally writes the dual as its
  // lines leave it, in progress or to be played, the winner removed (`updateTieMatchUpScore`); only a dual's tally
  // writes IN_PROGRESS here
  const cleared = write?.matchUpStatus === TO_BE_PLAYED || write?.matchUpStatus === IN_PROGRESS;
  return (
    route === REMOVE_DIRECTED &&
    SINGLE_EXITS.has(existing.matchUpStatus) &&
    !!existing.winningSide &&
    cleared &&
    !write?.winningSide
  );
}

// A re-entered winner can direct a carry onto the loser's seat or
// release a single award. A changed winner cannot reuse that carry.
export function correctedSingleExit(args: ExitReasonArgs): boolean {
  const { request, view, route, write, direction } = args;
  const { existing } = view;
  if (route !== 'winner' || !existing.winningSide || !directedBothSides(view, write)) return false;
  if (withdrawsCarriedExit(args) && SINGLE_EXITS.has(write.matchUpStatus)) return false;
  if (exitWriteIsV1s(request, write)) return false;
  if (directsElsewhere(direction)) return false;
  const loser = direction?.loser;
  // the same winner relabelled an exit its loser carries across their link: the carry lands where they stand
  // (`relabelCarryReason`)
  const relabelCarry = !!loser?.exit && write.winningSide === existing.winningSide;
  // ...or relabelled a played result, the carry withdrawn off the loser's matchUp (F2, `withdrawnReason`)
  const withdrawal =
    !!loser?.withdrawn &&
    !loser.withdrawn.loserWins &&
    !SINGLE_EXITS.has(write.matchUpStatus) &&
    write.winningSide === existing.winningSide;
  return !(
    (loser?.exit && !relabelCarry) ||
    (loser?.withdrawn && !withdrawal) ||
    loser?.carriedPast ||
    loser?.converged
  );
}

// Only the identity on the winning path can change. A loser already
// seated under a result may need their entire linked path projected.
/** The exit still stands where its loser carried it, under the status this call replaces. */
function leavesCarriedExit({ view, request, write }: ExitReasonArgs): boolean {
  const { matchUpStatus } = view.existing;
  if (!view.isTeam && !SINGLE_EXITS.has(write?.matchUpStatus)) return false;
  if (write?.matchUpStatus === matchUpStatus || !SINGLE_EXITS.has(matchUpStatus)) return false;
  return !!view.inContextDrawMatchUps?.some((matchUp) =>
    exitCarriedFrom({ sourceMatchUpId: request.matchUpId, matchUp }),
  );
}

/** Entered as not carried, a changed exit takes back the one its loser carried. */
const withdrawsCarriedExit = (args: ExitReasonArgs): boolean =>
  args.request.flags.propagateExitStatus === false && leavesCarriedExit(args);

export function relabelledExit(args: ExitReasonArgs): boolean | 'project' {
  const { request, view, write, direction, route } = args;
  const previous = view.existing.winningSide;
  if (!previous || !directedBothSides(view, write) || exitWriteIsV1s(request, write)) return false;
  if ((route === 'swap') !== (write.winningSide !== previous)) return false;
  if (directsElsewhere(direction) || (direction?.winner && route !== 'swap')) return false;
  if (heldCarryCorrectionOps(args)) return true;
  if (withdrawsCarriedExit(args)) return false;
  if (!direction?.loser) return !leavesCarriedExit(args);
  const { loser } = direction;
  if (loser.bye) return relabelKeepsReservation(args);
  if (!loser.arrives) return false;
  // A team's loser takes the whole path again, line-ups included.
  if (!view.isTeam && directRelabel(args, write, loser)) return true;
  if (view.line || view.group || view.repeatedCarry || !view.targets.loserMatchUpId) return false;
  // A loser already facing a player on an open match can carry the
  // new exit there. Project the award and both of its directions.
  const { loserMatchUpStatus, loserTargetSeat, loserMatchUpRecord } = view.targets;
  if (loserMatchUpStatus === TO_BE_PLAYED) {
    if (!loser.exit || !loserTargetSeat?.participantId || !loserTargetSeat.opponentHeld) return false;
    if (!loserMatchUpRecord || loserMatchUpRecord.provenance || loserMatchUpRecord.reasons) return false;
  }
  return loserMatchUpStatus ? 'project' : false;
}

function directRelabel(args: ExitReasonArgs, write: MatchUpWrite, loser: NonNullable<DirectionPlan['loser']>) {
  const { view, request } = args;
  if (loser.carriedPast || loser.converged) return false;
  if (loser.exit) return !relabelCarryReason(view, write);
  if (loser.withdrawn)
    return (
      !loser.withdrawn.loserWins && !SINGLE_EXITS.has(write.matchUpStatus) && !withdrawnReason(view, loser.withdrawn)
    );
  // A BYE or a standing award can require a projection even without a new direction.
  const { targets } = view;
  // A played exchange withdraws the pending exit. A later result
  // already won on that path still belongs to its position.
  if (
    args.route === 'swap' &&
    write.matchUpStatus === COMPLETED &&
    targets.loserMatchUpCarriesSourceExit &&
    SINGLE_EXITS.has(targets.loserMatchUpStatus) &&
    !indexed(view, targets.loserMatchUpId)?.winningSide
  )
    return false;
  if (!request.flags.propagateExitStatus) return true;
  // C24: a non-propagating retirement of a played source has no carry to withdraw past the BYE.
  if (
    args.route === APPLY_VALUES &&
    write.matchUpStatus === RETIRED &&
    !request.flags.propagateRetirementAsExit &&
    freshByeCarry(view)
  )
    return true;
  if (uncarriedRetirementEdit(args) || awardeePlayedOn(args) || retirementClaimsStand(args) || heldLoserByeClaims(args))
    return true;
  // a swap that carries nothing (a played result, or a retirement that is not propagated), its new loser taking the
  // old loser's place past a BYE into a clean matchUp: the exchange of positions is all there is (`swapOps`)
  if (args.route === 'swap' && !propagatesSingleExit(request) && passedByeIsClean(view)) return true;
  return (
    targets.loserMatchUpStatus === TO_BE_PLAYED &&
    !targets.loserMatchUpHasResult &&
    !targets.loserMatchUpCarriesExit &&
    !targets.loserMatchUpCarriesSourceExit &&
    !targets.loserTargetSeat?.opponentBye &&
    !targets.loserMatchUpRecord?.provenance
  );
}

/** the loser's seat is beside a BYE they passed into a clean matchUp, and their BYE-held matchUp holds nothing else */
function passedByeIsClean({ targets }: OutcomeView): boolean {
  return (
    targets.loserMatchUpStatus === BYE &&
    !!targets.loserTargetSeat?.opponentBye &&
    !targets.loserMatchUpHasResult &&
    !targets.loserMatchUpCarriesExit &&
    !targets.loserMatchUpRecord?.provenance &&
    !!(targets.loserThroughBye ?? targets.loserByePassage?.through)
  );
}

/**
 * The values written beneath an active downstream: a played result, nothing directed; or a single exit, the
 * loser's carry settled where they stand (`relabelledExit`), nobody placed
 */
export function applyValuesReason({
  write,
  direction,
}: {
  write?: MatchUpWrite;
  direction?: DirectionPlan;
}): AbstainReason | undefined {
  if (!write || !DIRECTED_STATUSES.has(write.matchUpStatus)) return 'route';
  if (direction?.winner || direction?.produced || direction?.converged || direction?.decider) return 'route';
  return undefined;
}

/** a first entry naming a winner, whose direction is the winner's position in the next matchUp and nothing else */
export function directionReason(args: {
  request: OutcomeRequest;
  view: OutcomeView;
  route?: Route;
  write?: MatchUpWrite;
  direction?: DirectionPlan;
}): AbstainReason | undefined {
  const { view, route, write, direction } = args;
  const { targets } = view;
  // a single exit reaches here only as `exitReason` admits it: directed as a played result
  // a TEAM line that un-decides its dual (`line-score`) directs nothing of its own either: the dual's removal is its
  // dual call's (`undecidingLineOps`)
  if (route === LINE_SCORE && view.line && !direction) return undefined;
  const stays = route === APPLY_VALUES && !!view.line && !direction;
  if (!(route === 'winner' || stays) || !write?.winningSide || !DIRECTED_STATUSES.has(write.matchUpStatus))
    return 'route';
  // a final: the winner has nowhere to go (no winner target or winner link, so no winner direction); only a loser
  // link may take the loser
  const final =
    (!targets.winner && !targets.winnerLink && !!direction && !direction.winner) ||
    awaitsPlacement(view, direction, 'link');
  // an ad hoc matchUp directs nothing: its winner goes nowhere and it has no loser link (planDirection plans none)
  if (view.draw.isAdHoc && !direction && !targets.winner && !targets.loserMatchUpId) return undefined;
  // nor does a lucky draw's pre-feed round: v1 advances no one from it (`directParticipants`), the advancement is chosen
  // later (`luckyDrawAdvancement`)
  if (targets.luckyPreFeed && !direction) return undefined;
  // nor does a TEAM line: its result reaches the draw through its dual's tally, which `teamReason` vetted. Its
  // targets are its dual's (a line takes the dual's positions), and `planDirection` directs no line
  if (view.line && !direction) return undefined;
  const unreached = unreachedWinner(view, write, direction);
  if (!direction || (!direction.winner && !final && !unreached)) return 'route';
  // a double exit given a winner unwinds first (`givenWinnerReason`): the next matchUp held only its produced exit,
  // and is to be played again when the winner arrives; the loser's seat, freed of the double exit's BYE, was vetted there
  const unwound = isDoubleExit(view.existing.matchUpStatus);
  const loserReason = unwound ? undefined : plainLoserReason(view, direction, propagatesSingleExit(args.request));
  if (loserReason) return loserReason;
  // a Decider seated plainly is planned with its settlement (BATCH 1, A2); a produced exit or convergence is not
  if (directsElsewhere(direction)) return deciderReason(view, write, direction);
  if (final || unreached) return undefined;
  return winnerTargetReason(view, args.request, write, unwound);
}

function winnerTargetReason(
  view: OutcomeView,
  request: OutcomeRequest,
  write: MatchUpWrite,
  unwound: boolean,
): AbstainReason | undefined {
  const { targets } = view;
  const target = targets.winner;
  if (!target || target.structureId !== targets.source.structureId) return linkedWinnerReason(view, write);
  if (reservationReason(view, write.winningSide as 1 | 2)) return 'cascade';
  // C19: the arrival can take a produced or recorded award. An unawarded exit with no receipt reopens instead.
  if (!unwound && awardedArrival(view, write)) return undefined;
  // a target holding a BYE sends the winner on past it: planned when where they go is clean (`winnerThroughBye`)
  const through = target.hasBye ? targets.winnerThroughBye?.[write.winningSide as 1 | 2] : undefined;
  // an unwound call's next matchUp is on the unwind's path, written back to be played before the winner arrives: a
  // result it holds (an award the unwind releases) is taken back with it
  const waits = teamWaits(indexed(view, targets.winnerMatchUpId));
  if ((target.hasBye && !through) || (target.holdsResult && !unwound && !waits)) return 'cascade';
  if (!unwound && (target.carriesExit || target.carriedStatuses.length)) return 'cascade';
  // An entered double exit has no winner to change. Seat the position
  // without replacing that decision or the exits it sent on.
  if (isDoubleExit(target.matchUpStatus) && openWinnerTarget(view, request)) return undefined;
  // a target generated with no status (LUCKY_DRAW, adaptive) is written TO_BE_PLAYED by v1 as the winner arrives
  if (target.matchUpStatus !== TO_BE_PLAYED && !unstatusedTarget(target) && !through && !unwound && !waits)
    return 'route';
  if (!targets.sideDrawPositions[write.winningSide as 1 | 2]) return 'route';
  return undefined;
}

function linkedWinnerReason(view: OutcomeView, write: MatchUpWrite): AbstainReason | undefined {
  if (isDoubleExit(view.existing.matchUpStatus) || view.existing.winningSide) return 'link';
  return linkedWinnerPosition(view, write) || linkedArrivalSeat(view, write) ? undefined : 'link';
}

function deciderReason(view: OutcomeView, write: MatchUpWrite, direction: DirectionPlan): AbstainReason | undefined {
  return deciderSeats(view, write, direction) ? undefined : 'route';
}
