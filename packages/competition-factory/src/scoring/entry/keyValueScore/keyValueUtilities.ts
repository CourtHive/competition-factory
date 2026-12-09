import { isAggregateFormat } from '@Helpers/matchUpFormatCode/isAggregateFormat';
import { tiebreakMargin } from '@Helpers/matchUpFormatCode/formatUtilities';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { arrayIndices } from '@Tools/arrays';

import type { KeyedSet, ScoreEntryState } from './keyValueScore';

import {
  SET_TIEBREAK_BRACKETS,
  MATCH_TIEBREAK_BRACKETS,
  OUTCOMES,
  MATCH_TIEBREAK_JOINER,
  SPACE_CHARACTER,
  SCORE_JOINER,
  WINNING_STATUSES,
} from '@Constants/keyValueConstants';

export function addOutcome({
  scoreString,
  lowSide,
  outcome,
}: Pick<ScoreEntryState, 'scoreString' | 'lowSide'> & { outcome: string }) {
  ({ scoreString } = removeOutcome({ scoreString }));

  if (lowSide === 2) {
    const lastScoreCharacter = scoreString?.[scoreString.length - 1];
    const spacer = lastScoreCharacter === SPACE_CHARACTER ? '' : SPACE_CHARACTER;
    return scoreString + spacer + outcome;
  } else {
    return outcome + SPACE_CHARACTER + scoreString;
  }
}

function removeOutcome({ scoreString }: Pick<ScoreEntryState, 'scoreString'>) {
  if (!scoreString) return { scoreString: '' };

  let removed = false;

  for (const outcome of OUTCOMES) {
    const index = scoreString?.indexOf(outcome);
    if (index === 0) {
      scoreString = scoreString.slice(outcome.length + 1).trim() + SPACE_CHARACTER;
    } else if (index > 0) {
      scoreString = scoreString.slice(0, index);
    }
    if (index >= 0) removed = true;
  }

  if (!scoreString?.trim()) scoreString = '';

  return { scoreString, removed };
}
// a digit string as a number, or undefined when nothing numeric remains; 0 is a score
function parseScore(value?: string) {
  const parsed = Number.parseInt(value ?? '');
  return Number.isNaN(parsed) ? undefined : parsed;
}

type RemoveFromScoreArgs = {
  scoreString?: string;
  lowSide?: number;
  analysis: Pick<ScoreEntryState['analysis'], 'setFormat'> &
    Partial<Pick<ScoreEntryState['analysis'], 'isTimedSet' | 'isIncompleteSetScore' | 'isTiebreakEntry'>>;
  sets: KeyedSet[];
};
function processMatchTiebreakRemoval({
  newScore,
  scoreString,
  lastMatchTiebreakOpenBracketIndex,
  lastSet,
  NoAD,
  tiebreakTo,
}: {
  newScore: string;
  scoreString: string;
  lastMatchTiebreakOpenBracketIndex: number;
  lastSet: KeyedSet;
  NoAD?: boolean;
  tiebreakTo?: number;
}) {
  const opening = scoreString.slice(0, lastMatchTiebreakOpenBracketIndex + 1);
  const [priorSide1, priorSide2] = scoreString
    .slice(lastMatchTiebreakOpenBracketIndex + 1)
    .split(MATCH_TIEBREAK_JOINER)
    .map(parseScore);
  const [side1TiebreakScore, side2TiebreakScore] = newScore
    .slice(lastMatchTiebreakOpenBracketIndex + 1)
    .split(MATCH_TIEBREAK_JOINER)
    .map(parseScore);
  let matchTiebreakScores = [side1TiebreakScore, side2TiebreakScore];
  let isIncompleteScore = false;

  if (priorSide1 !== undefined && priorSide2 !== undefined && priorSide2 > priorSide1) {
    // side 2 holds the derived high score, so the entered low score for side 1 is what remains
    matchTiebreakScores = [priorSide1, undefined];
    newScore = opening + priorSide1;
  } else if (side2TiebreakScore !== undefined) {
    // side 1 holds the derived high score: it is derived again from what remains of the low score.
    // Without a match tiebreak target in the format there is nothing to derive it from, so the
    // remaining digits are kept as they stand
    if (typeof tiebreakTo === 'number' && Number.isFinite(tiebreakTo)) {
      const highScore = side2TiebreakScore + tiebreakMargin(tiebreakTo, NoAD);
      matchTiebreakScores[0] = Math.max(highScore, tiebreakTo);
    }
    newScore = opening + matchTiebreakScores.join(MATCH_TIEBREAK_JOINER);
  } else if (side1TiebreakScore === undefined) {
    newScore = scoreString.slice(0, lastMatchTiebreakOpenBracketIndex);
    isIncompleteScore = true;
  } else {
    newScore = opening + side1TiebreakScore;
  }

  lastSet.side1TiebreakScore = matchTiebreakScores[0] ?? 0;
  lastSet.side2TiebreakScore = matchTiebreakScores[1] ?? 0;

  return { newScore, isIncompleteScore };
}

