import { hasEarnedResult, standingMatchUp } from '@Mutate/matchUps/drawPositions/relabelLoserExit';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { heldByPlayedLine, linesInPlay } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { indexed, propagatesSingleExit, SINGLE_EXITS } from './planShared';
import { isAnyExit, isDoubleExit } from '@Validators/isExit';

// constants and types
import { BYE, DEFAULTED, INCOMPLETE, IN_PROGRESS, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { OutcomeRequest, OutcomeView } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { MatchUp } from '@Types/tournamentTypes';

/**
 * A result somebody entered: on the matchUp, or on a line of a team's, also where the team still waits there for its
 * opponent. A produced or carried exit is not one.
 */
const entered = (matchUp: HydratedMatchUp) =>
  heldByPlayedLine(matchUp) ||
  (matchUp.matchUpStatus === IN_PROGRESS && linesInPlay(matchUp.tieMatchUps)) ||
  (matchUp.matchUpStatus !== BYE && hasEarnedResult(matchUp));

/** the first entered result met from `matchUp` on, past what was only awarded */
export function enteredFrom(view: OutcomeView, matchUp?: HydratedMatchUp): string | undefined {
  const seen = new Set<string>();
  while (matchUp && !seen.has(matchUp.matchUpId)) {
    if (entered(matchUp)) return matchUp.matchUpId;
    if (!matchUp.winningSide && !isAnyExit(matchUp.matchUpStatus) && matchUp.matchUpStatus !== BYE) return undefined;
    seen.add(matchUp.matchUpId);
    matchUp = indexed(view, matchUp.winnerMatchUpId);
  }
  return undefined;
}

// A played result in place of an exit separates two losses. Follow
// the award that the pair produced to the first result entered on it.
export function heldBeyondDoubleExit(request: OutcomeRequest, view: OutcomeView) {
  if (
    view.isTeam ||
    view.line ||
    !request.matchUpId ||
    !request.winningSide ||
    request.winningSide !== view.existing.winningSide ||
    !SINGLE_EXITS.has(view.existing.matchUpStatus) ||
    (request.matchUpStatus && isAnyExit(request.matchUpStatus))
  )
    return;
  const target = indexed(view, view.targets.loserMatchUpId);
  if (
    target &&
    isDoubleExit(target.matchUpStatus) &&
    exitCarriedFrom({ sourceMatchUpId: request.matchUpId, matchUp: target })
  )
    return enteredFrom(view, indexed(view, target.winnerMatchUpId));
  return undefined;
}

// A loser can carry an exit through a BYE. Withdrawing the award
// would undo the opponent's advance, even in a draw that otherwise
// lets the players exchange positions under later results.
export function heldByWithdrawnAward(request: OutcomeRequest, view: OutcomeView) {
  if (
    view.isTeam ||
    view.line ||
    !request.matchUpId ||
    !view.existing.winningSide ||
    request.winningSide === view.existing.winningSide ||
    !request.winningSide ||
    propagatesSingleExit(request)
  )
    return;
  const sourceMatchUpId = request.matchUpId;
  let match = indexed(view, view.targets.loserMatchUpId);
  if (match?.matchUpStatus !== BYE) return;
  const seen = new Set<string>();
  while (match && match.matchUpStatus === BYE) {
    if (seen.has(match.matchUpId) || !exitCarriedFrom({ sourceMatchUpId, matchUp: match })) return;
    seen.add(match.matchUpId);
    match = indexed(view, match.winnerMatchUpId);
  }
  if (
    !match?.winningSide ||
    !SINGLE_EXITS.has(match.matchUpStatus) ||
    match.sideExitProvenance?.[3 - match.winningSide]?.sourceMatchUpId !== sourceMatchUpId ||
    entered(match)
  )
    return;
  return enteredFrom(view, indexed(view, match.winnerMatchUpId));
}

/** A match of two teams on the loser's way, past any BYE, whose entered result an exit entered here would replace. */
export function enteredWhereCarried(request: OutcomeRequest, view: OutcomeView): string | undefined {
  if (!view.isTeam || !propagatesSingleExit(request)) return undefined;
  const seen = new Set<string>();
  let target = indexed(view, view.targets.loserMatchUpId);
  while (target?.matchUpStatus === BYE && !seen.has(target.matchUpId)) {
    seen.add(target.matchUpId);
    target = indexed(view, target.winnerMatchUpId);
  }
  const loser = request.winningSide && view.targets.sideParticipantIds[request.winningSide === 1 ? 2 : 1];
  const teams = target?.sides?.flatMap((side) => side.participantId ?? []) ?? [];
  return target && loser && teams.length === 2 && teams.includes(loser) && entered(target)
    ? target.matchUpId
    : undefined;
}

/** The match of two teams, with a line one of them has won, that an exit would now decide over it. */
function carriedOverPlayedLine({ matchUpId }: OutcomeRequest, view: OutcomeView, after: MatchUp[]) {
  const exits = new Set(after.flatMap((m) => (isAnyExit(m.matchUpStatus) ? [m.matchUpId] : [])));
  return view.inContextDrawMatchUps?.find(
    (matchUp) =>
      matchUp.matchUpId !== matchUpId &&
      matchUp.matchUpStatus === IN_PROGRESS &&
      exits.has(matchUp.matchUpId) &&
      matchUp.tieMatchUps?.some((line) => line.winningSide) &&
      heldByPlayedLine(matchUp),
  )?.matchUpId;
}

// An explicitly unfinished Decider belongs to the players too, even before the first point.
export function enteredDecider(match: HydratedMatchUp) {
  return !match.tieMatchUps && (match.matchUpStatus === INCOMPLETE || hasEarnedResult(match));
}

// The player who won this award went on to play. An earlier exchange
// relabelled both the loss and a place in the rematch. The award itself
// has to stand for those entered results to remain possible.
function tradedAward(request: OutcomeRequest, view: OutcomeView, award: MatchUp) {
  const { swap } = view.targets;
  if (
    view.isTeam ||
    view.line ||
    !request.flags.allowChangePropagation ||
    !request.winningSide ||
    request.winningSide === view.existing.winningSide ||
    !swap?.relabels ||
    !award.winningSide
  )
    return false;
  const before = indexed(view, award.matchUpId);
  if (
    before?.winningSide !== award.winningSide ||
    before.matchUpStatus !== award.matchUpStatus ||
    !swap.relabels.some(
      (r) =>
        r.structureId === before.structureId &&
        before.sides?.some(
          (s) =>
            s.sideNumber !== before.winningSide &&
            s.drawPosition === r.drawPosition &&
            s.participantId !== r.participantId,
        ),
    ) ||
    !enteredFrom(view, indexed(view, before.winnerMatchUpId))
  )
    return false;
  return swap.pathMatchUpIds.some((id) => {
    const final = indexed(view, id);
    if (!final?.winnerMatchUpId || final.winnerMatchUpId !== final.loserMatchUpId) return false;
    const rematch = indexed(view, final.winnerMatchUpId);
    return rematch && enteredDecider(rematch) && swap.relabels?.some((r) => r.structureId === rematch.structureId);
  });
}

/**
 * AN ENTERED RESULT FURTHER ON HOLDS THOSE WHO ARE IN IT. A corrected result can owe a change there: the exit it had
 * carried on taken back, or a new one carried on. Where such a result stands in the way the plan leaves the draw beyond as
 * it was, and the matchUp that holds it is returned, for the correction to be refused until that result is cleared.
 */
export function heldByEnteredResult(request: OutcomeRequest, view: OutcomeView, after: MatchUp[]): string | undefined {
  const carriedOver = view.isTeam && carriedOverPlayedLine(request, view, after);
  if (carriedOver) return carriedOver;
  const sourceMatchUpId = view.line ? view.matchUpTieId : request.matchUpId;
  const source = indexed(view, sourceMatchUpId);
  const status = after.find((m) => m.matchUpId === sourceMatchUpId)?.matchUpStatus;
  // only what replaces a decided result
  if (!source?.winningSide || !source.structureId || !sourceMatchUpId) return undefined;
  const carriedTo = after.filter((matchUp) => exitCarriedFrom({ sourceMatchUpId, matchUp }));
  if (carriedTo.length) {
    // a line's call says nothing of the exit its matchUp carried on
    // Without a carry request a retirement replaces the earlier exit.
    // The award cannot be withdrawn beneath an entered result.
    const replacesExit =
      !view.isTeam &&
      request.flags.propagateExitStatus === undefined &&
      status === RETIRED &&
      (source.matchUpStatus === WALKOVER || source.matchUpStatus === DEFAULTED);
    const withdraws = !view.line && (request.flags.propagateExitStatus === false || replacesExit);
    if (SINGLE_EXITS.has(status) && !withdraws) return undefined;
    if (carriedTo.length === 1 && tradedAward(request, view, carriedTo[0])) return;
    return enteredFrom(view, indexed(view, carriedTo[0].matchUpId));
  }
  if (view.line || !request.flags.propagateExitStatus || (status !== WALKOVER && status !== DEFAULTED))
    return undefined;
  const { loserStructureId, sideParticipantIds } = view.targets;
  const loserId = sideParticipantIds[source.winningSide === 1 ? 2 : 1];
  if (!loserStructureId || !loserId || request.winningSide !== source.winningSide) return undefined;
  const standing = standingMatchUp(view.inContextDrawMatchUps, loserStructureId, loserId);
  // An exit entered against the sole player still stands. The new
  // carry takes nobody out of a match that has been played.
  if (
    !view.isTeam &&
    standing &&
    standing.matchUpId === view.targets.loserMatchUpId &&
    after.some(
      (m) =>
        m.matchUpId === standing.matchUpId &&
        !m.winningSide &&
        Object.values(m.sideExitProvenance ?? {}).some((mark) => mark.sourceMatchUpId === m.matchUpId),
    )
  )
    return undefined;
  return standing && entered(standing) ? standing.matchUpId : undefined;
}
