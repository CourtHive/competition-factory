import { decorateResult } from '@Functions/global/decorateResult';
import { getParticipantId } from '@Functions/global/extractors';
import { findStructure } from '@Acquire/findStructure';

// constants and types
import {
  ErrorType,
  MISSING_DRAW_DEFINITION,
  MISSING_POSITION_ASSIGNMENTS,
  MISSING_STAGE,
} from '@Constants/errorConditionConstants';
import { DrawDefinition, PositionAssignment, Structure } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

export function getAllPositionedParticipantIds({ drawDefinition }: { drawDefinition?: DrawDefinition }): ResultType & {
  allPositionedParticipantIds?: string[];
  stagePositionedParticipantIds?: { [key: string]: string[] };
} {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  const stagePositionedParticipantIds: Record<string, string[]> = {};
  const stagelessStructureIds: string[] = [];

  const allPositionedParticipantIds = (drawDefinition.structures ?? [])
    .map((structure) => {
      const stage = structure.stage;
      const { positionAssignments } = getPositionAssignments({ structure });
      const participantIds = positionAssignments?.map(getParticipantId).filter(Boolean) ?? [];
      if (stage) {
        stagePositionedParticipantIds[stage] ??= [];
        stagePositionedParticipantIds[stage].push(...participantIds);
      } else {
        stagelessStructureIds.push(structure.structureId);
      }
      return participantIds;
    })
    .flat();

  // a structure without a stage cannot be grouped by stage; its participants are still positioned, so the full list
  // is returned with the error and callers needing only positioned participants are not misled
  if (stagelessStructureIds.length) {
    return {
      ...decorateResult({
        result: { error: MISSING_STAGE },
        context: { structureIds: stagelessStructureIds },
        stack: 'getAllPositionedParticipantIds',
      }),
      allPositionedParticipantIds,
      stagePositionedParticipantIds,
    };
  }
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
  assignedPositions: PositionAssignment[];
  qualifierPositions: (PositionAssignment & { qualifier: true })[];
  byePositions: PositionAssignment[];
  error?: ErrorType;
} {
  const result = getPositionAssignments({ drawDefinition, structureId, structure });
  const positionAssignments = result?.positionAssignments ?? [];
  // a structure that cannot be found has no positions to call assigned; one found without positionAssignments keeps
  // its empty list and no error
  const error = result?.error && result.error !== MISSING_POSITION_ASSIGNMENTS ? result.error : undefined;
  // the exact complement of unassignedPositions below: a participant, a bye or a qualifier marks a position assigned
  const assignedPositions = positionAssignments?.filter((assignment) => {
    return !!(assignment.participantId || assignment.bye || assignment.qualifier);
  });
  const allPositionsAssigned = !error && positionAssignments.length === assignedPositions.length;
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
    ...(error ? { error } : {}),
    allPositionsAssigned,
    positionAssignments,
    unassignedPositions,
    assignedPositions,
    qualifierPositions,
    byePositions,
  };
}
