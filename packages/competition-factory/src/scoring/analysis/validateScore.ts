import { formatForSet, withoutZeroZeroTiebreak } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { decidedResultRefusal, isDecidedOutsideScore } from '@Scoring/analysis/decidedResult';
import { isTiebreakGamesScore } from '@Helpers/matchUpFormatCode/setRules/tiebreakAtRules';
import { checkScoreCompleteness } from '@Scoring/analysis/scoreCompleteness';
import { isInScoreDomain } from '@Scoring/analysis/scoreDomain';
import { analyzeScore } from '@Scoring/analysis/analyzeScore';
import { isMatchUpStatus } from '@Constants/isMatchUpStatus';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { mustBeAnArray } from '@Tools/mustBeAnArray';
import { isConvertableInteger } from '@Tools/math';
import { unique } from '@Tools/arrays';

// constants and types
import { TIEBREAK_POINTS_NOT_RECORDED } from '@Constants/scoreWarningConstants';
import type { ScoreDomain } from '@Types/policyShapes';
import type { Score, Set as SetType } from '@Types/tournamentTypes';
import { ResultType, ResultWarning } from '@Types/factoryTypes';
import {
  INVALID_MATCHUP_STATUS,
  INVALID_SCORE,
  INVALID_VALUES,
  MISSING_MATCHUP_FORMAT,
} from '@Constants/errorConditionConstants';

type validateScoreTypes = {
  /** with a domain, a score is a number in it; without one, a whole number as before */
  scoreDomain?: ScoreDomain;
  existingMatchUpStatus?: string;
  matchUpStatus?: string;
  matchUpFormat?: string;
  winningSide?: number;
  score: Score;
};

/** The sets whose games are a tiebreak result — 7-6 under `@6` — and which carry no tiebreak points. */
function setsDecidedByTiebreakWithoutPoints(sets: SetType[], matchUpFormat?: string): number[] {
  const parsed = matchUpFormat ? parse(matchUpFormat) : undefined;
  if (!parsed) return [];
  return sets
    .map((raw, index) => {
      const set = raw && withoutZeroZeroTiebreak(raw);
      const setFormat = formatForSet(parsed, set?.setNumber ?? index + 1);
      const { setTo, tiebreakAt } = setFormat ?? {};
      const hasPoints = [set?.side1TiebreakScore, set?.side2TiebreakScore].some((v) => v !== undefined && v !== null);
      const [a, b] = [set?.side1Score, set?.side2Score];
      if (hasPoints || typeof a !== 'number' || typeof b !== 'number' || typeof tiebreakAt !== 'number')
        return undefined;
      const decidedByTiebreak = isTiebreakGamesScore(Math.max(a, b), Math.min(a, b), { setTo, tiebreakAt });
      return decidedByTiebreak ? (set?.setNumber ?? index + 1) : undefined;
    })
    .filter((setNumber): setNumber is number => typeof setNumber === 'number');
}

const hasSetValues = (set?: SetType) =>
  [set?.side1Score, set?.side2Score, set?.side1TiebreakScore, set?.side2TiebreakScore].some(
    (value) => value !== undefined && value !== null,
  );

/** The warning for sets decided by their tiebreak with no points recorded, or none (ruling V11). */
export function tiebreakPointsWarnings(sets: SetType[] = [], matchUpFormat?: string): ResultWarning[] {
  const setNumbers = setsDecidedByTiebreakWithoutPoints(sets, matchUpFormat);
  return setNumbers.length ? [{ code: TIEBREAK_POINTS_NOT_RECORDED, setNumbers }] : [];
}

function acceptedWithWarnings(sets: SetType[], matchUpFormat?: string): ResultType & { valid?: boolean } {
  const warnings = tiebreakPointsWarnings(sets, matchUpFormat);
  return warnings.length ? { valid: true, warnings } : { valid: true };
}

