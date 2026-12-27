import { storedNonTeamTieFormatRefusal } from '@Validators/nonTeamTieFormat';
import { generateAndPopulateRRplayoffStructures } from './generateAndPopulateRRplayoffStructures';
import { getAvailablePlayoffProfiles } from '@Query/drawDefinition/getAvailablePlayoffProfiles';
import { assignDrawPositionBye } from '@Mutate/matchUps/drawPositions/assignDrawPositionBye';
import { NamingEntry, generatePlayoffStructures } from './drawTypes/playoffStructures';
import { directWinner } from '@Mutate/matchUps/drawPositions/directWinner';
import { directLoser } from '@Mutate/matchUps/drawPositions/directLoser';
import { luckyPreFeed } from '@Mutate/matchUps/outcome/view';
import { resolveTieFormat } from '@Query/hierarchical/tieFormats/resolveTieFormat';
import { getAllStructureMatchUps } from '@Query/matchUps/getAllStructureMatchUps';
import { generateTieMatchUps } from '@Helpers/drawTopology/templates/tieMatchUps';
import { getSideDrawPosition } from '@Query/matchUps/getDrawPositionSides';
import { isLuckyBasedDraw } from '@Query/drawDefinition/isLuckyBasedDraw';
import { matchUpCompletion } from '@Query/matchUp/checkMatchUpIsComplete';
import { processPlayoffGroups } from './drawTypes/processPlayoffGroups';
import { getSourceRounds } from '@Query/drawDefinition/getSourceRounds';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { decorateResult } from '@Functions/global/decorateResult';
import { getAllDrawMatchUps } from '@Query/matchUps/drawMatchUps';
import { positionTargets } from '@Query/matchUp/positionTargets';
import { isConvertableInteger, nextPowerOf2 } from '@Tools/math';
import { withDraftWrites } from '@Global/state/withDraftWrites';
import { drawIdPoolsRefusal, withDrawIdPools } from '@Tools/drawIdPools';
import { getMatchUpId } from '@Functions/global/extractors';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { findStructure } from '@Acquire/findStructure';
import { addGoesTo } from '@Query/matchUps/addGoesTo';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { ensureInt } from '@Tools/ensureInt';

