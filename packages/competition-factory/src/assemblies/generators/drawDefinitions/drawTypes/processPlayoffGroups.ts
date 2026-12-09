import { generatePlayoffStructures } from '@Generators/drawDefinitions/drawTypes/playoffStructures';
import { generatePagePlayoff } from '@Generators/drawDefinitions/drawTypes/pagePlayoff';
import structureTemplate from '@Helpers/drawTopology/templates/structureTemplate';
import { getPositionRangeMap } from '@Query/drawDefinition/getPositionRangeMap';
import { firstRoundLoserConsolation } from './firstRoundLoserConsolation';
import { decorateResult } from '@Functions/global/decorateResult';
import { structureSort } from '@Functions/sorters/structureSort';
import { generateCurtisConsolation } from './curtisConsolation';
import { generateRoundRobin } from './roundRobin/roundRobin';
import { feedInChampionship } from './feedInChamp';
import { treeMatchUps } from './eliminationTree';
import { numericSort } from '@Tools/sorting';
import { nextPowerOf2 } from '@Tools/math';
import {
  checkPlayoffGroupDrawTypes,
  COMPASS_OLYMPIC_PLAYOFF_TYPES,
  FEED_IN_DRAW_TYPES,
  validatePlayoffGroups,
} from '@Validators/validatePlayoffGroups';

// constants and types
import type { PlayoffGroupConfig } from '@Validators/validatePlayoffGroups';
import type { DrawDefinition, ItemStructure } from '@Types/tournamentTypes';
import type { PlayoffAttributes } from '@Types/factoryTypes';
import type { FeedInPolicy } from '@Types/policyShapes';
import { INVALID_CONFIGURATION, INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DrawLink, PositionDrawLink, Structure } from '@Types/tournamentTypes';
import { POLICY_TYPE_FEED_IN } from '@Constants/policyConstants';
import { WIN_RATIO } from '@Constants/statsConstants';
import { GEM_SCORE } from '@Constants/tallyConstants';
import { ResultType } from '@Types/factoryTypes';
import {
  AD_HOC,
  COMPASS,
  COMPASS_ATTRIBUTES,
  CONTAINER,
  CURTIS_CONSOLATION,
  DRAW,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  FEED_IN_CHAMPIONSHIP_TO_R16,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  LOSER,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
  OLYMPIC_ATTRIBUTES,
  PLAY_OFF,
  POSITION,
  PAGE_PLAYOFF,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
  TOP_DOWN,
  WINNER,
} from '@Constants/drawDefinitionConstants';

type PlayoffTargets = {
  finishingPositionTargets: { structureId: string; finishingPositions: number[] }[];
  structures: Structure[];
  links: DrawLink[];
};

type PlayoffStructures = { playoffStructures: Structure[]; playoffLinks: DrawLink[] };

type PlayoffGroupDraw = PlayoffTargets & {
  playoffGroup: PlayoffGroupConfig;
  sourceStructureId: string;
  finishingPositions: number[];
  finishingPositionOffset: number;
  stageSequence?: number;
  matchUpType?: string;
  drawSize: number;
  idPrefix?: string;
  bestOf?: number;
  rankBy?: string;
  isMock?: boolean;
  uuids?: string[];
};

type PagePlayoffArgs = PlayoffTargets & {
  playoffGroup: PlayoffGroupConfig;
  sourceStructureId: string;
  params: Parameters<typeof generatePagePlayoff>[0];
};

