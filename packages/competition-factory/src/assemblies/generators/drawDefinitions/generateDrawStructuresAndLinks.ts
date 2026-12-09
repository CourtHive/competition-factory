import { generateQualifyingStructures } from './drawTypes/generateQualifyingStructures';
import { ownMethod } from '@Tools/ownMethod';
import { traversesByFinishingPosition } from '@Helpers/drawTopology/linkTraversal';
import { getPositionAssignments } from '@Query/drawDefinition/positionsGetter';
import { generateQualifyingLink } from './links/generateQualifyingLink';
import { nonTeamTieFormatRefusal, storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { decorateResult } from '@Functions/global/decorateResult';
import { structureSort } from '@Functions/sorters/structureSort';
import { isAdHocType } from '@Query/drawDefinition/isAdHocType';
import { definedAttributes } from '@Tools/definedAttributes';
import { getDrawTypeCoercion } from './getDrawTypeCoercion';
import { getCoercedDrawType } from './getCoercedDrawType';
import { getGenerators } from './getGenerators';
import { ensureInt } from '@Tools/ensureInt';
import { isPowerOf2 } from '@Tools/math';

// constants and types
import type {
  DrawDefinition,
  DrawLink,
  DrawLinkSource,
  EventTypeUnion,
  MatchUp,
  Structure,
  TieFormat,
} from '@Types/tournamentTypes';
import { PlayoffAttributes, PolicyDefinitions, ResultType } from '@Types/factoryTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import {
  ErrorType,
  EXISTING_STAGE,
  INVALID_DRAW_SIZE,
  UNRECOGNIZED_DRAW_TYPE,
} from '@Constants/errorConditionConstants';
import {
  MAIN,
  FEED_IN,
  ROUND_ROBIN,
  ROUND_ROBIN_WITH_PLAYOFF,
  LUCKY_DRAW,
  ADAPTIVE,
  QUALIFYING,
  WINNER,
} from '@Constants/drawDefinitionConstants';

