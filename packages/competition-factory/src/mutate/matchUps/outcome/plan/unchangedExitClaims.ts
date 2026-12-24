import { claimAssignment, hasSourceOrigin, holdsPosition, winnerClaimEdge } from './placementClaims';
import { exitCarriedFrom } from '@Helpers/drawTopology/sideExitProvenance';
import { heldLinkedWalkover } from './heldLinkedWalkovers';
import { APPLY_VALUES, bareResultRequest, indexed, sideDrawPosition, storedLoserId } from './planShared';

// constants and types
import { BYE, COMPLETED, DEFAULTED, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { ExitReasonArgs } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';

// A BYE carries the occupied side's claim to the next round of its own structure.
function nextWinnerSeat(args: ExitReasonArgs, source: HydratedMatchUp) {
  if (!args.drawDefinition || !args.view.inContextDrawMatchUps || !source.roundNumber) return undefined;
  const next = winnerClaimEdge(
    { drawDefinition: args.drawDefinition, inContextDrawMatchUps: args.view.inContextDrawMatchUps },
    source,
  );
  return !next ||
    next.targetLinks.winnerTargetLink ||
    next.targetMatchUps.loserMatchUp ||
    next.targetMatchUps.byeMatchUp
    ? undefined
    : next.targetMatchUps.winnerMatchUp;
}

/** The linked loser passed a structural BYE and lost a standing walkover. The award's winner still
 * occupies the earned seat. A reservation, another feeder's exit or a missing placement owes a different proof. */
function lostAfterStructuralBye(args: ExitReasonArgs, linked: HydratedMatchUp, loserId?: string) {
  if (linked.matchUpStatus !== BYE || linked.winningSide || !args.view.targets.loserTargetSeat?.opponentBye)
    return false;
  const other = linked.sides?.find((side) => side.bye && !side.participantId);
  if (!other?.drawPosition) return false;
  if (!args.drawDefinition || !args.view.inContextDrawMatchUps) return false;
  const assignment = claimAssignment(
    { drawDefinition: args.drawDefinition, inContextDrawMatchUps: args.view.inContextDrawMatchUps },
    linked,
    other.drawPosition,
  );
  if (!assignment?.bye || assignment.byeFromPropagation || assignment.participantId || assignment.qualifier)
    return false;
  const award = nextWinnerSeat(args, linked);
  if (
    !award ||
    award.matchUpStatus !== WALKOVER ||
    award.sideExitProvenance ||
    !holdsPosition(award, loserId, args.view.targets.loserTargetDrawPosition)
  )
    return false;
  const earned = award.sides?.find((side) => side.sideNumber === award.winningSide);
  if (!earned?.participantId || earned.participantId === loserId) return false;
  const receiver = nextWinnerSeat(args, award);
  return (
    receiver?.matchUpStatus === TO_BE_PLAYED &&
    !receiver.winningSide &&
    !receiver.sideExitProvenance &&
    holdsPosition(receiver, earned.participantId, earned.drawPosition)
  );
}

// Completing or rescoring a retirement sends no new exit. The linked seat
// stays occupied, including through a BYE. A swap exchanges its occupant
// through the ordinary position plan. A carried exit still needs withdrawal.
export function uncarriedRetirementEdit({ view, request, route, write }: ExitReasonArgs): boolean {
  const { existing, targets, inContextDrawMatchUps } = view;
  if (
    view.isTeam ||
    view.line ||
    view.group ||
    !request.matchUpId ||
    !inContextDrawMatchUps ||
    request.flags.propagateRetirementAsExit ||
    existing.hasSideExitProvenance ||
    !bareResultRequest({ ...request, score: undefined })
  )
    return false;
  const wasRetired = existing.matchUpStatus === RETIRED && existing.scoreHasValue;
  const rescored = write?.matchUpStatus === RETIRED && !!request.score?.sets?.length;
  const bare = request.matchUpStatus === undefined && !request.score;
  if (wasRetired) {
    if (!rescored && !bare) return false;
  } else if (route !== 'swap' || existing.matchUpStatus !== COMPLETED || !rescored) return false;

  const loser = storedLoserId(view);
  const seat = indexed(view, targets.loserMatchUpId);
  if (
    !seat ||
    !loser ||
    inContextDrawMatchUps.some((m) => exitCarriedFrom({ matchUp: m, sourceMatchUpId: request.matchUpId }))
  )
    return false;
  // A final sends both players to the same Decider in loss order.
  if (seat.matchUpId === targets.winnerMatchUpId) {
    return (
      route === APPLY_VALUES &&
      !seat.sideExitProvenance &&
      targets.sideParticipantIds[1] !== targets.sideParticipantIds[2] &&
      ([1, 2] as const).every((side) =>
        seat.sides?.some((s) => !!s.participantId && s.participantId === targets.sideParticipantIds[side]),
      )
    );
  }
  return (
    targets.loserTargetSeat?.participantId === loser && holdsPosition(seat, loser, targets.loserTargetDrawPosition)
  );
}

// Changing the label of an exit cannot retract an award from which the
// winner has played on. Leave that receipt and the earned position alone.
export function awardeePlayedOn({ view, request, write, route }: ExitReasonArgs) {
  const { existing, targets } = view;
  const from = existing.matchUpStatus;
  const to = write?.matchUpStatus;
  if (
    (route !== APPLY_VALUES && route !== 'swap') ||
    (to !== DEFAULTED && to !== WALKOVER) ||
    (from !== DEFAULTED && from !== WALKOVER && from !== COMPLETED) ||
    from === to ||
    !request.matchUpId ||
    view.isTeam ||
    view.line ||
    view.group ||
    !request.flags.propagateExitStatus ||
    !bareResultRequest({ ...request, score: undefined })
  )
    return false;
  const seat = indexed(view, targets.loserMatchUpId);
  const loser = storedLoserId(view);
  const position = targets.loserTargetDrawPosition;
  if (!seat || !loser || targets.loserTargetSeat?.participantId !== loser || !holdsPosition(seat, loser, position))
    return false;
  const throughBye = seat.matchUpStatus === BYE;
  const award = throughBye ? indexed(view, seat.winnerMatchUpId) : seat;
  if (!award?.winningSide || award.structureId !== seat.structureId) return false;
  const winner = award.sides?.find((s) => s.sideNumber === award.winningSide);
  if (throughBye) {
    // The old loser won against another feeder's walkover, then played on.
    if (
      route !== 'swap' ||
      from !== COMPLETED ||
      seat.sideExitProvenance ||
      !targets.loserTargetSeat?.opponentBye ||
      award.matchUpStatus !== WALKOVER ||
      winner?.participantId !== loser ||
      winner.drawPosition !== position
    )
      return false;
    const other = award.sideExitProvenance?.[3 - award.winningSide];
    const donor = indexed(view, other?.sourceMatchUpId);
    if (
      other?.matchUpStatus !== WALKOVER ||
      other.previousMatchUpStatus !== WALKOVER ||
      donor?.matchUpStatus !== WALKOVER ||
      donor.loserMatchUpId !== award.matchUpId
    )
      return false;
  } else {
    if (from === COMPLETED || award.matchUpStatus !== from || winner?.participantId === loser) return false;
    const receipt = award.sideExitProvenance?.[3 - award.winningSide];
    if (
      receipt?.sourceMatchUpId !== request.matchUpId ||
      receipt.matchUpStatus !== from ||
      receipt.previousMatchUpStatus !== from
    )
      return false;
  }
  const next = indexed(view, award.winnerMatchUpId);
  return (
    !!winner &&
    !!next?.winningSide &&
    !next.sideExitProvenance &&
    next.structureId === award.structureId &&
    (next.matchUpStatus === COMPLETED || next.matchUpStatus === DEFAULTED) &&
    holdsPosition(next, winner.participantId, winner.drawPosition)
  );
}

/** A non-carrying retirement changes only the source result when both outgoing claims still stand.
 * The winner holds their own position. The loser holds the linked position in an independently completed
 * match, a standing walkover path, or a loss after a structural BYE. Any origin of this source, even beyond the two targets, can owe a withdrawal or a label refresh. */
export function retirementClaimsStand(args: ExitReasonArgs): boolean {
  const { request, route, view } = args;
  const { existing, targets, inContextDrawMatchUps } = view;
  const winner = request.winningSide;
  if (
    route !== APPLY_VALUES ||
    existing.matchUpStatus !== COMPLETED ||
    request.matchUpStatus !== RETIRED ||
    request.flags.propagateRetirementAsExit ||
    !request.flags.propagateExitStatus ||
    !request.score?.sets?.length ||
    !bareResultRequest({ ...request, score: undefined }) ||
    (winner !== 1 && winner !== 2) ||
    winner !== existing.winningSide ||
    !request.matchUpId ||
    view.isTeam ||
    view.line ||
    !inContextDrawMatchUps
  )
    return false;

  const winnerId = targets.sideParticipantIds[winner];
  const loserId = targets.sideParticipantIds[winner === 1 ? 2 : 1];
  const onward = indexed(view, targets.winnerMatchUpId);
  const linked = indexed(view, targets.loserMatchUpId);
  if (
    winnerId === loserId ||
    !onward ||
    !linked ||
    targets.winnerLink ||
    onward.structureId !== targets.source.structureId ||
    linked.structureId === onward.structureId ||
    !targets.loserTargetSeat?.opponentHeld ||
    targets.loserTargetSeat.participantId !== loserId ||
    !holdsPosition(onward, winnerId, sideDrawPosition(view, winner)) ||
    !holdsPosition(linked, loserId, targets.loserTargetDrawPosition)
  )
    return false;
  const played = linked.matchUpStatus === COMPLETED && !!linked.winningSide;
  const held = !linked.sideExitProvenance && (played || lostAfterStructuralBye(args, linked, loserId));
  if (!held && !heldLinkedWalkover(args, linked)) return false;
  return !hasSourceOrigin(inContextDrawMatchUps, request.matchUpId);
}
