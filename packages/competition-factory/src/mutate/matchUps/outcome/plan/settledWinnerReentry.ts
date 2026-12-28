import { collapseDoubleExitStatus } from '@Mutate/matchUps/matchUpStatus/sideExitProvenance';
import { APPLY_VALUES, bareResultRequest, indexed, propagatesSingleExit, sideDrawPosition } from './planShared';
import { hasSourceOrigin, holdsPosition, winnerClaimEdge, type ClaimDraw } from './placementClaims';
import { carriedExitStatus, isRecordedHere } from '@Helpers/drawTopology/sideExitProvenance';
import { positionTargets, type PositionTargets } from '@Query/matchUp/positionTargets';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { firstRoundFeedersWon } from '@Query/matchUp/firstRoundFeedersWon';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { correctHeldCarry } from './carriedExit';
import { plansSourceReceipt } from './sourceReceipt';
import { isDoubleExit } from '@Validators/isExit';

// constants and types
import { BYE, COMPLETED, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCHUP, QUALIFYING } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, MatchUp } from '@Types/tournamentTypes';
import type { PlanArgs, OutcomeView, DirectionPlan } from '../types';
import type { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/matchUpTypes';
import type { OutcomeOp } from '../ops';

/** On a completed re-entry directLoser leaves a seated loser alone unless this source has a carry to withdraw. */
function loserStands({ view, direction }: PlanArgs): boolean {
  const { targets } = view;
  const loser = direction?.loser;
  if (!targets.loserMatchUpId) return !targets.loserLink && !loser;
  if (!loser?.arrives || loser.bye || loser.exit || loser.converged || loser.withdrawn || loser.carriedPast)
    return false;
  // A BYE alongside this player does not move them. The caller checks for an outstanding carry on every match.
  if (targets.loserTargetSeat?.participantId !== loser.participantId) return false;
  const target = indexed(view, loser.matchUpId);
  if (!targets.loserTargetDrawPosition || !target?.drawPositions?.includes(targets.loserTargetDrawPosition))
    return false;
  return !!target.sides?.some(
    (s) => s.participantId === loser.participantId && s.drawPosition === targets.loserTargetDrawPosition,
  );
}

/** An awarded exit or propagated BYE can still owe its connected loser seat a BYE (propagateUnfillableLoserBye). */
function landedLoserSeat(drawDefinition: DrawDefinition, next: PositionTargets) {
  const { loserMatchUp, loserTargetDrawPosition } = next.targetMatchUps;
  if (!loserMatchUp || !loserTargetDrawPosition) return undefined;
  return getPositionAssignments({
    drawDefinition,
    structureId: loserMatchUp.structureId,
  }).positionAssignments?.find((assignment) => assignment.drawPosition === loserTargetDrawPosition);
}

type WinnerPath = {
  drawDefinition: DrawDefinition;
  matches: HydratedMatchUp[];
  participantId: string;
  position: number;
  storedMatchUps: MatchUp[];
};

/** On a landed position V1 re-asks propagateConsolationBye on the stored feeder results and actual fed seat. */
function reservationStands(path: WinnerPath, positions: number[], next: PositionTargets): boolean {
  if (next.targetLinks.loserTargetLink?.linkCondition !== FIRST_MATCHUP) return true;
  if (positions.filter(Boolean).length !== 2) return true;
  const seat = landedLoserSeat(path.drawDefinition, next);
  if (!seat || new Set(positions.filter(Boolean)).size !== 2) return false;
  const won = firstRoundFeedersWon({ matchUps: path.storedMatchUps, drawPositions: positions });
  // assignDrawPositionBye returns immediately on a BYE; the withdrawal clears only a marked BYE.
  return won ? !!seat.bye : !(seat.bye && seat.byeFromPropagation);
}

/** Follow only an already occupied same-structure winner position, strictly forward in round order. */
function winnerPathSettled(path: WinnerPath, first: HydratedMatchUp, source: HydratedMatchUp): boolean {
  const { drawDefinition, matches, participantId, position } = path;
  let previousRound = source.roundNumber;
  let holder: HydratedMatchUp | undefined = first;
  while (holder) {
    if (
      !previousRound ||
      !holder.roundNumber ||
      holder.roundNumber <= previousRound ||
      holder.matchUpType === TEAM ||
      holder.structureId !== source.structureId
    )
      return false;
    const side = holder.sides?.find(
      (candidate) => candidate.participantId === participantId && candidate.drawPosition === position,
    );
    const holderId = holder.matchUpId;
    const stored = path.storedMatchUps.find((m) => m.matchUpId === holderId);
    if (!side || !stored?.drawPositions?.includes(position) || stored.matchUpStatus !== holder.matchUpStatus)
      return false;
    const next = positionTargets({
      drawDefinition,
      inContextDrawMatchUps: matches,
      inContextMatchUp: holder,
      matchUpId: holder.matchUpId,
      asReferences: true,
    });
    if (next.error) return false;
    if (holder.matchUpStatus === TO_BE_PLAYED) {
      // Only an open target can reserve a FIRST_MATCHUP seat; a paired double exit can advance it again.
      return (
        reservationStands(path, stored.drawPositions, next) &&
        !holder.winningSide &&
        !holder.sideExitProvenance &&
        !holder.sides?.some((s) => s.bye) &&
        !matches.some(
          (m) =>
            m.structureId === source.structureId &&
            (m.winnerMatchUpId === holderId || m.loserMatchUpId === holderId) &&
            isDoubleExit(m.matchUpStatus),
        )
      );
    }
    const bye = holder.matchUpStatus === BYE && holder.sides?.some((s) => s.bye);
    const award =
      (holder.matchUpStatus === WALKOVER || holder.matchUpStatus === DEFAULTED) &&
      holder.winningSide === side.sideNumber;
    if (!bye && !award) return false;
    if (next.targetMatchUps.loserMatchUp && next.targetLinks.loserTargetLink) {
      const seat = landedLoserSeat(drawDefinition, next);
      if (!seat?.participantId && !seat?.bye) return false;
    }
    // The same position must stand in every later round. A link needs a separate placement proof.
    if (next.targetMatchUps.winnerMatchUp && next.targetLinks.winnerTargetLink) return false;
    previousRound = holder.roundNumber;
    holder = next.targetMatchUps.winnerMatchUp;
  }
  return true;
}

/** The writer repeats the source result. All its placements, onward advances and arrival labels already stand. */
export function settledWinnerReentry(args: PlanArgs): boolean {
  const { view, request, write, drawDefinition } = args;
  const { targets, existing } = view;
  const side = request.winningSide;
  if ((side !== 1 && side !== 2) || side !== existing.winningSide || side !== write?.winningSide) return false;
  const played = existing.matchUpStatus === COMPLETED && write.matchUpStatus === COMPLETED && !request.matchUpStatus;
  // With no loser link a change of exit status cannot move a loser.
  // Check the winning path and every outstanding origin below.
  const winnerOnly =
    !targets.loserMatchUpId &&
    !targets.loserLink &&
    !existing.scoreHasValue &&
    !args.direction?.loser &&
    !!targets.winnerMatchUpId;
  if (!played && !winnerOnly && !(existing.matchUpStatus === write.matchUpStatus && !propagatesSingleExit(request)))
    return false;
  if (!bareResultRequest(played ? { ...request, score: undefined } : request)) return false;
  if (
    !drawDefinition ||
    view.isTeam ||
    view.group ||
    view.draw.luckyBased ||
    view.draw.tallied ||
    ((existing.hasSideExitProvenance || existing.carriedExit) &&
      (write.matchUpStatus !== existing.matchUpStatus || !plansSourceReceipt(args))) ||
    view.line ||
    targets.byeTarget ||
    targets.winnerLink ||
    args.direction?.decider
  )
    return false;
  const source = indexed(view, request.matchUpId);
  const matches = view.inContextDrawMatchUps;
  const structure = drawDefinition.structures?.find((s) => s.structureId === source?.structureId);
  if (
    !source ||
    !matches ||
    !structure ||
    (structure.stage === QUALIFYING && !targets.winnerMatchUpId) ||
    !loserStands(args)
  )
    return false;
  // A normal winner arrival already carrying the requested label needs no refresh. A BYE-held or carried-past
  // loser origin can require withdrawal even when the nominal landing has no provenance from this source.
  if (
    matches.some((m) =>
      Object.values(m.sideExitProvenance ?? {}).some(
        (e) =>
          e.sourceMatchUpId === source.matchUpId &&
          (m.matchUpId !== targets.winnerMatchUpId ||
            m.structureId === targets.loserStructureId ||
            e.matchUpStatus !== undefined ||
            e.previousMatchUpStatus !== write.matchUpStatus),
      ),
    )
  )
    return false;
  const participantId = targets.sideParticipantIds[side];
  const position = sideDrawPosition(view, side);
  if (!participantId || !position || !source.drawPositions?.includes(position)) return false;
  const assignment = getPositionAssignments({ structure }).positionAssignments?.find(
    (a) => a.drawPosition === position,
  );
  if (assignment?.participantId !== participantId || assignment.bye) return false;
  const first = indexed(view, targets.winnerMatchUpId);
  if (!first) return !targets.winnerMatchUpId && !args.direction?.winner;
  const storedMatchUps = matchUpsOf(structure);
  return (
    !!storedMatchUps &&
    winnerPathSettled({ drawDefinition, matches, participantId, position, storedMatchUps }, first, source)
  );
}

// The opposite feeder owns this award. The same losing player still
// occupies the winning side, and there is no label from this result to undo.
export function standingLoserAward(view: OutcomeView, loser: NonNullable<DirectionPlan['loser']>, sourceId?: string) {
  // A scored correction still needs its score reset. FIRST_MATCHUP
  // also needs its reservation checked against both feeder results.
  if (view.existing.scoreHasValue || view.targets.reservations) return false;
  const match = indexed(view, loser.matchUpId);
  if (
    !sourceId ||
    !match?.winningSide ||
    loser.exit ||
    !view.inContextDrawMatchUps ||
    hasSourceOrigin(view.inContextDrawMatchUps, sourceId)
  )
    return false;
  if (match.matchUpStatus !== WALKOVER && match.matchUpStatus !== DEFAULTED) return false;
  const [origin, ...rest] = Object.values(match.sideExitProvenance ?? {});
  const side = match.sides?.find((s) => s.sideNumber === match.winningSide);
  return (
    !!origin?.sourceMatchUpId &&
    !rest.length &&
    origin.matchUpStatus === match.matchUpStatus &&
    !!loser.participantId &&
    side?.participantId === loser.participantId &&
    side.drawPosition === view.targets.loserTargetDrawPosition
  );
}

// A first-match feed keeps the loser out after an earlier win. The
// reserved BYE must be the one that already occupies this linked seat.
export function standingReservation(view: OutcomeView, loser: NonNullable<DirectionPlan['loser']>, sourceId?: string) {
  const { targets, inContextDrawMatchUps } = view;
  return (
    !!sourceId &&
    !!inContextDrawMatchUps &&
    (!view.isTeam || !view.existing.scoreHasValue) &&
    !hasSourceOrigin(inContextDrawMatchUps, sourceId) &&
    reservedSeat(targets, loser)
  );
}

function reservedSeat(targets: OutcomeView['targets'], loser: NonNullable<DirectionPlan['loser']>) {
  const seat = targets.loserTargetSeat;
  return (
    !!loser.bye &&
    !loser.arrives &&
    targets.loserLink?.linkCondition === FIRST_MATCHUP &&
    !!seat?.bye &&
    !!seat.byeFromPropagation &&
    !seat.participantId &&
    targets.loserMatchUpStatus === BYE &&
    targets.loserStructureId === loser.bye.structureId &&
    targets.loserTargetDrawPosition === loser.bye.drawPosition
  );
}

// A returning winner occupies a position in the receiving structure
// that can be different from their original position.
export function standingLinkedWinner(view: OutcomeView, side: 1 | 2, sourceId?: string) {
  const { targets, drawDefinition, inContextDrawMatchUps } = view;
  const target = targets.winner;
  if (
    view.existing.scoreHasValue ||
    !targets.winnerLink ||
    !target ||
    target.structureId === targets.source.structureId ||
    view.isTeam ||
    view.line ||
    targets.loserMatchUpId ||
    targets.loserLink ||
    !sourceId ||
    !inContextDrawMatchUps ||
    !drawDefinition ||
    target.hasBye ||
    target.carriesExit ||
    target.carriedStatuses.length ||
    target.holdsResult ||
    target.matchUpStatus !== TO_BE_PLAYED ||
    targets.byeTarget ||
    targets.qualifierRound ||
    hasSourceOrigin(inContextDrawMatchUps, sourceId)
  )
    return false;
  const player = targets.sideParticipantIds[side];
  const match = indexed(view, targets.winnerMatchUpId);
  if (
    !player ||
    !match ||
    match.structureId !== target.structureId ||
    match.sideExitProvenance ||
    targets.seededParticipantIds?.includes(player)
  )
    return false;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId: match.structureId });
  const [seat, ...others] = positionAssignments.filter((s) => s.participantId === player);
  return (
    !!seat &&
    !others.length &&
    !seat.bye &&
    !seat.qualifier &&
    target.drawPositions.includes(seat.drawPosition) &&
    holdsPosition(match, player, seat.drawPosition)
  );
}