type GenerateDrawStructuresAndLinksArgs = {
  playoffAttributes?: PlayoffAttributes;
  appliedPolicies?: PolicyDefinitions;
  enforceMinimumDrawSize?: boolean;
  drawDefinition: DrawDefinition;
  overwriteExisting?: boolean;
  drawTypeCoercion?: boolean | number;
  staggeredEntry?: boolean;
  qualifyingOnly?: boolean;
  qualifyingProfiles?: any;
  qualifiersCount?: number;
  structureName?: string;
  tieFormat?: TieFormat;
  matchUpType?: EventTypeUnion;
  drawType?: string;
  drawSize?: number;
  idPrefix?: string;
  isMock?: boolean;
  uuids?: string[];
};
export function generateDrawStructuresAndLinks(params: GenerateDrawStructuresAndLinksArgs): ResultType & {
  qualifyingResult?: { qualifyingDrawPositionsCount?: number; qualifiersCount: number };
  structures?: Structure[];
  links?: DrawLink[];
} {
  const {
    enforceMinimumDrawSize = true,
    overwriteExisting,
    appliedPolicies,
    qualifyingOnly,
    staggeredEntry, // optional - specifies main structure FEED_IN for drawTypes CURTIS_CONSOLATION, FEED_IN_CHAMPIONSHIPS, FMLC
    drawDefinition,
    tieFormat,
    isMock,
    uuids,
  } = params ?? {};

  const typeRefusal = nonTeamTieFormatRefusal(
    { tieFormat },
    undefined,
    params.matchUpType ?? drawDefinition?.matchUpType,
  );
  if (typeRefusal) return decorateResult({ result: typeRefusal, stack: 'generateDrawStructuresAndLinks' });

  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return decorateResult({ result: storedRefusal, stack: 'generateDrawStructuresAndLinks' });
  const drawTypeCoercion =
    params.drawTypeCoercion ?? getDrawTypeCoercion({ appliedPolicies, drawType: params.drawType });

  const stack = 'generateDrawStructuresAndLinks';

  const coercedDrawType = getCoercedDrawType({
    drawType: params.drawType,
    enforceMinimumDrawSize,
    drawTypeCoercion,
    drawSize: ensureInt(params.drawSize),
  });
  if (coercedDrawType.error) return coercedDrawType;
  const drawType = coercedDrawType.drawType;
  // a draw coerced to SINGLE_ELIMINATION has its drawSize rounded up to a power of 2
  const drawSize = coercedDrawType.drawSize ?? ensureInt(params.drawSize);

  const structures: Structure[] = [],
    links: DrawLink[] = [];

  const matchUpType = params?.matchUpType ?? SINGLES;

  const {
    existingQualifyingDrawPositionsCount,
    mainStructureIsPlaceholder,
    existingQualifyingLinks,
    existingMainStructure,
    existingQualifiersCount,
  } = analyzeExistingQualifying({ drawDefinition, structures });

  if (drawDefinition?.structures?.filter(({ stage }) => stage === QUALIFYING)?.length && !mainStructureIsPlaceholder) {
    return { error: EXISTING_STAGE };
  }

  const qualifyingProfiles =
    !drawDefinition?.structures?.filter(({ stage }) => stage === QUALIFYING)?.length && params.qualifyingProfiles;

  // first generate any qualifying structures and links
  const qualifyingResult =
    qualifyingProfiles?.length &&
    generateQualifyingStructures({
      idPrefix: params.idPrefix,
      qualifyingProfiles,
      appliedPolicies,
      qualifyingOnly,
      tieFormat,
      isMock,
      uuids,
    });

  if (qualifyingResult?.error) {
    return qualifyingResult;
  }

  const {
    qualifyingDrawPositionsCount,
    qualifyingDetails,
    qualifiersCount: derivedQualifiersCount,
  } = qualifyingResult || {
    qualifyingDrawPositionsCount: existingQualifyingDrawPositionsCount,
    qualifiersCount: existingQualifiersCount,
  };
  // Fall back to explicit qualifiersCount param (e.g., placeholder qualifying)
  const qualifiersCount = derivedQualifiersCount || params.qualifiersCount || 0;

  if (qualifyingDrawPositionsCount) {
    if (qualifyingResult?.structures) {
      structures.push(...qualifyingResult.structures);
    }
    if (qualifyingResult?.links) {
      links.push(...qualifyingResult.links);
    }
  }

  // the generators share these params, and read the derived drawSize, matchUpType and (when there is one) tieFormat
  const definedTieFormat: { tieFormat?: TieFormat } = definedAttributes({ tieFormat });
  const generatorParams = Object.assign(params, { drawSize, matchUpType }, definedTieFormat);

  const invalidDrawSize = isInvalidDrawSize({ drawType, drawSize, staggeredEntry });

  if (invalidDrawSize && !qualifyingDrawPositionsCount) {
    return decorateResult({
      context: { drawSize, invalidDrawSize },
      result: { error: INVALID_DRAW_SIZE },
      stack,
    });
  }

  const { generators, error } = getGenerators(generatorParams);
  if (error) return { error };

  const generator = ownMethod<NonNullable<typeof generators>[string]>(generators, drawType);
  if (!generator) return { error: UNRECOGNIZED_DRAW_TYPE };

  const generatorResult = generator?.();
  if (generatorResult.error) return generatorResult;

  const { structures: generatedStructures, links: generatedLinks } = generatorResult;

  if (generatedStructures?.length) {
    const reconcileResult = reconcileMainStructureIds({
      mainStructureIsPlaceholder,
      existingMainStructure,
      generatedStructures,
      overwriteExisting,
      generatedLinks,
      structures,
    });
    if (reconcileResult?.error) return reconcileResult;
  }
  structures.sort(structureSort);

  if (generatedLinks?.length) {
    links.push(...generatedLinks);
  }

  const mainStructure = (generatorResult.structures as Structure[]).find(
    ({ stage, stageSequence }) => stage === MAIN && stageSequence === 1,
  );

  for (const qualifyingDetail of qualifyingDetails ?? []) {
    const {
      finalQualifyingRoundNumber: qualifyingRoundNumber,
      finalQualifyingStructureId: qualifyingStructureId,
      roundTarget: targetEntryRound,
      finishingPositions,
      linkType,
    } = qualifyingDetail;

    const link =
      mainStructure &&
      generateQualifyingLink({
        targetStructureId: mainStructure.structureId,
        sourceStructureId: qualifyingStructureId,
        sourceRoundNumber: qualifyingRoundNumber,
        finishingPositions,
        targetEntryRound,
        linkType,
      })?.link;
    if (link?.error) return link;

    if (link) {
      links.push(link);
    }
  }

  if (existingQualifyingLinks) links.push(...existingQualifyingLinks);

  return {
    ...SUCCESS,
    qualifyingResult: {
      qualifyingDrawPositionsCount,
      qualifiersCount,
    },
    structures,
    links,
  };
}

type QualifyingStructure = Structure & { matchUps?: MatchUp[]; structures?: Structure[] };

function getQualifiersCount(
  link: DrawLink & { source: DrawLinkSource },
  structure: QualifyingStructure | undefined,
): number | void {
  // a link out of a round robin carries its groups' finishers, labelled POSITION or WINNER (linkTraversal.ts)
  if (traversesByFinishingPosition(link, { structures: [structure!] }) && structure?.structures) {
    const finishingPositions = link.source.finishingPositions ?? [];
    return structure.structures.length * finishingPositions.length;
  } else if (link.linkType === WINNER && structure?.matchUps?.length) {
    const qualifyingRoundNumber = link.source.roundNumber;
    const matchUps = structure.matchUps.filter(({ roundNumber }) => roundNumber === qualifyingRoundNumber);
    return matchUps.length;
  }
}

