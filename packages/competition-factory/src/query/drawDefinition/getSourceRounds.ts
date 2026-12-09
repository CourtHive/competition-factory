import { getFinishingPositionSourceRoundsMap } from '@Query/structure/structureUtils';
import { getStructureRoundProfile } from '@Query/structure/getStructureRoundProfile';
import { getPlayoffScopeStructureIds } from './getPlayoffScopeStructureIds';
import { requireParams } from '@Helpers/parameters/requireParams';
import { getPositionsPlayedOff } from './getPositionsPlayedOff';
import { generateRange } from '@Tools/arrays';
import { ensureInt } from '@Tools/ensureInt';
import { numericSort } from '@Tools/sorting';

// constants and types
import { DRAW_DEFINITION, STRUCTURE_ID } from '@Constants/attributeConstants';
import { ErrorType, INVALID_VALUES, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { DrawDefinition } from '@Types/tournamentTypes';
import { RoundProfile } from '@Types/factoryTypes';

type GetSourceRoundsArgs = {
  excludeRoundNumbers?: number[];
  drawDefinition: DrawDefinition;
  playoffPositions?: number[];
  structureId: string;
};

// finishingPosition => the round (an Object.keys string) whose participants finish there
type SourceRoundsMap = { [finishingPosition: string]: { roundNumber: string } };

type SourceRoundsResult = {
  playoffPositionsReturned?: number[];
  playedOffSourceRounds?: number[];
  playoffSourceRounds?: number[];
  playoffRoundsRanges?: { finishingPositionRange: string; finishingPositions: number[]; roundNumber: number }[];
  roundProfile?: RoundProfile;
  sourceRounds?: number[];
  error?: ErrorType;
  info?: unknown;
};

export function getSourceRounds({
  excludeRoundNumbers = [],
  playoffPositions = [],
  drawDefinition,
  structureId,
}: GetSourceRoundsArgs): SourceRoundsResult {
  const paramsCheck = requireParams({ drawDefinition, structureId }, [DRAW_DEFINITION, STRUCTURE_ID]);
  if (paramsCheck.error) return paramsCheck;
  if (!playoffPositions) return { error: MISSING_VALUE, info: 'missing playoffPositions' };

  // NOTE: structureIds are passed only for a QUALIFYING source, whose finishing positions live in
  // their own chain; every other source keeps the draw-wide default (see getPlayoffScopeStructureIds)
  const structureIds = getPlayoffScopeStructureIds({ drawDefinition, structureId });
  const result = getPositionsPlayedOff({ drawDefinition, structureIds });

  if (result.error) return result;
  const positionsPlayedOff = result.positionsPlayedOff;

  // filter out playoff positions which are already being played off
  const relevantPlayoffPositions = playoffPositions.filter((position) => !positionsPlayedOff.includes(position));

  // get a map of which rounds produce which finishingPositions for positions
  // which are relevant, e.g. aren't already playedoff positions in current structure
  const playoffPositionSourceRoundsMap: SourceRoundsMap | undefined = getFinishingPositionSourceRoundsMap({
    finishingPositions: relevantPlayoffPositions,
    drawDefinition,
    structureId,
  });

  // reduce the sourceRoundsMap to roundNumbers, not including excludedRoundNumbers
  const keys: SourceRoundsMap[string][] = Object.values(playoffPositionSourceRoundsMap ?? {});
  const relevantPlayoffSourceRounds = keys
    .reduce<string[]>((rounds, round) => {
      return rounds.includes(round.roundNumber) ? rounds : rounds.concat(round.roundNumber);
    }, [])
    .map((roundNumber) => ensureInt(roundNumber))
    .filter((roundNumber) => !excludeRoundNumbers.includes(roundNumber));

  // generate a map of finishingPosition: { roundNumber }
  const playedOffRoundsMap: SourceRoundsMap | undefined = getFinishingPositionSourceRoundsMap({
    finishingPositions: positionsPlayedOff,
    drawDefinition,
    structureId,
  });

  // determine which rounds produced played off positions
  const roundsMapValues = playedOffRoundsMap ? Object.values(playedOffRoundsMap) : [];
  const playedOffSourceRounds = playedOffRoundsMap
    ? roundsMapValues
        .reduce<string[]>((rounds, round) => {
          return rounds.includes(round.roundNumber) ? rounds : rounds.concat(round.roundNumber);
        }, [])
        .map((round) => ensureInt(round))
    : [];

  // available playoffSourceRounds are those relevantPlayoffSourceRounds which are not included in playoffSourceRounds
  const playoffSourceRounds = relevantPlayoffSourceRounds
    .filter((roundNumber) => !playedOffSourceRounds.includes(roundNumber))
    .sort(numericSort);

  const { roundProfile } = getStructureRoundProfile({
    drawDefinition,
    structureId,
  });

  const playoffPositionsReturned = playoffSourceRounds
    .map((round) => {
      const rangeDefinition = roundProfile?.[round].finishingPositionRange.loser;
      const [min, max] = rangeDefinition ?? [0, 0];
      return generateRange(min, (max || min) + 1);
    })
    .flat()
    .sort(numericSort);

  const rangesResult = getPlayoffRoundsRanges({ playoffSourceRounds, roundProfile });
  if (rangesResult.error) return rangesResult;
  const { playoffRoundsRanges } = rangesResult;

  const sourceRounds = [...playoffSourceRounds, ...playedOffSourceRounds];

  return {
    playoffPositionsReturned,
    playedOffSourceRounds,
    playoffRoundsRanges,
    playoffSourceRounds,
    sourceRounds,
    roundProfile,
  };
}

export function getPlayoffRoundsRanges({
  playoffSourceRounds,
  roundProfile,
}: {
  playoffSourceRounds: number[];
  // what is read of a structure's round profile: each round's loser range
  roundProfile?: { [roundNumber: number]: { finishingPositionRange?: { loser?: number[] } } };
}): {
  playoffRoundsRanges?: { finishingPositionRange: string; finishingPositions: number[]; roundNumber: number }[];
  error?: ErrorType;
  info?: string;
} {
  // a round with no loser range in the profile has no positions to play off
  const missing = playoffSourceRounds.filter(
    (roundNumber: number) => !roundProfile?.[roundNumber]?.finishingPositionRange?.loser,
  );
  if (missing.length) return { error: INVALID_VALUES, info: `No loser range for rounds ${missing.join(', ')}` };
  const playoffRoundsRanges = playoffSourceRounds.flatMap((roundNumber: number) => {
    const rangeDefinition = roundProfile?.[roundNumber]?.finishingPositionRange?.loser;
    // every round has a loser range: one without was refused above
    if (!rangeDefinition) return [];
    const [min, max] = rangeDefinition;
    const finishingPositions = generateRange(min, (max || min) + 1);
    return {
      finishingPositionRange: rangeDefinition.join('-'),
      finishingPositions,
      roundNumber,
    };
  });
  return { playoffRoundsRanges };
}
