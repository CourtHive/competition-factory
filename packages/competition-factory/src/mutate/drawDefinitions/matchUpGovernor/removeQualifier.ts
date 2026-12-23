import { positionAssignmentsOf, structuresOf } from '@Helpers/drawTopology/structureMembers';
import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { CONTAINER, DRAW } from '@Constants/drawDefinitionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import { ResultType } from '@Types/factoryTypes';

function clearGroupSeat(structure: Structure | undefined, position: PositionAssignment, participantId: string) {
  for (const group of structuresOf(structure) ?? []) {
    const seat = positionAssignmentsOf(group)?.find((assignment) => assignment.drawPosition === position.drawPosition);
    if (seat?.participantId === participantId) delete seat.participantId;
  }
}

type RemoveQualifierArgs = {
  inContextDrawMatchUps: HydratedMatchUp[];
  inContextMatchUp: HydratedMatchUp;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  targetData: any;
  event?: Event;
};
export function removeQualifier(params: RemoveQualifierArgs): ResultType & { qualifierRemoved?: boolean } {
  let qualifierRemoved;
  const { inContextDrawMatchUps, inContextMatchUp, drawDefinition } = params;

  const winnerTargetLink = params.targetData.targetLinks?.winnerTargetLink;

  // a qualifying structure that does not feed the main DRAW has nothing to change there
  if (winnerTargetLink?.target?.feedProfile !== DRAW) return { qualifierRemoved };

  const previousWinningParticipantId = inContextMatchUp.sides?.find(
    ({ sideNumber }) => sideNumber === inContextMatchUp.winningSide,
  )?.participantId;
  if (!previousWinningParticipantId) return { qualifierRemoved };
  const mainDrawTargetMatchUp = inContextDrawMatchUps.find(
    (m) =>
      m.structureId === winnerTargetLink.target.structureId &&
      m.roundNumber === winnerTargetLink.target.roundNumber &&
      m.sides?.some(({ participantId }) => participantId === previousWinningParticipantId),
  );
  if (mainDrawTargetMatchUp && mainDrawTargetMatchUp.matchUpStatus === TO_BE_PLAYED) {
    // The previous winner was placed in MAIN.
    const downstream = getTargetsDownstream({
      matchUpId: mainDrawTargetMatchUp.matchUpId,
      inContextDrawMatchUps,
      drawDefinition,
    });
    if (downstream.error) return decorateResult({ result: downstream, stack: 'removeQualifier' });
    if (!downstream.activeDownstream) {
      const { structure } = findStructure({
        structureId: mainDrawTargetMatchUp.structureId,
        drawDefinition,
      });
      const positionAssignments = getPositionAssignments({
        structure,
      }).positionAssignments;

      for (const positionAssignment of positionAssignments ?? []) {
        if (positionAssignment.participantId === previousWinningParticipantId) {
          delete positionAssignment.participantId;

          // update positionAssignments on structure
          if (structure && structure.structureType !== CONTAINER && structure.positionAssignments) {
            structure.positionAssignments = positionAssignments;
          } else clearGroupSeat(structure, positionAssignment, previousWinningParticipantId);

          modifyPositionAssignmentsNotice({
            tournamentId: params.tournamentRecord?.tournamentId,
            event: params.event,
            drawDefinition,
            structure,
          });
          qualifierRemoved = true;
        }
      }
    }
  }

  return { qualifierRemoved };
}