// A new exit cannot displace a result already entered for the loser.
// Follow a BYE to the actual opponent. An automatic award only holds
// the position if somebody entered a result that depends on it.
function playedLoss(draw: ClaimDraw, match: HydratedMatchUp, id: string, position: number): boolean {
  while (match.matchUpStatus === BYE) {
    const next = winnerClaimEdge(draw, match)?.targetMatchUps.winnerMatchUp;
    if (next && next.structureId !== match.structureId) {
      if (match.matchUpType === TEAM || match.collectionId) return false;
      const seat = next.sides?.find((side) => side.participantId === id);
      if (!seat?.drawPosition || !holdsPosition(next, id, seat.drawPosition) || next.matchUpStatus === BYE)
        return false;
      match = next;
      break;
    }
    if (!next || next.roundNumber !== (match.roundNumber ?? 0) + 1 || !holdsPosition(next, id, position)) return false;
    match = next;
  }
  // The director already entered this player's loss here. The carried
  // exit needs no second receipt against that same player.
  if (!match.winningSide && isRecordedHere(match)) {
    const side = match.sides?.find((s) => s.participantId === id)?.sideNumber;
    return !!side && match.sideExitProvenance?.[side]?.sourceMatchUpId === match.matchUpId;
  }
  if (!match.winningSide && !isDoubleExit(match.matchUpStatus)) return false;
  if (!match.sideExitProvenance || isRecordedHere(match))
    return match.sides?.filter((side) => side.participantId).length === 2;
  const below = getTargetsDownstream({ ...draw, matchUpId: match.matchUpId, clearing: true });
  return !!below.blockingMatchUpId;
}