export function processPlayoffGroups({
  requireSequential = true,
  playoffMatchUpFormat,
  playoffAttributes,
  sourceStructureId,
  policyDefinitions,
  stageSequence,
  drawDefinition,
  playoffGroups,
  matchUpType,
  feedPolicy,
  groupCount,
  groupSize,
  idPrefix,
  isMock,
  uuids,
}: any = {}): ResultType & {
  finishingPositionTargets?: any;
  structures?: Structure[];
  positionRangeMap?: any;
  links?: DrawLink[];
} {
  const resolvedFeedPolicy = feedPolicy || policyDefinitions?.[POLICY_TYPE_FEED_IN];
  const stack = 'processPlayoffGroups';

  // refused before anything is generated: a group whose drawType has no builder below was silently dropped
  const drawTypeCheck = checkPlayoffGroupDrawTypes({ playoffGroups });
  if (drawTypeCheck.error) return decorateResult({ result: drawTypeCheck, stack });

  let finishingPositionOffset = 0;
  const finishingPositionTargets: { structureId: string; finishingPositions: number[] }[] = [];
  const structures: Structure[] = [];
  const links: DrawLink[] = [];

  const playoffGroupsRefusal = refusePlayoffGroups({ playoffGroups, groupCount, groupSize, stack });
  if (playoffGroupsRefusal) return playoffGroupsRefusal;

  const nonRemainderGroups = playoffGroups?.filter((pg: PlayoffGroupConfig) => !pg.remainder);

  const { error, positionRangeMap } = getPositionRangeMap({
    structureId: sourceStructureId,
    playoffGroups: nonRemainderGroups,
    drawDefinition,
  });

  if (error) return decorateResult({ result: { error }, stack });

  const validFinishingPositions =
    !positionRangeMap ||
    nonRemainderGroups?.every((profile: PlayoffGroupConfig) => {
      const { finishingPositions = [] } = profile;
      if (!finishingPositions.length) return false;

      const sortedPositions = [...finishingPositions].sort(numericSort);
      const sequential = sortedPositions.map((pos, i) => (sortedPositions[i + 1] || pos) - pos).every((val) => val < 2);

      return (!requireSequential || sequential) && finishingPositions.every((position) => positionRangeMap[position]);
    });

  if (!validFinishingPositions) {
    return decorateResult({
      context: { validFinishingPositions: Object.values(positionRangeMap) },
      result: { error: INVALID_VALUES },
      stack,
    });
  }

  let totalClaimed = 0;

  for (const playoffGroup of playoffGroups) {
    const { bestOf, rankBy, remainder } = playoffGroup;

    if (remainder) {
      const remainderResult = processRemainderGroup({
        finishingPositionOffset,
        playoffMatchUpFormat,
        sourceStructureId,
        stageSequence,
        totalClaimed,
        playoffGroup,
        matchUpType,
        groupCount,
        groupSize,
        idPrefix,
        isMock,
        uuids,
      });
      structures.push(remainderResult.structure);
      links.push(remainderResult.link);
      finishingPositionTargets.push(remainderResult.target);
      finishingPositionOffset += remainderResult.remainderCount;
      totalClaimed += remainderResult.remainderCount;
      continue;
    }

    const finishingPositions = playoffGroup.finishingPositions ?? [];
    const positionsPlayedOff =
      positionRangeMap && finishingPositions.flatMap((p: number) => positionRangeMap[p]?.finishingPositions ?? []);

    const participantsInDraw = bestOf ?? groupCount * finishingPositions.length;
    totalClaimed += participantsInDraw;
    const drawSize = nextPowerOf2(participantsInDraw) as number;

    const playoffDrawType = (drawSize === 2 && SINGLE_ELIMINATION) || playoffGroup.drawType || SINGLE_ELIMINATION;

    if (positionsPlayedOff) {
      finishingPositionOffset = Math.min(...positionsPlayedOff) - 1;
    }

    const structureName = resolveStructureName({ positionsPlayedOff, playoffGroup });

    const playoffGroupParams = {
      addNameBaseToAttributeName: playoffGroup.addNameBaseToAttributeName,
      playoffStructureNameBase: playoffGroup.playoffStructureNameBase,
      finishingPositionNaming: playoffGroup.finishingPositionNaming,
      finishingPositionLimit: playoffGroup.finishingPositionLimit,
      structureId: playoffGroup.structureId ?? uuids?.pop(),
      playoffAttributes: playoffGroup.playoffAttributes,
      structureNameMap: playoffGroup.structureNameMap,
      sequenceLimit: playoffGroup.sequenceLimit,
      structureName,
    };

    const params = {
      ...playoffGroupParams,
      idPrefix: idPrefix && `${idPrefix}-po`,
      appliedPolicies: policyDefinitions,
      finishingPositionOffset,
      stage: PLAY_OFF,
      stageSequence,
      matchUpType,
      drawSize,
      isMock,
      uuids,
    };

    const updateStructureAndLinks = ({ playoffStructures, playoffLinks }: PlayoffStructures) => {
      const [playoffStructure] = playoffStructures;
      const playoffLink = generatePlayoffLink({
        playoffStructureId: playoffStructure.structureId,
        finishingPositions,
        sourceStructureId,
        bestOf,
        rankBy,
      });

      links.push(playoffLink, ...playoffLinks);
      structures.push(...playoffStructures);
      finishingPositionTargets.push({
        structureId: playoffStructure.structureId,
        finishingPositions,
      });
      finishingPositionOffset += participantsInDraw;
    };

    if (playoffDrawType === SINGLE_ELIMINATION) {
      processSingleEliminationPlayoff({
        finishingPositionOffset,
        playoffMatchUpFormat,
        finishingPositions,
        sourceStructureId,
        participantsInDraw,
        stageSequence,
        playoffGroup,
        structureName,
        matchUpType,
        drawSize,
        idPrefix,
        bestOf,
        rankBy,
        isMock,
        uuids,
        finishingPositionTargets,
        structures,
        links,
      });
      finishingPositionOffset += participantsInDraw;
    } else if (COMPASS_OLYMPIC_PLAYOFF_TYPES.has(playoffDrawType)) {
      const earlyReturn = processCompassOlympicPlayoff({
        finishingPositionOffset,
        finishingPositions,
        sourceStructureId,
        playoffAttributes,
        playoffDrawType,
        stageSequence,
        playoffGroup,
        drawSize,
        idPrefix,
        bestOf,
        rankBy,
        isMock,
        uuids,
        finishingPositionTargets,
        structures,
        links,
      });
      if (earlyReturn) return earlyReturn;
      finishingPositionOffset += participantsInDraw;
    } else if (FEED_IN_DRAW_TYPES.has(playoffDrawType)) {
      processFeedInPlayoff({
        finishingPositionOffset,
        finishingPositions,
        sourceStructureId,
        playoffDrawType,
        playoffGroup,
        structureName,
        matchUpType,
        drawSize,
        idPrefix,
        bestOf,
        rankBy,
        isMock,
        uuids,
        feedPolicy: resolvedFeedPolicy,
        finishingPositionTargets,
        structures,
        links,
      });
      finishingPositionOffset += participantsInDraw;
    } else if (playoffDrawType === ROUND_ROBIN) {
      const playoffResult = generateRoundRobin({
        ...params,
        structureOptions: playoffGroup.structureOptions || { groupSize: 4 },
      });
      if (playoffResult.error) return decorateResult({ result: playoffResult, stack });
      const { structures: playoffStructures, links: playoffLinks } = playoffResult;
      updateStructureAndLinks({ playoffStructures, playoffLinks });
    } else if (playoffDrawType === FIRST_ROUND_LOSER_CONSOLATION) {
      const { structures: playoffStructures, links: playoffLinks } = firstRoundLoserConsolation(params);
      updateStructureAndLinks({ playoffStructures, playoffLinks });
    } else if (playoffDrawType === CURTIS_CONSOLATION) {
      const { structures: playoffStructures, links: playoffLinks } = generateCurtisConsolation(params);
      updateStructureAndLinks({ playoffStructures, playoffLinks });
    } else if (playoffDrawType === PAGE_PLAYOFF) {
      const earlyReturn = processPagePlayoff({
        finishingPositionTargets,
        participantsInDraw,
        sourceStructureId,
        finishingPositions,
        drawDefinition,
        playoffGroup,
        structures,
        params,
        links,
        stack,
      });
      if (earlyReturn) return earlyReturn;
    } else if (playoffDrawType === AD_HOC) {
      processAdHocPlayoff({
        finishingPositions,
        stageSequence,
        structureName,
        playoffGroup,
        groupSize,
        uuids,
        updateStructureAndLinks,
      });
    }
  }

  return { finishingPositionTargets, positionRangeMap, structures, links };
}

