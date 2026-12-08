import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import {
  isTiebreakGamesScore,
  isTiebreakWon,
  tiebreakSetGames,
  wonWithoutTiebreak,
} from '@Helpers/matchUpFormatCode/setRules/tiebreakAtRules';
import { isTiebreakMarker, readTiebreakSet } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { finalSetGoverns, overtimePeriodGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { analyzeCombinedPointSet } from '@Helpers/matchUpFormatCode/combinedPointFormat';
import { DEFAULT_SCORE_DOMAIN, isInScoreDomain } from '@Scoring/analysis/scoreDomain';
import { shootoutTallyRefusal } from '@Helpers/matchUpFormatCode/shootout';
import { getSetWinningSide } from './getSetWinningSide';

// constants and types
import type { ParsedFormat, SetFormat } from '@Helpers/matchUpFormatCode/parse';
import type { MatchUpConfig } from '../../scoreEntryState/types';
import type { SetFormatStructure } from '@Types/scoring/types';
import type { Set as SetType } from '@Types/tournamentTypes';
import type { ScoreDomain } from '@Types/policyShapes';
import type { ResultType } from '@Types/factoryTypes';
import {
  type ErrorType,
  INVALID_GAME_SCORES,
  INVALID_SCORE,
  INVALID_VALUES,
  INVALID_WINNING_SIDE,
  MISSING_SET_OBJECT,
} from '@Constants/errorConditionConstants';

/**
 * The set-level fields analyzeSet reports (its `analysis` object), which analyzeMatchUp spreads into its own result
 * for the set it is asked about. Listed here so that spread is visible to callers.
 */
export type SetAnalysisFields = {
  isValidStandardSetOutcome?: boolean;
  isValidTiebreakSetOutcome?: boolean;
  sideTiebreakScoresCount?: number;
  hasTiebreakCondition?: boolean;
  sidePointScoresCount?: number;
  sideGameScoresCount?: number;
  expectTiebreakSet?: boolean;
  isValidSetOutcome?: boolean;
  isValidSetNumber?: boolean;
  isDecidingSet?: boolean;
  isTiebreakSet?: boolean;
  leadingSide?: number;
  isValidSet?: boolean;
};

export type AnalyzeSetArgs = {
  /** the values a game score may take; whole numbers from 0 when absent */
  scoreDomain?: ScoreDomain;
  setObject?: SetType;
  /** a parsed matchUpFormat (`parse(matchUpFormat)`), or the score-entry engine's reading of one */
  matchUpScoringFormat?: ParsedFormat | MatchUpConfig;
};

/** What analyzeSet reports for one set; the outcome checks are added only for a set that names a winner. */
export type SetAnalysis = SetAnalysisFields & {
  isCompletedSet?: boolean;
  expectTimedSet?: boolean;
  setFormat?: SetFormat;
  sideGameScores?: (number | undefined)[];
  sidePointScores?: (number | string | undefined)[];
  sideTiebreakScores?: (number | undefined)[];
  winningSide?: number;
  standardSetError?: ErrorType;
  tiebreakSetError?: ErrorType;
};

// A score can be analyzed under a parsed format or a score-entry configuration.
export function analyzeSet(params: AnalyzeSetArgs): ResultType & SetAnalysis;
// eslint-disable-next-line no-redeclare -- overload implementation
export function analyzeSet(params: AnalyzeSetArgs) {
  const { setObject, matchUpScoringFormat, scoreDomain } = params;
  if (!setObject) return { error: MISSING_SET_OBJECT };

  const { setNumber } = setObject ?? {};
  const { bestOf, exactly } = matchUpScoringFormat ?? {};
  const maxSetNumber = bestOf || exactly;
  const isDecidingSet = finalSetGoverns(
    matchUpScoringFormat,
    setNumber,
    !!(setNumber && maxSetNumber && setNumber === maxSetNumber),
  );
  // an overtime period is played to the overtime segment, not to regulation's
  const setFormat: AnalysisSetFormat | undefined =
    (isDecidingSet && matchUpScoringFormat?.finalSetFormat) ||
    (overtimePeriodGoverns(matchUpScoringFormat, setNumber) && matchUpScoringFormat?.overtimeFormat?.setFormat) ||
    governingSetFormat(matchUpScoringFormat, setNumber);
  if (setFormat?.combinedPointTotal) {
    const analysis = analyzeCombinedPointSet(setObject, setFormat as Parameters<typeof analyzeCombinedPointSet>[1]);
    return {
      isCompletedSet: analysis.complete,
      isValidSet: analysis.valid,
      isValidSetOutcome: analysis.valid && analysis.complete,
      isValidSetNumber: setNumber === 1,
      winningSide: analysis.winningSide,
      setFormat,
      sideGameScores: [setObject.side1Score, setObject.side2Score],
      sidePointScores: [setObject.side1Score, setObject.side2Score],
      sideTiebreakScores: [],
      expectTiebreakSet: false,
      expectTimedSet: false,
      isTiebreakSet: false,
    };
  }
  const expectTiebreakSet = !!setFormat?.tiebreakSet;
  const expectTimedSet = !!setFormat?.timed;
  // an outs segment (an inning) has no games and no `setTo`: it is recorded as two totals, and the
  // standard-set check — which requires `setTo` — refused every completed one, so a BLW result was
  // never a validated score and `setMatchUpState`'s revert guard failed open on it (2026-10-17)
  const expectOutsSet = !!setFormat?.outs;
  // a shootout decider is a tally: two totals a shootout can end on, the higher one winning
  const expectShootoutSet = !!setFormat?.shootout;
  const expectStandardSet = !expectTiebreakSet && !expectTimedSet && !expectOutsSet && !expectShootoutSet;

  const isValidSetNumber = !!(setNumber && maxSetNumber && setNumber <= maxSetNumber);

  // One reading of where the points are, whatever shape the set arrived in — see `tiebreakSetShape`
  const scores = extractScores(setObject, setFormat);
  const { sideGameScores, sidePointScores, sideTiebreakScores, isTiebreakSet } = scores;
  const sideGameScoresCount = sideGameScores.filter((sideScore) => sideScore !== undefined).length;
  const sidePointScoresCount = sidePointScores.filter((sideScore) => sideScore !== undefined).length;
  const sideTiebreakScoresCount = sideTiebreakScores.filter((tiebreakScore) => tiebreakScore !== undefined).length;

  const { tiebreakAt } = setFormat ?? {};
  const hasTiebreakCondition =
    tiebreakAt &&
    sideGameScores.filter((gameScore) => typeof gameScore === 'number' && gameScore! >= tiebreakAt).length === 2;

  const leadingSide = determineLeadingSide(hasTiebreakCondition, sideGameScores);

  const isCompletedSet = !!setObject?.winningSide;
  const { error: standardSetError, result: isValidStandardSetOutcome } = checkValidStandardSetOutcome({
    scoreDomain,
    sideTiebreakScores,
    sideGameScores,
    setFormat,
    setObject,
  });

  const { error: tiebreakSetError, result: isValidTiebreakSetOutcome } = checkValidTiebreakSetOutcome({
    sideTiebreakScores,
    setObject,
    setFormat,
  });

  const winningSide = getSetWinningSide({
    isTimedSet: expectTimedSet,
    matchUpScoringFormat,
    isDecidingSet,
    isTiebreakSet,
    setObject,
  });

  const isValidSetOutcome = deriveValidSetOutcome({
    isValidOutsSetOutcome:
      (expectOutsSet && isValidOutsSetOutcome(setObject, sideGameScores)) ||
      (expectShootoutSet && isValidShootoutSetOutcome(setObject, sideGameScores, setFormat.shootout!)),
    isValidStandardSetOutcome,
    isValidTiebreakSetOutcome,
    expectStandardSet,
    expectTiebreakSet,
    validTimedOutcome:
      expectTimedSet &&
      (!setFormat.tiebreakFormat || (!!winningSide && (!isCompletedSet || winningSide === setObject.winningSide))),
    isTiebreakSet,
  });

  const isValidSet =
    isValidSetNumber &&
    !(expectTiebreakSet && !isTiebreakSet) &&
    !(expectStandardSet && isTiebreakSet) &&
    (!isCompletedSet || isValidSetOutcome);

  const analysis: { [key: string]: any } = {
    expectTiebreakSet,
    expectTimedSet,
    hasTiebreakCondition,
    isCompletedSet,
    isDecidingSet,
    isTiebreakSet,
    isValidSet,
    isValidSetNumber,
    isValidSetOutcome,
    leadingSide,
    setFormat,
    sideGameScores,
    sideGameScoresCount,
    sidePointScores,
    sidePointScoresCount,
    sideTiebreakScores,
    sideTiebreakScoresCount,
    winningSide,
  };

  if (setObject?.winningSide !== undefined) {
    appendOutcomeValidation({
      isValidStandardSetOutcome,
      isValidTiebreakSetOutcome,
      standardSetError,
      tiebreakSetError,
      isTiebreakSet,
      analysis,
    });
  }

  return analysis;
}

// A tiebreak-only set was "tiebreak scores and no game scores" here, which is ONE of the three shapes it
// arrives in: the point engine and every hydrated read carry the 1-0 marker beside the points, and a
// format-aware parse put the points in the game fields. Both were invalid sets to this analysis, and
// `setMatchUpState`'s revert guard, which asks `analyzeMatchUp`, failed open on them (G3, 2026-10-02).
type AnalysisSetFormat = SetFormatStructure & { tiebreakAt?: number };
type GameScores = ReturnType<typeof readTiebreakSet>['sideGameScores'];
type SetScoreCheck = {
  scoreDomain?: ScoreDomain;
  setObject: SetType;
  setFormat?: AnalysisSetFormat;
  sideGameScores: GameScores;
  sideTiebreakScores: GameScores;
};

function extractScores(setObject: SetType, setFormat: AnalysisSetFormat | undefined) {
  const { isTiebreakSet, sideGameScores, sideTiebreakScores } = readTiebreakSet(setObject, setFormat);
  return {
    sidePointScores: [setObject?.side1PointScore, setObject?.side2PointScore],
    sideTiebreakScores,
    sideGameScores,
    isTiebreakSet,
  };
}

function determineLeadingSide(hasTiebreakCondition: boolean | 0 | undefined, sideGameScores: GameScores) {
  if (!hasTiebreakCondition) return undefined;
  if (sideGameScores[0]! > sideGameScores[1]!) return 1;
  if (sideGameScores[1]! > sideGameScores[0]!) return 2;
  return undefined;
}

/**
 * An outs segment is complete when both totals are recorded; the higher total wins it, and a level one
 * has no winner (the match is decided on the aggregate, never on segments won). No other rule applies:
 * the grammar bounds neither total.
 */
function isValidOutsSetOutcome(setObject: SetType, sideGameScores: GameScores): boolean {
  const [side1, side2] = sideGameScores ?? [];
  const isTotal = (value: number | undefined): value is number => Number.isInteger(value) && value! >= 0;
  if (!isTotal(side1) || !isTotal(side2)) return false;
  const higherSide = (side1 > side2 && 1) || (side2 > side1 && 2) || undefined;
  return setObject?.winningSide === higherSide;
}

function isValidShootoutSetOutcome(setObject: SetType, sideGameScores: GameScores, rounds: number): boolean {
  const [side1, side2] = sideGameScores ?? [];
  return (
    !(shootoutTallyRefusal as (rounds: number, scores: GameScores) => string | undefined)(rounds, [side1, side2]) &&
    isValidOutsSetOutcome(setObject, sideGameScores)
  );
}

function deriveValidSetOutcome({
  isValidOutsSetOutcome,
  isValidStandardSetOutcome,
  isValidTiebreakSetOutcome,
  expectStandardSet,
  expectTiebreakSet,
  validTimedOutcome,
  isTiebreakSet,
}: {
  isValidOutsSetOutcome: boolean;
  isValidStandardSetOutcome: boolean;
  isValidTiebreakSetOutcome: boolean;
  expectStandardSet: boolean;
  expectTiebreakSet: boolean;
  validTimedOutcome: boolean;
  isTiebreakSet: boolean;
}) {
  return (
    (expectStandardSet && !isTiebreakSet && isValidStandardSetOutcome) ||
    (expectTiebreakSet && isTiebreakSet && isValidTiebreakSetOutcome) ||
    validTimedOutcome ||
    isValidOutsSetOutcome
  );
}

// every outcome error carries a code (an INVALID_* condition) and a message naming the specific check
type SetValidationError = { message: string; code: string };
type WrittenSetValidation = Pick<SetAnalysis, 'isValidTiebreakSetOutcome' | 'isValidStandardSetOutcome'> & {
  standardSetError?: SetValidationError;
  tiebreakSetError?: SetValidationError;
};

function appendOutcomeValidation({
  isValidStandardSetOutcome,
  isValidTiebreakSetOutcome,
  standardSetError,
  tiebreakSetError,
  isTiebreakSet,
  analysis,
}: {
  isValidStandardSetOutcome: boolean;
  isValidTiebreakSetOutcome: boolean;
  standardSetError?: SetValidationError;
  tiebreakSetError?: SetValidationError;
  isTiebreakSet: boolean;
  analysis: WrittenSetValidation;
}) {
  if (isTiebreakSet) {
    analysis.isValidTiebreakSetOutcome = isValidTiebreakSetOutcome;
    if (!isValidTiebreakSetOutcome) {
      analysis.tiebreakSetError = tiebreakSetError;
    }
  } else {
    analysis.isValidStandardSetOutcome = isValidStandardSetOutcome;
    if (!isValidStandardSetOutcome) {
      analysis.standardSetError = standardSetError;
    }
  }
}

function checkValidStandardSetOutcome({
  scoreDomain = DEFAULT_SCORE_DOMAIN,
  sideTiebreakScores,
  sideGameScores,
  setObject,
  setFormat,
}: SetScoreCheck) {
  if (!setObject) {
    return { result: false, error: MISSING_SET_OBJECT };
  }
  const expectTiebreakSet = !!setFormat?.tiebreakSet;
  const expectTimedSet = !!setFormat?.timed;
  if (!setFormat || expectTiebreakSet || expectTimedSet) {
    return { result: false, error: INVALID_VALUES };
  }

  // two game scores, each in the score domain (whole numbers from 0 unless a policy or profile declares otherwise)
  const validGameScores =
    sideGameScores?.filter((s) => typeof s === 'number' && isInScoreDomain(s, scoreDomain)).length === 2;
  if (!validGameScores) return { result: false, error: INVALID_GAME_SCORES };

  const { setTo, tiebreakAt, tiebreakFormat, winBy } = setFormat ?? {};
  const meetsSetTo = !!(setTo && sideGameScores?.find((gameScore) => gameScore! >= setTo));
  if (!meetsSetTo) return { result: false, error: INVALID_GAME_SCORES };

  const validWinningSides = new Set<number | undefined>([1, 2]);
  const isValidWinningSide = validWinningSides.has(setObject?.winningSide);
  if (!setObject || !isValidWinningSide) return { result: false, error: INVALID_WINNING_SIDE };

  const winningSideIndex = (setObject?.winningSide as 1 | 2) - 1;
  const losingSideIndex = 1 - winningSideIndex;
  const winningSideGameScore = sideGameScores[winningSideIndex]!;
  const losingSideGameScore = sideGameScores[losingSideIndex]!;
  const gamesDifference = winningSideGameScore - losingSideGameScore;
  const winningSideIsHighGameValue = winningSideGameScore > losingSideGameScore;
  if (!winningSideIsHighGameValue) {
    return {
      result: false,
      error: { ...INVALID_WINNING_SIDE, message: 'winningSide game scoreString is not high' },
    };
  }

  const tiebreakError = validateTiebreakCondition({
    winningSideGameScore,
    sideTiebreakScores,
    winningSideIndex,
    losingSideIndex,
    sideGameScores,
    gamesDifference,
    tiebreakFormat,
    tiebreakAt,
    setTo,
  });
  if (tiebreakError) return tiebreakError;

  const hasTiebreakCondition =
    tiebreakAt && sideGameScores.filter((gameScore) => gameScore! >= tiebreakAt).length === 2;

  // Two games, or the margin the format DECLARES (`WB1`). `NoAD` is a games property and read this as a
  // one-game set margin until 2026-10-01 — see `checkSetIsComplete` for the ruling.
  const minimumGamesWinMargin = winBy ?? 2;
  const losingSideGameScoreAtSetToThreshold = losingSideGameScore >= setTo - 1;
  const invalidWinningScore =
    gamesDifference &&
    losingSideGameScoreAtSetToThreshold &&
    !hasTiebreakCondition &&
    gamesDifference < minimumGamesWinMargin;

  if (invalidWinningScore) {
    return {
      result: false,
      error: { ...INVALID_GAME_SCORES, message: 'invalid winning game scoreString (3)' },
    };
  }

  if (gamesDifference > minimumGamesWinMargin && winningSideGameScore > setTo) {
    return {
      result: false,
      error: { ...INVALID_GAME_SCORES, message: 'invalid winning game scoreString (4)' },
    };
  }

  return { result: true };
}

function validateTiebreakCondition({
  winningSideGameScore,
  sideTiebreakScores,
  winningSideIndex,
  losingSideIndex,
  sideGameScores,
  gamesDifference,
  tiebreakFormat,
  tiebreakAt,
  setTo,
}: {
  winningSideGameScore: number;
  sideTiebreakScores: GameScores;
  winningSideIndex: number;
  losingSideIndex: number;
  sideGameScores: GameScores;
  gamesDifference: number;
  tiebreakFormat?: AnalysisSetFormat['tiebreakFormat'];
  tiebreakAt?: number;
  setTo: number;
}) {
  const setTiebreakDefined = tiebreakAt && tiebreakFormat;
  if (!setTiebreakDefined) return undefined;

  const validTiebreakScores = sideTiebreakScores?.filter((s) => typeof s === 'number' && !Number.isNaN(s)).length === 2;
  const winningSideTiebreakScore = sideTiebreakScores?.[winningSideIndex];
  const losingSideTiebreakScore = sideTiebreakScores?.[losingSideIndex];
  const hasTiebreakCondition =
    tiebreakAt && sideGameScores.filter((gameScore) => gameScore! >= tiebreakAt).length === 2;

  const { NoAD: tiebreakNoAD, tiebreakTo } = tiebreakFormat;

  if (hasTiebreakCondition) {
    if (gamesDifference > 1) {
      return {
        result: false,
        error: { ...INVALID_GAME_SCORES, message: 'invalid winning game scoreString (5)' },
      };
    }
    // A 7-6 with NO tiebreak points recorded is a finished set (the form is so prevalent:
    // 4.6% of ITA's completed tiebreak sets). One side's points without the other's is still refused.
    const noTiebreakPoints = sideTiebreakScores?.every((s) => s === undefined || s === null);
    if (
      noTiebreakPoints &&
      isTiebreakGamesScore(winningSideGameScore, sideGameScores[losingSideIndex]!, { setTo, tiebreakAt })
    ) {
      return undefined;
    }
    if (!validTiebreakScores) {
      return {
        result: false,
        error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (1)' },
      };
    }

    if (typeof tiebreakTo !== 'number' || Number.isNaN(tiebreakTo)) {
      return { result: false, error: { ...INVALID_SCORE, message: 'tiebreakTo error' } };
    }

    const meetsTiebreakTo = !!(
      tiebreakTo && sideTiebreakScores?.find((tiebreakScore) => tiebreakScore! >= tiebreakTo!)
    );
    if (!meetsTiebreakTo) {
      return {
        result: false,
        error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (2)' },
      };
    }

    // the tiebreak winner's games: 7 for `@6`, 6 for `@5`, 13 for `@12` — see `tiebreakAtRules`
    const maxGameScore = tiebreakSetGames({ setTo, tiebreakAt })?.winner ?? setTo + 1;
    if (winningSideGameScore > maxGameScore) {
      return {
        result: false,
        error: { ...INVALID_GAME_SCORES, message: 'invalid winning game scoreString (1)' },
      };
    }

    // `typeof`, not truthiness: a losing tiebreak score of 0 is a score, and `!0` read it as MISSING, so every
    // 7-6(0) was an invalid set here while the validators, the engine and key-value entry all accept
    // it — and `setMatchUpState`'s revert guard, which asks `validMatchUpOutcome`, failed open on it
    // (validator debate V1, 2026-10-02).
    if (
      typeof winningSideTiebreakScore !== 'number' ||
      typeof losingSideTiebreakScore !== 'number' ||
      winningSideTiebreakScore < losingSideTiebreakScore
    ) {
      return {
        result: false,
        error: { ...INVALID_WINNING_SIDE, message: 'winningSide tiebreak value is not high' },
      };
    }

    // Won by the margin, and never past the target by more than it — see `isTiebreakWon` (V7)
    if (!isTiebreakWon(winningSideTiebreakScore, losingSideTiebreakScore, { tiebreakTo, NoAD: tiebreakNoAD })) {
      return {
        result: false,
        error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (3)' },
      };
    }
  }

  // A winner past `setTo` without six-all is a tiebreak-set shape with no tiebreak — EXCEPT the one score
  // that reaches `setTo + 1` outright: 7-5, from five-all, where the tiebreak at six-all is never reached.
  // This refused it as "(2)" (measured 2026-10-02, with or without `NOAD`), while `getSetWinningSide`
  // named the winner — one set, two answers. Only where the tiebreak sits AT `setTo`: under `@5` a 7-5
  // is impossible, because five-all is already the tiebreak.
  // Without the tiebreak condition the games must be a set won by the margin with the loser still
  // below the tiebreak games: 7-5 under `@6`, 12-10 and 13-11 under `@12`, never 7-3 or 8-3.
  const losingSideGameScore = sideGameScores[losingSideIndex]!;
  const hasTiebreakGameScore = winningSideGameScore > setTo;
  const wonByTheMargin = wonWithoutTiebreak(winningSideGameScore, losingSideGameScore, { setTo, tiebreakAt });
  if (hasTiebreakGameScore && !hasTiebreakCondition && !wonByTheMargin) {
    return {
      result: false,
      error: { ...INVALID_GAME_SCORES, message: 'invalid winning game scoreString (2)' },
    };
  }

  return undefined;
}

function checkValidTiebreakSetOutcome({
  setObject,
  setFormat,
  sideTiebreakScores,
}: Omit<SetScoreCheck, 'sideGameScores'>) {
  if (!setObject) {
    return { result: false, error: MISSING_SET_OBJECT };
  }
  const expectTiebreakSet = !!setFormat?.tiebreakSet;
  const expectTimedSet = !!setFormat?.timed;
  if (!setFormat || !expectTiebreakSet || expectTimedSet) {
    return { result: false, error: { ...INVALID_SCORE, message: 'not tiebreak set' } };
  }

  const validWinningSides = new Set<number | undefined>([1, 2]);
  const isValidWinningSide = validWinningSides.has(setObject?.winningSide);
  if (!setObject || !isValidWinningSide) return { result: false, error: INVALID_WINNING_SIDE };

  const { tiebreakSet } = setFormat ?? {};
  const { NoAD, tiebreakTo } = tiebreakSet ?? {};

  // The 1-0 marker alone: a finished tiebreak set whose points were not kept
  if (isTiebreakMarker(setObject, setFormat)) {
    const markerWinner = setObject.side1Score === 1 ? 1 : 2;
    return setObject.winningSide === markerWinner
      ? { result: true }
      : {
          result: false,
          error: { ...INVALID_WINNING_SIDE, message: 'tiebreak set marker contradicts the set winner' },
        };
  }

  const validTiebreakScores = sideTiebreakScores?.filter((s) => typeof s === 'number' && !Number.isNaN(s)).length === 2;
  if (!validTiebreakScores) {
    return { result: false, error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (1)' } };
  }

  if (Number.isNaN(tiebreakTo)) {
    return { result: false, error: { ...INVALID_SCORE, message: 'tiebreakTo error' } };
  }

  const meetsTiebreakTo = !!sideTiebreakScores?.find((tiebreakScore) => tiebreakScore! >= tiebreakTo!);
  if (!meetsTiebreakTo) {
    return { result: false, error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (2)' } };
  }

  const winningSideIndex = (setObject?.winningSide as 1 | 2) - 1;
  const losingSideIndex = 1 - winningSideIndex;
  const winningSideTiebreakScore = sideTiebreakScores[winningSideIndex];
  const losingSideTiebreakScore = sideTiebreakScores[losingSideIndex];

  // `typeof`, not truthiness — a [10-0] is a tiebreak set: the loser's 0 is a score
  // (see the same read in validateTiebreakCondition)
  if (
    typeof winningSideTiebreakScore !== 'number' ||
    typeof losingSideTiebreakScore !== 'number' ||
    winningSideTiebreakScore < losingSideTiebreakScore
  ) {
    return {
      result: false,
      error: { ...INVALID_WINNING_SIDE, message: 'winningSide tiebreak value is not high' },
    };
  }

  // Won by the margin, and never past the target by more than it — see `isTiebreakWon` (V7). The margin
  // is capped at the target, so a `TB1` decider's `1-0` is a won set here too.
  if (!isTiebreakWon(winningSideTiebreakScore, losingSideTiebreakScore, { tiebreakTo, NoAD })) {
    return { result: false, error: { ...INVALID_SCORE, message: 'invalid tiebreak scores (3)' } };
  }

  return { result: true };
}
