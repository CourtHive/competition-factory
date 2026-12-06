import { getParticipantId } from '@Functions/global/extractors';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import { ErrorType, MISSING_DRAW_DEFINITION, MISSING_POSITION_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import { DrawDefinition, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

export function getAllPositionedParticipantIds({ drawDefinition }): ResultType & {
  allPositionedParticipantIds?: string[];
  stagePositionedParticipantIds?: { [key: string]: string[] };
} {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const stagePositionedParticipantIds: Record<string, string[]> = {};

  const allPositionedParticipantIds = (drawDefinition.structures ?? [])
    .map((structure) => {
      // TODO(B10): A stored structure without a stage groups its entrants under the text key 'undefined'.
      const stage = structure.stage;
      if (!stagePositionedParticipantIds[stage]) stagePositionedParticipantIds[stage] = [];
      const { positionAssignments } = getPositionAssignments({ structure });
      const particiapntIds = positionAssignments?.map(getParticipantId).filter(Boolean) ?? [];
      stagePositionedParticipantIds[stage].push(...particiapntIds);
      return particiapntIds;
    })
    .flat();
  return { allPositionedParticipantIds, stagePositionedParticipantIds };
}

type GetPositionAssignmentsArgs = {
  structureId?: string;
  drawDefinition?: DrawDefinition;
  structure?: any;
};

export function getPositionAssignments({ drawDefinition, structureId, structure }: GetPositionAssignmentsArgs): {
  positionAssignments: PositionAssignment[];
  error?: ErrorType;
} {
  let error: ErrorType | undefined,
    positionAssignments: PositionAssignment[] = [];
  if (!structure) {
    if (!drawDefinition) {
      return { positionAssignments, error: MISSING_DRAW_DEFINITION };
    }
    ({ structure, error } = findStructure({ drawDefinition, structureId }));
    if (error) return { positionAssignments, error };
  }

  if (structure.structures) {
    positionAssignments = [].concat(
      ...structure.structures.map((structure: Structure) => {
        return getPositionAssignments({ structure }).positionAssignments;
      }),
    );
  } else if (structure.positionAssignments) {
    positionAssignments = structure.positionAssignments;
  } else {
    error = MISSING_POSITION_ASSIGNMENTS;
  }

  return { positionAssignments, error };
}

type StructureAssignedDrawPositionsArgs = {
  drawDefinition?: DrawDefinition;
  structure?: Structure;
  structureId?: string;
};
export function structureAssignedDrawPositions({
  drawDefinition,
  structureId,
  structure,
}: StructureAssignedDrawPositionsArgs): {
  positionAssignments: PositionAssignment[];
  allPositionsAssigned?: boolean;
  unassignedPositions: PositionAssignment[];
  assignedPositions;
  qualifierPositions: (PositionAssignment & { qualifier: true })[];
  byePositions: PositionAssignment[];
} {
  const positionAssignments =
    getPositionAssignments({
      drawDefinition,
      structureId,
      structure,
    })?.positionAssignments ?? [];
  const assignedPositions = positionAssignments?.filter((assignment) => {
    // TODO(B10): An unfilled qualifier with bye false is counted as neither assigned nor unassigned.
    return assignment.participantId ?? assignment.bye ?? assignment.qualifier;
  });
  // TODO(B10): A missing structure returns no positions and is reported fully assigned.
  const allPositionsAssigned = positionAssignments && positionAssignments?.length === assignedPositions?.length;
  const unassignedPositions = positionAssignments?.filter((assignment) => {
    return !assignment.participantId && !assignment.bye && !assignment.qualifier;
  });
  const byePositions = positionAssignments?.filter((assignment) => {
    return !assignment.participantId && assignment.bye;
  });
  const qualifierPositions = positionAssignments?.filter((assignment) => {
    return !assignment.participantId && assignment.qualifier;
  }) as (PositionAssignment & { qualifier: true })[];

  return {
    allPositionsAssigned,
    positionAssignments,
    unassignedPositions,
    assignedPositions,
    qualifierPositions,
    byePositions,
  };
}