// constants and types
import type { DrawDefinition, DrawLink, Event, ItemStructure, Structure, Tournament } from '@Types/tournamentTypes';
import {
  ErrorType,
  INVALID_VALUES,
  MISSING_DRAW_DEFINITION,
  STRUCTURE_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import { CONTAINER, LOSER, PLAY_OFF, TOP_DOWN } from '@Constants/drawDefinitionConstants';
import type { PlayoffGroupConfig } from '@Validators/validatePlayoffGroups';
import type { MatchUpsMap, ResultType } from '@Types/factoryTypes';
import { BYE } from '@Constants/matchUpStatusConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import type { DrawIdPools } from '@Tools/drawIdPools';
import { SUCCESS } from '@Constants/resultConstants';
import { TEAM } from '@Constants/matchUpTypes';

/** the edges a generated playoff gives a source matchUp; `attachStructures` applies them when it attaches */
export type PlayoffMatchUpModification = {
  tournamentId?: string;
  eventId?: string;
  matchUp: { matchUpId: string; loserMatchUpId?: string; winnerMatchUpId?: string };
  context: string;
};

export type GenerateAndPopulateArgs = {
  addNameBaseToAttributeName?: boolean;
  finishingPositionNaming?: NamingEntry;
  playoffStructureNameBase?: string;
  playoffAttributes?: NamingEntry;
  finishingPositionLimit?: number;
  tournamentRecord?: Tournament;
  drawDefinition: DrawDefinition;
  /**
   * `{ [sourceRoundNumber]: depth }` per entry: `[{ 2: 1 }]` plays off round 2's losers one structure deep. Typed as the
   * matchUp-per-round `RoundProfile` until 2026-11-08, which no caller sends and the reader (`roundProfile[roundNumber]`
   * added to a stage sequence) does not read; `WithPlayoffsArgs.roundProfiles` already had this shape.
   */
  roundProfiles?: { [sourceRoundNumber: number]: number }[];
  playoffPositions?: number[];
  roundOffsetLimit?: number;
  exitProfileLimit?: boolean;
  playoffGroups?: PlayoffGroupConfig[];
  // cap the rounds generated in each playoff structure (a consolation that plays one or two rounds);
  // roundLimits keys are SOURCE round numbers and override roundLimit for that structure
  roundLimits?: { [sourceRoundNumber: number]: number };
  roundNumbers?: number[];
  roundLimit?: number;
  structureId: string;
  idPrefix?: string;
  isMock?: boolean;
  event?: Event;
} & DrawIdPools;

/**
 * Builds on a draft (the caller attaches the result later), so whatever the mutate helpers it builds with announce
 * is discarded with the draft (`withDraftWrites`): no notice for a structure that is not attached reaches a subscriber,
 * and the loaded record is not stamped as modified.
 */
export function generateAndPopulatePlayoffStructures(
  params: GenerateAndPopulateArgs,
): ReturnType<typeof generateAndPopulatePlayoffStructuresDraft> {
  // a tieFormat a 7.x record stored on a non-TEAM event or draw is refused, never used or silently ignored
  const storedRefusal = storedNonTeamTieFormatRefusal(params);
  if (storedRefusal) return storedRefusal;
  // structure and matchUp ids come from their own pools, sized for what is generated: a short pool refuses
  const poolsRefusal = drawIdPoolsRefusal(params);
  if (poolsRefusal) return decorateResult({ result: poolsRefusal, stack: 'genPlayoffStructure' });
  return withDrawIdPools(params, () => withDraftWrites(() => generateAndPopulatePlayoffStructuresDraft(params)));
}

function generateAndPopulatePlayoffStructuresDraft(params: GenerateAndPopulateArgs): ResultType & {
  drawDefinition?: DrawDefinition;
  matchUpModifications?: PlayoffMatchUpModification[];
  structures?: Structure[];
  links?: DrawLink[];
  success?: boolean;
} {
  const stack = 'genPlayoffStructure';
  const resolved = resolvePlayoffParams(params, stack);
  if (resolved.error || resolved.earlyReturn) return resolved.earlyReturn ?? resolved;

  const {
    addNameBaseToAttributeName,
    playoffStructureNameBase,
    finishingPositionNaming,
    finishingPositionLimit,
    availabilityResult,
    sourceStructureId,
    playoffAttributes,
    playoffPositions,
    roundOffsetLimit,
    tournamentRecord,
    exitProfileLimit,
    drawDefinition,
    roundProfiles,
    roundNumbers,
    roundLimits,
    roundLimit,
    structure,
    idPrefix,
    isMock,
    event,
  } = resolved;

  const { playoffRoundsRanges: availablePlayoffRoundsRanges, playoffRounds: availablePlayoffRounds } =
    availabilityResult;

  const {
    playoffPositionsReturned,
    error: sourceRoundsError,
    playoffSourceRounds,
    playoffRoundsRanges,
  } = getSourceRounds(params);

  if (sourceRoundsError) {
    return decorateResult({ result: { error: sourceRoundsError }, stack });
  }

  const roundProfile = roundProfiles?.length && Object.assign({}, ...roundProfiles);

  const targetRoundNumbers =
    roundNumbers ||
    (typeof roundProfiles === 'object' &&
      roundProfiles.flatMap((p: NonNullable<GenerateAndPopulateArgs['roundProfiles']>[number]) => Object.keys(p)));

  const validRoundNumbers =
    Array.isArray(targetRoundNumbers) &&
    (targetRoundNumbers.map((p) => !Number.isNaN(Number(p)) && ensureInt(p)).filter(Boolean) as number[]);

  const requestRefusal = playoffRequestRefusal({
    playoffPositionsReturned,
    availablePlayoffRounds,
    validRoundNumbers,
    playoffPositions,
  });
  if (requestRefusal) return decorateResult({ ...requestRefusal, stack });

  const sourceRounds = validRoundNumbers || playoffSourceRounds;
  const roundsRanges = validRoundNumbers ? availablePlayoffRoundsRanges : playoffRoundsRanges;

  const newStructures: Structure[] = [];
  const newLinks: DrawLink[] = [];

  const isLuckyDraw = isLuckyBasedDraw(drawDefinition.drawType);

  for (const roundNumber of sourceRounds ?? []) {
    const roundInfo = roundsRanges?.find(
      (roundInfo: NonNullable<typeof playoffRoundsRanges>[number]) => roundInfo.roundNumber === roundNumber,
    );
    if (!roundInfo)
      return decorateResult({
        result: { error: INVALID_VALUES },
        context: { roundNumber },
        stack,
      });
    const drawSize = computePlayoffDrawSize({
      finishingPositionsCount: roundInfo.finishingPositions.length,
      isLuckyDraw,
      roundNumber,
      structure,
    });
    const finishingPositionOffset = Math.min(...roundInfo.finishingPositions) - 1;

    const stageSequence = 2;
    const sequenceLimit = roundNumber && roundProfile?.[roundNumber] && stageSequence + roundProfile[roundNumber] - 1;

    const result = generatePlayoffStructures({
      roundLimit: roundLimits?.[Number(roundNumber)] ?? roundLimit,
      exitProfile: `0-${roundNumber}`,
      addNameBaseToAttributeName,
      playoffStructureNameBase,
      finishingPositionOffset,
      playoffAttributes,
      exitProfileLimit,
      stage: PLAY_OFF,
      roundOffset: 0,
      drawDefinition,
      sequenceLimit,
      stageSequence,
      drawSize,
      idPrefix,
      isMock,
      finishingPositionNaming,
      finishingPositionLimit,
      roundOffsetLimit,
    });
    if (result.error) return decorateResult({ result, stack });

    const { structures, links } = result;

    if (structures?.length) newStructures.push(...structures);
    if (links?.length) newLinks.push(...links);

    if (result.structureId && roundNumber) {
      const link: DrawLink = {
        linkType: LOSER,
        source: {
          structureId: sourceStructureId,
          roundNumber,
        },
        target: {
          structureId: result.structureId,
          feedProfile: TOP_DOWN,
          roundNumber: 1,
        },
      };

      newLinks.push(link);
    }
  }

  if (!newStructures.length)
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'No structures generated',
      stack,
    });

  drawDefinition.structures.push(...newStructures);
  // a draw stored without links (none needed yet) gets the array with its first playoff link
  (drawDefinition.links ??= []).push(...newLinks);

  const { matchUps: inContextDrawMatchUps, matchUpsMap } = getAllDrawMatchUps({
    inContext: true,
    drawDefinition,
  });

  const newStructureIds = new Set(newStructures.map(({ structureId }) => structureId));
  const addedMatchUpIds = inContextDrawMatchUps
    ?.filter(({ structureId }) => newStructureIds.has(structureId))
    .map(getMatchUpId);

  const addedMatchUps = matchUpsMap?.drawMatchUps?.filter(({ matchUpId }) => addedMatchUpIds?.includes(matchUpId));

  if (addedMatchUps?.length) {
    const tieFormat = resolveTieFormat({ drawDefinition, event })?.tieFormat;

    if (tieFormat) {
      addedMatchUps.forEach((matchUp) => {
        const { tieMatchUps } = generateTieMatchUps({ matchUp, tieFormat, isMock });
        Object.assign(matchUp, { tieMatchUps, matchUpType: TEAM });
      });
    }
  }

  const advanced = advanceCompletedMatchUps({
    added: newStructureIds,
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    structure,
    event,
  });
  if (advanced?.error) return decorateResult({ result: advanced, stack });

  const byesAdvanced = advanceByeMatchUps({
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    event,
  });
  if (byesAdvanced?.error) return decorateResult({ result: byesAdvanced, stack });

  const matchUpModifications = buildMatchUpModifications({
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    params,
    stack,
  });
  if (!Array.isArray(matchUpModifications)) return decorateResult({ result: matchUpModifications, stack });

  return {
    structures: newStructures,
    matchUpModifications,
    links: newLinks,
    drawDefinition,
    ...SUCCESS,
  };
}

