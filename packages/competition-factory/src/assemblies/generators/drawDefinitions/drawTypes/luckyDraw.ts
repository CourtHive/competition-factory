import { generateMatchUpId } from '@Generators/drawDefinitions/generateMatchUpId';
import { addFinishingRounds } from '@Query/structure/addFinishingRounds';
import { buildRound } from '@Generators/drawDefinitions/buildRound';
import { discardedIds, releasePooledIds } from '@Tools/drawIdPools';
import { isConvertableInteger, isPowerOf2 } from '@Tools/math';
import { treeMatchUps } from './eliminationTree';
import { generateRange } from '@Tools/arrays';
import { ensureInt } from '@Tools/ensureInt';

/** an elimination tree's args, which a power-of-2 lucky draw is; its drawSize is read as an integer, as given */
type LuckyDrawArgs = Omit<Parameters<typeof treeMatchUps>[0], 'drawSize'> & { drawSize: number | string };

export function luckyDraw(params: LuckyDrawArgs) {
  const {
    qualifyingRoundNumber, // round at which participants qualify
    finishingPositionOffset,
    qualifyingPositions, // number of positions which qualify
    matchUpType,
    idPrefix,
    drawSize,
    isMock,
  } = params;

  if (!isConvertableInteger(drawSize) || ensureInt(drawSize) < 2) {
    return { matchUps: [], roundsCount: 0 };
  }

  if (isPowerOf2(drawSize)) return treeMatchUps({ ...params, drawSize: ensureInt(drawSize) });

  const roundProfiles = luckyRoundProfiles(drawSize);

  const firstRound = roundProfiles.shift();
  const nodes = generateRange(1, (firstRound?.participantsCount || 0) + 1).map((drawPosition) => ({
    drawPosition,
  }));

  let matchUps: any[] = [];
  let roundNumber = 1;

  ({ matchUps } = buildRound({
    roundNumber,
    matchUpType,
    idPrefix,
    matchUps,
    isMock,
    nodes,
  }));
  roundNumber++;

  let roundLimit = params.roundLimit || qualifyingRoundNumber;

  for (const roundProfile of roundProfiles) {
    const roundMatchUpsCount = roundProfile.participantsCount / 2;
    const roundPositionRange = generateRange(1, roundMatchUpsCount + 1);

    if (qualifyingPositions && roundMatchUpsCount === qualifyingPositions) {
      roundLimit = roundNumber - 1;
    }

    const roundMatchUps = roundPositionRange.map((roundPosition) => {
      const matchUpId = generateMatchUpId({
        roundPosition: roundPosition,
        roundNumber,
        idPrefix,
      });

      return {
        roundPosition,
        roundNumber,
        matchUpId,
      };
    });

    matchUps.push(...roundMatchUps);
    roundNumber++;
  }

  const roundsCount = roundNumber - 1; // because roundNumber was incremented at the end of the while loop

  // mutates `matchUps` in place and returns the same reference; the assignment was a no-op
  addFinishingRounds({
    finishingPositionOffset,
    lucky: true,
    roundsCount,
    roundLimit,
    matchUps,
  });

  if (roundLimit) {
    const kept = matchUps.filter((matchUp) => matchUp.roundNumber <= roundLimit);
    // the rounds beyond the limit are not played: their ids go back to a supplied pool
    if (kept.length < matchUps.length) releasePooledIds('matchUp', discardedIds(matchUps, kept));
    matchUps = kept;
  }

  return { matchUps, roundsCount, roundLimit };
}

export function luckyRoundProfiles(drawSize: number | string) {
  const intDrawSize = ensureInt(drawSize);
  let participantsCount = intDrawSize % 2 ? intDrawSize + 1 : intDrawSize;
  const preFeedRound = !!(Math.ceil(participantsCount / 2) % 2);
  const rounds: { participantsCount: number; preFeedRound: boolean; feedRound?: boolean }[] = [
    { participantsCount, preFeedRound },
  ];
  while (participantsCount > 2) {
    const nextRound = Math.ceil(participantsCount / 2);
    const nextIsFinal = nextRound === 1;
    const feedRound = !!(!nextIsFinal && nextRound % 2);
    participantsCount = !nextIsFinal && feedRound ? nextRound + 1 : nextRound;
    const preFeedRound = !!(participantsCount !== 2 && Math.ceil(participantsCount / 2) % 2);
    rounds.push({ participantsCount, preFeedRound, feedRound });
  }
  return rounds;
}