function refusePlayoffGroups({
  playoffGroups,
  groupCount,
  groupSize,
  stack,
}: {
  playoffGroups: PlayoffGroupConfig[];
  groupCount: number;
  groupSize?: number;
  stack: string;
}) {
  // a remainder is what is left of round robin groups; without a group size there is nothing to count it from
  if (!groupSize && playoffGroups?.some((pg: PlayoffGroupConfig) => pg.remainder)) {
    return decorateResult({
      result: { error: INVALID_CONFIGURATION },
      context: { info: 'A remainder playoff group requires a round robin source' },
      stack,
    });
  }

  const hasBestOfOrRemainder = playoffGroups?.some((pg: PlayoffGroupConfig) => pg.bestOf !== undefined || pg.remainder);
  if (!hasBestOfOrRemainder || !groupSize) return undefined;

  const validation = validatePlayoffGroups({ playoffGroups, groupCount, groupSize });
  if (validation.valid) return undefined;

  return decorateResult({
    result: { error: validation.error ?? INVALID_CONFIGURATION },
    context: { info: validation.info },
    stack,
  });
}

function processRemainderGroup({
  finishingPositionOffset,
  playoffMatchUpFormat,
  sourceStructureId,
  stageSequence,
  totalClaimed,
  playoffGroup,
  matchUpType,
  groupCount,
  groupSize,
  idPrefix,
  isMock,
  uuids,
}: {
  finishingPositionOffset: number;
  playoffMatchUpFormat?: string;
  sourceStructureId: string;
  stageSequence?: number;
  totalClaimed: number;
  playoffGroup: PlayoffGroupConfig;
  matchUpType?: string;
  groupCount: number;
  groupSize: number;
  idPrefix?: string;
  isMock?: boolean;
  uuids?: string[];
}) {
  const totalParticipants = groupCount * groupSize;
  const remainderCount = totalParticipants - totalClaimed;
  const drawSize = nextPowerOf2(remainderCount) as number;
  const allPositions = Array.from({ length: groupSize }, (_, i) => i + 1);
  const structureName = playoffGroup.structureName || 'Remainder Playoff';

  const { matchUps } = treeMatchUps({
    finishingPositionLimit: finishingPositionOffset + remainderCount,
    idPrefix: idPrefix && `${idPrefix}-po`,
    finishingPositionOffset,
    matchUpType,
    drawSize,
    isMock,
    uuids,
  });

  const playoffStructure = structureTemplate({
    structureId: playoffGroup.structureId ?? uuids?.pop(),
    matchUpFormat: playoffMatchUpFormat,
    stage: PLAY_OFF,
    structureName,
    stageSequence,
    matchUps,
  });

  const link = generatePlayoffLink({
    playoffStructureId: playoffStructure.structureId,
    finishingPositions: allPositions,
    sourceStructureId,
    remainder: true,
  });

  return {
    structure: playoffStructure,
    target: {
      structureId: playoffStructure.structureId,
      finishingPositions: allPositions,
    },
    remainderCount,
    link,
  };
}