// A later result fixes who advanced, but a changed exit can still
// relabel the direct award and its receipt without moving either player.
function standingAward(args: PlanArgs, draw: ClaimDraw, loser: HydratedMatchUp): OutcomeOp[] | undefined {
  const { view, request, write } = args;
  const { winningSide, matchUpId } = loser;
  if (winningSide !== 1 && winningSide !== 2) return;
  const key = view.retainedReceiptKey?.(loser, 3 - winningSide);
  const receipt = loser.sideExitProvenance?.[3 - winningSide];
  if (
    !key ||
    !receipt ||
    receipt.sourceMatchUpId !== request.matchUpId ||
    carriedExitStatus(receipt) !== loser.matchUpStatus
  )
    return;
  const carries = propagatesSingleExit(request);
  if (carries && receipt.previousMatchUpStatus === write?.matchUpStatus) return [];
  if (!getTargetsDownstream({ ...draw, matchUpId, clearing: true }).blockingMatchUpId) return;
  if (!carries) return [];
  const matchUpStatus = write?.matchUpStatus;
  if (
    (matchUpStatus !== WALKOVER && matchUpStatus !== DEFAULTED) ||
    loser.score ||
    receipt.previousMatchUpStatus !== view.existing.matchUpStatus
  )
    return;

  const ops: OutcomeOp[] = [];
  const relabel = (
    matchUpId: string,
    winningSide: 1 | 2 | undefined,
    side: string,
    origin: NonNullable<typeof receipt>,
  ) => {
    if (winningSide)
      ops.push({ op: 'setMatchUpResult', matchUpId, matchUpStatus, winningSide, retainedExitPlanned: true });
    ops.push(
      {
        op: 'mergeSideExitProvenance',
        matchUpId,
        provenance: { [side]: { ...origin, matchUpStatus, previousMatchUpStatus: matchUpStatus } },
      },
      { op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId },
    );
  };
  relabel(matchUpId, winningSide, key, receipt);
  if (!loser.loserMatchUpId) return ops;

  // The same loss can decide a second match even after the winner
  // has played on. Follow only that player's receipt to the final.
  const edges = winnerClaimEdge(draw, loser)?.targetMatchUps;
  const next = edges?.loserMatchUp;
  const player = loser.sides?.find((s) => s.sideNumber === 3 - winningSide)?.participantId;
  if (
    view.isTeam ||
    !next ||
    next.matchUpId !== loser.loserMatchUpId ||
    next.winnerMatchUpId ||
    next.loserMatchUpId ||
    next.score ||
    !player ||
    !holdsPosition(next, player, edges?.loserTargetDrawPosition)
  )
    return;
  const side = next.sides?.find((s) => s.participantId === player)?.sideNumber;
  if (side !== 1 && side !== 2) return;
  const origin = next.sideExitProvenance?.[side];
  const nextKey = view.retainedReceiptKey?.(next, side);
  if (
    !nextKey ||
    origin?.sourceMatchUpId !== matchUpId ||
    origin.previousMatchUpStatus !== loser.matchUpStatus ||
    carriedExitStatus(origin) !== loser.matchUpStatus
  )
    return;
  if (next.winningSide === 1 || next.winningSide === 2) {
    if (next.winningSide === side || next.matchUpStatus !== loser.matchUpStatus) return;
    relabel(next.matchUpId, next.winningSide, nextKey, origin);
    return ops;
  }
  if (next.winningSide) return;
  const opposite = next.sideExitProvenance?.[3 - side];
  if (next.matchUpStatus === BYE) {
    // The player still passes the BYE. Only the receipt changes.
    if (opposite || !next.sides?.some((s) => s.bye)) return;
  } else {
    // Two losses still decide this match together.
    const held = carriedExitStatus(opposite);
    if (
      !isDoubleExit(next.matchUpStatus) ||
      !held ||
      !opposite?.sourceMatchUpId ||
      indexed(view, opposite.sourceMatchUpId)?.loserMatchUpId !== next.matchUpId ||
      !view.retainedReceiptKey?.(next, 3 - side) ||
      collapseDoubleExitStatus([held, loser.matchUpStatus]) !== next.matchUpStatus
    )
      return;
    ops.push({
      op: 'setMatchUpResult',
      matchUpId: next.matchUpId,
      matchUpStatus: collapseDoubleExitStatus([held, matchUpStatus]),
      retainedExitPlanned: true,
    });
  }
  relabel(next.matchUpId, undefined, nextKey, origin);
  return ops;
}