function resolvePlayoffParams(params: GenerateAndPopulateArgs, stack: string): any {
  if (!params.drawDefinition) {
    return { error: true, earlyReturn: decorateResult({ result: { error: MISSING_DRAW_DEFINITION }, stack }) };
  }

  const availabilityResult = getAvailablePlayoffProfiles(params);
  if (availabilityResult.error) {
    return { error: true, earlyReturn: decorateResult({ result: availabilityResult, stack }) };
  }

  const {
    structureId: sourceStructureId,
    addNameBaseToAttributeName,
    playoffStructureNameBase,
    finishingPositionNaming,
    finishingPositionLimit,
    playoffAttributes,
    playoffPositions,
    roundOffsetLimit,
    tournamentRecord,
    exitProfileLimit,
    playoffGroups,
    roundProfiles,
    roundNumbers,
    roundLimits,
    roundLimit,
    idPrefix,
    isMock,
    event,
  } = params;

  const limits = [roundLimit, ...Object.values(roundLimits ?? {})].filter((limit) => limit !== undefined);
  if (limits.some((limit) => !isConvertableInteger(limit) || Number(limit) < 1)) {
    return {
      error: true,
      earlyReturn: decorateResult({ result: { error: INVALID_VALUES }, context: { roundLimit, roundLimits }, stack }),
    };
  }

  const drawDefinition = makeDeepCopy(params.drawDefinition, false, true);

  const { structure } = findStructure({
    structureId: sourceStructureId,
    drawDefinition,
  });

  if (!structure) {
    return { error: true, earlyReturn: decorateResult({ result: { error: STRUCTURE_NOT_FOUND }, stack }) };
  }

  if (structure.structureType === CONTAINER || structuresOf(structure)) {
    return {
      error: true,
      earlyReturn: generateAndPopulateRRplayoffStructures({
        sourceStructureId: structure.structureId,
        ...params,
        ...availabilityResult,
        drawDefinition,
      }),
    };
  }

  if (playoffGroups?.length) {
    return {
      error: true,
      earlyReturn: generatePositionBasedPlayoffs({
        sourceStructureId: sourceStructureId!,
        tournamentRecord,
        drawDefinition,
        playoffGroups,
        structure,
        idPrefix,
        isMock,
        event,
        stack,
      }),
    };
  }

  return {
    addNameBaseToAttributeName,
    playoffStructureNameBase,
    finishingPositionNaming,
    finishingPositionLimit,
    availabilityResult,
    sourceStructureId,
    playoffAttributes,
    playoffPositions,
    roundOffsetLimit,
    tournamentRecord,
    exitProfileLimit,
    drawDefinition,
    roundProfiles,
    roundNumbers,
    roundLimits,
    roundLimit,
    structure,
    idPrefix,
    isMock,
    event,
  };
}

