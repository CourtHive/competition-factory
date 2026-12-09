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
export function submitScoreChange(params?: AnalyzeMatchUpArgs & { value?: number | string; isGameValue?: boolean }) {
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

  const { modifiedSet, isValidSet, winnerChanged } = getModifiedSet(params);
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

function getModifiedSet(params) {
  const { matchUp, sideNumber, setNumber, isTiebreakValue, isGameValue, value } = params ?? {};
  let { matchUpFormat } = params ?? {};
  const analysis = analyzeMatchUp(params);

  // sets are optional on a score record
  const setObject = matchUp?.score?.sets?.find((set: ScoreSet) => set.setNumber === setNumber);
  // the change is made to a copy: the supplied set is left as it was, whether the change is accepted or refused
  const modifiedSet = setObject ? { ...setObject } : { setNumber };

  if (isTiebreakValue) {
    if (!analysis.expectTimedSet) {
      if (sideNumber === 1) {
        modifiedSet.side1TiebreakScore = value;
      } else if (sideNumber === 2) {
        modifiedSet.side2TiebreakScore = value;
      }
    }
  } else if (isGameValue) {
    if (sideNumber === 1) {
      modifiedSet.side1PointScore = value;
    } else if (sideNumber === 2) {
      modifiedSet.side2PointScore = value;
    }
  } else if (sideNumber === 1) {
    modifiedSet.side1Score = value;
  } else if (sideNumber === 2) {
    modifiedSet.side2Score = value;
  }

  matchUpFormat = matchUpFormat || matchUp?.matchUpFormat;
  const matchUpScoringFormat = parse(matchUpFormat);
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
      modifiedSet.winningSide = false;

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