function processSingleEliminationPlayoff({
  finishingPositionOffset,
  playoffMatchUpFormat,
  finishingPositions,
  sourceStructureId,
  participantsInDraw,
  stageSequence,
  playoffGroup,
  structureName,
  matchUpType,
  drawSize,
  idPrefix,
  bestOf,
  rankBy,
  isMock,
  uuids,
  finishingPositionTargets,
  structures,
  links,
}: PlayoffGroupDraw & { playoffMatchUpFormat?: string; participantsInDraw: number; structureName?: string }) {
  const { matchUps } = treeMatchUps({
    finishingPositionLimit: finishingPositionOffset + participantsInDraw,
    idPrefix: idPrefix && `${idPrefix}-po`,
    finishingPositionOffset,
    matchUpType,
    drawSize,
    isMock,
    uuids,
  });

  const playoffStructure = structureTemplate({
    structureId: playoffGroup.structureId ?? uuids?.pop(),
    matchUpFormat: playoffMatchUpFormat,
    stage: PLAY_OFF,
    structureName,
    stageSequence,
    matchUps,
  });
  structures.push(playoffStructure);

  const playoffLink = generatePlayoffLink({
    playoffStructureId: playoffStructure.structureId,
    finishingPositions,
    sourceStructureId,
    bestOf,
    rankBy,
  });
  links.push(playoffLink);

  finishingPositionTargets.push({
    structureId: playoffStructure.structureId,
    finishingPositions,
  });
}