type PlayoffContext = {
  sourceStructureId: string;
  drawDefinition: DrawDefinition;
  tournamentRecord?: Tournament;
  event?: Event;
};

type PlayoffMatchUps = PlayoffContext & { inContextDrawMatchUps?: HydratedMatchUp[] };

function generatePositionBasedPlayoffs({
  sourceStructureId,
  tournamentRecord,
  drawDefinition,
  playoffGroups,
  structure,
  idPrefix,
  isMock,
  event,
  stack,
}: PlayoffContext &
  Pick<GenerateAndPopulateArgs, 'isMock' | 'idPrefix'> & {
    playoffGroups: PlayoffGroupConfig[];
    structure: Structure;
    stack: string;
  }) {
  const result = processPlayoffGroups({
    requireSequential: false,
    matchUpType: event?.eventType,
    sourceStructureId,
    drawDefinition,
    playoffGroups,
    groupCount: 1,
    idPrefix,
    isMock,
  });
  if (result.error) return decorateResult({ result, stack });
  const { structures: playoffStructures, links: playoffLinks } = result;

  if (!playoffStructures?.length) {
    return decorateResult({
      result: { error: INVALID_VALUES },
      info: 'No playoff structures generated',
      stack,
    });
  }

  drawDefinition.structures!.push(...playoffStructures);
  if (playoffLinks?.length) drawDefinition.links!.push(...playoffLinks);

  const { matchUps: inContextDrawMatchUps, matchUpsMap } = getAllDrawMatchUps({
    inContext: true,
    drawDefinition,
  });

  const advanced = advanceCompletedMatchUps({
    added: new Set(playoffStructures.map(({ structureId }) => structureId)),
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    structure,
    event,
  });
  if (advanced?.error) return decorateResult({ result: advanced, stack });

  const byesAdvanced = advanceByeMatchUps({
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    event,
  });
  if (byesAdvanced?.error) return decorateResult({ result: byesAdvanced, stack });

  return {
    structures: playoffStructures,
    links: playoffLinks,
    matchUpModifications: [],
    drawDefinition,
    ...SUCCESS,
  };
}

