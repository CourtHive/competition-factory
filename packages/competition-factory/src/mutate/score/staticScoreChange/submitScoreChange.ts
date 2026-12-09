import type { AnalyzeMatchUpArgs } from '@Query/matchUp/analyzeMatchUp';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { analyzeSet } from '@Query/matchUp/analyzeSet';

// constants and types
import type { Set as ScoreSet } from '@Types/tournamentTypes';
import {
  MISSING_MATCHUP,
  MISSING_SET_NUMBER,
  MISSING_SIDE_NUMBER,
  INVALID_SIDE_NUMBER,
  MISSING_VALUE,
  INVALID_SET_NUMBER,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';

/**
 * Work in progress: utility for scoring dialogs to submit score change
 */
type SubmitScoreChangeArgs = AnalyzeMatchUpArgs & { value?: number | string; isGameValue?: boolean };

export function submitScoreChange(params?: SubmitScoreChangeArgs) {
  const { matchUp, sideNumber, setNumber, value } = params ?? {};

  if (!matchUp) {
    return { result: false, error: MISSING_MATCHUP };
  }
  if (!sideNumber) {
    return { result: false, error: MISSING_SIDE_NUMBER };
  }
  if (!setNumber) {
    return { result: false, error: MISSING_SET_NUMBER };
  }
  // 0 is a score: only an absent (or empty) value is missing
  if (value === undefined || value === null || value === '') {
    return { result: false, error: MISSING_VALUE };
  }
  // a set's game and tiebreak scores are numbers; only a game's point score may be a string ('30', 'A')
  if (!params?.isGameValue && typeof value !== 'number') {
    return { result: false, error: INVALID_VALUES };
  }

  const analysis = analyzeMatchUp(params);

  if (!analysis.isValidSideNumber) return { result: false, error: INVALID_SIDE_NUMBER };

  const { modifiedSet, isValidSet, winnerChanged } = getModifiedSet({
    ...params,
    matchUp,
    sideNumber,
    setNumber,
    value,
  });
  if (!isValidSet) return { result: false, error: INVALID_SET_NUMBER };

  if (winnerChanged) {
    if (analysis.isLastSetWithValues) {
      pushGlobalLog({ method: 'submitScoreChange', stage: 'valid set modification', modifiedSet });
    } else {
      pushGlobalLog({ method: 'submitScoreChange', stage: 'not the last set with values' });
      pushGlobalLog({ method: 'submitScoreChange', stage: 'winner changed; subsequent sets must be removed' });
    }
  }

  return { result: true, modifiedSet };
}

// submitScoreChange has checked these: a matchUp, a side and a set are named, and the value is present
type ModifiedSetArgs = SubmitScoreChangeArgs & {
  matchUp: NonNullable<AnalyzeMatchUpArgs['matchUp']>;
  value: number | string;
  sideNumber: number;
  setNumber: number;
};

function getModifiedSet(params: ModifiedSetArgs) {
  const { matchUp, sideNumber, setNumber, isTiebreakValue, isGameValue, value } = params;
  let { matchUpFormat } = params;
  const analysis = analyzeMatchUp(params);

  // sets are optional on a score record
  const setObject = matchUp.score?.sets?.find((set) => set.setNumber === setNumber);
  // the change is made to a copy: the supplied set is left as it was, whether the change is accepted or refused
  const modifiedSet: ScoreSet = setObject ? { ...setObject } : { setNumber };
  // a game or tiebreak score: submitScoreChange refuses one that is not a number
  const score = typeof value === 'number' ? value : undefined;

  if (isTiebreakValue) {
    if (!analysis.expectTimedSet) {
      if (sideNumber === 1) {
        modifiedSet.side1TiebreakScore = score;
      } else if (sideNumber === 2) {
        modifiedSet.side2TiebreakScore = score;
      }
    }
  } else if (isGameValue) {
    if (sideNumber === 1) {
      modifiedSet.side1PointScore = value;
    } else if (sideNumber === 2) {
      modifiedSet.side2PointScore = value;
    }
  } else if (sideNumber === 1) {
    modifiedSet.side1Score = score;
  } else if (sideNumber === 2) {
    modifiedSet.side2Score = score;
  }

  matchUpFormat = matchUpFormat || matchUp.matchUpFormat;
  // a matchUp with no format of its own or given has none to read (parse finds none in an absent code either)
  const matchUpScoringFormat = matchUpFormat ? parse(matchUpFormat) : undefined;
  let modifiedSetAnalysis = analyzeSet({
    setObject: modifiedSet,
    matchUpScoringFormat,
  });

  modifiedSet.winningSide = modifiedSetAnalysis.winningSide;

  const { isValidSet } = modifiedSetAnalysis;
  if (!isValidSet) {
    // check modifications which might make it a valid set
    const { hasTiebreakCondition, sideTiebreakScoresCount } = modifiedSetAnalysis;

    if (hasTiebreakCondition && sideTiebreakScoresCount) {
      modifiedSet.side1TiebreakScore = undefined;
      modifiedSet.side2TiebreakScore = undefined;
      modifiedSet.winningSide = undefined;

      const attemptedModificationAnalysis = analyzeSet({
        setObject: modifiedSet,
        matchUpScoringFormat,
      });

      if (attemptedModificationAnalysis.isValidSet) {
        modifiedSet.winningSide = attemptedModificationAnalysis.winningSide;
        const winnerChanged = setObject?.winningSide !== modifiedSet.winningSide;
        modifiedSetAnalysis = attemptedModificationAnalysis;
        return {
          modifiedSet,
          isValidSet: true,
          winnerChanged,
          modifiedSetAnalysis,
        };
      }
    }
  }

  const winnerChanged = setObject?.winningSide !== modifiedSet.winningSide;

  return { modifiedSet, isValidSet, winnerChanged, modifiedSetAnalysis };
}