/** The shape of one set: numeric pairs on both sides or neither, point scores in pairs, a side for a winner. */
function checkSetValues(set: SetType, scoreDomain?: ScoreDomain): ResultType | undefined {
  const {
    side1Score,
    side2Score,
    side1TiebreakScore,
    side2TiebreakScore,
    side1PointScore,
    side2PointScore,
    winningSide,
    setNumber,
  } = set;

  // ensure that if one side has a numeric value then both sides should have a numeric value
  const numericValuePairs = [
    [side1Score, side2Score],
    [side1TiebreakScore, side2TiebreakScore],
  ]
    .filter((pair) => pair.some((value: any) => ![undefined, null].includes(value)))
    .every((pair) =>
      pair.every((numericValue) =>
        scoreDomain ? isInScoreDomain(numericValue, scoreDomain) : isConvertableInteger(numericValue),
      ),
    );

  if (!numericValuePairs) {
    return { error: INVALID_VALUES, info: 'non-numeric values' };
  }

  // point scores can be numeric (points-based formats) or string (tennis game scores: "AD", "40")
  const pointScorePair = [side1PointScore, side2PointScore];
  const hasPointScore = pointScorePair.some((v) => v !== undefined && v !== null);
  if (hasPointScore && !pointScorePair.every((v) => v !== undefined && v !== null)) {
    return { error: INVALID_VALUES, info: 'both sides must have point scores if one does' };
  }

  const numericValues = [setNumber, winningSide]
    .filter((value: any) => ![undefined, null].includes(value))
    .every((numericValue) => isConvertableInteger(numericValue));

  if (!numericValues) {
    return { error: INVALID_VALUES, info: 'non-numeric values' };
  }

  if (winningSide != null && ![1, 2].includes(winningSide))
    return { error: INVALID_VALUES, info: 'winningSide must be 1 or 2' };
  return undefined;
}

export function validateScore({
  existingMatchUpStatus,
  scoreDomain,
  matchUpFormat,
  matchUpStatus,
  winningSide,
  score,
}: validateScoreTypes): ResultType & { valid?: boolean } {
  if (typeof score !== 'object') return { error: INVALID_VALUES };
  if (matchUpStatus !== undefined && !isMatchUpStatus(matchUpStatus))
    return { error: INVALID_MATCHUP_STATUS, info: 'matchUpStatus does not exist' };
  const { sets, scoreStringSide1, scoreStringSide2 } = score;
  const info = 'scoreString must be a string!';

  if (scoreStringSide1 !== undefined && typeof scoreStringSide1 !== 'string') return { error: INVALID_VALUES, info };
  if (scoreStringSide2 !== undefined && typeof scoreStringSide2 !== 'string') return { error: INVALID_VALUES, info };
  if (sets !== undefined && !Array.isArray(sets)) return { error: INVALID_VALUES, info: mustBeAnArray('sets') };

  const decidedRefusal = decidedResultRefusal({
    matchUpStatus: isMatchUpStatus(matchUpStatus) ? matchUpStatus : undefined,
    matchUpFormat,
    winningSide,
    score,
  });
  if (decidedRefusal) return decidedRefusal;
  // a result decided outside its score (standings phase 2 § 1.1): the score is judged as the level finish it is, and
  // the winner by the record that decided it
  const scoreWinningSide = isDecidedOutsideScore(score) ? undefined : winningSide;

  if (sets?.length) {
    const setNumbers = sets.map((set) => set?.setNumber).filter(Boolean);
    if (setNumbers.length !== unique(setNumbers).length)
      return { error: INVALID_VALUES, info: 'setNumbers not unique' };

    for (const set of sets) {
      const setError = checkSetValues(set, scoreDomain);
      if (setError) return setError;
    }

    // ── No format, no score ──
    //
    // Every check below is a question about the format: whether a set is finished, how many sets the
    // match plays, where its tiebreak is. Without one each of them answered "valid", so a score recorded
    // against no format was never checked at all. A write that means to record such a score — an import,
    // a migration — passes `disableScoreValidation`, which skips this call.
    if (!matchUpFormat && sets.some(hasSetValues)) {
      return {
        error: MISSING_MATCHUP_FORMAT,
        info: 'a score cannot be validated without a matchUpFormat on the matchUp, its structure, draw or event',
      };
    }

    const { valid: isValidScore } = analyzeScore({
      winningSide: scoreWinningSide,
      existingMatchUpStatus,
      matchUpStatus,
      matchUpFormat,
      score,
    });

    if (!isValidScore) {
      return {
        error: INVALID_SCORE,
        info: 'score is invalid for matchUpFormat or winningSide does not match calculated winningSide',
      };
    }

    // Bounds are not completeness: a set must also be one the format can FINISH — see `scoreCompleteness`.
    // `disableScoreValidation` on `setMatchUpStatus` skips this call, and with it this rule.
    const { isComplete, info } = checkScoreCompleteness({
      winningSide: scoreWinningSide,
      matchUpFormat,
      matchUpStatus,
      sets,
    });
    if (!isComplete) return { error: INVALID_SCORE, info };

    // Accepted, but worth saying: a set decided by its tiebreak with no tiebreak points (ruling V11)
    return acceptedWithWarnings(sets, matchUpFormat);
  }

  return { valid: true };
}
