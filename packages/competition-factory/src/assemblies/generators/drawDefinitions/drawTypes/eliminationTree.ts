import { addFinishingRounds } from '@Query/structure/addFinishingRounds';
import { buildRound } from '@Generators/drawDefinitions/buildRound';
import { discardedIds, releasePooledIds } from '@Tools/drawIdPools';
import { generateRange } from '@Tools/arrays';
import { isPowerOf2 } from '@Tools/math';

// types
import { ErrorType } from '@Constants/errorConditionConstants';
import { MatchUp } from '@Types/tournamentTypes';

type TreeMatchUpsArgs = {
  finishingPositionOffset?: number;
  finishingPositionLimit?: number;
  qualifyingRoundNumber?: number;
  qualifyingPositions?: number;
  matchUpType?: string;
  roundLimit?: number;
  idPrefix?: string;
  drawSize: number;
  isMock?: boolean;
};

type TreeMatchUpsReturn = {
  error?: ErrorType;
  info?: unknown;
  matchUps: MatchUp[];
  roundsCount: number;
  roundLimit?: number;
  drawSize?: number;
};

export function treeMatchUps({
  finishingPositionOffset,
  finishingPositionLimit, // optional - limit finishingPositionRanges
  qualifyingRoundNumber, // round at which participants qualify
  qualifyingPositions, // number of positions which qualify
  matchUpType,
  roundLimit,
  idPrefix,
  drawSize,
  isMock,
}: TreeMatchUpsArgs): TreeMatchUpsReturn {
  if (isNaN(drawSize) || drawSize < 2 || (qualifyingPositions && drawSize <= qualifyingPositions)) {
    return { matchUps: [], roundsCount: 0 };
  }

  if (qualifyingPositions && (!isPowerOf2(drawSize) || drawSize % qualifyingPositions)) {
    // if drawSize is NOT a multiple of qualifyingPositions...
    // change drawSize to a multiple of qualifyingPositions that is larger than drawSize
    let requiredDrawSize = qualifyingPositions;
    while (requiredDrawSize < drawSize) requiredDrawSize = 2 * requiredDrawSize;
    drawSize = requiredDrawSize;
  }

  const isValidQualifying =
    qualifyingPositions &&
    !(drawSize % 2) &&
    (!isNaN(qualifyingPositions) || (qualifyingRoundNumber && !isNaN(qualifyingRoundNumber))) &&
    (drawSize / qualifyingPositions === Math.round(drawSize / qualifyingPositions) ||
      (qualifyingRoundNumber && drawSize / qualifyingRoundNumber === Math.round(drawSize / qualifyingRoundNumber)));

  if (!isPowerOf2(drawSize) && !isValidQualifying) {
    return { matchUps: [], roundsCount: 0 };
  }

  const nodes = generateRange(1, drawSize + 1).map((drawPosition) => ({
    drawPosition,
  }));

  let roundNodes;
  let matchUps: MatchUp[] = [];
  let roundNumber = 1;

  ({ roundNodes, matchUps } = buildRound({
    matchUpType,
    roundNumber,
    idPrefix,
    matchUps,
    isMock,
    nodes,
  }));
  roundNumber++;

  roundLimit = roundLimit ?? qualifyingRoundNumber;

  while (roundNodes.length > 1) {
    if (qualifyingPositions && roundNodes.length === qualifyingPositions) {
      roundLimit = roundNumber - 1;
    }

    ({ roundNodes, matchUps } = buildRound({
      nodes: roundNodes,
      matchUpType,
      roundNumber,
      idPrefix,
      matchUps,
      isMock,
    }));
    roundNumber++;
  }

  const roundsCount = roundNumber - 1; // because roundNumber was incremented at the end of the while loop

  // mutates `matchUps` in place and returns the same reference, or refuses a finishingPositionLimit below a round
  const finishing = addFinishingRounds({
    finishingPositionOffset,
    finishingPositionLimit,
    roundsCount,
    roundLimit,
    matchUps,
  });
  if ('error' in finishing && finishing.error) {
    return { error: finishing.error, info: finishing.info, matchUps: [], roundsCount: 0 };
  }

  if (!roundLimit) {
    // this is the case { qualifyingPositions : 1 }
    // subtract one to account for the last ++
    roundLimit = roundNumber - 1;
  } else {
    const kept = matchUps.filter((matchUp) => roundLimit && (matchUp.roundNumber ?? 0) <= roundLimit);
    // the rounds beyond the limit are not played: their ids go back to a supplied pool
    if (kept.length < matchUps.length) releasePooledIds('matchUp', discardedIds(matchUps, kept));
    matchUps = kept;
  }

  return { drawSize, matchUps, roundsCount, roundLimit };
}