function processCompassOlympicPlayoff({
  finishingPositionOffset,
  finishingPositions,
  sourceStructureId,
  playoffAttributes,
  playoffDrawType,
  stageSequence,
  playoffGroup,
  drawSize,
  idPrefix,
  bestOf,
  rankBy,
  isMock,
  uuids,
  finishingPositionTargets,
  structures,
  links,
}: PlayoffGroupDraw & { playoffAttributes?: PlayoffAttributes; playoffDrawType: string }) {
  const params: any = {
    playoffAttributes: playoffGroup.playoffAttributes ?? playoffAttributes,
    playoffStructureNameBase: playoffGroup.playoffStructureNameBase,
    structureId: playoffGroup.structureId ?? uuids?.pop(),
    structureName: playoffGroup.structureName,
    idPrefix: idPrefix && `${idPrefix}-po`,
    addNameBaseToAttributeName: true,
    finishingPositionOffset,
    stage: PLAY_OFF,
    roundOffset: 0,
    stageSequence,
    drawSize,
    isMock,
    uuids,
  };

  if (playoffDrawType === COMPASS) {
    Object.assign(params, {
      playoffAttributes: playoffGroup?.playoffAttributes ?? playoffAttributes ?? COMPASS_ATTRIBUTES,
      roundOffsetLimit: 3,
    });
  } else if (playoffDrawType === OLYMPIC) {
    Object.assign(params, {
      playoffAttributes: playoffGroup?.playoffAttributes ?? playoffAttributes ?? OLYMPIC_ATTRIBUTES,
      roundOffsetLimit: 2,
    });
  }

  const result = generatePlayoffStructures(params);
  if (result.error) return result;

  if (result.links?.length) links.push(...result.links);
  if (result.structures?.length) structures.push(...result.structures);
  structures.sort(structureSort);

  if (result.structureId) {
    const playoffLink = generatePlayoffLink({
      playoffStructureId: result.structureId,
      finishingPositions,
      sourceStructureId,
      bestOf,
      rankBy,
    });
    links.push(playoffLink);
    finishingPositionTargets.push({
      structureId: result.structureId,
      finishingPositions,
    });
  }

  return undefined;
}