// A receipt past a BYE can still need withdrawal even when the
// first match has no trace of the old exit.
function standingOrigins(args: PlanArgs, draw: ClaimDraw, winner: HydratedMatchUp, loser: HydratedMatchUp) {
  let carried = false;
  for (const match of draw.inContextDrawMatchUps) {
    for (const receipt of Object.values(match.sideExitProvenance ?? {})) {
      if (receipt.sourceMatchUpId !== args.request.matchUpId) continue;
      if (carriedExitStatus(receipt)) {
        if (carried || match.matchUpId !== loser.matchUpId) return;
        carried = true;
      } else if (
        match.matchUpId !== winner.matchUpId ||
        receipt.previousMatchUpStatus !== args.view.existing.matchUpStatus
      )
        return;
    }
  }
  return carried ? standingAward(args, draw, loser) : [];
}

// Both players stay in their positions. Check a possible new exit
// separately from the existing claims before keeping the loser's seat.
export function standingWinnerClaims(args: PlanArgs): OutcomeOp[] | undefined {
  const { view, route, request, drawDefinition, direction } = args;
  const { targets, existing, inContextDrawMatchUps } = view;
  const side = request.winningSide;
  if (
    route !== APPLY_VALUES ||
    (side !== 1 && side !== 2) ||
    existing.carriedExit ||
    !bareResultRequest({ ...request, score: undefined }) ||
    !drawDefinition ||
    !inContextDrawMatchUps
  )
    return;
  const source = indexed(view, request.matchUpId);
  if (!source || !targets.loserLink) return;
  const draw = { drawDefinition, inContextDrawMatchUps };
  const edges = winnerClaimEdge(draw, source)?.targetMatchUps;
  const loser = edges?.loserMatchUp;
  const winner = edges?.winnerMatchUp;
  if (
    !loser ||
    !winner ||
    loser.matchUpId !== source.loserMatchUpId ||
    !holdsPosition(winner, targets.sideParticipantIds[side], sideDrawPosition(view, side))
  )
    return;
  const position = edges.loserTargetDrawPosition;
  const id = targets.sideParticipantIds[side === 1 ? 2 : 1];
  if (
    loser.matchUpStatus === BYE &&
    !view.isTeam &&
    !request.flags.propagateExitStatus &&
    targets.loserMatchUpCarriesSourceExit &&
    id &&
    position &&
    holdsPosition(loser, id, position) &&
    playedLoss(draw, loser, id, position)
  )
    return [];
  // The same player can hold a receipt on the BYE and on the award beyond it.
  if (
    loser.matchUpStatus === BYE &&
    (request.matchUpStatus === WALKOVER || request.matchUpStatus === DEFAULTED) &&
    (existing.matchUpStatus === WALKOVER || existing.matchUpStatus === DEFAULTED) &&
    request.matchUpStatus !== existing.matchUpStatus &&
    id &&
    position &&
    holdsPosition(loser, id, position)
  ) {
    const held = correctHeldCarry(args, true);
    if (held?.length) return held;
  }
  const claims = standingOrigins(args, draw, winner, loser);
  if (!claims) return;
  if (direction?.loser?.bye) return reservedSeat(targets, direction.loser) ? claims : undefined;
  if (!id || !position || targets.loserTargetSeat?.participantId !== id || !holdsPosition(loser, id, position)) return;
  if (!propagatesSingleExit(request) || targets.loserMatchUpCarriesSourceExit || playedLoss(draw, loser, id, position))
    return claims;
  return undefined;
}

