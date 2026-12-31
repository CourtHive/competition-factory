import { linesInPlay } from '@Query/matchUp/tieMatchUpScore/playedLines';
import { REMOVE_DIRECTED, SINGLE_EXITS } from './planShared';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { isDoubleExit } from '@Validators/isExit';
import { randomMember } from '@Tools/arrays';

// constants and types
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  TO_BE_PLAYED,
  IN_PROGRESS,
  NOT_PLAYED,
  AWAITING_RESULT,
} from '@Constants/matchUpStatusConstants';
import type { DrawDefinition, PositionAssignment } from '@Types/tournamentTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { PlanArgs } from '../types';
import type { OutcomeOp } from '../ops';

type Place = { kind: 'qualification'; ops: OutcomeOp[] };

// The draw is uniform over eligible matches, even when one has two free seats.
function availablePositions(
  round: HydratedMatchUp[],
  seats: PositionAssignment[],
  drawDefinition: DrawDefinition,
  inContextDrawMatchUps: HydratedMatchUp[],
) {
  const positions: number[] = [];
  for (const match of round) {
    if (match.matchUpStatus !== TO_BE_PLAYED) continue;
    const side = match.sides?.find((s) => s.qualifier && !s.participantId);
    if (!side) continue;
    const downstream = getTargetsDownstream({ drawDefinition, inContextDrawMatchUps, matchUpId: match.matchUpId });
    if (downstream.error) return;
    if (downstream.activeDownstream) continue;
    const drawPosition = side.drawPosition;
    if (!drawPosition || positions.includes(drawPosition)) return;
    const [seat, repeated] = seats.filter((a) => a.drawPosition === drawPosition);
    if (!seat?.qualifier || seat.participantId || seat.bye || repeated) return;
    positions.push(drawPosition);
  }
  return positions;
}

/** A qualifying final feeds a round of reserved seats. Placement draws a match
 * first, then uses its first free qualifier side. Withdrawal follows the placed
 * participant by identity without touching any other reservation. */
export function qualifyingArrival(args: PlanArgs): Place | undefined {
  const { view, route, request, write, drawDefinition, recordDraws } = args;
  const { targets, existing, inContextDrawMatchUps } = view;
  const destination = targets.qualifierRound;
  if (
    !drawDefinition ||
    !inContextDrawMatchUps ||
    !destination ||
    !write ||
    !request.matchUpId ||
    !targets.source.structureId ||
    view.line ||
    view.isTeam ||
    view.group ||
    view.draw.tallied ||
    view.activeDownstream ||
    existing.hasSideExitProvenance ||
    existing.carriedExit ||
    targets.loserLink ||
    targets.loserMatchUpId ||
    targets.winnerMatchUpId ||
    targets.byeTarget
  )
    return;
  const { structureId, roundNumber } = destination;
  const target = drawDefinition.structures?.find((s) => s.structureId === structureId);
  const seats = positionAssignmentsOf(target);
  if (!seats || structureId === targets.source.structureId) return;
  const doubled = isDoubleExit(write.matchUpStatus);
  if (doubled && !existing.winningSide) return { kind: 'qualification', ops: [] };
  const clearing = doubled || route === 'remove-directed' || route === 'existing-winner-removed';
  const side = clearing ? existing.winningSide : write.winningSide;
  if (side !== 1 && side !== 2) return;
  const participantId = targets.sideParticipantIds[side];
  if (!participantId) return;
  const round = inContextDrawMatchUps.filter((m) => m.structureId === structureId && m.roundNumber === roundNumber);
  if (!round.length) return;
  if (clearing) {
    const opponent = targets.sideParticipantIds[side === 1 ? 2 : 1];
    if (
      !opponent ||
      target?.seedAssignments?.some((s) => s.participantId === participantId || s.participantId === opponent)
    )
      return;
    return qualifyingDeparture(args, round, seats, participantId, opponent);
  }

  if (route !== 'winner') return;
  const placed = seats.some((s) => s.participantId === participantId);
  const automatic = view.draw.autoPlacesQualifiers;
  // no loser link leaves a qualifying final, so an exit there is a result like any other
  if (write.matchUpStatus !== COMPLETED && !SINGLE_EXITS.has(write.matchUpStatus)) return;
  const previous =
    existing.winningSide && existing.winningSide !== side && targets.sideParticipantIds[side === 1 ? 2 : 1];
  // the new winner takes the place of the one they replace, where that match is still to be played
  const taken = previous && view.draw.autoReplacesQualifiers && qualifierSeat(args, round, seats, previous);
  if (taken) {
    const { drawPosition } = taken;
    return {
      kind: 'qualification',
      ops: [
        { op: 'relabelPosition', structureId, drawPosition, participantId, qualifierReplaced: true },
        { op: 'announcePositionAssignments', structureId },
      ],
    };
  }
  if (!automatic) return { kind: 'qualification', ops: [] };
  // a participant who holds a place keeps it, and takes no second one; nor does one final send two players on: while the
  // winner it had before keeps a place, the new one is not given another
  if (placed || (previous && seats.some((s) => s.participantId === previous)))
    return { kind: 'qualification', ops: [] };
  if (!recordDraws) return;
  const positions = availablePositions(round, seats, drawDefinition, inContextDrawMatchUps);
  if (!positions) return;
  // Record even an empty draw. A later decline must replay the same stream.
  const selection = recordDraws(() => ({ position: randomMember(positions) }));
  if (!selection) return;
  const drawPosition = selection.position;
  if (!drawPosition) return { kind: 'qualification', ops: [] };
  return {
    kind: 'qualification',
    ops: [{ op: 'assignPosition', structureId, drawPosition, participantId, qualifierPlaced: true }],
  };
}