function processFeedInPlayoff({
  finishingPositionOffset,
  finishingPositions,
  sourceStructureId,
  playoffDrawType,
  playoffGroup,
  structureName,
  matchUpType,
  feedPolicy,
  drawSize,
  idPrefix,
  bestOf,
  rankBy,
  isMock,
  uuids,
  finishingPositionTargets,
  structures,
  links,
}: PlayoffGroupDraw & { playoffDrawType: string; structureName?: string; feedPolicy?: FeedInPolicy }) {
  const uuidsFMLC = [uuids?.pop(), uuids?.pop()];
  const params: any = {
    playoffStructureNameBase: playoffGroup.playoffStructureNameBase,
    structureId: playoffGroup.structureId ?? uuids?.pop(),
    playoffAttributes: playoffGroup.playoffAttributes,
    idPrefix: idPrefix && `${idPrefix}-po`,
    finishingPositionOffset,
    uuids: uuidsFMLC,
    stage: PLAY_OFF,
    structureName,
    matchUpType,
    feedPolicy,
    drawSize,
    isMock,
  };

  const additionalAttributes: Record<string, { fmlc?: boolean; feedRounds?: number; feedsFromFinal?: number }> = {
    [FIRST_MATCH_LOSER_CONSOLATION]: { fmlc: true, feedRounds: 1 },
    [MODIFIED_FEED_IN_CHAMPIONSHIP]: { feedRounds: 1 },
    [FEED_IN_CHAMPIONSHIP_TO_R16]: { feedsFromFinal: 3 },
    [FEED_IN_CHAMPIONSHIP_TO_QF]: { feedsFromFinal: 2 },
    [FEED_IN_CHAMPIONSHIP_TO_SF]: { feedsFromFinal: 1 },
  };

  Object.assign(params, additionalAttributes[playoffDrawType] ?? {});

  const { structures: championshipStructures, links: feedInLinks } = feedInChampionship(params);
  const [playoffStructure] = championshipStructures;
  const playoffLink = generatePlayoffLink({
    playoffStructureId: playoffStructure.structureId,
    finishingPositions,
    sourceStructureId,
    bestOf,
    rankBy,
  });

  links.push(playoffLink, ...feedInLinks);
  structures.push(...championshipStructures);
  finishingPositionTargets.push({
    structureId: playoffStructure.structureId,
    finishingPositions,
  });
}

function processPagePlayoff({
  finishingPositionTargets,
  participantsInDraw,
  sourceStructureId,
  finishingPositions,
  drawDefinition,
  playoffGroup,
  structures,
  params,
  links,
  stack,
}: PagePlayoffArgs & {
  drawDefinition?: DrawDefinition;
  participantsInDraw: number;
  finishingPositions: number[];
  stack: string;
}) {
  if (participantsInDraw !== 4) {
    return decorateResult({
      result: { error: INVALID_CONFIGURATION },
      context: { info: 'PAGE_PLAYOFF requires exactly 4 participants' },
      stack,
    });
  }

  const sourceStructure: (Structure & { structures?: Structure[] }) | undefined = drawDefinition?.structures?.find(
    (s) => s.structureId === sourceStructureId,
  );
  // only a round robin is a CONTAINER of groups; an elimination structure may carry no structureType or ITEM
  const isEliminationSource =
    sourceStructure && !sourceStructure.structures && sourceStructure.structureType !== CONTAINER;

  if (isEliminationSource) {
    return processPagePlayoffFromElimination({
      finishingPositionTargets,
      sourceStructureId,
      drawDefinition,
      playoffGroup,
      structures,
      params,
      links,
    });
  }

  return processPagePlayoffFromRR({
    finishingPositionTargets,
    sourceStructureId,
    finishingPositions,
    playoffGroup,
    structures,
    params,
    links,
    stack,
  });
}

