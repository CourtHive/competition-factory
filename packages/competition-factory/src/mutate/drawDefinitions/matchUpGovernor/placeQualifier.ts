import { modifyPositionAssignmentsNotice } from '@Mutate/notifications/drawNotifications';
import { getTargetsDownstream } from '@Query/drawDefinition/isActiveDownstream';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { decorateResult } from '@Functions/global/decorateResult';
import { findStructure } from '@Acquire/findStructure';
import { randomMember } from '@Tools/arrays';

// constants and types
import type { DrawDefinition, Event, PositionAssignment, Structure, Tournament } from '@Types/tournamentTypes';
import { STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp, HydratedSide } from '@Types/hydrated';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DRAW } from '@Constants/drawDefinitionConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

export function placeQualifier(params): ResultType & { qualifierPlaced?: boolean } {
  const { inContextDrawMatchUps, inContextMatchUp, drawDefinition, winningSide, random } = params;
  const winnerTargetLink = params.targetData.targetLinks?.winnerTargetLink;

  if (winnerTargetLink.target.feedProfile !== DRAW) {
    return { ...SUCCESS, qualifierPlaced: undefined };
  }

  const winningQualifierId = inContextMatchUp.sides.find(
    ({ sideNumber }: HydratedSide) => sideNumber === winningSide,
  )?.participantId;

  // TODO(B10): Picking before checking the status can skip an open qualifier seat when another reserved match has started.
  const mainDrawTargetMatchUp = findMainDrawTarget({
    inContextDrawMatchUps,
    winnerTargetLink,
    random,
  });

  if (mainDrawTargetMatchUp?.matchUpStatus !== TO_BE_PLAYED) {
    return { ...SUCCESS, qualifierPlaced: undefined };
  }

  const downstream = getTargetsDownstream({
    matchUpId: mainDrawTargetMatchUp.matchUpId,
    inContextDrawMatchUps,
    drawDefinition,
  });
  if (downstream.error) return decorateResult({ result: downstream, stack: 'placeQualifier' });
  if (downstream.activeDownstream) {
    return { ...SUCCESS, qualifierPlaced: undefined };
  }

  return assignQualifierToPosition({
    mainDrawTargetMatchUp,
    winningQualifierId,
    drawDefinition,
    params,
  });
}

function findMainDrawTarget({ inContextDrawMatchUps, winnerTargetLink, random }) {
  const mainDrawQualifierMatchUps = inContextDrawMatchUps.filter(
    (m) =>
      m.structureId === winnerTargetLink.target.structureId &&
      m.roundNumber === winnerTargetLink.target.roundNumber &&
      // TODO(B10): A main-draw target without hydrated sides throws during qualifier placement.
      m.sides.some(({ participantId, qualifier }: HydratedSide) => qualifier && !participantId),
  );
  return randomMember(mainDrawQualifierMatchUps, random);
}

function assignQualifierToPosition({
  mainDrawTargetMatchUp,
  winningQualifierId,
  drawDefinition,
  params,
}: {
  mainDrawTargetMatchUp: HydratedMatchUp & { sides: HydratedSide[] };
  winningQualifierId?: string;
  drawDefinition: DrawDefinition;
  params: { tournamentRecord?: Tournament; event?: Event };
}): ResultType & { qualifierPlaced?: boolean } {
  const targetDrawPosition = mainDrawTargetMatchUp.sides.find(
    (side) => side.qualifier && !side.participantId,
  )?.drawPosition;

  const { structure } = findStructure({
    structureId: mainDrawTargetMatchUp.structureId,
    drawDefinition,
  });
  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  const positionAssignments = getPositionAssignments({ structure }).positionAssignments;
  let qualifierPlaced;

  for (const positionAssignment of positionAssignments ?? []) {
    if (positionAssignment.drawPosition === targetDrawPosition && !positionAssignment.participantId) {
      // TODO(B10): An unidentified qualifying winner leaves the reserved seat empty but reports qualifierPlaced.
      positionAssignment.participantId = winningQualifierId;
      updateStructureAssignments(structure, positionAssignments);

      modifyPositionAssignmentsNotice({
        tournamentId: params.tournamentRecord?.tournamentId,
        event: params.event,
        drawDefinition,
        structure,
      });
      qualifierPlaced = true;
    }
  }

  return { ...SUCCESS, qualifierPlaced };
}

function updateStructureAssignments(
  structure: {
    positionAssignments?: PositionAssignment[];
    structures?: (Pick<Structure, 'structureId'> & { positionAssignments?: PositionAssignment[] })[];
  },
  positionAssignments?: PositionAssignment[],
) {
  if (structure.positionAssignments) {
    structure.positionAssignments = positionAssignments;
  } else if (structure.structures) {
    const assignmentMap: Record<number, string | undefined> = Object.assign(
      {},
      ...(positionAssignments ?? []).map((assignment) => ({
        [assignment.drawPosition]: assignment.participantId,
      })),
    );
    for (const subStructure of structure.structures) {
      subStructure.positionAssignments?.forEach(
        (assignment) => (assignment.participantId = assignmentMap[assignment.drawPosition]),
      );
    }
  }
}
