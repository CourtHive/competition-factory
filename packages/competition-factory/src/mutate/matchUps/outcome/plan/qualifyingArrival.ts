import { SINGLE_EXITS } from './planShared';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { randomMember } from '@Tools/arrays';

// constants and types
import { COMPLETED, TO_BE_PLAYED, IN_PROGRESS, NOT_PLAYED, AWAITING_RESULT } from '@Constants/matchUpStatusConstants';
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
  const clearing = route === 'remove-directed' || route === 'existing-winner-removed';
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
  if (existing.winningSide) {
    // the same winner entered again keeps the place in the main draw, and takes no second one
    return existing.winningSide === side && (placed || !automatic) ? { kind: 'qualification', ops: [] } : undefined;
  }
  // no loser link leaves a qualifying final, so an exit there is a result like any other
  if (write.matchUpStatus !== COMPLETED && !SINGLE_EXITS.has(write.matchUpStatus)) return;
  if (!automatic) return { kind: 'qualification', ops: [] };
  if (!recordDraws || placed) return;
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

const REMOVALS = new Set<string>([TO_BE_PLAYED, IN_PROGRESS, NOT_PLAYED, AWAITING_RESULT]);

// A manual placement can put either the qualifier or a lucky loser on
// the reserved seat. A qualifying result with neither placed only clears
// itself. The automatic policy reports removal of the qualifier explicitly.
function qualifyingDeparture(
  { view, write, drawDefinition }: PlanArgs,
  round: HydratedMatchUp[],
  seats: PositionAssignment[],
  winner: string,
  opponent: string,
): Place | undefined {
  const { inContextDrawMatchUps } = view;
  if (
    !drawDefinition ||
    !inContextDrawMatchUps ||
    !write?.matchUpStatus ||
    write.winningSide ||
    !REMOVALS.has(write.matchUpStatus)
  )
    return;
  const auto = view.draw.autoRemovesQualifiers;
  const placed = seats.filter((s) => s.participantId === winner || s.participantId === opponent);
  if (!placed.length && !auto) return { kind: 'qualification', ops: [] };
  const [assigned] = placed;
  if (placed.length !== 1 || !assigned?.qualifier || !assigned.drawPosition || !assigned.participantId || assigned.bye)
    return;
  const { drawPosition, participantId } = assigned;
  if (auto && participantId !== winner) return;
  const matches = round.filter((m) =>
    m.sides?.some((s) => s.participantId === participantId && s.drawPosition === drawPosition),
  );
  const [match] = matches;
  if (matches.length !== 1 || match.matchUpStatus !== TO_BE_PLAYED || match.winningSide) return;
  const { structureId, matchUpId } = match;
  if (
    inContextDrawMatchUps.some(
      (m) => m.structureId === structureId && m.matchUpId !== matchUpId && m.drawPositions?.includes(drawPosition),
    )
  )
    return;
  const downstream = getTargetsDownstream({ drawDefinition, inContextDrawMatchUps, matchUpId });
  if (downstream.error || downstream.activeDownstream) return;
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