function processPagePlayoffFromElimination({
  finishingPositionTargets,
  sourceStructureId,
  drawDefinition,
  playoffGroup,
  structures,
  params,
  links,
}: PagePlayoffArgs & { drawDefinition?: DrawDefinition }) {
  const structureName = playoffGroup.structureName;
  const { matchUpType, isMock, uuids, idPrefix, finishingPositionOffset = 0 } = params;
  const stage = PLAY_OFF;

  const { matchUps: elimMatchUps } = treeMatchUps({
    finishingPositionOffset: finishingPositionOffset + 2,
    idPrefix: idPrefix && `${idPrefix}-el`,
    drawSize: 2,
    matchUpType,
    isMock,
    uuids,
  });
  const elimStructure = structureTemplate({
    structureName: structureName ? `${structureName} 3-4 Playoff` : '3-4 Playoff',
    structureAbbreviation: 'EL',
    structureId: uuids?.pop(),
    matchUps: elimMatchUps,
    stageSequence: 1,
    matchUpType,
    stage,
  });

  const { matchUps: q2MatchUps } = treeMatchUps({
    finishingPositionOffset: finishingPositionOffset + 1,
    idPrefix: idPrefix && `${idPrefix}-q2`,
    drawSize: 2,
    matchUpType,
    isMock,
    uuids,
  });
  const q2Structure = structureTemplate({
    structureName: structureName ? `${structureName} Playoff Qualifier` : 'Playoff Qualifier',
    structureAbbreviation: 'Q2',
    structureId: uuids?.pop(),
    matchUps: q2MatchUps,
    stageSequence: 2,
    matchUpType,
    stage,
  });

  const { matchUps: finalMatchUps } = treeMatchUps({
    finishingPositionOffset,
    idPrefix: idPrefix && `${idPrefix}-fi`,
    drawSize: 2,
    matchUpType,
    isMock,
    uuids,
  });
  const finalStructure = structureTemplate({
    structureName: structureName ? `${structureName} Final` : 'Playoff Final',
    structureAbbreviation: 'F',
    structureId: uuids?.pop(),
    matchUps: finalMatchUps,
    stageSequence: 3,
    matchUpType,
    stage,
  });

  structures.push(elimStructure, q2Structure, finalStructure);

  const sourceStructure = drawDefinition?.structures?.find((s: Structure) => s.structureId === sourceStructureId);
  // only an elimination source reaches here (see processPagePlayoff), never a CONTAINER
  const sourceMatchUps = (sourceStructure as ItemStructure | undefined)?.matchUps ?? [];
  // a matchUp without a roundNumber cannot name the final round
  const roundNumbers = sourceMatchUps
    .map((m: { roundNumber?: number }) => m.roundNumber)
    .filter((roundNumber): roundNumber is number => typeof roundNumber === 'number');
  const finalRoundNumber = roundNumbers.length ? Math.max(...roundNumbers) : 1;

  const semifinalRoundNumber = finalRoundNumber - 1;

  links.push(
    {
      linkType: LOSER,
      source: { structureId: sourceStructureId, roundNumber: semifinalRoundNumber },
      target: { feedProfile: TOP_DOWN, roundNumber: 1, structureId: elimStructure.structureId },
    },
    {
      linkType: WINNER,
      source: { structureId: sourceStructureId, roundNumber: finalRoundNumber },
      target: { feedProfile: TOP_DOWN, roundNumber: 1, structureId: finalStructure.structureId },
    },
    {
      linkType: LOSER,
      source: { structureId: sourceStructureId, roundNumber: finalRoundNumber },
      target: { feedProfile: TOP_DOWN, roundNumber: 1, structureId: q2Structure.structureId },
    },
    {
      linkType: WINNER,
      source: { structureId: elimStructure.structureId, roundNumber: 1 },
      target: { feedProfile: TOP_DOWN, roundNumber: 1, structureId: q2Structure.structureId },
    },
    {
      linkType: WINNER,
      source: { structureId: q2Structure.structureId, roundNumber: 1 },
      target: { feedProfile: TOP_DOWN, roundNumber: 1, structureId: finalStructure.structureId },
    },
  );

  finishingPositionTargets.push({ structureId: elimStructure.structureId, finishingPositions: [3, 4] });
  return undefined;
}