// Older records can still award the terminal match to this loser after
// the opposite feeder changed its exit to a played win. Both links must
// account for their occupants before replacing the obsolete award.
export function obsoleteOpponentExit({ view, request, drawDefinition }: PlanArgs) {
  const { targets, inContextDrawMatchUps } = view;
  if (
    !drawDefinition ||
    !inContextDrawMatchUps ||
    view.isTeam ||
    view.line ||
    view.group ||
    view.matchUpTieId ||
    view.existing.hasSideExitProvenance ||
    !propagatesSingleExit(request)
  )
    return;
  const match = indexed(view, targets.loserMatchUpId);
  if (
    !match?.winningSide ||
    match.winnerMatchUpId ||
    match.loserMatchUpId ||
    match.score ||
    Object.keys(match.sideExitProvenance ?? {}).length !== 1
  )
    return;
  const receipt = match.sideExitProvenance?.[3 - match.winningSide];
  const feeder = indexed(view, receipt?.sourceMatchUpId);
  if (
    !receipt ||
    carriedExitStatus(receipt) !== match.matchUpStatus ||
    receipt.previousMatchUpStatus !== match.matchUpStatus ||
    !feeder?.winningSide ||
    feeder.matchUpStatus !== COMPLETED ||
    feeder.loserMatchUpId !== match.matchUpId
  )
    return;
  const alternative = winnerClaimEdge({ drawDefinition, inContextDrawMatchUps }, feeder)?.targetMatchUps;
  const opponent = feeder.sides?.find((s) => s.sideNumber === 3 - feeder.winningSide!)?.participantId;
  const occupant = match.sides?.find((s) => s.sideNumber === match.winningSide);
  if (
    !opponent ||
    alternative?.loserMatchUp?.matchUpId !== match.matchUpId ||
    !holdsPosition(match, opponent, alternative.loserTargetDrawPosition) ||
    !occupant?.participantId ||
    occupant.participantId === opponent ||
    occupant.participantId !== targets.loserTargetSeat?.participantId ||
    occupant.drawPosition !== targets.loserTargetDrawPosition
  )
    return;
  return match.matchUpId;
}
