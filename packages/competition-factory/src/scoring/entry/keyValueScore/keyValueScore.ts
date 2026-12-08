import { hasNumberedSetSection, INVALID_NUMBERED_FORMAT } from '@Helpers/matchUpFormatCode/numberedSets';
import { getMatchUpWinner, removeFromScore, getHighTiebreakValue } from './keyValueUtilities';
import { getLeadingSide } from '@Helpers/matchUpFormatCode/setRules/setCompletion';
import { processIncompleteSetScore } from './processIncompleteSetScore';
import { keyValueTimedSetScore } from './keyValueTimedSetScore';
import { devLog } from '@Tools/runtime';
import { processTiebreakSet } from './processTiebreakSet';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { keyValueSetScore } from './keyValueSetScore';
import { getScoreAnalysis } from './scoreAnalysis';
import { processOutcome } from './processOutcome';
import { getWinningSide } from './winningSide';
import { arrayIndices } from '@Tools/arrays';
import { ensureInt } from '@Tools/ensureInt';

// Constants
import { IN_PROGRESS, INCOMPLETE, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion, Score, Set as SetType } from '@Types/tournamentTypes';
import {
  SET_TIEBREAK_BRACKETS,
  MATCH_TIEBREAK_BRACKETS,
  SPACE_CHARACTER,
  BACKSPACE,
  OUTCOMEKEYS,
  OUTCOME_COMPLETE,
  VALID_VALUE_KEYS,
  SCORE_JOINER,
  MATCH_TIEBREAK_JOINER,
  ALTERNATE_JOINERS,
  ZERO,
  CLOSERS,
  SPACE_KEY,
  STATUS_SUSPENDED,
  STATUS_IN_PROGRESS,
  STATUS_ABANDONED,
} from '@Constants/keyValueConstants';

const VALID_VALUE_KEY_LIST = VALID_VALUE_KEYS.split(',');

type KeyedMatchUp = Pick<
  KeyValueScoreArgs,
  'scoreString' | 'sets' | 'winningSide' | 'matchUpStatus' | 'matchUpFormat'
> & {
  score?: Pick<Score, 'scoreStringSide1' | 'sets'>;
};

export function keyValueMatchUpScore(
  params: Pick<KeyValueScoreArgs, 'value' | 'auto' | 'checkFormat' | 'shiftFirst' | 'lowSide' | 'matchUpFormat'> & {
    matchUp: KeyedMatchUp;
  },
) {
  const { auto, checkFormat, shiftFirst, lowSide, value, matchUp } = params;
  const { score, winningSide, matchUpStatus, matchUpFormat } = matchUp;
  const scoreString = matchUp.scoreString || score?.scoreStringSide1;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a falsy legacy sets value falls back to the score
  const sets = matchUp.sets || score?.sets;
  const result = keyValueScore({
    scoreString,
    sets,
    winningSide,
    matchUpStatus,
    matchUpFormat,
    lowSide,
    value,
    shiftFirst,
    auto,
    checkFormat,
  });

  let updatedMatchUp;
  if (result?.updated) {
    const { sets, scoreString, winningSide, matchUpStatus } = result;
    updatedMatchUp = {
      ...matchUp,
      sets, // required for present test suites
      scoreString, // required for present test suites
      winningSide,
      matchUpStatus,
      score: { sets, scoreStringSide1: scoreString },
    };
  }
  return {
    updated: result.updated,
    info: result.info,
    matchUp: updatedMatchUp || matchUp,
  };
}

function handleOutcomeKey({
  analysis,
  lowSide,
  sets,
  scoreString,
  matchUpStatus,
  winningSide,
  value,
}: ScoreEntryState & { value: unknown }) {
  let info, updated;
  if (analysis.finalSetIsComplete || winningSide) {
    info = 'final set is already complete';
  } else if (!analysis.isTiebreakEntry && !analysis.isIncompleteSetScore) {
    ({ sets, scoreString, matchUpStatus, winningSide, updated } = processOutcome({
      lowSide,
      sets,
      scoreString,
      matchUpStatus,
      winningSide,
      value,
    }));
  } else if (analysis.isTiebreakEntry || analysis.isIncompleteSetScore) {
    info = 'incomplete set scoreString or tiebreak entry';
  } else {
    devLog?.({ method: 'keyValueScore', issue: 'unhandled case', value });
  }
  return { info, sets, scoreString, matchUpStatus, winningSide, updated };
}

