import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { withoutZeroZeroTiebreak } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { tiebreakSetGames } from '@Helpers/matchUpFormatCode/setRules/tiebreakAtRules';
import { finalSetGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { isNumeric } from '@Tools/numeric';

// constants and types
import { ErrorType, MISSING_VALUE } from '@Constants/errorConditionConstants';
import type { MatchUpStatusUnion, Set as ScoreSet } from '@Types/tournamentTypes';
import type { SetFormatStructure } from '@Types/scoring/types';
import {
  ABANDONED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  SUSPENDED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

type GenerateScoreString = {
  addOutcomeString?: boolean;
  autoComplete?: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  matchUpFormat?: string;
  winnerFirst?: boolean;
  winningSide?: number;
  setTBlast?: boolean; // when true, the tiebreak score always appears last in set score string; when false, the tiebreak score is listed in parentheses after the losing set score
  reversed?: boolean;
  sets: any;
};
export function generateScoreString(
  params: GenerateScoreString,
): string | { error?: ErrorType; info?: ErrorType | string } {
  const {
    winnerFirst = true,
    setTBlast = true,
    addOutcomeString,
    reversed = false,
    matchUpStatus,
    matchUpFormat,
    autoComplete,
    winningSide,
    sets,
  } = params;

  if (!sets) return { error: MISSING_VALUE, info: 'missing sets' };

  const parsedFormat: any = matchUpFormat && parse(matchUpFormat);
  const { bestOf } = parsedFormat ?? {};

  const scoresInSideOrder = !winnerFirst || !winningSide || winningSide === 1;
  const reverseScores = reversed || !scoresInSideOrder;

  const outcomeString = addOutcomeString ? getOutcomeString({ matchUpStatus }) : '';

  // a sorted copy: the caller's sets keep their order
  const setScores =
    inSetOrder(sets)
      .map(setString)
      .filter(Boolean) // handle situation where there are multiple empty set objects
      .join(' ') || '';

  if (!outcomeString) return setScores;
  if (winningSide === 2) return `${outcomeString} ${setScores}`;
  return `${setScores} ${outcomeString}`;

  function setString(set: ScoreSet) {
    // a 0-0 pair is no points, so it is never printed as `(0)` — the record it would describe has dropped it
    const currentSet = withoutZeroZeroTiebreak(set);
    const isFinalSet = finalSetGoverns(parsedFormat, currentSet.setNumber, !!bestOf && currentSet.setNumber === bestOf);
    const format = governingSetFormat(parsedFormat, currentSet.setNumber, isFinalSet);
    const hasGameScores = (set: Pick<ScoreSet, 'side1Score' | 'side2Score'>) =>
      isNumeric(set?.side1Score) || isNumeric(set?.side2Score);
    const hasTiebreakScores = (set: Pick<ScoreSet, 'side1TiebreakScore' | 'side2TiebreakScore'>) =>
      isNumeric(set?.side1TiebreakScore) || isNumeric(set?.side2TiebreakScore);

    const tbscores = hasTiebreakScores(currentSet);
    const isTiebreakSet = format?.tiebreakSet || (!hasGameScores(currentSet) && tbscores);

    const { side1Score, side2Score, side1TiebreakScore, side2TiebreakScore } = currentSet;

    const t1 = side1TiebreakScore || (isNumeric(side1TiebreakScore) || (tbscores && autoComplete) ? 0 : '');
    const t2 = side2TiebreakScore || (isNumeric(side2TiebreakScore) || (tbscores && autoComplete) ? 0 : '');

    if (isTiebreakSet) {
      // For tiebreak-only sets (TB10), check if scores are in side1Score/side2Score or tiebreak scores
      // If game scores exist and no tiebreak scores, use game scores (these are actually tiebreak points)
      const useGameScores = hasGameScores(currentSet) && !tbscores;
      const score1 = useGameScores ? side1Score : t1;
      const score2 = useGameScores ? side2Score : t2;
      const tiebreakScore = reverseScores ? [score2, score1] : [score1, score2];
      return `[${tiebreakScore.join('-')}]`;
    }

    // A tiebreak IN PLAY: games level at the tiebreak, its points so far on the set as the game in play's
    const live = livePoints(currentSet, format);
    if (live) {
      const games = reverseScores ? [side2Score, side1Score] : [side1Score, side2Score];
      const points = reverseScores ? [live[1], live[0]] : live;
      return `${games.join('-')} (${points.join('-')})`;
    }

    // the low tiebreak score is printed only when it is known: both sides recorded, or only the set loser's side.
    // With only the set winner's side recorded (and no autoComplete) the low score is unknown and nothing is printed.
    const { lowTiebreakScore, lowTiebreakSide } = lowTiebreak({ t1, t2, side1Score, side2Score });
    const tiebreak = lowTiebreakScore === '' ? '' : `(${lowTiebreakScore})`;

    const s1 = side1Score || (isNumeric(side1Score) || autoComplete ? 0 : '');
    const s2 = side2Score || (isNumeric(side2Score) || autoComplete ? 0 : '');

    const includeTiebreak = (sideNumber: 1 | 2) => (!setTBlast && lowTiebreakSide === sideNumber ? tiebreak : '');
    const ss1 = `${s1}${includeTiebreak(1)}`;
    const ss2 = `${s2}${includeTiebreak(2)}`;

    const tbLast = setTBlast && tbscores && lowTiebreakScore !== '' ? `(${lowTiebreakScore})` : '';
    let scoreString = reverseScores ? `${[ss2, ss1].join('-')}${tbLast}` : `${[ss1, ss2].join('-')}${tbLast}`;

    if (['-', ' '].includes(scoreString)) scoreString = '';
    return scoreString;
  }
}

/**
 * The points of a tiebreak IN PLAY, or `undefined`: a set standing level where its format plays the tiebreak (6-6 in a
 * set to six, 5-5 at `@5`), with both sides' points so far recorded as the set's point scores — as the scoring kernel
 * keeps them until the tiebreak is won and the set becomes 7-6. They print beside the games, `6-6 (3-2)`, because a
 * level set with no points shown reads as a set not yet at its tiebreak. Point scores anywhere else are a game in
 * play, which a score string does not show.
 */
function livePoints(set: ScoreSet, format?: SetFormatStructure): [number, number] | undefined {
  const { side1Score, side2Score, side1PointScore, side2PointScore } = set;
  if (!isNumeric(side1Score) || side1Score !== side2Score) return undefined;
  if (!isNumeric(side1PointScore) || !isNumeric(side2PointScore)) return undefined;
  if (!format?.tiebreakFormat || format.timed) return undefined;
  const { setTo, tiebreakAt, noTiebreak } = format;
  const games = tiebreakSetGames({
    setTo,
    noTiebreak,
    tiebreakAt: typeof tiebreakAt === 'number' ? tiebreakAt : undefined,
  });
  if (games?.loser !== side1Score) return undefined;
  return [Number(side1PointScore), Number(side2PointScore)];
}

function getOutcomeString({ matchUpStatus }: { matchUpStatus?: MatchUpStatusUnion }) {
  const outcomeStrings: Partial<Record<MatchUpStatusUnion, string>> = {
    [RETIRED]: 'RET',
    [WALKOVER]: 'WO',
    [DOUBLE_DEFAULT]: 'DF/DF',
    [DOUBLE_WALKOVER]: 'WO/WO',
    [SUSPENDED]: 'SUS',
    [ABANDONED]: 'ABN',
    [DEFAULTED]: 'DEF',
    [DEAD_RUBBER]: 'DR',
  };

  return (matchUpStatus && outcomeStrings[matchUpStatus]) || '';
}

// sets in setNumber order; an unnumbered set is taken as the set its position names, so the comparison stays consistent
function inSetOrder<S extends { setNumber?: number }>(sets?: S[]): S[] {
  return (sets ?? [])
    .map((set, index) => ({ set, key: set?.setNumber ?? index + 1, index }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map(({ set }) => set);
}

function lowTiebreak({
  t1,
  t2,
  side1Score,
  side2Score,
}: {
  t1: number | '';
  t2: number | '';
  side1Score?: number;
  side2Score?: number;
}): { lowTiebreakScore: number | ''; lowTiebreakSide: 1 | 2 } {
  // '' is how an unknown side is written above; isNumeric would accept it
  const known1 = t1 !== '' && isNumeric(t1);
  const known2 = t2 !== '' && isNumeric(t2);
  if (known1 && known2) {
    const lowTiebreakScore = Math.min(Number(t1), Number(t2));
    return { lowTiebreakScore, lowTiebreakSide: lowTiebreakScore === Number(t1) ? 1 : 2 };
  }
  const games1 = side1Score ?? 0;
  const games2 = side2Score ?? 0;
  if (known1 && games1 < games2) return { lowTiebreakScore: Number(t1), lowTiebreakSide: 1 };
  if (known2 && games2 < games1) return { lowTiebreakScore: Number(t2), lowTiebreakSide: 2 };
  return { lowTiebreakScore: '', lowTiebreakSide: 1 };
}