function computePlayoffDrawSize({
  finishingPositionsCount,
  isLuckyDraw,
  roundNumber,
  structure,
}: {
  finishingPositionsCount: number;
  isLuckyDraw: boolean;
  roundNumber: number;
  structure: ItemStructure;
}) {
  let drawSize = finishingPositionsCount;

  if (isLuckyDraw && structure) {
    const roundMatchUps = (structure.matchUps ?? []).filter((m) => m.roundNumber === roundNumber);
    const matchUpsInRound = roundMatchUps.length;
    const isFinal = matchUpsInRound === 1;
    if (!isFinal && matchUpsInRound % 2 !== 0) {
      const discardedCount = matchUpsInRound - 1;
      const adjusted = discardedCount % 2 === 0 ? discardedCount : discardedCount + 1;
      let p = 1;
      while (p < adjusted) p *= 2;
      drawSize = p;
    } else {
      drawSize = nextPowerOf2(drawSize) as number;
    }
  }

  return drawSize;
}

// The standings already include the source results. Only newly linked
// structures can be owed an arrival. Resolve all links before placement.
function advanceCompletedMatchUps(
  params: PlayoffMatchUps & {
    matchUpsMap?: MatchUpsMap;
    structure: Structure;
    added: Set<string>;
  },
) {
  const {
    inContextDrawMatchUps,
    sourceStructureId,
    tournamentRecord,
    drawDefinition,
    matchUpsMap,
    structure,
    event,
    added,
  } = params;
  const arrivals: (() => ResultType)[] = [];
  for (const matchUp of inContextDrawMatchUps ?? []) {
    if (matchUp.structureId !== sourceStructureId || matchUp.collectionId || !matchUpCompletion(matchUp)) continue;
    const { matchUpId, winningSide, matchUpStatus } = matchUp;
    const targets = positionTargets({ inContextDrawMatchUps, drawDefinition, matchUpId });
    if (targets.error) return targets;
    if (!winningSide || luckyPreFeed(drawDefinition, matchUp, structure)) continue;

    const { winnerTargetLink, loserTargetLink } = targets.targetLinks;
    const { winnerMatchUp, winnerMatchUpDrawPositionIndex, loserMatchUp, loserMatchUpDrawPositionIndex } =
      targets.targetMatchUps;
    const position = (sideNumber: number) =>
      getSideDrawPosition({ drawDefinition, matchUp, structureId: sourceStructureId, sideNumber });
    const source = {
      sourceMatchUpStatus: matchUpStatus,
      sourceMatchUpId: matchUpId,
      inContextDrawMatchUps,
      tournamentRecord,
      drawDefinition,
      matchUpsMap,
      event,
    };
    if (winnerTargetLink && winnerMatchUp && added.has(winnerTargetLink.target.structureId)) {
      const winningDrawPosition = position(winningSide);
      arrivals.push(() =>
        directWinner({
          ...source,
          winnerTargetLink,
          winnerMatchUp,
          winnerMatchUpDrawPositionIndex,
          winningDrawPosition,
        }),
      );
    }
    if (loserTargetLink && loserMatchUp && added.has(loserTargetLink.target.structureId)) {
      const loserDrawPosition = position(3 - winningSide);
      arrivals.push(() =>
        directLoser({
          ...source,
          loserTargetLink,
          loserMatchUp,
          loserMatchUpDrawPositionIndex,
          loserDrawPosition,
          winningSide,
          sourceWinningSide: winningSide,
        }),
      );
    }
  }

  for (const arrive of arrivals) {
    const result = arrive();
    if (result.error) pushGlobalLog({ method: 'generateAndPopulatePlayoffStructures', error: result.error });
  }
  return undefined;
}

export function advanceByeMatchUps({
  inContextDrawMatchUps,
  sourceStructureId,
  tournamentRecord,
  drawDefinition,
  event,
}: PlayoffMatchUps) {
  const byeMatchUps = inContextDrawMatchUps?.filter(
    (matchUp) => matchUp.matchUpStatus === BYE && matchUp.structureId === sourceStructureId,
  );

  for (const matchUp of byeMatchUps ?? []) {
    const { matchUpId } = matchUp;
    const targetData = positionTargets({
      inContextDrawMatchUps,
      drawDefinition,
      matchUpId,
    });
    if (targetData.error) return targetData;
    const {
      targetLinks: { loserTargetLink },
      targetMatchUps: { loserMatchUpDrawPositionIndex, loserMatchUp },
    } = targetData;

    // a loser target found from a link always has its drawPositions and the index into them
    if (loserTargetLink && loserMatchUp?.drawPositions && loserMatchUpDrawPositionIndex !== undefined) {
      const targetStructureId = loserTargetLink.target.structureId;
      // the side's position, read structurally: index 0 is side 1
      const targetDrawPosition = getSideDrawPosition({
        sideNumber: loserMatchUpDrawPositionIndex + 1,
        structureId: targetStructureId,
        matchUp: loserMatchUp,
        drawDefinition,
      });
      if (!targetDrawPosition) continue;

      const result = assignDrawPositionBye({
        drawPosition: targetDrawPosition,
        structureId: targetStructureId,
        tournamentRecord,
        drawDefinition,
        event,
      });
      if (result.error) pushGlobalLog({ method: 'generateAndPopulatePlayoffStructures', error: result.error });
    }
  }
  return undefined;
}

