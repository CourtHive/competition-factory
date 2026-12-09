import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { checkValidMatchTiebreak, testTiebreakEntry } from './keyValueUtilities';
import { finalSetGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { arrayIndices } from '@Tools/arrays';

import type { SetFormat } from '@Helpers/matchUpFormatCode/parse';
import type { KeyedSet } from './keyValueScore';
import {
  SCORE_JOINER,
  MATCH_TIEBREAK_JOINER,
  OPENERS,
  CLOSERS,
  OUTCOMES,
  SPACE_KEY,
  SET_TIEBREAK_BRACKETS,
  MATCH_TIEBREAK_BRACKETS,
} from '@Constants/keyValueConstants';

type ScoreAnalysisArgs = {
  matchUpFormat?: string;
  scoreString?: string;
  winningSide?: number;
  /** the key pressed */
  value: unknown;
  sets?: KeyedSet[];
};
export function getScoreAnalysis({ matchUpFormat, scoreString, winningSide, value, sets }: ScoreAnalysisArgs) {
  // a closed timed period may be level (no winningSide): segmentComplete marks it closed, as the scoring engine does
  const completedSets: number = sets?.filter((set) => set?.winningSide || set?.segmentComplete)?.length || 0;
  const setNumber = completedSets + (winningSide ? 0 : 1);

  const matchUpScoringFormat: any = matchUpFormat ? parse(matchUpFormat) : undefined;
  const isDecidingSet = finalSetGoverns(matchUpScoringFormat, setNumber, setNumber === matchUpScoringFormat?.bestOf);
  const setFormat: SetFormat = governingSetFormat(matchUpScoringFormat, setNumber, isDecidingSet) ?? {};
  const isTimedSet = setFormat?.timed;

  const finalSet = isDecidingSet && sets?.[matchUpScoringFormat?.bestOf - 1];
  const finalSetIsComplete: number | undefined = finalSet ? finalSet.winningSide : undefined;

  const { isTiebreakEntry: isSetTiebreakEntry } = testTiebreakEntry({
    brackets: SET_TIEBREAK_BRACKETS,
    scoreString,
  });
  const { isTiebreakEntry: isMatchTiebreakEntry } = testTiebreakEntry({
    brackets: MATCH_TIEBREAK_BRACKETS,
    scoreString,
  });
  const isTiebreakEntry = isSetTiebreakEntry || isMatchTiebreakEntry;

  const isTiebreakSet = !!setFormat.tiebreakSet;
  const lastScoreChar = scoreString?.[scoreString.length - 1]?.trim();
  const isNumericEnding: boolean | '' | undefined = scoreString && !isNaN(Number(lastScoreChar));

  const isIncompleteSetScore = !isTiebreakEntry && lastScoreChar === SCORE_JOINER;
  const isIncompleteSetTiebreak = isSetTiebreakEntry && !!lastScoreChar && OPENERS.includes(lastScoreChar);
  const isIncompleteMatchTiebreak = isMatchTiebreakEntry && !!lastScoreChar && OPENERS.includes(lastScoreChar);
  const isPartialMatchTiebreakValue = isMatchTiebreakEntry && lastScoreChar === MATCH_TIEBREAK_JOINER;

  const splitScore = scoreString?.split('');
  const [open] = MATCH_TIEBREAK_BRACKETS.split('');
  const matchTiebreakHasJoiner: boolean | undefined =
    splitScore &&
    Math.max(...arrayIndices(MATCH_TIEBREAK_JOINER, splitScore)) > Math.max(...arrayIndices(open, splitScore));

  const lastSetIsComplete: number | undefined = sets?.at(-1)?.winningSide;
  const isGameScoreEntry: boolean | 0 | undefined = sets?.length && !lastSetIsComplete;

  const hasOutcome = OUTCOMES.find((outcome) => (scoreString?.indexOf(outcome) ?? -1) >= 0);

  const isNumericValue = !isNaN(Number(value));

  const isSpace = value === SPACE_KEY;
  // any key may be pressed: membership is tested on the key as given
  const isCloser = (CLOSERS as readonly unknown[]).includes(value);
  const hasOpener: string | undefined = scoreString?.split('').find((char: string) => OPENERS.includes(char));

  const isInvalidMatchTiebreakValue =
    isCloser &&
    isMatchTiebreakEntry &&
    !isIncompleteMatchTiebreak &&
    (isPartialMatchTiebreakValue || !checkValidMatchTiebreak({ scoreString }));

  const isInvalidSetTiebreakValue = isSpace && isTiebreakEntry && isIncompleteSetTiebreak;
  const isTiebreakCloser = isCloser && hasOpener && isTiebreakEntry && isNumericEnding;
  const isTiebreakSetValue = isTiebreakSet && isNumericValue;

  return {
    isTiebreakSetValue,
    matchUpScoringFormat,
    setNumber,
    setFormat,
    matchTiebreakHasJoiner,
    isGameScoreEntry,
    isSpace,
    isCloser,
    isTiebreakCloser,
    isDecidingSet,
    isTiebreakSet,
    isTimedSet,
    isNumericEnding,
    isNumericValue,
    hasOpener,
    hasOutcome,
    finalSet,
    finalSetIsComplete,
    lastSetIsComplete,
    isInvalidSetTiebreakValue,
    isInvalidMatchTiebreakValue,
    isTiebreakEntry,
    isSetTiebreakEntry,
    isMatchTiebreakEntry,

    isIncompleteSetScore,
    isIncompleteSetTiebreak,
    isIncompleteMatchTiebreak,
    isPartialMatchTiebreakValue,
  };
}
