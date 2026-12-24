import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { cleanByeHome, indexed, scoreless, sideOf } from './planShared';
import { winnerClaimEdge } from './placementClaims';
import { holdsReasons } from '../reasons';

// constants and types
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpWrite, OutcomeView, PlanArgs } from '../types';
import { WINNER } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { OutcomeOp } from '../ops';

type Seat = { structureId: string; drawPosition: number; participantId: string };
type Placement = Seat & { matchUpId: string };
type Passage = Placement & {
  next?: Placement;
  award?: { matchUpStatus: typeof WALKOVER | typeof DEFAULTED; side: 1 | 2 };
};

// A linked first-round seat belongs to its structure. Its number need
// not agree with the winner's position in the source. A rematch that
// receives both players has its own two-seat plan.
function linkedRoundOne(view: OutcomeView) {
  const { targets } = view;
  const target = targets.winner;
  if (!targets.winnerLink || !target || target.structureId === targets.source.structureId) return undefined;
  if (targets.loserStructureId === target.structureId || targets.qualifierRound) return undefined;
  const links = view.drawDefinition?.links?.filter(
    (link) =>
      link.linkType === WINNER &&
      link.source.structureId === targets.source.structureId &&
      link.source.roundNumber === targets.source.roundNumber &&
      link.target.structureId === target.structureId &&
      link.target.roundNumber === 1,
  );
  if (links?.length !== 1) return;
  const match = indexed(view, targets.winnerMatchUpId);
  if (
    match?.roundNumber !== 1 ||
    match.structureId !== target.structureId ||
    match.drawPositions?.length !== 2 ||
    !scoreless(match) ||
    holdsReasons(match)
  )
    return undefined;
  return match;
}

function open(match: HydratedMatchUp) {
  return (
    match.matchUpStatus === TO_BE_PLAYED &&
    !match.winningSide &&
    !match.sideExitProvenance &&
    !match.sides?.some((s) => s.bye) &&
    scoreless(match) &&
    !holdsReasons(match)
  );
}

// A BYE or an opponent's recorded exit can send the same entrant
// straight across a second link. Follow only a verified onward edge
// into an open final. On withdrawal find that player by identity.
function onwardSeat(
  view: OutcomeView,
  match: HydratedMatchUp,
  participantId: string,
  removing: boolean,
): Placement | undefined {
  const { drawDefinition, inContextDrawMatchUps } = view;
  if (!drawDefinition || !inContextDrawMatchUps || !match.winnerMatchUpId || match.loserMatchUpId) return;
  const next = indexed(view, match.winnerMatchUpId);
  if (
    !next ||
    !open(next) ||
    next.winnerMatchUpId ||
    next.loserMatchUpId ||
    next.roundNumber !== 1 ||
    next.structureId === view.targets.source.structureId ||
    next.structureId === match.structureId
  )
    return;
  const edges = winnerClaimEdge({ drawDefinition, inContextDrawMatchUps }, match);
  if (
    edges?.targetLinks?.winnerTargetLink?.target?.roundNumber !== 1 ||
    edges.targetMatchUps?.winnerMatchUp?.matchUpId !== next.matchUpId
  )
    return;
  const { matchUpId, structureId } = next;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId });
  const occupied = positionAssignments.filter((s) => s.participantId === participantId);
  if (occupied.length !== (removing ? 1 : 0)) return;
  const available = positionAssignments.filter(
    (s) =>
      next.drawPositions?.includes(s.drawPosition) &&
      !s.bye &&
      !s.qualifier &&
      !s.disableLinks &&
      (removing ? s.participantId === participantId : !s.participantId),
  );
  const index = edges.targetMatchUps.winnerMatchUpDrawPositionIndex;
  const seat =
    available.length === 1
      ? available[0]
      : !removing && index !== undefined && available.find((s) => sideOf(next, s.drawPosition) === index + 1);
  if (!seat || !sideOf(next, seat.drawPosition)) return;
  return { structureId, matchUpId, drawPosition: seat.drawPosition, participantId };
}