function buildMatchUpModifications({
  inContextDrawMatchUps,
  sourceStructureId,
  tournamentRecord,
  drawDefinition,
  matchUpsMap,
  params,
  stack,
}: Omit<PlayoffMatchUps, 'event'> & { matchUpsMap?: MatchUpsMap; params: GenerateAndPopulateArgs; stack: string }) {
  const matchUpModifications: PlayoffMatchUpModification[] = [];
  const goesTo = addGoesTo({
    inContextDrawMatchUps,
    drawDefinition,
    matchUpsMap,
  });
  if (goesTo.error) return goesTo;
  const goesToMap = goesTo.goesToMap;

  const { structure: sourceStructure } = findStructure({
    drawDefinition: params.drawDefinition,
    structureId: sourceStructureId,
  });

  const { matchUps: sourceStructureMatchUps } = getAllStructureMatchUps({
    structure: sourceStructure,
  });

  // The source matchUps are the STORED ones, and this is a generator: it describes the edges the
  // attached structures will need and leaves the record alone. Writing them here pointed stored
  // matchUps at structures that only exist if the caller goes on to attach them, unannounced.
  // attachStructures applies each modification (and re-derives the edges) when it attaches.
  sourceStructureMatchUps.forEach((matchUp) => {
    const edges: { loserMatchUpId?: string; winnerMatchUpId?: string } = {};
    const loserMatchUpId = goesToMap?.loserMatchUpIds[matchUp.matchUpId];
    if (loserMatchUpId && matchUp.loserMatchUpId !== loserMatchUpId) edges.loserMatchUpId = loserMatchUpId;
    const winnerMatchUpId = goesToMap?.winnerMatchUpIds[matchUp.matchUpId];
    if (winnerMatchUpId && matchUp.winnerMatchUpId !== winnerMatchUpId) edges.winnerMatchUpId = winnerMatchUpId;
    if (!Object.keys(edges).length) return;
    matchUpModifications.push({
      tournamentId: tournamentRecord?.tournamentId,
      eventId: params.event?.eventId,
      // the edges alone: a copy of the whole matchUp would undo anything written to it before attach
      matchUp: { matchUpId: matchUp.matchUpId, ...edges },
      context: stack,
    });
  });

  return matchUpModifications;
}

/**
 * Refuses a playoff request before anything is built: any requested round that cannot be played off or is repeated (a
 * repeated round built a second playoff for the same losers), and any finishing position that cannot be played off.
 */
function playoffRequestRefusal({
  playoffPositionsReturned,
  availablePlayoffRounds,
  validRoundNumbers,
  playoffPositions,
}: {
  playoffPositionsReturned?: number[];
  availablePlayoffRounds?: number[];
  validRoundNumbers: number[] | false;
  playoffPositions?: number[];
}): { result: { error: ErrorType }; context: Record<string, unknown>; info?: string } | undefined {
  if (validRoundNumbers) {
    const unavailableRound = validRoundNumbers.find((roundNumber) => !availablePlayoffRounds?.includes(roundNumber));
    if (unavailableRound !== undefined)
      return { result: { error: INVALID_VALUES }, context: { roundNumber: unavailableRound } };
    const repeatedRound = validRoundNumbers.find(
      (roundNumber, index) => validRoundNumbers.indexOf(roundNumber) !== index,
    );
    if (repeatedRound !== undefined)
      return {
        result: { error: INVALID_VALUES },
        info: 'a source round may be played off once',
        context: { roundNumber: repeatedRound },
      };
  }
  const unavailablePosition = playoffPositions?.find((position) => !playoffPositionsReturned?.includes(position));
  if (unavailablePosition !== undefined)
    return { result: { error: INVALID_VALUES }, context: { finishingPosition: unavailablePosition } };
  return undefined;
}