function processPagePlayoffFromRR({
  finishingPositionTargets,
  sourceStructureId,
  finishingPositions,
  playoffGroup,
  structures,
  params,
  links,
  stack,
}: PagePlayoffArgs & { finishingPositions: number[]; stack: string }) {
  const pagePlayoffResult = generatePagePlayoff({ ...params, structureName: playoffGroup.structureName });
  if (pagePlayoffResult.error) return decorateResult({ result: pagePlayoffResult, stack });

  structures.push(...pagePlayoffResult.structures);
  links.push(...pagePlayoffResult.links);

  const q1Structure = pagePlayoffResult.structures.find((s) => s.structureAbbreviation === 'Q1');
  const elimStructure = pagePlayoffResult.structures.find((s) => s.structureAbbreviation === 'EL');

  if (finishingPositions.length >= 2 && q1Structure && elimStructure) {
    const half = Math.ceil(finishingPositions.length / 2);
    const q1Positions = finishingPositions.slice(0, half);
    const elimPositions = finishingPositions.slice(half);
    links.push(
      generatePlayoffLink({
        playoffStructureId: q1Structure.structureId,
        finishingPositions: q1Positions,
        sourceStructureId,
      }),
      generatePlayoffLink({
        playoffStructureId: elimStructure.structureId,
        finishingPositions: elimPositions,
        sourceStructureId,
      }),
    );
    finishingPositionTargets.push(
      { structureId: q1Structure.structureId, finishingPositions: q1Positions },
      { structureId: elimStructure.structureId, finishingPositions: elimPositions },
    );
  } else if (q1Structure && elimStructure) {
    links.push(
      generatePlayoffLink({ playoffStructureId: q1Structure.structureId, finishingPositions, sourceStructureId }),
      generatePlayoffLink({ playoffStructureId: elimStructure.structureId, finishingPositions, sourceStructureId }),
    );
    finishingPositionTargets.push(
      { structureId: q1Structure.structureId, finishingPositions },
      { structureId: elimStructure.structureId, finishingPositions },
    );
  }
  return undefined;
}

function processAdHocPlayoff({
  finishingPositions,
  stageSequence,
  structureName,
  playoffGroup,
  groupSize,
  uuids,
  updateStructureAndLinks,
}: {
  playoffGroup: PlayoffGroupConfig;
  finishingPositions: number[];
  stageSequence?: number;
  structureName?: string;
  groupSize?: number;
  uuids?: string[];
  updateStructureAndLinks: (args: PlayoffStructures) => void;
}) {
  if (!finishingPositions.length && groupSize) {
    finishingPositions.push(...Array.from({ length: groupSize }, (_, i) => i + 1));
  }
  const structure = structureTemplate({
    structureId: playoffGroup.structureId ?? uuids?.pop(),
    structureName: playoffGroup.structureName || structureName || 'Playoff',
    finishingPosition: WIN_RATIO,
    stage: PLAY_OFF,
    stageSequence,
    matchUps: [],
  });
  updateStructureAndLinks({
    playoffStructures: [structure],
    playoffLinks: [],
  });
}

function resolveStructureName({
  positionsPlayedOff,
  playoffGroup,
}: {
  positionsPlayedOff?: number[];
  playoffGroup: PlayoffGroupConfig;
}) {
  const finishingPositionRange =
    positionsPlayedOff && `${Math.min(...positionsPlayedOff)}-${Math.max(...positionsPlayedOff)}`;
  return (
    playoffGroup.structureName ||
    (finishingPositionRange && playoffGroup.playoffAttributes?.[finishingPositionRange]?.name) ||
    playoffGroup.playoffAttributes?.['0']?.name
  );
}

function generatePlayoffLink({
  playoffStructureId,
  finishingPositions,
  sourceStructureId,
  remainder,
  bestOf,
  rankBy,
}: any): DrawLink {
  const source: PositionDrawLink['source'] = {
    structureId: sourceStructureId,
    finishingPositions,
  };

  if (bestOf !== undefined) {
    source.bestOf = bestOf;
    source.rankBy = rankBy || GEM_SCORE;
  }

  if (remainder) {
    source.remainder = true;
  }

  return {
    linkType: POSITION,
    source,
    target: {
      structureId: playoffStructureId,
      feedProfile: DRAW,
      roundNumber: 1,
    },
  };
}
