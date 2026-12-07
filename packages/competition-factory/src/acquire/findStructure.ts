import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { structureSort } from '@Functions/sorters/structureSort';

// constants and types
import { MISSING_STRUCTURES, STRUCTURE_NOT_FOUND, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, STRUCTURE_ID } from '@Constants/attributeConstants';
import { StructureSortConfig, ResultType } from '@Types/factoryTypes';
import { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { validStages } from '@Constants/drawDefinitionConstants';
import { ROUND_TARGET } from '@Constants/extensionConstants';

type FindStructureArgs = {
  drawDefinition?: DrawDefinition;
  structureId?: string;
};

type FoundStructureResult = {
  containingStructure?: Structure;
  structure?: Structure;
};

export function findStructure(params: FindStructureArgs): ResultType & FoundStructureResult {
  const paramsCheck = checkRequiredParameters(params, [{ [DRAW_DEFINITION]: true, [STRUCTURE_ID]: true }]);
  if (paramsCheck.error) return paramsCheck;

  const { drawDefinition, structureId } = params;

  const { structures } = getDrawStructures({ drawDefinition });
  const allStructures = structures?.flatMap((structure) => {
    const contained = structuresOf(structure);
    return contained ? [...contained].concat(structure) : structure;
  });

  const structure = allStructures?.find((structure) => structure.structureId === structureId);

  if (!structure) return { error: STRUCTURE_NOT_FOUND };

  // A group is identified by sitting inside a container's structures; its structureType tag is optional
  const containingStructure = allStructures?.find((s) => structuresOf(s)?.some((s) => s.structureId === structureId));

  return { structure, containingStructure };
}

type GetDrawStructuresArgs = {
  sortConfig?: StructureSortConfig;
  drawDefinition?: DrawDefinition;
  withStageGrouping?: boolean;
  stageSequences?: (string | number)[];
  stageSequence?: number;
  roundTarget?: number;
  stages?: string[];
  stage?: string;
};

type FoundDrawStructure = {
  stageStructures: { [key: string]: Structure[] };
  structures: Structure[];
};

export function getDrawStructures({
  withStageGrouping,
  drawDefinition,
  stageSequences,
  stageSequence,
  roundTarget,
  sortConfig,
  stages,
  stage,
}: GetDrawStructuresArgs): ResultType & FoundDrawStructure {
  const error =
    (!drawDefinition && MISSING_DRAW_DEFINITION) || (!drawDefinition?.structures && MISSING_STRUCTURES) || undefined;

  if (error) return { error, structures: [], stageStructures: {} };

  const isRoundTarget = (structure: Structure) => {
    const value = firstClassOrExtension({ element: structure, attribute: 'roundTarget', name: ROUND_TARGET });
    // an explicit roundTarget of 0 is a value to match, not an absent filter
    return roundTarget == null || roundTarget === value;
  };

  const structures =
    drawDefinition?.structures
      ?.filter(isStage)
      .filter(isStageSequence)
      .filter(isRoundTarget)
      .sort((a, b) => structureSort(a, b, sortConfig)) ?? [];

  const stageStructures = withStageGrouping
    ? Object.assign(
        {},
        ...validStages
          .map((stage) => {
            const relevantStructures = structures?.filter((structure) => structure.stage === stage);
            return relevantStructures?.length && { [stage]: relevantStructures };
          })
          .filter(Boolean),
      )
    : {};

  return { structures, stageStructures };

  function isStage(structure: Structure) {
    return (
      (!stage && !Array.isArray(stages)) ||
      (stage && structure.stage === stage) ||
      (Array.isArray(stages) && (stages as readonly (string | undefined)[]).includes(structure.stage))
    );
  }
  // Stored sequences are numbers while requested sequences may be strings: compare numerically.
  // An explicit stageSequence of 0 is a value to match, not an absent filter
  function isStageSequence(structure: Structure) {
    return (
      (stageSequence == null && !Array.isArray(stageSequences)) ||
      (stageSequence != null && structure.stageSequence === stageSequence) ||
      (Array.isArray(stageSequences) &&
        structure.stageSequence != null &&
        stageSequences.some((sequence) => sequence != null && Number(sequence) === structure.stageSequence))
    );
  }
}
