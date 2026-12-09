import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { attachConsolationStructures } from '@Mutate/drawDefinitions/attachStructures';
import { getGenerators, type GetGeneratorsArgs } from '@Generators/drawDefinitions/getGenerators';
import { matchUpFormatRefusal } from '@Validators/isValidMatchUpFormat';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';
import { findStructure } from '@Acquire/findStructure';
import { constantToString } from '@Tools/strings';

// constants
import { CONSOLATION, LOSER, MAIN, AD_HOC, TOP_DOWN } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, DrawLink, EventTypeUnion, Structure } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import {
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_STRUCTURE,
  UNRECOGNIZED_DRAW_TYPE,
} from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';

type LoserLinkDefinition = {
  sourceRoundNumber: number;
  targetRoundNumber: number;
};

type GenerateConsolationArgs = {
  structureName?: string;
  structureType?: string;
  matchUpFormat?: string;
  matchUpType?: EventTypeUnion;
  drawSize?: number;
};

type AddLinkedConsolationStructureArgs = GenerateConsolationArgs & {
  drawDefinition: DrawDefinition;
  structureId?: string;
  links: LoserLinkDefinition[];
};

/**
 * Generate a consolation structure with matchUps using the factory's generator pipeline.
 * Returns { structures, links } without modifying any draw definition.
 * Use attachConsolationStructures to attach the result to a draw.
 */
export function generateConsolationStructure({
  structureName,
  structureType = AD_HOC,
  drawSize = 2,
  matchUpFormat,
  matchUpType,
}: GenerateConsolationArgs): ResultType & { structures?: Structure[] } {
  // a matchUpFormat is new use: refused when it is not valid, never generated past
  const formatRefusal = matchUpFormat ? matchUpFormatRefusal({ matchUpFormat }) : undefined;
  if (formatRefusal) return formatRefusal;

  const generatorParams: GetGeneratorsArgs = {
    stage: CONSOLATION,
    stageSequence: 1,
    structureName: structureName || constantToString(CONSOLATION),
    drawSize,
    matchUpType,
  };

  const { generators, error } = getGenerators(generatorParams);
  if (error ?? !generators) return { error };

  const generator = generators[structureType];
  if (!generator) return { error: UNRECOGNIZED_DRAW_TYPE };

  const generatorResult = generator();
  if (generatorResult.error) return generatorResult;

  // the generators build structures without a matchUpFormat: the consolation's is written on each
  const structures: Structure[] | undefined = generatorResult.structures;
  if (matchUpFormat) structures?.forEach((structure) => Object.assign(structure, { matchUpFormat }));

  return { ...SUCCESS, structures };
}

/**
 * Generate a consolation structure and attach it to a draw with LOSER links.
 * This is a convenience mutation that combines generateConsolationStructure + attachConsolationStructures.
 */
export function addLinkedConsolationStructure({
  drawDefinition,
  structureId: mainStructureId,
  structureName,
  structureType = AD_HOC,
  drawSize = 2,
  matchUpFormat,
  matchUpType,
  links: linkDefs = [],
}: AddLinkedConsolationStructureArgs): ResultType & { addedStructureIds?: string[] } {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal({ drawDefinition });
  if (storedRefusal) return storedRefusal;

  if (!mainStructureId) {
    mainStructureId = drawDefinition.structures?.find((s: any) => s.stage === MAIN)?.structureId;
  }
  if (!mainStructureId) return { error: MISSING_STRUCTURE };

  const { structure: mainStructure } = findStructure({ drawDefinition, structureId: mainStructureId });
  if (!mainStructure) return { error: MISSING_STRUCTURE };

  // a LOSER link with no source round is malformed (`isMalformedRoundLink`): refused before anything is generated or
  // attached, as is a round the source structure does not have
  const sourceRounds = new Set((matchUpsOf(mainStructure) ?? []).map(({ roundNumber }) => roundNumber));
  const linkDefList: (LoserLinkDefinition | undefined)[] = Array.isArray(linkDefs) ? linkDefs : [undefined];
  const invalidIndex = linkDefList.findIndex((linkDef) => {
    const sourceRoundNumber = linkDef?.sourceRoundNumber;
    return !Number.isInteger(sourceRoundNumber) || (sourceRoundNumber ?? 0) < 1 || !sourceRounds.has(sourceRoundNumber);
  });
  if (invalidIndex >= 0)
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'each link needs a sourceRoundNumber that is a round of the source structure',
      context: { sourceRoundNumber: linkDefList[invalidIndex]?.sourceRoundNumber, structureId: mainStructureId },
      stack: 'addLinkedConsolationStructure',
    });

  const result = generateConsolationStructure({
    structureName,
    structureType,
    drawSize,
    matchUpFormat,
    matchUpType: matchUpType || drawDefinition.matchUpType,
  });
  if (result.error) return result;

  const consolationStructure = result.structures?.[0];
  if (!consolationStructure) return { error: UNRECOGNIZED_DRAW_TYPE };

  const drawLinks: DrawLink[] = linkDefs.map((linkDef) => ({
    linkType: LOSER,
    source: {
      roundNumber: linkDef.sourceRoundNumber,
      structureId: mainStructureId,
    },
    target: {
      roundNumber: linkDef.targetRoundNumber,
      feedProfile: TOP_DOWN,
      structureId: consolationStructure.structureId,
    },
  }));

  return attachConsolationStructures({
    drawDefinition,
    structures: [consolationStructure],
    links: drawLinks,
  });
}