/** The one reserved seat a participant holds, in a match nobody has gone on from. */
function qualifierSeat(
  { view, drawDefinition }: PlanArgs,
  round: HydratedMatchUp[],
  seats: PositionAssignment[],
  participantId: string,
  clearing = false,
) {
  const { inContextDrawMatchUps } = view;
  const [assigned, ...others] = seats.filter((s) => s.participantId === participantId);
  if (!drawDefinition || !inContextDrawMatchUps || !assigned?.qualifier || others.length) return;
  const { drawPosition } = assigned;
  const [match, ...rest] = round.filter((m) =>
    m.sides?.some((s) => s.participantId === participantId && s.drawPosition === drawPosition),
  );
  if (!match || rest.length || match.winningSide) return;
  // Only a clear can take a qualifier out of a called-off match. It
  // leaves the call-off in place. A team projection without its lines
  // cannot tell whether the teams have already played.
  const calledOff = match.matchUpStatus === ABANDONED || match.matchUpStatus === CANCELLED;
  if (calledOff) {
    if (!clearing) return;
    if ((view.teamsAsPlayers && !match.tieMatchUps?.length) || linesInPlay(match.tieMatchUps)) return;
  } else if (match.matchUpStatus !== TO_BE_PLAYED) return;
  const { structureId, matchUpId } = match;
  // The unplayed lines of this same dual share the position. They are not another meeting.
  if (
    inContextDrawMatchUps.some(
      (m) =>
        m.structureId === structureId &&
        m.matchUpId !== matchUpId &&
        !(calledOff && m.matchUpTieId === matchUpId) &&
        m.drawPositions?.includes(drawPosition),
    )
  )
    return;
  const downstream = getTargetsDownstream({ drawDefinition, inContextDrawMatchUps, matchUpId });
  return downstream.error || downstream.activeDownstream ? undefined : { structureId, matchUpId, drawPosition };
}

/** Nobody comes through a qualifying final both players leave: a place already given is taken back as on a clear. */
export function qualifyingDoubleExit(args: PlanArgs): Place | undefined {
  const { existing } = args.view;
  const status = args.write?.matchUpStatus;
  if (!isDoubleExit(status) || args.request.matchUpStatus !== status || existing.matchUpStatus === status) return;
  return existing.winningSide || isDoubleExit(existing.matchUpStatus) ? qualifyingArrival(args) : undefined;
}

const REMOVALS = new Set<string>([TO_BE_PLAYED, IN_PROGRESS, NOT_PLAYED, AWAITING_RESULT]);

// A manual placement can put either the qualifier or a lucky loser on
// the reserved seat. A qualifying result with neither placed only clears
// itself. The automatic policy reports removal of the qualifier explicitly.
function qualifyingDeparture(
  args: PlanArgs,
  round: HydratedMatchUp[],
  seats: PositionAssignment[],
  winner: string,
  opponent: string,
): Place | undefined {
  const { view, write } = args;
  const doubled = isDoubleExit(write?.matchUpStatus);
  if (!write?.matchUpStatus || write.winningSide || !(REMOVALS.has(write.matchUpStatus) || doubled)) return;
  const placed = seats.filter((s) => s.participantId === winner || s.participantId === opponent);
  if (!placed.length) return { kind: 'qualification', ops: [] };
  const [assigned] = placed;
  if (placed.length !== 1 || !assigned?.qualifier || !assigned.drawPosition || !assigned.participantId || assigned.bye)
    return;
  const { drawPosition, participantId } = assigned;
  // Without automatic replacement the first winner can still hold the only place.
  // Release that seat like a manual placement. Only the current winner counts as removed.
  const auto = !doubled && view.draw.autoRemovesQualifiers && participantId === winner;
  const clearingWinner = participantId === winner && args.route === REMOVE_DIRECTED;
  const seat = qualifierSeat(args, round, seats, participantId, clearingWinner);
  if (!seat) return;
  const { structureId, matchUpId } = seat;
  const ops: OutcomeOp[] = [
    {
      op: 'clearPosition',
      structureId,
      drawPosition,
      participantId,
      ...(auto ? { qualifierRemoved: true as const } : { releasedWinnerMatchUpId: matchUpId }),
    },
  ];
  if (!auto) ops.push({ op: 'stampUpdatedAt', entity: 'matchUp', id: matchUpId });
  ops.push({ op: 'announcePositionAssignments', structureId });
  return { kind: 'qualification', ops };
}
