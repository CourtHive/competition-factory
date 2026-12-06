import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { structureSort } from '@Functions/sorters/structureSort';

// constants and types
import { MISSING_STRUCTURES, STRUCTURE_NOT_FOUND, MISSING_DRAW_DEFINITION } from '@Constants/errorConditionConstants';
import { DRAW_DEFINITION, STRUCTURE_ID } from '@Constants/attributeConstants';
import { ITEM, validStages } from '@Constants/drawDefinitionConstants';
import { StructureSortConfig, ResultType } from '@Types/factoryTypes';
import { DrawDefinition, Structure } from '@Types/tournamentTypes';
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

  // TODO(B10): An untagged round-robin group is found, but only an explicitly tagged ITEM returns its container.
  const containingStructure =
    structure.structureType === ITEM
      ? allStructures?.find((s) => structuresOf(s)?.some((s) => s.structureId === structureId))
      : undefined;

  return { structure, containingStructure };
}

type GetDrawStructuresArgs = {
  sortConfig?: StructureSortConfig;
  drawDefinition?: DrawDefinition;
  withStageGrouping?: boolean;
  stageSequences?: string[];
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
    return !roundTarget || roundTarget === value;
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
  // TODO(B10): The declared string array ['1'] does not select a structure whose stageSequence is the number 1.
  function isStageSequence(structure: Structure) {
    return (
      (!stageSequence && !Array.isArray(stageSequences)) ||
      (stageSequence && structure.stageSequence === stageSequence) ||
      (Array.isArray(stageSequences) &&
        (stageSequences as readonly (string | Structure['stageSequence'])[]).includes(structure.stageSequence))
    );
  }
}
