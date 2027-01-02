import { bareResultRequest, cleanWinnerTarget, indexed, sideDrawPosition } from './plan/planShared';
import { awaitedSides } from './plan/awaitedOpponent';
import { isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { isAnyExit, isDoubleExit, isExit } from '@Validators/isExit';
import { standingMatchUp } from '../drawPositions/relabelLoserExit';
import { objShallowEqual } from '@Tools/objects';

// constants and types
import { FIRST_MATCHUP } from '@Constants/drawDefinitionConstants';
import {
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

import type { DirectionPlan, OutcomeRequest, OutcomeView, Route, WithdrawnCarry } from './types';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';

/**
 * The outcome pipeline, v2: direction (§ 5 rule 1), the winner's half.
 *
 * On the `winner` route a decided matchUp sends its winner to the matchUp `positionTargets` names,
 * unless it is a line of a dual (the dual directs, not the line), an AD_HOC matchUp (nothing is
 * directed), or a round awaiting selection. A numbered position travels within its structure even
 * before its occupant is known. The loser's half is planned with exit propagation.
 */
export function planDirection(request: OutcomeRequest, view: OutcomeView, route: Route): DirectionPlan | undefined {
  // a lucky draw's double exit produces nothing (v1's `doubleExitAdvancement` returns at once there)
  if (route === 'double-exit' || route === 'completed-to-double-exit')
    return view.draw.luckyBased ? undefined : planProducedExit(request, view);
  if (route === 'swap') return planSwap(request, view);
  if (route === 'apply-values') return planRelabelled(request, view);
  if (route !== 'winner') return undefined;
  if (view.line || view.matchUpTieId || view.draw.isAdHoc || view.targets.luckyPreFeed) return undefined;
  const winningSide = request.winningSide;
  if (winningSide !== 1 && winningSide !== 2) return undefined;
  const participantId = view.targets.sideParticipantIds[winningSide];
  const matchUpId = view.targets.winnerMatchUpId;
  const loser = planLoser(request, view, winningSide === 1 ? 2 : 1);
  const decider = planDecider(view, winningSide);
  const settled = { ...(loser ? { loser } : {}), ...(decider ? { decider } : {}) };
  if (!matchUpId) return settled;
  if (
    !participantId &&
    (view.participants.requireForScoring ||
      !sideDrawPosition(view, winningSide) ||
      waitsForNamedWinner(view, request) ||
      view.targets.winnerLink ||
      awaitedSides(view, request.matchUpId).includes(winningSide))
  )
    return settled;
  return { winner: { matchUpId, participantId }, ...settled };
}

// A later match with a decision of its own cannot accept an unnamed
// walkover winner. Keep that decision and still send the named loser.
function waitsForNamedWinner(view: OutcomeView, request: OutcomeRequest) {
  if (request.matchUpStatus !== WALKOVER && request.matchUpStatus !== DEFAULTED) return false;
  const target = indexed(view, view.targets.winnerMatchUpId);
  if (!target || target.winningSide) return false;
  const status = target.matchUpStatus;
  if (status === SUSPENDED || status === IN_PROGRESS) return true;
  if (status !== WALKOVER && status !== DEFAULTED) return false;
  // The other feeder can also have left a receipt while this match was suspended.
  return (
    isRecordedHere(target) ||
    Object.values(target.sideExitProvenance ?? {}).some(
      (mark) => mark.sourceMatchUpId === request.matchUpId && mark.previousMatchUpStatus === SUSPENDED,
    )
  );
}

/**
 * the loser's half (§ 5 rule 1). A first-match-loser feed (the link's condition FIRST_MATCHUP,
 * landing in the target's round 2) takes the loser only if this was their first match: no wins in
 * the source structure besides this one. Every other loser link takes the loser. Planned only when
 * the loser has a participant; when they do not arrive, a propagated BYE takes their place on the
 * feed's lower drawPosition.
 */
function planLoser(
  request: OutcomeRequest,
  view: OutcomeView,
  loserSide: 1 | 2,
  relabelled = false,
): DirectionPlan['loser'] {
  const matchUpId = view.targets.loserMatchUpId;
  const participantId = view.targets.sideParticipantIds[loserSide];
  if (!matchUpId || !participantId || !view.targets.loserLink) return undefined;
  const fedFMLC = view.targets.loserLink.linkCondition === FIRST_MATCHUP && view.targets.loserMatchUpRoundNumber === 2;
  const arrives = fedFMLC ? view.targets.priorWins[loserSide] === 0 : true;
  // kept out of an FMLC feed, the loser's place is taken by a propagated BYE on the feed's lower position
  const positions = view.targets.loserMatchUpDrawPositions ?? [];
  const structureId = view.targets.loserStructureId;
  const bye =
    !arrives && positions.length && structureId ? { structureId, drawPosition: Math.min(...positions) } : undefined;
  if (!relabelled && arrives && retainedLoserCarry(request, view, participantId, matchUpId))
    return { participantId, matchUpId, arrives, retainedCarry: true };
  const carried = arrives ? carriedExit(request, view, relabelled) : undefined;
  // the carried exit meets one already there (its status, or carried in on the other side): they converge
  const standing = view.targets.loserMatchUpCarriedStatuses; // this matchUp's own product excluded
  // ...unless the exit standing there decided the seat awaiting the loser, over a result recorded below: the
  // arrival takes that seat and carries their exit past it
  const carriedPast = carried && view.targets.loserMatchUpDecidedForArrival ? carried : undefined;
  const meets = !carriedPast && standing.length > 0;
  const exit = carriedPast || meets ? undefined : carried;
  const converged = carried && meets ? convergence([carried, ...standing]) : undefined;
  const withdrawn = arrives && !carried ? withdrawnCarry(request, view) : undefined;
  return {
    matchUpId,
    participantId,
    arrives,
    ...(bye ? { bye } : {}),
    ...(exit ? { exit } : {}),
    ...(converged ? { converged } : {}),
    ...(carriedPast ? { carriedPast } : {}),
    ...(withdrawn ? { withdrawn } : {}),
  };
}

/**
 * On winner re-entry, directLoser finds the seated participant before it considers placing them.
 * relabelLoserExit leaves the direct carry alone when its label already agrees, including a carry
 * that converged with the other side. Verify the standing match that writer reads, plus the
 * origins elsewhere that refreshArrivals and relabelByeHeldCarries could otherwise rewrite.
 */
function retainedLoserCarry(request: OutcomeRequest, view: OutcomeView, participantId: string, matchUpId: string) {
  const { matchUpStatus: status, winningSide } = request;
  const { targets } = view;
  if (!isRelabel(request, view) || (winningSide !== 1 && winningSide !== 2) || view.isTeam) return false;
  if (!request.flags.propagateExitStatus || (status !== WALKOVER && status !== DEFAULTED)) return false;
  if (view.existing.hasSideExitProvenance || view.existing.carriedExit) return false;
  if (status !== view.existing.matchUpStatus || !targets.loserMatchUpCarriesSourceExit) return false;
  if (!bareResultRequest(request)) return false;
  if (!winnerAlreadySeated(view, winningSide)) return false;
  if (!targets.loserStructureId || targets.loserTargetSeat?.participantId !== participantId) return false;
  const standing = standingMatchUp(view.inContextDrawMatchUps, targets.loserStructureId, participantId);
  if (!standing || standing.matchUpId !== matchUpId) return false;
  const side = standing.sides?.find((candidate) => candidate.participantId === participantId)?.sideNumber;
  const origin = (side === 1 || side === 2) && standing.sideExitProvenance?.[side];
  if (!origin || origin.sourceMatchUpId !== request.matchUpId || origin.matchUpStatus !== status) return false;
  return sourceLabelsStand(view, request.matchUpId, status);
}

/** Every arrival and BYE-held carry already has its label; an unpropagated retirement must own no origin. */
function sourceLabelsStand(view: OutcomeView, sourceId: string | undefined, status?: MatchUpStatusUnion): boolean {
  return (
    !!sourceId &&
    !view.inContextDrawMatchUps?.some((matchUp) =>
      Object.values(matchUp.sideExitProvenance ?? {}).some(
        (entry) =>
          entry?.sourceMatchUpId === sourceId &&
          (!status ||
            entry.previousMatchUpStatus !== status ||
            (entry.matchUpStatus && entry.matchUpStatus !== status)),
      ),
    )
  );
}

/** A clean same-structure re-entry that cannot reserve a consolation seat or advance past the other feeder. */
function winnerAlreadySeated(view: OutcomeView, side: 1 | 2): boolean {
  const { targets } = view;
  if (!targets.winner || targets.byeTarget || targets.winnerLink || targets.reservations) return false;
  if (cleanWinnerTarget(view, targets.winner, side)) return false;
  const winner = indexed(view, targets.winnerMatchUpId);
  const participantId = targets.sideParticipantIds[side];
  if (
    !participantId ||
    !winner?.sides?.some((s) => s.participantId === participantId && s.drawPosition === sideDrawPosition(view, side))
  )
    return false;
  return !view.inContextDrawMatchUps?.some(
    (feeder) =>
      feeder.structureId === winner.structureId &&
      (feeder.winnerMatchUpId === winner.matchUpId || feeder.loserMatchUpId === winner.matchUpId) &&
      isDoubleExit(feeder.matchUpStatus),
  );
}

/**
 * F2 and the 2026-10-02 relabel ruling: an exit re-entered as a played result, the winner unchanged, withdraws the
 * exit it carried to the loser. Alone, it leaves the loser's matchUp undecided; where it CONVERGED with an exit
 * carried in on the other side, the matchUp re-derives to that exit, and the loser, no longer exiting, wins it.
 * Not planned past a BYE (the view does not read the holder's onward matchUp). v1 keeps the carry where a result
 * stands onward (a winner or loser who has played on); `checkLoser` defers those, which the view does not read.
 */
function withdrawnCarry(request: OutcomeRequest, view: OutcomeView): WithdrawnCarry | undefined {
  const { targets } = view;
  if (!request.flags.propagateExitStatus || !isRelabel(request, view) || !targets.loserMatchUpCarriesSourceExit)
    return undefined;
  if (targets.loserMatchUpStatus === BYE) return undefined;
  const [kept] = targets.loserMatchUpCarriedStatuses;
  if (isDoubleExit(targets.loserMatchUpStatus) && kept)
    return { matchUpStatus: kept as MatchUpStatusUnion, loserWins: true };
  if (isDoubleExit(targets.loserMatchUpStatus)) return undefined;
  return { matchUpStatus: TO_BE_PLAYED, loserWins: false };
}

/**
 * (exit-propagation § propagateExitStatus): with propagation on, a WALKOVER or DEFAULTED, and a
 * RETIRED when the policy says a retirement propagates, follows the loser into the target, written
 * as itself (a retirement as a WALKOVER). Where an exit already stands in the target the two
 * converge (planLoser); a target already a double exit is a third arrival and is not modelled.
 */
function carriedExit(request: OutcomeRequest, view: OutcomeView, relabelled: boolean) {
  const { matchUpStatus, flags } = request;
  if (!flags.propagateExitStatus || !matchUpStatus) return undefined;
  const propagating = flags.propagateRetirementAsExit ? [RETIRED, WALKOVER, DEFAULTED] : [WALKOVER, DEFAULTED];
  if (!propagating.includes(matchUpStatus as string)) return undefined;
  if (isDoubleExit(view.targets.loserMatchUpStatus)) return undefined; // a third arrival: not modelled
  // a RELABEL, the winner unchanged (a COMPLETED result re-entered as a WALKOVER): the exit is carried to the
  // loser already directed, except where their next matchUp has a result of its own: but the carry
  // this matchUp made there, standing alone, which the relabel rewrites in place (`relabelsTheCarry`) or leaves as it
  // is (`loserMatchUpCarryHeld`). C24 reads a clean passage past a held BYE for a played
  // result relabelled where its winner stands; other BYE corrections remain unplanned
  if (
    isRelabel(request, view) &&
    !view.targets.loserMatchUpCarryHeld &&
    (view.targets.loserMatchUpHasResult || view.targets.loserMatchUpStatus === BYE) &&
    !(relabelled && freshByeCarry(view))
  )
    return undefined;
  // a final's winner and loser both go to its decider; whether the decider is played, and so what it
  // holds, is settled after the cascade (spec § 5 effect 5, `reconcileDeciders`), not by the carry
  if (view.targets.loserMatchUpId && view.targets.loserMatchUpId === view.targets.winnerMatchUpId) return undefined;
  return isExit(matchUpStatus) && matchUpStatus !== RETIRED ? matchUpStatus : WALKOVER;
}

/**
 * a relabel where the winner already stands (the `apply-values` route: the same winner, downstream active). v1
 * writes the matchUp and directs nothing again (`winningSideWithDownstreamDependencies`); under `propagateExitStatus`
 * it settles the loser's carry where they stand (`relabelWithoutDirection`): carried for an exit, withdrawn for a played
 * result, rewritten for the other exit. So the plan is the loser's half alone, and no placement.
 */
function planRelabelled(request: OutcomeRequest, view: OutcomeView): DirectionPlan | undefined {
  if (!isRelabel(request, view) || view.line || view.matchUpTieId) return undefined;
  const winningSide = request.winningSide;
  if (winningSide !== 1 && winningSide !== 2) return undefined;
  if (relabelledLoserElsewhere(request, view)) return undefined;
  const loserSide = winningSide === 1 ? 2 : 1;
  if (repeatedRelabelStands(request, view, loserSide)) return undefined;
  const loser = planLoser(request, view, loserSide, true);
  // A team's played win now sends an exit on. Its other relabels keep their own path.
  if (view.isTeam && !loser?.exit) return undefined;
  return loser ? { loser } : undefined;
}

/** applyMatchUpValues writes the source. refreshArrivals and relabelWithoutDirection leave these origins alone. */
function repeatedRelabelStands(request: OutcomeRequest, view: OutcomeView, loserSide: 1 | 2): boolean {
  const status = request.matchUpStatus;
  const { existing, targets, inContextDrawMatchUps } = view;
  if (status !== WALKOVER && status !== DEFAULTED && status !== RETIRED) return false;
  if (
    status !== existing.matchUpStatus ||
    !request.flags.propagateExitStatus ||
    existing.hasSideExitProvenance ||
    existing.carriedExit
  )
    return false;
  const participantId = targets.sideParticipantIds[loserSide];
  if (
    !participantId ||
    !targets.loserStructureId ||
    !inContextDrawMatchUps ||
    targets.loserTargetSeat?.participantId !== participantId
  )
    return false;
  const standing = standingMatchUp(inContextDrawMatchUps, targets.loserStructureId, participantId);
  if (!standing) return false;
  if (status === RETIRED) {
    // With retirement propagation off, V1 can only withdraw an earlier carry or refresh an arrival.
    if (
      request.flags.propagateRetirementAsExit ||
      standing.matchUpStatus !== COMPLETED ||
      !bareResultRequest({ ...request, score: undefined }) ||
      !sameRetirementScore(request.score, existing.score)
    )
      return false;
  } else {
    if (!bareResultRequest(request)) return false;
    const side = standing.sides?.find((s) => s.participantId === participantId)?.sideNumber;
    const origin = side && standing.sideExitProvenance?.[side];
    // The standing match already names the source, so carriedPastStanding does not look beyond it.
    if (!origin || origin.sourceMatchUpId !== request.matchUpId || origin.matchUpStatus !== status) return false;
  }
  return sourceLabelsStand(view, request.matchUpId, status === RETIRED ? undefined : status);
}

function sameRetirementScore(incoming: OutcomeRequest['score'], stored: OutcomeRequest['score']): boolean {
  if (!Array.isArray(incoming?.sets) || !incoming.sets.length || !Array.isArray(stored?.sets)) return false;
  const { sets, ...score } = incoming;
  const { sets: previous, ...previousScore } = stored;
  return (
    sets.length === previous.length &&
    objShallowEqual(score, previousScore) &&
    sets.every((set, index) => objShallowEqual(set, previous[index]))
  );
}

/**
 * A relabel's loser is planned where the loser LINK sends them, and on this route nobody is placed: the plan only
 * states that they stand there. A record need not hold them there (record soak 2026-11-18: a converted draw whose
 * consolation was filled in another order than its links' feed profiles describe, the stored `loserMatchUpId` naming
 * another matchUp of the link's round; or a loser never placed). v1 reads the loser where they stand in the link's
 * structure (`relabelLoserExit`), and may seat one a free seat is owed to. So the loser's half is not planned there, and
 * the call is v1's whole (`abstainReason`: `loser`).
 */
export function relabelledLoserElsewhere(request: OutcomeRequest, view: OutcomeView): boolean {
  if (!isRelabel(request, view) || view.line || view.matchUpTieId || view.isTeam) return false;
  const winningSide = request.winningSide;
  if (winningSide !== 1 && winningSide !== 2) return false;
  const loser = planLoser(request, view, winningSide === 1 ? 2 : 1, true);
  const target = view.inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === loser?.matchUpId);
  if (!loser || !target) return false;
  if (loser.arrives) return !target.sides?.some((side) => side?.participantId === loser.participantId);
  // KEPT OUT of a first-match feed: the plan states the propagated BYE that took their place on the fed seat. A record
  // whose consolation took second-round losers holds somebody there instead (soak class D3): v1's, whole, as above
  const seat = loser.bye && target.sides?.find((side) => side?.drawPosition === loser.bye?.drawPosition);
  return !!loser.bye && !seat?.bye;
}

/** C24: the original loser already passed a BYE into a clean same-structure passage. */
export function freshByeCarry(view: OutcomeView): boolean {
  const { targets, existing } = view;
  const participantId = targets.sideParticipantIds[existing.winningSide === 1 ? 2 : 1];
  return (
    (existing.matchUpStatus === COMPLETED ||
      (!view.isTeam &&
        !view.line &&
        !!targets.swap &&
        (existing.matchUpStatus === WALKOVER || existing.matchUpStatus === DEFAULTED))) &&
    !!existing.winningSide &&
    !!participantId &&
    targets.loserTargetSeat?.participantId === participantId &&
    !!targets.loserMatchUpRecord &&
    targets.loserMatchUpStatus === BYE &&
    !!targets.loserTargetSeat?.opponentBye &&
    !targets.loserMatchUpCarriesExit &&
    !targets.loserMatchUpRecord?.provenance &&
    !!(targets.loserThroughBye ?? targets.loserByePassage?.through)
  );
}

/** the call keeps the winner the matchUp already has */
export function isRelabel(request: OutcomeRequest, view: OutcomeView): boolean {
  return !!view.existing.winningSide && view.existing.winningSide === request.winningSide;
}

/** exit-propagation § convergence: both sides defaults make a DOUBLE_DEFAULT, anything else a DOUBLE_WALKOVER */
export function convergence(statuses: string[]): MatchUpStatusUnion {
  return statuses.every((status) => status === DEFAULTED || status === DOUBLE_DEFAULT)
    ? DOUBLE_DEFAULT
    : DOUBLE_WALKOVER;
}

/**
 * (exit-propagation § "What a double exit produces downstream keeps its flavour"): in its own
 * structure a double exit ALWAYS produces an exit in the matchUp it feeds (the
 * `doubleExitPropagateBye` policy governs only the connected structure). A DOUBLE_WALKOVER produces
 * a WALKOVER, a DOUBLE_DEFAULT a DEFAULTED, awarded to the side the double exit does not feed: at once
 * when that side is occupied, and otherwise when someone arrives there.
 *
 * Which side it feeds is read from the structure, planned only where that is unambiguous: the next
 * round in the same structure holds half as many matchUps, so roundPosition n feeds side 1 when odd
 * and side 2 when even; or as many (a feed round), where it feeds side 2 beside the fed position.
 * An exit standing there converges with this one. A TEAM dual's own double exit produces as any
 * matchUp's does. Deferred: a target already a double exit (a third arrival), a decider, a
 * dual's line.
 */
function planProducedExit(request: OutcomeRequest, view: OutcomeView): DirectionPlan | undefined {
  const { winner, source, winnerMatchUpId } = view.targets;
  if (!winner || !winnerMatchUpId || view.line || view.matchUpTieId) return undefined;
  if (isDoubleExit(winner.matchUpStatus)) return undefined; // a third arrival: not modelled
  if (winnerMatchUpId === view.targets.loserMatchUpId) return undefined;
  const nextRound =
    winner.structureId === source.structureId && !!source.roundNumber && winner.roundNumber === source.roundNumber + 1;
  const plainNextRound =
    nextRound &&
    source.nextRoundMatchUpCount * 2 === source.roundMatchUpCount &&
    winner.roundPosition === Math.ceil((source.roundPosition ?? 0) / 2);
  // a FEED ROUND: as many matchUps as this round, each taking this round's winner beside a position fed from another
  // structure, and fed positions are always side 1 (v1's `recordSourceSideProvenance`), so this one feeds side 2
  const fedNextRound =
    nextRound &&
    source.nextRoundMatchUpCount === source.roundMatchUpCount &&
    winner.roundPosition === source.roundPosition &&
    !!view.inContextDrawMatchUps?.find((matchUp) => matchUp.matchUpId === winnerMatchUpId)?.feedRound;
  if (!(plainNextRound || fedNextRound) || !source.roundPosition) return undefined;
  const fedSide = fedNextRound || source.roundPosition % 2 === 0 ? 2 : 1;
  const flavour = request.matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
  // an exit already standing there, or carried in on the other side: the two converge
  const standing = winner.carriedStatuses; // exits standing there, this matchUp's own product excluded
  if (standing.length)
    return { converged: { matchUpId: winnerMatchUpId, matchUpStatus: convergence([flavour, ...standing]) } };
  return { produced: { matchUpId: winnerMatchUpId, matchUpStatus: flavour, winningSide: fedSide === 1 ? 2 : 1 } };
}

/**
 * the swap (spec § 3, `allowChangePropagation` with a different winner). The two participants
 * exchange paths downstream, so the new winner stands where direction sends a winner and the new
 * loser where the loser link sends one: the winner's and loser's plans, applied to the new result.
 * A convergence or a carry past a decided seat is left out; the plain carry is kept.
 */
function planSwap(request: OutcomeRequest, view: OutcomeView): DirectionPlan | undefined {
  const swapped = { ...view, targets: { ...view.targets, priorWins: view.targets.priorWinsBefore } };
  const plan = planDirection(request, swapped, 'winner');
  if (!plan?.loser) return plan;
  const { exit, converged: _converged, carriedPast: _carriedPast, ...loser } = plan.loser;
  // the new loser's carry, onto the seat the old loser held (relabelled to them), is kept where it lands as a
  // fresh carry does (the seat's matchUp to be played, holding no exit, no BYE beside it), or rewrites this matchUp's own
  // carry standing there (`loserMatchUpCarryHeld`). An exit standing there is not met by a carry: the new loser arrives
  // at it and wins it (DOUBLE_ELIMINATION's Main final flipped over a pending walkover), which is v1's. A matchUp
  // holding a result is refused before any direction (§ 2 row 22)
  const { targets } = view;
  const clean =
    targets.loserMatchUpStatus === TO_BE_PLAYED &&
    !targets.loserMatchUpCarriesExit &&
    !targets.loserTargetSeat?.opponentBye;
  // ...or past a BYE beside the seat, into the clean matchUp the old loser went on into: the new loser takes their
  // place there and the exit lands where a fresh carry past that BYE does (`freshByeCarry`)
  const pastBye = !!targets.loserTargetSeat?.opponentBye && freshByeCarry(view);
  return { ...plan, loser: exit && (clean || pastBye || targets.loserMatchUpCarryHeld) ? { ...loser, exit } : loser };
}

/**
 * decider settlement (spec § 5 effect 5, `reconcileDeciders`). A final whose winner and loser
 * both go to one matchUp in ANOTHER structure feeds a decider. Once the final's winner changes, the
 * decider is needed only if the final's loser has lost just that once (no loss before it, the
 * decider left out): needed, it stands TO_BE_PLAYED; not needed, it is a DEAD_RUBBER; any result it
 * held is cleared either way. A decider holding no result and standing as a BYE or an exit is left.
 */
function planDecider(view: OutcomeView, winningSide: 1 | 2): DirectionPlan['decider'] {
  const { winnerMatchUpId, loserMatchUpId, winner, source, sideParticipantIds, priorLosses } = view.targets;
  if (!winnerMatchUpId || winnerMatchUpId !== loserMatchUpId || !winner) return undefined;
  if (winner.structureId === source.structureId) return undefined;
  if (winningSide === view.existing.winningSide) return undefined; // the final's winner did not change
  const loserSide = winningSide === 1 ? 2 : 1;
  if (!sideParticipantIds[winningSide] || !sideParticipantIds[loserSide]) return undefined;
  if (!winner.holdsResult && (winner.matchUpStatus === BYE || isAnyExit(winner.matchUpStatus))) return undefined;
  const needed = priorLosses[loserSide] === 0;
  return { matchUpId: winnerMatchUpId, matchUpStatus: needed ? TO_BE_PLAYED : DEAD_RUBBER };
}
