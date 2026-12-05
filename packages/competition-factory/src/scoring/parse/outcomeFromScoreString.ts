import { formatForSet, readTiebreakSet } from '@Helpers/matchUpFormatCode/setRules/tiebreakSetShape';
import { isAggregateFormat } from '@Helpers/matchUpFormatCode/isAggregateFormat';
import { generateScoreString } from '@Scoring/views/generateScoreString';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { parseScoreString } from '@Scoring/parse/parseScoreString';
import { definedAttributes } from '@Tools/definedAttributes';
import { parse } from '@Helpers/matchUpFormatCode/parse';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { ResultType } from '@Types/factoryTypes';
import type { Score, MatchUpStatusUnion, MatchUp } from '@Types/tournamentTypes';

type ParsedSets = ReturnType<typeof parseScoreString>;

// An aggregate is the points of EVERY set, and a tiebreak-only decider's point is one of them (INTENNSE
// includes every recorded set in the aggregate total). This read
// the game fields alone, which counted that point only while the parser put it there (G3, 2026-10-02).
function inferWinningSideFromAggregate(neutralParsedSets: ParsedSets, matchUpFormat?: string) {
  const parsedFormat = matchUpFormat ? parse(matchUpFormat) : undefined;
  const isNumber = (value: unknown): value is number => typeof value === 'number' && !Number.isNaN(value);
  const aggregateTotals = neutralParsedSets.reduce(
    (totals, set) => {
      const { isTiebreakSet, sideGameScores, sideTiebreakScores } = readTiebreakSet(
        set,
        formatForSet(parsedFormat, set?.setNumber),
      );
      const [side1, side2] = isTiebreakSet ? sideTiebreakScores : sideGameScores;
      if (isNumber(side1) || isNumber(side2)) {
        totals.side1 += isNumber(side1) ? side1 : 0;
        totals.side2 += isNumber(side2) ? side2 : 0;
      }
      return totals;
    },
    { side1: 0, side2: 0 },
  );

  if (aggregateTotals.side1 > aggregateTotals.side2) return 1;
  if (aggregateTotals.side2 > aggregateTotals.side1) return 2;

  const tiebreakSet = neutralParsedSets.find(
    (set) => set.side1TiebreakScore !== undefined || set.side2TiebreakScore !== undefined,
  );
  return tiebreakSet?.winningSide;
}

function inferWinningSideFromSets(neutralParsedSets: ParsedSets) {
  const setsWon = { side1: 0, side2: 0 };
  neutralParsedSets.forEach((set) => {
    if (set.winningSide === 1) setsWon.side1++;
    else if (set.winningSide === 2) setsWon.side2++;
  });

  if (setsWon.side1 > setsWon.side2) return 1;
  if (setsWon.side2 > setsWon.side1) return 2;
  return undefined;
}

function inferWinningSide(
  winningSide: number | undefined,
  matchUpFormat: string | undefined,
  neutralParsedSets: ParsedSets | '',
) {
  if (winningSide || !matchUpFormat || !neutralParsedSets) return winningSide;

  const parsedFormat = parse(matchUpFormat);

  return isAggregateFormat(parsedFormat)
    ? inferWinningSideFromAggregate(neutralParsedSets, matchUpFormat)
    : inferWinningSideFromSets(neutralParsedSets);
}

function generateScoreForSideOrder(scoreString: string, matchUpFormat?: string, setTBlast?: boolean) {
  const sets = parseScoreString({ scoreString, matchUpFormat });
  return {
    sets,
    scoreStringSide1: generateScoreString({ sets, matchUpFormat, setTBlast }),
    scoreStringSide2: generateScoreString({ sets, reversed: true, matchUpFormat, setTBlast }),
  };
}

