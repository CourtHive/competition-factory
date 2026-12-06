import { getPlayoffScopeStructureIds } from './getPlayoffScopeStructureIds';
import { structuresOf } from '@Helpers/drawTopology/structureMembers';
import { allDrawMatchUps } from '@Query/matchUps/getAllDrawMatchUps';
import { getPositionsPlayedOff } from './getPositionsPlayedOff';
import { teamLevelMatchUps } from '@Acquire/teamLevelMatchUps';
import { getPositionAssignments } from './positionsGetter';
import { getDrawStructures } from '@Acquire/findStructure';
import { chunkArray, generateRange } from '@Tools/arrays';
import { getSourceRounds } from './getSourceRounds';
import { getStructureLinks } from './linkGetter';
import { numericSort } from '@Tools/sorting';

// constants and types
import { CONTAINER, FIRST_MATCHUP, VOLUNTARY_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { DrawDefinition, DrawLink, DrawLinkSource, Structure } from '@Types/tournamentTypes';
import { MISSING_DRAW_DEFINITION, STRUCTURE_NOT_FOUND } from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';
import { HydratedMatchUp } from '@Types/hydrated';

type PlayoffProfileArgs = {
  drawDefinition: DrawDefinition;
  structureId?: string;
};

/** One structure's profile when a structureId is given; otherwise every structure's, in `availablePlayoffProfiles`. */
type ProfilesResult = ResultType &
  Partial<AvailablePlayoffProfile> & {
    availablePlayoffProfiles?: AvailablePlayoffProfile[];
  };

export function getAvailablePlayoffProfiles({ drawDefinition, structureId }: PlayoffProfileArgs): ProfilesResult {
  if (!drawDefinition) return { error: MISSING_DRAW_DEFINITION };

  const { matchUps, matchUpsMap } = allDrawMatchUps({
    inContext: true,
    drawDefinition,
  });

  // positions which are being played off by existing structure(s)
  const { positionsNotPlayedOff, positionsPlayedOff } = getPositionsPlayedOff({
    drawDefinition,
    matchUpsMap,
  });

  const { structures } = getDrawStructures({ drawDefinition });
  const filteredStructures = structures.filter(
    (structure) => (!structureId && structure.stage !== VOLUNTARY_CONSOLATION) || structure.structureId === structureId,
  );

  const available: { [structureId: string]: AvailablePlayoffProfile } = {};

  // a QUALIFYING structure's finishing positions are scoped to its own chain of loser-fed structures
  const scopedPositions: { [structureId: string]: number[] } = {};

  for (const structure of filteredStructures) {
    const structureId = structure?.structureId;
    const scopeStructureIds = getPlayoffScopeStructureIds({ drawDefinition, structureId });
    const scoped = scopeStructureIds
      ? getPositionsPlayedOff({ structureIds: scopeStructureIds, drawDefinition, matchUpsMap })
      : { positionsNotPlayedOff, positionsPlayedOff };
    if (scopeStructureIds) scopedPositions[structureId] = scoped.positionsPlayedOff ?? [];

    const result = availablePlayoffProfiles({
      playoffPositions: scoped.positionsNotPlayedOff,
      drawDefinition,
      structure,
      matchUps,
    });
    const { error, ...values } = result;
    if (error) return result;

    available[structureId] = {
      structureId,
      ...values,
    };
  }

  if (structureId) {
    // a structureId the draw does not hold is refused, not answered with the draw-wide positions
    if (!drawDefinition?.structures?.some((structure) => structure.structureId === structureId))
      return { error: STRUCTURE_NOT_FOUND, context: { structureId } };
    return { positionsPlayedOff: scopedPositions[structureId] ?? positionsPlayedOff, ...available[structureId] };
  } else {
    return {
      availablePlayoffProfiles: Object.values(available),
      positionsPlayedOff,
    };
  }
}

/** What can still be played off from one structure: finishing positions for a round robin, rounds for elimination. */
export type AvailablePlayoffProfile = {
  structureId: string;
  playoffFinishingPositionRanges?: {
    finishingPositions: number[] | undefined;
    finishingPositionRange: string;
    finishingPosition: number;
  }[];
  playoffRoundsRanges?: { finishingPositionRange: string; finishingPositions: number[]; roundNumber: number }[];
  finishingPositionsPlayedOff?: number[];
  finishingPositionsAvailable?: number[];
  positionsNotPlayedOff?: number[];
  positionsPlayedOff?: number[];
  playoffRounds?: number[];
  groupCount?: number;
  groupSize?: number;
};

type AvailablePlayoffProfilesArgs = {
  playoffPositions?: number[];
  drawDefinition: DrawDefinition;
  matchUps?: HydratedMatchUp[];
  structure: Structure;
};

function availablePlayoffProfiles({
  playoffPositions,
  drawDefinition,
  structure,
  matchUps = [],
}: AvailablePlayoffProfilesArgs) {
  const structureId = structure?.structureId;
  const { links } = getStructureLinks({ drawDefinition, structureId });

  const childStructures = structuresOf(structure);
  if (structure.structureType === CONTAINER || childStructures) {
    const positionsCount = getPositionAssignments({ structure })?.positionAssignments?.length;

    const groupCount = childStructures?.length ?? 0;
    const groupSize = (positionsCount ?? 0) / groupCount;
    const finishingPositionsPlayedOff =
      links.source?.flatMap(({ source }: { source: DrawLinkSource }) => source?.finishingPositions ?? []) ?? [];
    const finishingPositionsAvailable = generateRange(1, groupSize + 1).filter(
      (n) => !finishingPositionsPlayedOff.includes(n),
    );
    const positionRange = matchUps.find((m) => m.containerStructureId === structureId && m.finishingPositionRange)
      ?.finishingPositionRange?.winner ?? [0, 1];
    const targetStructureIds = links?.source.map(({ target }: DrawLink) => target.structureId);
    const { positionsPlayedOff = [], positionsNotPlayedOff = [] } = getPositionsPlayedOff({
      structureIds: targetStructureIds,
      drawDefinition,
    });
    const positionsInTargetStructures = new Set([...positionsPlayedOff, ...positionsNotPlayedOff]);
    const availablePlayoffPositions = generateRange(positionRange[0], positionRange[1] + 1).filter(
      (position) => !positionsInTargetStructures.has(position),
    );

    const positionChunks = chunkArray(
      availablePlayoffPositions,
      availablePlayoffPositions.length / finishingPositionsAvailable.length,
    );

    const playoffFinishingPositionRanges = finishingPositionsAvailable.map((finishingPosition, i) => {
      const finishingPositions = positionChunks[i];
      const finishingPositionRange = [
        Math.min(...(finishingPositions ?? [])),
        Math.max(...(finishingPositions ?? [])),
      ].join('-');
      return {
        finishingPosition,
        finishingPositions,
        finishingPositionRange,
      };
    });

    return {
      // positionNotPlayefOff cannot include positions not playedOff by existing playoff structures which branch from source ROUND_ROBIN
      // e.g. if finishingPosition: 1 of each RR group already feeds a playoff structure, all the position which feed that structure are
      // not available to be played off from the source ROUND_ROBIN structure.
      positionsNotPlayedOff: availablePlayoffPositions,
      playoffFinishingPositionRanges,
      finishingPositionsAvailable,
      finishingPositionsPlayedOff,
      positionsPlayedOff,
      groupCount,
      groupSize,
    };
  }

  const linkSourceRoundNumbers =
    links?.source
      ?.filter((link: DrawLink) => link.linkCondition !== FIRST_MATCHUP)
      .map((link: DrawLink) => link.source?.roundNumber) ?? [];
  const potentialFirstMatchUpRounds =
    links?.source
      ?.filter((link: DrawLink) => link.linkCondition === FIRST_MATCHUP)
      .map((link: DrawLink) => link.source?.roundNumber) ?? [];

  const sourceRoundsResult = getSourceRounds({
    excludeRoundNumbers: linkSourceRoundNumbers,
    playoffPositions,
    drawDefinition,
    structureId,
  });

  const playoffRounds = sourceRoundsResult?.playoffSourceRounds
    ? [...(sourceRoundsResult?.playoffSourceRounds ?? [])]
    : undefined;
  const playoffRoundsRanges = [...(sourceRoundsResult?.playoffRoundsRanges ?? [])];

  const { roundProfile, error } = sourceRoundsResult;
  for (const roundNumber of potentialFirstMatchUpRounds) {
    // sourceRounds will only include roundNumbers in the case of FMLC
    // because it should still be possible to generate 3-4 playoffs even if 2nd round losers lost in the 1st round
    // but 3-4 playoffs should not be possible to generate if there are not at least 2 matchUps where players COULD progress
    const link = links?.source.find((link: DrawLink) => link.source.roundNumber === roundNumber);
    const targetRoundNumber = link?.target.roundNumber;
    const targetStructureId = link?.target.structureId;
    // a TEAM matchUp's tieMatchUps share its round; only the TEAM matchUp says whether its fed side is open
    const targetRoundMatchUps = teamLevelMatchUps(matchUps).filter(
      ({ roundNumber, structureId }) => structureId === targetStructureId && roundNumber === targetRoundNumber,
    );
    const availableToProgress = targetRoundMatchUps.filter(({ sides }) =>
      sides?.find((side) => side.participantFed && !side.participantId),
    ).length;

    if (playoffRounds && availableToProgress === targetRoundMatchUps.length) {
      playoffRounds.push(roundNumber);
      const loser = roundProfile?.[roundNumber]?.finishingPositionRange?.loser;
      if (loser) {
        const minFinishingPosition = Math.min(...loser);
        const maxFinishingPosition = minFinishingPosition + availableToProgress;
        const finishingPositions = generateRange(minFinishingPosition, maxFinishingPosition);
        const roundsRange = {
          finishingPositionRange: [minFinishingPosition, maxFinishingPosition - 1].join('-'),
          finishingPositions,
          roundNumber,
        };
        playoffRoundsRanges.push(roundsRange);
      }
    }
  }

  if (playoffRounds) playoffRounds.sort(numericSort);
  playoffRoundsRanges.sort((a, b) => a.roundNumber - b.roundNumber);

  return { playoffRounds, playoffRoundsRanges, error };
}