function handleBackspace({
  analysis,
  scoreString,
  sets,
  lowSide,
}: Pick<ScoreEntryState, 'analysis' | 'scoreString' | 'sets' | 'lowSide'>) {
  ({ scoreString, sets } = removeFromScore({
    analysis,
    scoreString,
    sets,
    lowSide,
  }));
  if (!scoreString) sets = [];
  return { scoreString, sets, updated: true, matchUpStatus: undefined, winningSide: undefined };
}

function handleScoreJoiner({
  analysis,
  scoreString,
  sets,
  lowSide,
}: Pick<ScoreEntryState, 'analysis' | 'scoreString' | 'sets' | 'lowSide'>) {
  let updated, matchUpStatus;
  if (!analysis.isSetTiebreakEntry || (analysis.isSetTiebreakEntry && !analysis.isNumericEnding)) {
    updated = true;
    ({ scoreString, sets } = removeFromScore({
      analysis,
      scoreString,
      sets,
      lowSide,
    }));
    matchUpStatus = undefined;
  }
  return { scoreString, sets, updated, matchUpStatus };
}

function handleMatchTiebreakJoiner({ analysis, scoreString }: Pick<ScoreEntryState, 'analysis' | 'scoreString'>) {
  let info, updated;
  if (analysis.matchTiebreakHasJoiner) {
    info = 'existing joiner';
  } else if (analysis.isNumericEnding) {
    updated = true;
    scoreString += MATCH_TIEBREAK_JOINER;
  }
  return { info, scoreString, updated };
}

function handleTiebreakCloser({
  analysis,
  scoreString,
  sets,
}: Pick<ScoreEntryState, 'analysis' | 'sets' | 'scoreString'>) {
  const brackets = analysis.isSetTiebreakEntry ? SET_TIEBREAK_BRACKETS : MATCH_TIEBREAK_BRACKETS;
  const close = brackets.split('').reverse()[0];
  const open = brackets.split('')[0];
  const set = sets[sets.length - 1];

  const { tiebreakFormat } = analysis.setFormat;
  const { tiebreakTo, NoAD } = tiebreakFormat ?? {};
  const leadingSide = getLeadingSide({ set });

  if (!analysis.isTiebreakSet) {
    const lowTiebreakScore = Number.parseInt(scoreString!.split(open).reverse()[0]);
    const highTiebreakScore = getHighTiebreakValue({
      lowValue: lowTiebreakScore,
      tiebreakTo,
      NoAD,
    });
    if (leadingSide === 1) {
      set.side1TiebreakScore = highTiebreakScore;
      set.side2TiebreakScore = lowTiebreakScore;
    } else {
      set.side1TiebreakScore = lowTiebreakScore;
      set.side2TiebreakScore = highTiebreakScore;
    }
  }

  scoreString = (scoreString || '') + close;
  if (!analysis.isDecidingSet) scoreString += SPACE_CHARACTER;

  const closerWinningSide = getWinningSide({ analysis, set });
  set.winningSide = closerWinningSide || undefined;

  return { scoreString, sets, updated: true };
}

function handleSetTiebreakEntry({
  analysis,
  scoreString,
  value,
}: Pick<ScoreEntryState, 'analysis' | 'scoreString'> & { value: unknown }) {
  let info, updated;
  const [open] = SET_TIEBREAK_BRACKETS.split('');
  const lastOpenBracketIndex = Math.max(...arrayIndices(open, scoreString!.split('')));
  const tiebreakValue = scoreString!.slice(lastOpenBracketIndex + 1);
  const hasZeroStart = tiebreakValue && ensureInt(tiebreakValue) === ZERO;
  const newTiebreakValue = ensureInt(tiebreakValue ? tiebreakValue + value : value);

  const { tiebreakFormat } = analysis.setFormat;
  const { tiebreakTo, NoAD } = tiebreakFormat ?? {};

  if (!hasZeroStart && tiebreakValue.length < 2) {
    if (NoAD && newTiebreakValue > tiebreakTo! - 1) {
      info = 'invalid low value for NoAD tiebreak';
    } else {
      updated = true;
      scoreString = (scoreString || '') + value;
    }
  } else {
    info = hasZeroStart ? 'tiebreak begins with zero' : 'tiebreak digit limit';
  }
  return { info, scoreString, updated };
}