type ScoreRemovalState = Pick<RemoveFromScoreArgs, 'sets' | 'analysis'> & { lastSet: KeyedSet };

function buildSetsForIncompleteScore({ lastSet, sets, analysis }: ScoreRemovalState) {
  const side1Score = lastSet.side1Score?.toString();
  if (side1Score) {
    lastSet.side1Score = parseScore(side1Score.slice(0, -1));
    if (lastSet.side1Score === undefined) lastSet.side2Score = undefined;
  }
  let newSets;
  if (analysis.isTimedSet) {
    newSets = lastSet.side1Score ? sets : (sets?.slice(0, -1) ?? []);
    newSets[sets.length - 1] = lastSet;
  } else {
    newSets = sets?.slice(0, -1) ?? [];
  }
  return newSets;
}

function buildSetsForRemainingNumbers({ lastSet, sets, analysis }: ScoreRemovalState) {
  const side2Score = lastSet.side2Score?.toString();
  const side1Score = lastSet.side1Score?.toString();
  if (!analysis.isTiebreakEntry) {
    if (lastSet.side2Score) {
      lastSet.side2Score = parseScore(side2Score?.slice(0, -1));
    } else {
      lastSet.side1Score = parseScore(side1Score?.slice(0, -1));
    }
  }
  let newSets;
  if (analysis.isTimedSet) {
    if (lastSet.side1Score) {
      newSets = sets ?? [];
      newSets[sets.length - 1] = lastSet;
    } else {
      newSets = sets?.slice(0, sets.length - 1) ?? [];
    }
  } else {
    newSets = sets ?? [];
    newSets[sets.length - 1] = lastSet;
  }

  if (newSets[newSets.length - 1]) {
    Object.assign(newSets[newSets.length - 1], { winningSide: undefined });
  }
  return newSets;
}

export function removeFromScore({ analysis, scoreString, sets }: RemoveFromScoreArgs): {
  outcomeRemoved?: boolean;
  scoreString?: string;
  sets: KeyedSet[];
} {
  let newScore, newSets;
  if (!scoreString) return { scoreString, sets };

  const { scoreString: outcomeRemoved, removed } = removeOutcome({
    scoreString,
  });
  scoreString = outcomeRemoved;
  if (removed) return { scoreString, sets, outcomeRemoved: true };

  // a timed score's joiner is a key of its own: removing it leaves side 1's score as it was
  if (analysis.isTimedSet && scoreString.endsWith(SCORE_JOINER)) {
    const lastSet = sets.at(-1);
    if (lastSet) lastSet.side2Score = undefined;
    return { scoreString: scoreString.slice(0, -1), sets };
  }

  let lastSet: KeyedSet = sets.at(-1) ?? {};
  // Looking for the last set which has some values defined
  // setValues Count determines if there are any values other than setNumber
  const setValuesCount = Object.values(lastSet).filter((f) => f !== undefined).length;
  if (lastSet.setNumber && setValuesCount === 1) {
    sets = sets.slice(0, -1);
    lastSet = sets.at(-1) ?? {};
  }
  const { tiebreakSet } = analysis.setFormat;
  const { tiebreakTo, NoAD } = tiebreakSet ?? {};

  const { isTiebreakEntry: isMatchTiebreak } = testTiebreakEntry({
    brackets: MATCH_TIEBREAK_BRACKETS,
    scoreString,
  });

  const index = lastDigitIndex(scoreString);
  if (index >= 0) {
    newScore = scoreString.slice(0, index);
    const { isTiebreakEntry: openSetTiebreak } = testTiebreakEntry({
      brackets: SET_TIEBREAK_BRACKETS,
      scoreString: newScore,
    });
    const { lastOpenBracketIndex: lastMatchTiebreakOpenBracketIndex, isTiebreakEntry: openMatchTiebreak } =
      testTiebreakEntry({
        brackets: MATCH_TIEBREAK_BRACKETS,
        scoreString: newScore,
      });
    const lastNewScoreChar = newScore?.length ? newScore[newScore.length - 1].trim() : undefined;
    const remainingNumbers = newScore && !isNaN(Number(lastNewScoreChar));
    let isIncompleteScore = analysis.isIncompleteSetScore;

    if (isMatchTiebreak && openMatchTiebreak) {
      ({ newScore, isIncompleteScore } = processMatchTiebreakRemoval({
        newScore,
        scoreString,
        lastMatchTiebreakOpenBracketIndex,
        lastSet,
        NoAD,
        tiebreakTo,
      }));
    }

    if (!newScore.length) newScore = undefined;
    if (isIncompleteScore) {
      newSets = buildSetsForIncompleteScore({ lastSet, sets, analysis });
    } else if (remainingNumbers) {
      newSets = buildSetsForRemainingNumbers({ lastSet, sets, analysis });
    } else if (openSetTiebreak) {
      newSets = sets ?? [];
      Object.assign(newSets[newSets.length - 1] ?? {}, {
        winningSide: undefined,
        side1TiebreakScore: undefined,
        side2TiebreakScore: undefined,
      });
    } else {
      if (isMatchTiebreak && !openMatchTiebreak) {
        newSets = sets?.slice(0, -1) ?? [];
      } else {
        newSets = sets;
        newSets[sets.length - 1] = lastSet;
      }
      if (!isMatchTiebreak) {
        newSets[newSets.length - 1].side2Score = 0;
        newSets[newSets.length - 1].winningSide = undefined;
      }
    }

    return { scoreString: newScore, sets: newSets };
  }

  return { scoreString, sets };
}