function generateScoreForWinnerOrder(
  neutralParsedSets: ParsedSets | '',
  inferredWinningSide: number | undefined,
  matchUpFormat?: string,
  setTBlast?: boolean,
) {
  const winningScoreString = generateScoreString({ sets: neutralParsedSets, matchUpFormat, setTBlast });
  const losingScoreString = generateScoreString({ sets: neutralParsedSets, reversed: true, matchUpFormat, setTBlast });

  // Handle error cases from generateScoreString
  if (typeof winningScoreString !== 'string') return winningScoreString;
  if (typeof losingScoreString !== 'string') return losingScoreString;

  const scoreStringSide1 = inferredWinningSide === 2 ? losingScoreString : winningScoreString;
  const scoreStringSide2 = inferredWinningSide === 2 ? winningScoreString : losingScoreString;

  return {
    sets: parseScoreString({ scoreString: scoreStringSide1, matchUpFormat }),
    scoreStringSide1,
    scoreStringSide2,
  };
}

/** The outcome a score string describes, as `setMatchUpStatus` takes it. */
export type GeneratedOutcome = {
  sideStatusCodes?: MatchUp['sideStatusCodes'];
  matchUpStatusCode?: string;
  matchUpStatus?: MatchUpStatusUnion;
  winningSide?: number;
  score: Score;
};

/**
 * Typed as succeeding, like the mocks it serves: an invalid `winningSide` or an unreadable overtime score still returns
 * `{ error }` at runtime.
 */
export type GenerateOutcomeFromScoreStringResult = ResultType & { outcome: GeneratedOutcome; winningSide?: number };

export type GenerateOutcomeFromScoreStringArgs = {
  /** the score as text, winner's perspective unless `preserveSideOrder` (or bracket notation) says side order */
  scoreString?: string;
  matchUpFormat?: string;
  matchUpStatus?: MatchUpStatusUnion;
  /** 1 or 2; inferred from the score when absent */
  winningSide?: number;
  /** write a tiebreak-only set as `[10-8]` rather than its plain score */
  setTBlast?: boolean;
  /** read `scoreString` as side 1 then side 2 rather than winner first */
  preserveSideOrder?: boolean;
};

/**
 * Generates TODS score object from parseable score string
 */
export function generateOutcomeFromScoreString(
  params: GenerateOutcomeFromScoreStringArgs,
): GenerateOutcomeFromScoreStringResult {
  const { matchUpFormat, matchUpStatus, winningSide, scoreString, setTBlast, preserveSideOrder = false } = params;
  // TODO(B10): An empty score accepts winningSide 0 or 3 before checking the allowed sides.
  if (!scoreString)
    return {
      outcome: {
        ...toBePlayed,
        winningSide,
        matchUpStatus,
      },
    };
  // TODO(B10): With a score present, a supplied side of 0 is silently replaced by the inferred winner.
  if (winningSide && ![1, 2, undefined].includes(winningSide)) return { error: INVALID_VALUES, winningSide } as never;

  const neutralParsedSets = scoreString && parseScoreString({ scoreString, matchUpFormat });
  // an overtime format's labelled scoreboard (`1-1 (Decider: 4-3)`) parses into NaN sets: refuse it rather than
  // build an outcome from them. Only overtime formats: elsewhere a status word (`6-1 RET`) parses the same way and
  // the outcome has always been built around it
  // parse answers undefined for an absent format
  if (
    parse(matchUpFormat as string)?.overtimeFormat &&
    Array.isArray(neutralParsedSets) &&
    neutralParsedSets.some(hasNaNScore)
  )
    return { error: INVALID_VALUES, info: 'the score string could not be read' } as never;
  const isBracketNotation = scoreString?.trim().startsWith('[');
  const inferredWinningSide = inferWinningSide(winningSide, matchUpFormat, neutralParsedSets);

  const parsedFormat = parse(matchUpFormat as string);

  const score =
    preserveSideOrder || isBracketNotation || isAggregateFormat(parsedFormat)
      ? generateScoreForSideOrder(scoreString, matchUpFormat, setTBlast)
      : generateScoreForWinnerOrder(neutralParsedSets, inferredWinningSide, matchUpFormat, setTBlast);

  return definedAttributes({
    outcome: {
      matchUpStatus,
      winningSide: inferredWinningSide,
      score,
    },
  });
}

function hasNaNScore(set: { side1Score?: number; side2Score?: number }): boolean {
  return Number.isNaN(set?.side1Score) || Number.isNaN(set?.side2Score);
}