function handleNewSet({
  analysis,
  lowSide,
  scoreString,
  sets,
  value,
}: Pick<ScoreEntryState, 'analysis' | 'sets' | 'lowSide' | 'scoreString'> & { value: unknown }) {
  const { scoreString: newScore, set } = keyValueSetScore({
    analysis,
    lowSide,
    scoreString,
    value: ensureInt(value),
  });
  if (set) set.setNumber = sets?.length + 1 || 1;
  sets = sets?.concat(set).filter(Boolean) || [set];
  scoreString = newScore || undefined;
  return { scoreString, sets, updated: true };
}

function finalizeUpdatedScore({
  sets,
  winningSide,
  matchUpStatus,
  matchUpFormat,
  scoreString,
  info,
}: Pick<ScoreEntryState, 'sets' | 'winningSide' | 'matchUpStatus' | 'matchUpFormat' | 'scoreString' | 'info'>) {
  sets = sets?.filter(Boolean);
  const { matchUpWinningSide } = getMatchUpWinner({
    sets,
    winningSide,
    matchUpStatus,
    matchUpFormat,
  });
  winningSide = matchUpWinningSide;
  if (matchUpWinningSide && (!matchUpStatus || [TO_BE_PLAYED, INCOMPLETE, IN_PROGRESS].includes(matchUpStatus))) {
    matchUpStatus = OUTCOME_COMPLETE;
    // drops the empty placeholder after the last set; a closed 0-0 timed period is played, not empty
    sets = sets.filter((set) => {
      const { side1Score, side2Score, side1TiebreakScore, side2TiebreakScore, segmentComplete } = set;
      return segmentComplete || side1Score || side2Score || side1TiebreakScore || side2TiebreakScore;
    });
  } else if (
    scoreString &&
    !winningSide &&
    !([STATUS_SUSPENDED, STATUS_ABANDONED, STATUS_IN_PROGRESS] as readonly (string | undefined)[]).includes(
      matchUpStatus,
    )
  ) {
    matchUpStatus = undefined;
  }
  return { updated: true, scoreString, sets, winningSide, matchUpStatus, info };
}

type KeyValueScoreArgs = {
  /** the key pressed; a key that is not a score key is refused with `info: 'invalid key'` */
  value: unknown;
  matchUpFormat?: string;
  /** '' reads as no status */
  matchUpStatus?: MatchUpStatusUnion | '';
  winningSide?: number;
  scoreString?: string;
  /** the side that a plain key scores for, 1 or 2 */
  lowSide?: number;
  shiftFirst?: boolean;
  sets?: SetType[];
  auto?: boolean;
  /** accepted and not read */
  checkFormat?: unknown;
};

export type KeyedSet = SetType & { segmentComplete?: boolean };
export type ScoreEntryState = Pick<KeyValueScoreArgs, 'scoreString' | 'winningSide' | 'matchUpFormat' | 'auto'> & {
  matchUpStatus?: KeyValueScoreArgs['matchUpStatus'];
  analysis: Omit<ReturnType<typeof getScoreAnalysis>, 'matchUpScoringFormat'> & {
    matchUpScoringFormat?: ReturnType<typeof parse>;
  };
  sets: KeyedSet[];
  lowSide: number;
  info?: string;
};

type KeyValueScoreResult = {
  updated: boolean;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  scoreString?: string;
  sets?: SetType[];
  info?: string;
};

/** what the branches return: a declined key may leave `updated` unset, and a caller's empty status passes through */
type BranchKeyValueScoreResult = Omit<KeyValueScoreResult, 'matchUpStatus' | 'updated'> & { updated?: boolean } & Pick<
    KeyValueScoreArgs,
    'matchUpStatus'
  >;

/**
 * shiftFirst indicates that SHIFT key refers to first opponent, rather than second. Every result says whether the key
 * changed the score, and carries a matchUp status only when there is one: a caller's empty status is no status.
 */
export function keyValueScore(params: KeyValueScoreArgs): KeyValueScoreResult {
  const { updated, matchUpStatus, ...result } = enterKey(params);
  return { ...result, updated: !!updated, ...(matchUpStatus && { matchUpStatus }) };
}