function passage(view: OutcomeView, match: HydratedMatchUp, seat: Seat, removing: boolean): Passage | undefined {
  const { drawPosition, participantId, structureId } = seat;
  const { matchUpId, matchUpStatus } = match;
  if (!view.drawDefinition) return;
  const { positionAssignments } = getPositionAssignments({ drawDefinition: view.drawDefinition, structureId });
  const held = positionAssignments.filter((s) => s.participantId === participantId);
  const own = positionAssignments.find((s) => s.drawPosition === drawPosition);
  if (
    !own ||
    own.bye ||
    own.qualifier ||
    own.disableLinks ||
    (removing ? held.length !== 1 || own.participantId !== participantId : held.length || own.participantId)
  )
    return;
  const side = sideOf(match, drawPosition);
  if (!side || structureId !== match.structureId || !match.drawPositions?.includes(drawPosition)) return;
  const entry = { structureId, matchUpId, drawPosition, participantId };
  if (open(match)) return entry;
  const peer = match.sides?.find((s) => s.sideNumber === 3 - side);
  if (!peer || view.targets.loserMatchUpId) return;
  const next = onwardSeat(view, match, participantId, removing);
  if (!next) return;
  if (peer.bye && cleanByeHome(match) && !view.isTeam) return { ...entry, next };
  if (matchUpStatus !== WALKOVER && matchUpStatus !== DEFAULTED) return;
  if (!peer.participantId || (removing ? match.winningSide !== side : match.winningSide)) return;
  const [receipt, ...others] = Object.values(match.sideExitProvenance ?? {});
  if (others.length || receipt?.matchUpStatus !== matchUpStatus || receipt.previousMatchUpStatus !== matchUpStatus)
    return;
  const feeder = indexed(view, receipt.sourceMatchUpId);
  if (
    !feeder?.winningSide ||
    feeder.loserMatchUpId !== matchUpId ||
    feeder.matchUpStatus !== matchUpStatus ||
    feeder.sides?.find((s) => s.sideNumber !== feeder.winningSide)?.participantId !== peer.participantId
  )
    return;
  return { ...entry, next, award: { side, matchUpStatus } };
}

export function linkedArrivalSeat(view: OutcomeView, write: MatchUpWrite) {
  const side = write.winningSide as 1 | 2;
  const seat = view.targets.winnerLinkSeats?.[side];
  if (!seat || seat.participantId !== view.targets.sideParticipantIds[side]) return;
  const target = linkedRoundOne(view);
  return target && passage(view, target, seat, false);
}

export function linkedDepartureSeat(view: OutcomeView) {
  const target = linkedRoundOne(view);
  const participantId = view.targets.sideParticipantIds[view.existing.winningSide as 1 | 2];
  if (!target || !participantId) return;
  const seats = target.sides?.filter((s) => s.participantId === participantId);
  const drawPosition = seats?.length === 1 && seats[0].drawPosition;
  if (!drawPosition) return;
  return passage(view, target, { structureId: target.structureId, drawPosition, participantId }, true);
}

export function linkedSeatOps(seat: Passage, removing: boolean): OutcomeOp[] {
  const { matchUpId, award, next } = seat;
  const ops: OutcomeOp[] = [];
  for (const landing of [seat, next]) {
    if (!landing) continue;
    const { structureId, drawPosition, participantId } = landing;
    if (removing)
      ops.push({
        op: 'clearPosition',
        structureId,
        drawPosition,
        participantId,
        releasedWinnerMatchUpId: landing.matchUpId,
      });
    else ops.push({ op: 'assignPosition', structureId, drawPosition, participantId, announcesAssignments: false });
    if (landing === seat && award)
      ops.push({
        op: 'setMatchUpResult',
        matchUpId,
        matchUpStatus: award.matchUpStatus,
        ...(removing ? { removesWinningSide: true } : { winningSide: award.side, awardsStandingExit: true }),
        announcedAs: 'assignMatchUpDrawPosition',
      });
    if (removing || (landing === seat && award))
      ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: landing.matchUpId });
    if (removing || landing === next) ops.push({ op: 'stampUpdatedAt', entity: 'structure', id: structureId });
  }
  return ops;
}

// Two different links can feed the first round, each naming the first
// seat. Once the other winner has arrived only the other seat is open.
export function linkedLoserTarget(args: PlanArgs): PlanArgs {
  const { view, write, direction, drawDefinition } = args;
  const { targets } = view;
  const loser = direction?.loser;
  const structureId = targets.loserStructureId;
  if (
    !structureId ||
    !loser?.arrives ||
    !loser.participantId ||
    loser.carriedPast ||
    loser.converged ||
    loser.exit ||
    !targets.loserTargetSeat?.participantId ||
    !write ||
    !drawDefinition ||
    !linkedArrivalSeat(view, write) ||
    targets.loserLink?.linkCondition ||
    targets.loserMatchUpStatus !== TO_BE_PLAYED ||
    targets.loserMatchUpRoundNumber !== 1 ||
    view.existing.winningSide ||
    targets.loserMatchUpCarriesExit ||
    targets.loserMatchUpHasResult
  )
    return args;
  const match = indexed(view, loser.matchUpId);
  const positions = match?.drawPositions;
  if (!positions || positions.length !== 2 || match?.structureId !== structureId || match.sideExitProvenance)
    return args;
  const { positionAssignments } = getPositionAssignments({ drawDefinition, structureId });
  if (positionAssignments.some((s) => s.participantId === loser.participantId)) return args;
  const [seat, ...rest] = positionAssignments.filter(
    (s) => positions.includes(s.drawPosition) && !s.bye && !s.qualifier && !s.participantId && !s.disableLinks,
  );
  if (!seat || rest.length || !targets.loserTargetDrawPosition || !positions.includes(targets.loserTargetDrawPosition))
    return args;
  const loserTargetSeat = { free: true, opponentBye: false, bye: false, opponentHeld: true };
  return {
    ...args,
    view: { ...view, targets: { ...targets, loserTargetSeat, loserTargetDrawPosition: seat.drawPosition } },
  };
}
