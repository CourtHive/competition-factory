import { tiebreakSetGames } from '@Helpers/matchUpFormatCode/setRules/tiebreakAtRules';
import { getWinningSide } from './winningSide';

import { SPACE_CHARACTER, SET_TIEBREAK_BRACKETS, SCORE_JOINER } from '@Constants/keyValueConstants';
import type { WinningSideAnalysis } from './winningSide';
import type { ScoreEntryState } from './keyValueScore';

type KeyValueSetScoreArgs = Pick<ScoreEntryState, 'lowSide' | 'scoreString'> & {
  analysis: WinningSideAnalysis;
  value: number;
};
export function keyValueSetScore({ analysis, lowSide, scoreString, value }: KeyValueSetScoreArgs) {
  const { setTo, tiebreakAt, tiebreakFormat, noTiebreak, winBy } = analysis?.setFormat ?? {};
  // a set format without a numeric setTo has no games score to produce from a numeric key
  if (typeof setTo !== 'number') return { scoreString };
  // an advantage set never opens a tiebreak and is won by two clear games (or its declared `winBy`);
  // this opened "7-6(" for a low 6 in `SET1-S:6` and completed a 4 to a 6 under `S:5WB1` (2026-10-02)
  const formatHasTiebreak = !noTiebreak && (!!tiebreakFormat || typeof tiebreakAt === 'number');
  const margin = winBy ?? 2;
  const tiebreakGames = formatHasTiebreak ? tiebreakSetGames({ setTo, tiebreakAt: tiebreakAt ?? setTo }) : undefined;
  const needsTiebreak = !!tiebreakGames && value === tiebreakGames.loser;

  // a low value past the tiebreak games is not a score the format can produce
  if (tiebreakGames && value > tiebreakGames.loser) return { scoreString };

  const highValue = getHighSetValue(setTo);
  const setScores = [value, highValue];
  if (lowSide === 2) setScores.reverse();

  const brackets = SET_TIEBREAK_BRACKETS;
  const open = brackets.split('')[0];
  const addition = setScores.join(SCORE_JOINER) + (needsTiebreak ? open : SPACE_CHARACTER);
  scoreString = (scoreString ?? '') + addition;

  const set: any = {
    side1Score: setScores[0],
    side2Score: setScores[1],
  };
  const winningSide = getWinningSide({ analysis, set });
  set.winningSide = winningSide || undefined;

  return { scoreString, set };

  function getHighSetValue(gamesTo: number) {
    if (needsTiebreak) return tiebreakGames!.winner;
    // below the tiebreak games: first to setTo, or two clear games once past setTo - 1
    if (value >= gamesTo - 1) return value + margin;
    return gamesTo;
  }
}