function enterKey(params: KeyValueScoreArgs): BranchKeyValueScoreResult {
  let { lowSide = 1, value } = params;
  let { scoreString, sets = [], winningSide, matchUpStatus } = params;
  const { matchUpFormat, shiftFirst, auto = true } = params;

  // a key must be one of the listed keys: testing the joined list as a string accepted fragments such as "hift"
  if (!VALID_VALUE_KEY_LIST.includes(String(value))) {
    return { updated: false, info: 'invalid key' };
  }
  // overtime and a shootout are entered in the dialog only: keyed entry has no phase for a period
  // and no tally for a shootout
  const parsedFormat = matchUpFormat ? parse(matchUpFormat) : undefined;
  if (!parsedFormat && hasNumberedSetSection(matchUpFormat)) return { updated: false, info: INVALID_NUMBERED_FORMAT };
  // Timed keyed entry has no input for the two independent tiebreak totals at expiry.
  if (
    parsedFormat?.numberedSetFormats &&
    [parsedFormat.setFormat, ...Object.values(parsedFormat.numberedSetFormats), parsedFormat.finalSetFormat].some(
      (segment) => segment?.timed,
    )
  )
    return { updated: false, info: 'Use the score dialog for numbered formats with timed sets' };
  if (parsedFormat?.overtimeFormat || parsedFormat?.finalSetFormat?.shootout) {
    return { updated: false, info: 'overtime and shootout formats are scored in the score dialog' };
  }

  if (shiftFirst) lowSide = 3 - lowSide;
  const isShifted = (shiftFirst && lowSide === 2) || (!shiftFirst && lowSide === 1);

  const { matchUpWinningSide } = getMatchUpWinner({ sets, winningSide, matchUpStatus, matchUpFormat });
  winningSide = matchUpWinningSide;

  const analysis = getScoreAnalysis({ value, winningSide, scoreString, sets, matchUpFormat });

  ({ value, scoreString } = normalizeValueAndScore({ analysis, value, scoreString, isShifted }));

  const branchResult = processBranch({
    analysis,
    lowSide,
    sets,
    scoreString,
    matchUpStatus,
    winningSide,
    value,
    auto,
  });

  if (branchResult.earlyReturn) {
    return { updated: branchResult.updated, info: branchResult.info };
  }

  ({ sets, scoreString, matchUpStatus, winningSide } = branchResult);
  const { updated, info } = branchResult;

  if (updated) {
    return finalizeUpdatedScore({ sets, winningSide, matchUpStatus, matchUpFormat, scoreString, info });
  }

  return { updated, scoreString, sets, winningSide, matchUpStatus, info };
}

function normalizeValueAndScore({
  analysis,
  value,
  scoreString,
  isShifted,
}: Pick<ScoreEntryState, 'analysis' | 'scoreString'> & { value: unknown; isShifted: boolean }) {
  let normalizedValue = value;
  let normalizedScore = scoreString;

  if ((ALTERNATE_JOINERS as readonly unknown[]).includes(normalizedValue)) normalizedValue = SCORE_JOINER;
  if (
    analysis.hasOpener &&
    analysis.isTiebreakEntry &&
    !analysis.isTiebreakSet &&
    isShifted &&
    ensureInt(normalizedValue) === 0
  ) {
    analysis.isTiebreakCloser = true;
  }

  if ((CLOSERS as readonly unknown[]).includes(normalizedValue) && analysis.hasOpener) {
    normalizedValue = '';
  }
  if ((CLOSERS as readonly unknown[]).includes(normalizedValue)) {
    normalizedValue = SPACE_KEY;
  }

  if (analysis.lastSetIsComplete) {
    const finalCharacter = normalizedScore?.length && normalizedScore.at(-1);
    if (normalizedScore && finalCharacter !== ' ') {
      normalizedScore += ' ';
    }
  }

  return { value: normalizedValue, scoreString: normalizedScore };
}

