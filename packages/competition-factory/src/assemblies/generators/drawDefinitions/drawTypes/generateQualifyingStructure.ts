import { generateQualifyingLink } from '@Generators/drawDefinitions/links/generateQualifyingLink';
import { setFirstClassOrExtension } from '@Mutate/extensions/setFirstClassOrExtension';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { generateTieMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { getStructureGroups } from '@Query/structure/getStructureGroups';
import { nonTeamTieFormatRefusal, storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { drawIdPoolsRefusal, withDrawIdPools } from '@Tools/drawIdPools';
import { coerceEven, isConvertableInteger } from '@Tools/math';
import { feedInQualifyingMatchUps } from '../feedInQualifying';
import { generateRoundRobin } from './roundRobin/roundRobin';
import { constantToString } from '@Tools/strings';
import { treeMatchUps } from './eliminationTree';

// constants, fixtures and types
import { DrawDefinition, DrawLink, DrawTypeUnion, Event, MatchUp, Structure, TieFormat } from '@Types/tournamentTypes';
import { FEED_IN, POSITION, QUALIFYING, ROUND_ROBIN, WINNER } from '@Constants/drawDefinitionConstants';
import POLICY_ROUND_NAMING_DEFAULT from '@Fixtures/policies/POLICY_ROUND_NAMING_DEFAULT';
import { POLICY_TYPE_ROUND_NAMING } from '@Constants/policyConstants';
import { ROUND_TARGET } from '@Constants/extensionConstants';
import { GenerateDrawDefinitionArgs, PolicyDefinitions } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import type { DrawIdPools, DrawIdPoolsRefusal } from '@Tools/drawIdPools';
import {
  ErrorType,
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  MISSING_DRAW_SIZE,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';

type GenerateQualifyingStructureArgs = {
  hasExistingDrawDefinition?: boolean;
  appliedPolicies?: PolicyDefinitions;
  qualifyingRoundNumber: number;
  drawDefinition: DrawDefinition;
  qualifyingPositions?: number;
  participantsCount?: number;
  targetStructureId: string;
  qualifyingOnly?: boolean;
  drawType?: DrawTypeUnion;
  structureOptions?: GenerateDrawDefinitionArgs['structureOptions'];
  matchUpFormat?: string;
  structureName?: string;
  tieFormat?: TieFormat;
  structureId?: string;
  roundTarget: number;
  drawSize?: number;
  idPrefix?: string;
  isMock?: boolean;
  event?: Event;
} & DrawIdPools;

// for use when adding a qualifying structure to an existing drawDefinition
// not for use when generating structures from qualifyingProfiles
// Helper to validate params
function validateQualifyingStructureParams(params: GenerateQualifyingStructureArgs, stack: string) {
  if (!params.drawDefinition)
    return decorateResult({
      result: { error: MISSING_DRAW_DEFINITION },
      stack,
    });

  if (
    (params.drawSize && !isConvertableInteger(params.drawSize)) ||
    (params.participantsCount && !isConvertableInteger(params.participantsCount)) ||
    (params.qualifyingPositions && !isConvertableInteger(params.qualifyingPositions))
  ) {
    return decorateResult({ result: { error: INVALID_VALUES }, stack });
  }

  if (!params.drawSize)
    return decorateResult({
      result: { error: MISSING_DRAW_SIZE },
      context: { drawSize: params.drawSize },
      stack,
    });

  if (params.qualifyingPositions && params.qualifyingPositions >= params.drawSize)
    return decorateResult({
      result: { error: INVALID_VALUES },
      context: { drawSize: params.drawSize, qualifyingPositions: params.qualifyingPositions },
      stack,
    });

  return null;
}

// Helper to get structure profile
function getStructureProfile(drawDefinition: DrawDefinition, targetStructureId: string, stack: string) {
  const { structureProfiles } = getStructureGroups({ drawDefinition });
  const structureProfile = structureProfiles[targetStructureId];
  if (!structureProfile) {
    return decorateResult({
      result: { error: STRUCTURE_NOT_FOUND },
      context: { targetStructureId },
      stack,
    });
  }
  return structureProfile;
}

// Helper to generate round robin structure
function generateRoundRobinStructure(args: Parameters<typeof generateRoundRobin>[0]) {
  const generated = generateRoundRobin(args);
  if (generated.error) return { error: generated.error };
  const { maxRoundNumber, structures, groupCount } = generated;
  return {
    qualifiersCount: groupCount,
    roundLimit: maxRoundNumber,
    structure: structures[0],
    finishingPositions: [1],
  };
}

// Helper to generate elimination structure; a FEED_IN qualifying structure is an elimination with fed rounds
function generateEliminationStructure(args: any) {
  const generated = args.drawType === FEED_IN ? feedInQualifyingMatchUps(args) : treeMatchUps(args);
  if ('error' in generated && generated.error) return { error: generated.error };
  let { roundLimit } = generated;
  const { drawSize, matchUps } = generated;
  if (!roundLimit && 'roundsCount' in generated) roundLimit = generated.roundsCount;

  const structure = structureTemplate({
    structureName: args.structureName,
    structureId: args.structureId,
    qualifyingRoundNumber: roundLimit,
    stage: QUALIFYING,
    matchUpFormat: args.matchUpFormat,
    stageSequence: args.stageSequence,
    matchUpType: args.matchUpType,
    roundLimit,
    matchUps,
  });

  if (args.roundTarget) {
    setFirstClassOrExtension({
      element: structure,
      attribute: 'roundTarget',
      name: ROUND_TARGET,
      value: args.roundTarget,
    });
  }

  const qualifiersCount = matchUps?.filter((matchUp) => matchUp.roundNumber === roundLimit)?.length ?? 0;
  return { drawSize, structure, matchUps, roundLimit, qualifiersCount };
}

type QualifyingStructureBuild = {
  qualifyingDrawPositionsCount?: number;
  qualifiersCount?: number;
  structure?: Structure;
  error?: ErrorType;
  success?: boolean;
  link?: DrawLink;
};

// one shape, as other generators' results are: a caller narrows on `error`, the id-pool refusal included
type QualifyingStructureResult = QualifyingStructureBuild & Partial<Pick<DrawIdPoolsRefusal, 'context' | 'info'>>;

export function generateQualifyingStructure(params: GenerateQualifyingStructureArgs): QualifyingStructureResult {
  // structure and matchUp ids come from their own pools, sized for what is generated: a short pool refuses
  const poolsRefusal = drawIdPoolsRefusal(params);
  if (poolsRefusal) return poolsRefusal;
  return withDrawIdPools(params, () => buildQualifyingStructure(params));
}

function buildQualifyingStructure(params: GenerateQualifyingStructureArgs): QualifyingStructureBuild {
  const stack = 'generateQualifyingStructure';

  // Validate params
  const validationError = validateQualifyingStructureParams(params, stack);
  if (validationError) return validationError;

  let drawSize: number | undefined = params.drawSize ?? coerceEven(params.participantsCount);

  const {
    hasExistingDrawDefinition,
    qualifyingRoundNumber,
    qualifyingPositions,
    targetStructureId,
    structureOptions,
    appliedPolicies,
    qualifyingOnly,
    drawDefinition,
    matchUpFormat,
    structureName,
    structureId,
    roundTarget,
    tieFormat,
    drawType,
    idPrefix,
    isMock,
  } = params;

  // Get structure profile
  const structureProfile = getStructureProfile(drawDefinition, targetStructureId, stack);
  if ((structureProfile as any)?.error) return structureProfile as any;

  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return decorateResult({ result: storedRefusal, stack });
  const matchUpType = drawDefinition.matchUpType;
  const typeRefusal = nonTeamTieFormatRefusal({ tieFormat }, undefined, matchUpType);
  if (typeRefusal) return decorateResult({ result: typeRefusal, stack });
  const stageSequence = 1;

  const roundTargetName = roundTarget ? `${roundTarget}-` : '';
  const isPreQualifying =
    typeof structureProfile === 'object' &&
    'stage' in structureProfile &&
    (structureProfile as any).stage === QUALIFYING;
  const preQualifyingNaming =
    appliedPolicies?.[POLICY_TYPE_ROUND_NAMING]?.namingConventions?.pre ??
    POLICY_ROUND_NAMING_DEFAULT[POLICY_TYPE_ROUND_NAMING]?.namingConventions?.pre;
  const pre = isPreQualifying && preQualifyingNaming ? `${preQualifyingNaming}-` : '';

  const qualifyingStructureName =
    structureName ??
    (roundTargetName
      ? `${pre}${constantToString(QUALIFYING)} ${roundTargetName}`
      : `${pre}${constantToString(QUALIFYING)}`);

  let structure: Structure | undefined;
  let matchUps: MatchUp[] | undefined;
  let roundLimit: number | undefined;
  let qualifiersCount: number | undefined;
  let finishingPositions: number[] | undefined;

  if (drawType === ROUND_ROBIN) {
    const roundRobinResult = generateRoundRobinStructure({
      structureName: structureName ?? qualifyingStructureName,
      structureId,
      hasExistingDrawDefinition,
      stage: QUALIFYING,
      structureOptions,
      appliedPolicies,
      qualifyingOnly,
      stageSequence,
      matchUpType,
      roundTarget,
      tieFormat,
      idPrefix,
      drawSize,
      isMock,
    });
    if (roundRobinResult.error) return decorateResult({ result: roundRobinResult, stack });
    qualifiersCount = roundRobinResult.qualifiersCount;
    roundLimit = roundRobinResult.roundLimit;
    structure = roundRobinResult.structure;
    finishingPositions = roundRobinResult.finishingPositions;
  } else {
    const eliminationResult = generateEliminationStructure({
      qualifyingRoundNumber,
      qualifyingPositions,
      matchUpType,
      drawType,
      idPrefix,
      drawSize,
      isMock,
      structureName: structureName ?? qualifyingStructureName,
      structureId,
      matchUpFormat,
      stageSequence,
      roundTarget,
    });
    if (eliminationResult.error) return decorateResult({ result: eliminationResult, stack });
    drawSize = eliminationResult.drawSize;
    structure = eliminationResult.structure;
    roundLimit = eliminationResult.roundLimit;
    qualifiersCount = eliminationResult.qualifiersCount;
  }

  // order of operations is important here!! finalQualifier positions is not yet updated when this step occurs
  const linkType = drawType === ROUND_ROBIN ? POSITION : WINNER;

  const link =
    structure &&
    roundLimit &&
    generateQualifyingLink({
      sourceStructureId: structure.structureId,
      targetEntryRound: roundTarget,
      sourceRoundNumber: roundLimit,
      targetStructureId,
      finishingPositions,
      linkType,
    })?.link;

  if (tieFormat) {
    matchUps = getAllStructureMatchUps({ structure })?.matchUps ?? [];
    matchUps?.forEach((matchUp) => {
      const { tieMatchUps } = generateTieMatchUps({ tieFormat, matchUp, isMock });
      Object.assign(matchUp, { tieMatchUps, matchUpType });
    });
  }

  return {
    qualifyingDrawPositionsCount: drawSize,
    qualifiersCount,
    ...SUCCESS,
    structure,
    link,
  };
}