function analyzeExistingQualifying({
  drawDefinition,
  structures,
}: {
  drawDefinition: DrawDefinition;
  structures: Structure[];
}) {
  const existingQualifyingStructures = drawDefinition?.structures?.filter(({ stage }) => stage === QUALIFYING);
  if (existingQualifyingStructures) {
    structures.push(...existingQualifyingStructures);
  }
  const existingQualifyingStructureIds = existingQualifyingStructures?.map(({ structureId }) => structureId);
  const existingMainStructure: QualifyingStructure | undefined = drawDefinition?.structures?.find(
    ({ stage, stageSequence }) => stage === MAIN && stageSequence === 1,
  );
  // the links a qualifying structure sends: into MAIN, or into the next qualifying stage. Both are kept when MAIN is
  // rebuilt; only those into MAIN carry qualifiers to it
  const existingQualifyingLinks = drawDefinition?.links?.filter(
    (link) =>
      existingQualifyingStructureIds?.includes(link.source.structureId) &&
      (link.target.structureId === existingMainStructure?.structureId ||
        existingQualifyingStructureIds?.includes(link.target.structureId)),
  );
  const existingLinksIntoMain = existingQualifyingLinks?.filter(
    (link) => link.target.structureId === existingMainStructure?.structureId,
  );

  const existingQualifyingDrawPositionsCount = existingQualifyingStructures
    ?.map((structure) => {
      const relevantLink = existingQualifyingLinks?.find((link) => link.target.structureId === structure.structureId);
      const drawPositionsCount = getPositionAssignments({ structure })?.positionAssignments?.length ?? 0;
      if (!relevantLink) return drawPositionsCount;

      const sourceStructureId = relevantLink?.source.structureId;
      const sourceStructure = drawDefinition.structures?.find(
        (structure) => structure.structureId === sourceStructureId,
      );
      const sourceQualifiersCount = getQualifiersCount(relevantLink, sourceStructure) || 0;
      return drawPositionsCount - sourceQualifiersCount;
    })
    .filter(Boolean)
    .reduce((a, b) => a + b, 0);

  const existingQualifiersCount = existingLinksIntoMain
    ?.map((link) => {
      const qualifyingStructureId = link.source.structureId;
      const structure = existingQualifyingStructures?.find(
        (structure) => structure.structureId === qualifyingStructureId,
      );
      return getQualifiersCount(link, structure);
    })
    .filter(Boolean)
    .reduce<number>((a, b) => a + (b as number), 0);

  // a round-robin MAIN keeps its matchUps on its groups: it is a placeholder only when neither it nor a group holds any
  const mainMatchUpsCount =
    (existingMainStructure?.matchUps?.length ?? 0) +
    (existingMainStructure?.structures ?? []).reduce(
      (count, group) => count + ((group as QualifyingStructure).matchUps?.length ?? 0),
      0,
    );
  const mainStructureIsPlaceholder = !!(existingMainStructure && !mainMatchUpsCount);

  return {
    existingQualifyingDrawPositionsCount,
    mainStructureIsPlaceholder,
    existingQualifyingLinks,
    existingMainStructure,
    existingQualifiersCount,
  };
}

function isInvalidDrawSize({
  drawType,
  drawSize,
  staggeredEntry,
}: {
  drawType: string;
  drawSize: number;
  staggeredEntry?: boolean;
}): boolean {
  return !!(
    !isAdHocType(drawType) &&
    (!drawSize ||
      drawSize < 2 ||
      ([LUCKY_DRAW, ADAPTIVE].includes(drawType) && !isPowerOf2(drawSize) && drawSize < 5) ||
      (!staggeredEntry &&
        ![FEED_IN, LUCKY_DRAW, ADAPTIVE].includes(drawType) &&
        (([ROUND_ROBIN_WITH_PLAYOFF, ROUND_ROBIN].includes(drawType) && drawSize < 3) ||
          (![ROUND_ROBIN, ROUND_ROBIN_WITH_PLAYOFF].includes(drawType) && !isPowerOf2(drawSize)))))
  );
}

function reconcileMainStructureIds({
  mainStructureIsPlaceholder,
  existingMainStructure,
  generatedStructures,
  overwriteExisting,
  generatedLinks,
  structures,
}: {
  mainStructureIsPlaceholder: boolean;
  existingMainStructure?: Structure;
  generatedStructures: Structure[];
  overwriteExisting?: boolean;
  generatedLinks?: DrawLink[];
  structures: Structure[];
}): { error?: ErrorType } | undefined {
  const generatedMainStructure = generatedStructures.find(
    ({ stage, stageSequence }) => stage === MAIN && stageSequence === 1,
  );

  if (existingMainStructure && generatedMainStructure) {
    if (mainStructureIsPlaceholder) {
      remapStructureId(generatedMainStructure, existingMainStructure.structureId, generatedLinks);
    } else if (!overwriteExisting) {
      return { error: EXISTING_STAGE };
    }
  }

  structures.push(...generatedStructures);
  return undefined;
}

function remapStructureId(
  generatedMainStructure: Structure,
  targetStructureId: string,
  generatedLinks: DrawLink[] | undefined,
) {
  const originalId = generatedMainStructure.structureId;
  generatedMainStructure.structureId = targetStructureId;

  for (const link of generatedLinks ?? []) {
    if (link.source.structureId === originalId) link.source.structureId = targetStructureId;
    if (link.target.structureId === originalId) link.target.structureId = targetStructureId;
  }
}