function processBranch({
  analysis,
  lowSide,
  sets,
  scoreString,
  matchUpStatus,
  winningSide,
  value,
  auto,
}: ScoreEntryState & { value: unknown }) {
  let info, updated;
  let resultSets = sets;
  let resultScore = scoreString;
  let resultStatus = matchUpStatus;
  let resultWinner = winningSide;

  if (analysis.isTimedSet) {
    ({
      info,
      sets: resultSets,
      scoreString: resultScore,
      updated,
      matchUpStatus: resultStatus,
      winningSide: resultWinner,
    } = keyValueTimedSetScore({
      analysis,
      lowSide,
      scoreString,
      sets,
      matchUpStatus,
      winningSide,
      value,
    }));
  } else if ((OUTCOMEKEYS as readonly unknown[]).includes(value)) {
    ({
      info,
      sets: resultSets,
      scoreString: resultScore,
      matchUpStatus: resultStatus,
      winningSide: resultWinner,
      updated,
    } = handleOutcomeKey({
      analysis,
      lowSide,
      sets,
      scoreString,
      matchUpStatus,
      winningSide,
      value,
    }));
  } else if (value === BACKSPACE) {
    ({
      scoreString: resultScore,
      sets: resultSets,
      updated,
      matchUpStatus: resultStatus,
      winningSide: resultWinner,
    } = handleBackspace({
      analysis,
      scoreString,
      sets,
      lowSide,
    }));
  } else if (analysis.hasOutcome) {
    info = 'has outcome';
  } else if (value === SCORE_JOINER && !analysis.isMatchTiebreakEntry) {
    ({
      scoreString: resultScore,
      sets: resultSets,
      updated,
      matchUpStatus: resultStatus,
    } = handleScoreJoiner({
      analysis,
      scoreString,
      sets,
      lowSide,
    }));
  } else if (value === MATCH_TIEBREAK_JOINER && analysis.isMatchTiebreakEntry && !analysis.isSetTiebreakEntry) {
    ({ info, scoreString: resultScore, updated } = handleMatchTiebreakJoiner({ analysis, scoreString }));
  } else if (([SCORE_JOINER, MATCH_TIEBREAK_JOINER] as readonly unknown[]).includes(value)) {
    info = 'invalid location for joiner';
  } else if (winningSide) {
    return { earlyReturn: true as const, updated: false, info: 'matchUp is complete' };
  } else {
    ({
      info,
      updated,
      sets: resultSets,
      scoreString: resultScore,
    } = processRemainingBranches({
      analysis,
      auto,
      lowSide,
      scoreString,
      sets,
      value,
    }));
  }

  return {
    info,
    updated,
    sets: resultSets,
    scoreString: resultScore,
    matchUpStatus: resultStatus,
    winningSide: resultWinner,
  };
}

function processRemainingBranches({
  analysis,
  auto,
  lowSide,
  scoreString,
  sets,
  value,
}: Pick<ScoreEntryState, 'analysis' | 'sets' | 'scoreString' | 'auto' | 'lowSide'> & { value: unknown }) {
  let info, updated;
  let resultSets = sets;
  let resultScore = scoreString;

  if (analysis.isIncompleteSetScore) {
    if (analysis.isNumericValue) {
      ({
        sets: resultSets,
        scoreString: resultScore,
        updated,
      } = processIncompleteSetScore({
        analysis,
        scoreString,
        sets,
        value,
      }));
    }
  } else if (analysis.isInvalidMatchTiebreakValue) {
    info = 'invalid matchUp tiebreak character';
  } else if (analysis.isInvalidSetTiebreakValue) {
    info = 'invalid set tiebreak character';
  } else if (analysis.isTiebreakCloser) {
    ({ scoreString: resultScore, sets: resultSets, updated } = handleTiebreakCloser({ analysis, scoreString, sets }));
  } else if (analysis.isTiebreakSetValue) {
    ({
      info,
      scoreString: resultScore,
      sets: resultSets,
      updated,
    } = processTiebreakSet({
      analysis,
      auto,
      lowSide,
      scoreString,
      sets,
      value,
    }));
  } else if (analysis.isSetTiebreakEntry) {
    ({ info, scoreString: resultScore, updated } = handleSetTiebreakEntry({ analysis, scoreString, value }));
  } else if (analysis.isCloser) {
    info = `invalid key: ${value}`;
  } else if (analysis.isGameScoreEntry) {
    info = 'game scoreString entry';
  } else if (analysis.lastSetIsComplete || !sets.length) {
    ({
      scoreString: resultScore,
      sets: resultSets,
      updated,
    } = handleNewSet({ analysis, lowSide, scoreString, sets, value }));
  } else {
    devLog?.({ method: 'keyValueScore', error: 'unknown outcome' });
  }

  return { info, updated, sets: resultSets, scoreString: resultScore };
}