export function testTiebreakEntry({
  brackets = SET_TIEBREAK_BRACKETS,
  scoreString,
}: {
  brackets?: string;
  scoreString?: string;
}) {
  if (!scoreString) return {};
  const [open, close] = brackets.split('');
  const splitScore = scoreString.split('');
  const lastOpenBracketIndex = Math.max(...arrayIndices(open, splitScore));
  const lastCloseBracketIndex = Math.max(...arrayIndices(close, splitScore));
  const isTiebreakEntry = lastOpenBracketIndex > lastCloseBracketIndex;
  return { isTiebreakEntry, lastOpenBracketIndex };
}

export function checkValidMatchTiebreak({ scoreString }: { scoreString?: string }) {
  if (!scoreString) return false;
  const lastScoreChar = scoreString?.[scoreString.length - 1].trim();
  const isNumericEnding = scoreString && !isNaN(Number(lastScoreChar));

  const [open, close] = MATCH_TIEBREAK_BRACKETS.split('');
  const splitScore = scoreString.split('');
  const lastOpenBracketIndex = Math.max(...arrayIndices(open, splitScore));
  const lastCloseBracketIndex = Math.max(...arrayIndices(close, splitScore));
  const lastJoinerIndex = Math.max(...arrayIndices(MATCH_TIEBREAK_JOINER, splitScore));
  return isNumericEnding && lastOpenBracketIndex > lastCloseBracketIndex && lastJoinerIndex > lastOpenBracketIndex;
}

// -1 when there is no digit
function lastDigitIndex(str: string): number {
  return lastNumericIndex(str) ?? -1;
}

export function lastNumericIndex(str: string) {
  const arr = str.split('');
  const arrayIndices = arr.reduce((a: number[], e: string, i: number) => {
    if (e.match(/\d+/g)) a.push(i);
    return a;
  }, []);
  return arrayIndices.pop();
}

type HighTiebreakValueArgs = { lowValue?: number; NoAD?: boolean; tiebreakTo?: number };
export function getHighTiebreakValue(params?: HighTiebreakValueArgs) {
  const { lowValue = 0, NoAD = false, tiebreakTo } = params ?? {};
  // parseInt reads its argument as a string: an absent target is NaN
  const target = Number.parseInt(String(tiebreakTo));
  const winBy = tiebreakMargin(target, NoAD);
  if (lowValue + 1 >= target) {
    return lowValue + winBy;
  }
  return target;
}

type MatchUpWinnerArgs = Pick<ScoreEntryState, 'matchUpFormat' | 'matchUpStatus' | 'winningSide'> & {
  sets?: KeyedSet[];
};
export function getMatchUpWinner({ matchUpFormat, matchUpStatus, winningSide, sets }: MatchUpWinnerArgs) {
  const matchUpScoringFormat: any = matchUpFormat ? parse(matchUpFormat) : undefined;
  const { bestOf } = matchUpScoringFormat ?? {};

  let matchUpWinningSide;
  if (isAggregateFormat(matchUpScoringFormat) && matchUpScoringFormat.exactly) {
    // a leader is not a winner: the aggregate decides only once all N periods are closed, and a level total
    // names no winner (its decider is entered in the dialog). Reading bestOf, undefined here, made the goal NaN
    matchUpWinningSide = aggregateWinner(sets, matchUpScoringFormat.exactly);
  } else {
    const scoreGoal = Math.ceil(bestOf / 2);
    const sideScores = sets?.reduce(
      (scores: number[], set: KeyedSet) => {
        const { winningSide } = set;
        if (winningSide) scores[winningSide - 1]++;
        return scores;
      },
      [0, 0],
    );
    matchUpWinningSide = sideScores ? sideScores.indexOf(scoreGoal) + 1 || undefined : undefined;
  }
  if (!!matchUpStatus && WINNING_STATUSES.includes(matchUpStatus) && winningSide) {
    matchUpWinningSide = winningSide;
  }
  return { matchUpWinningSide };
}

function aggregateWinner(sets: KeyedSet[] | undefined, exactly: number): number | undefined {
  const closed = (sets ?? []).filter((set) => set.winningSide || set.segmentComplete);
  if (closed.length < exactly) return undefined;
  const [side1, side2] = closed
    .slice(0, exactly)
    .reduce(([a, b], set) => [a + (set.side1Score ?? 0), b + (set.side2Score ?? 0)], [0, 0]);
  return (side1 > side2 && 1) || (side2 > side1 && 2) || undefined;
}
