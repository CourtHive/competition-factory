import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { randomMember } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, PositionAssignment } from '@Types/tournamentTypes';
import { COMPLETED, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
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
 * first, then uses its first free qualifier side. Withdrawal follows the former
 * winner by identity without touching any other reservation. */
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
  const clearing = route === 'remove-directed';
  const side = clearing ? existing.winningSide : write.winningSide;
  if (side !== 1 && side !== 2) return;
  const participantId = targets.sideParticipantIds[side];
  if (!participantId) return;
  const round = inContextDrawMatchUps.filter((m) => m.structureId === structureId && m.roundNumber === roundNumber);
  if (!round.length) return;
  const held = seats.filter((a) => a.participantId === participantId);

  if (clearing) {
    if (!view.draw.autoRemovesQualifiers || write.winningSide || write.matchUpStatus !== TO_BE_PLAYED) return;
    const [assigned] = held;
    if (held.length !== 1 || !assigned?.qualifier || !assigned.drawPosition) return;
    const { drawPosition } = assigned;
    const matches = round.filter((m) =>
      m.sides?.some((s) => s.participantId === participantId && s.drawPosition === drawPosition),
    );
    const [match] = matches;
    if (matches.length !== 1 || match.matchUpStatus !== TO_BE_PLAYED) return;
    const downstream = getTargetsDownstream({ drawDefinition, inContextDrawMatchUps, matchUpId: match.matchUpId });
    if (downstream.error || downstream.activeDownstream) return;
    return {
      kind: 'qualification',
      ops: [
        { op: 'clearPosition', structureId, drawPosition, participantId, qualifierRemoved: true },
        { op: 'announcePositionAssignments', structureId },
      ],
    };
  }

  if (
    route !== 'winner' ||
    !recordDraws ||
    !view.draw.autoPlacesQualifiers ||
    existing.matchUpStatus !== TO_BE_PLAYED ||
    existing.winningSide ||
    existing.scoreHasValue ||
    write.matchUpStatus !== COMPLETED ||
    held.length
  )
    return;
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
