import { aggregateDeciderSetNumber, unlevelDeciderRefusal } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { analyzeCombinedPointSet } from '@Helpers/matchUpFormatCode/combinedPointFormat';
import { parse, ParsedFormat } from '@Helpers/matchUpFormatCode/parse';
import { overtimeDecision } from '@Scoring/analysis/overtimeScore';
import { analyzeSet, SetAnalysis, SetAnalysisFields } from './analyzeSet';
import { instanceCount } from '@Tools/numeric';

// constants and types
import { DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { MatchUp, Score, Set as SetType } from '@Types/tournamentTypes';
import { MISSING_MATCHUP } from '@Constants/errorConditionConstants';
import type { ScoreDomain } from '@Types/policyShapes';
import { ResultType } from '@Types/factoryTypes';

export type AnalyzeMatchUpArgs = {
  /** a stored or in-context matchUp, or as much of one as is being scored; its sets are only read */
  matchUp?: Partial<Omit<MatchUp, 'score'>> & { score?: Omit<Score, 'sets'> & { sets?: readonly SetType[] } };
  matchUpFormat?: string;
  /** the values a game score may take; whole numbers from 0 when absent */
  scoreDomain?: ScoreDomain;
  sideNumber?: number;
  setNumber?: number;
  isTiebreakValue?: boolean;
  isPointValue?: boolean;
};

export type AnalyzeMatchUpResult = ResultType &
  SetAnalysisFields & {
    completedSetsHaveValidOutcomes?: boolean;
    validMatchUpWinningSide?: boolean;
    calculatedWinningSide?: number;
    /** Both sides' points summed across the sets, for an AGGREGATE format only; a decider's point is not one of them. */
    aggregateScores?: number[];
    isLastSetWithValues?: boolean;
    validMatchUpOutcome?: boolean;
    sideTiebreakScores?: SetAnalysis['sideTiebreakScores'];
    isCompletedMatchUp?: boolean;
    completedSetsCount?: number;
    isValidSideNumber?: boolean;
    matchUpScoringFormat?: ParsedFormat;
    hasExistingValue?: boolean;
    sidePointScores?: SetAnalysis['sidePointScores'];
    sideGameScores?: SetAnalysis['sideGameScores'];
    expectTimedSet?: boolean;
    isCompletedSet?: boolean;
    isExistingSet?: boolean;
    existingValue?: number | string;
    isActiveSet?: boolean;
    winningSide?: number;
  };

export function analyzeMatchUp(params?: AnalyzeMatchUpArgs): AnalyzeMatchUpResult {
  const { matchUp, sideNumber, setNumber, isTiebreakValue, isPointValue, scoreDomain } = params ?? {};
  let { matchUpFormat } = params ?? {};
  if (!matchUp) return { error: MISSING_MATCHUP };

  matchUpFormat = matchUpFormat || matchUp?.matchUpFormat;
  const matchUpScoringFormat = matchUpFormat ? parse(matchUpFormat) : undefined;
  if (matchUpScoringFormat?.setFormat?.combinedPointTotal)
    return analyzeCombinedPointMatchUp({ matchUp, matchUpScoringFormat, setFormat: matchUpScoringFormat.setFormat });
  const isCompletedMatchUp = !!matchUp?.winningSide;

  // read only, here and by every analysis the sets are handed to
  const sets = matchUp.score?.sets as SetType[] | undefined;
  const setsCount = sets?.length;
  const setIndex = setNumber && setNumber - 1;
  const isExistingSet = !!sets?.find(
    (set: SetType, index: number) => set.setNumber === setNumber && index === setIndex,
  );
  const completedSets = sets?.filter((set: SetType) => set?.winningSide) ?? [];
  const completedSetsCount = completedSets?.length || 0;
  const setsFollowingCurrent = (setNumber ? sets?.slice(setNumber) : undefined) ?? [];
  const isLastSetWithValues = !!(
    setsCount &&
    setNumber &&
    // EVERY: is this a candidate for .every?
    setsFollowingCurrent?.reduce((noValues: boolean, set: SetType) => {
      return (
        (!set ||
          (!set.side1Score &&
            !set.side2Score &&
            !set.side1TiebreakScore &&
            !set.side2TiebreakScore &&
            !set.side1PointScore &&
            !set.side2PointScore)) &&
        noValues
      );
    }, true)
  );

  const setObject =
    setNumber !== undefined && setsCount !== undefined && setNumber <= setsCount
      ? sets?.find((set: SetType) => set.setNumber === setNumber)
      : undefined;
  const specifiedSetAnalysis = setObject ? analyzeSet({ setObject, matchUpScoringFormat, scoreDomain }) : undefined;

  const { isCompletedSet, sideGameScores, sidePointScores, sideTiebreakScores } = specifiedSetAnalysis ?? {};
  const isActiveSet = !!(
    (setObject && !isCompletedSet && isLastSetWithValues) ||
    (setNumber && setsCount !== undefined && setNumber === setsCount + 1 && !isCompletedMatchUp)
  );

  const isValidSideNumber = sideNumber === 1 || sideNumber === 2;
  const sideIndex = isValidSideNumber ? sideNumber - 1 : 0;

  // the value of the kind asked for (points, tiebreak or games); a recorded 0 is a value, as Q2 has it for awards
  let sideScores: SetAnalysis['sidePointScores'] = sideGameScores;
  if (isPointValue) sideScores = sidePointScores;
  else if (isTiebreakValue) sideScores = sideTiebreakScores;
  const existingValue = setObject && isValidSideNumber ? sideScores?.[sideIndex] : undefined;
  const hasExistingValue = existingValue !== undefined;

  const completedSetsHaveValidOutcomes = completedSets
    ?.map((setObject: SetType) => analyzeSet({ setObject, matchUpScoringFormat, scoreDomain }).isValidSetOutcome)
    .reduce((valid: boolean | undefined, validOutcome: boolean | undefined) => valid && validOutcome, true);

  const setsWinCounts = completedSets.reduce(
    (counts: number[], set: SetType) => {
      const { winningSide } = set;
      const winningSideIndex = winningSide! - 1;
      counts[winningSideIndex]++;
      return counts;
    },
    [0, 0],
  );
  const matchUpWinningSide = matchUp?.winningSide;
  const matchUpWinningSideIndex = matchUpWinningSide && matchUpWinningSide - 1;
  // with no winning side there are no counts to compare, and the sets have not shown a winning side
  const winningSideLeadsSets =
    matchUpWinningSideIndex !== undefined &&
    setsWinCounts[matchUpWinningSideIndex] > setsWinCounts[1 - matchUpWinningSideIndex];

  const maxSetsCount = Math.max(...setsWinCounts);
  const maxSetsInstances = instanceCount(setsWinCounts)[maxSetsCount];
  const { bestOf, exactly, aggregate } = matchUpScoringFormat ?? {};
  const setsToWin = Math.ceil((bestOf || exactly || 1) / 2);

  // ── A format that plays EVERY set can pass `setsToWin`, and one that stops cannot ──
  //
  // A best-of ends the moment a side reaches `setsToWin`, so a count above it can only come from a
  // malformed score and equality is the exact test.
  //
  // An `exactly` format plays all N sets whatever the running score, so the winner routinely exceeds
  // it — and under equality the match then reported NO WINNER. Measured against `SET9X-S:T10`
  // (`setsToWin` 5) on full nine-bolt scores: 5-4 resolved side 1, while **6-3, 7-2 and 9-0 all
  // resolved `undefined`**. A side that took two thirds of the bolts had not won; a side that took
  // every one of them had not won either. Downstream that is not cosmetic — `courthive-components`
  // gates its Submit on this, so a decided bolt match could not be recorded unless it ended 5-4.
  //
  // ── ...and it is decided only once EVERY set is played ──
  //
  // On `SET9X-S:T10`: *"All nine must be played."* Reaching `setsToWin` early is a lead,
  // not a win: five bolts to side 1 resolved side 1 here while `validateScore` refused the same score
  // (`analyzeScore`'s `isExactlyComplete`), and `courthive-components` gates Submit on this, so the card
  // offered a result the engine then refused. The aggregate branch below already waits for every set.
  //
  const playsEverySet = exactly !== undefined;
  const everySetPlayed = !playsEverySet || (sets ?? []).filter(hasSetValues).length >= exactly;
  const reachedSetsToWin = playsEverySet ? everySetPlayed && maxSetsCount >= setsToWin : maxSetsCount === setsToWin;

  // ── An AGGREGATE format is decided on POINTS, and sets won are not the question ──
  //
  // The rule: *"Sets to win is not a consideration when the format is INTENNSE ... INTENNSE
  // requires all sets recorded to be included in the aggregate total; there is not a bestOf construct
  // ... INTENNSE doesn't have games, so the aggregate is across all bolts."*
  //
  // Counting bolts would answer the wrong question confidently: measured on `SET2XA-S:T10`, a score
  // with six bolts to side 1 has side 2 ahead **132-78** on points. So an aggregate format takes its
  // own branch entirely, and the set counts above are not consulted for it.
  //
  // ── A tied aggregate is UNDECIDED, not a draw ──
  //
  // And: *"if the aggregate across ALL played sets/bolts is a tied score, the decider must determine a
  // winner ... it must be understood to be implicit when competitionFormat is INTENNSE that a sudden
  // death point is the decider and that this needn't actually be in the matchUpFormat."*
  //
  // So `undefined` here means a decider is owed, not that the match ended level — and nothing about
  // that decider needs modelling. When the sudden-death point is recorded the totals stop being equal
  // and the winner falls out of the same sum: *"The only case where `SET2XA-S:T10` never resolves
  // a winner is if both sides score the same exact number of points."*
  const deciderSetNumber = deciderSetNumberOf(matchUpScoringFormat);
  const isDecider = (set: SetType, index: number) => (set?.setNumber ?? index + 1) === deciderSetNumber;
  const aggregateScores = aggregate
    ? aggregateSideScores(
        sets?.filter((set: SetType, index: number) => !isDecider(set, index)),
        matchUpScoringFormat,
      )
    : undefined;
  const deciderScores =
    aggregateScores && sidePoints(sets?.filter(isDecider).filter(hasSetValues) ?? [], matchUpScoringFormat);

  // An overtime format is decided where the scoring engine decides it: a total ahead after the first extra-time
  // period of an exact block (`O:2X`) is a lead, not a win (measured 2026-11-04)
  const overtime = overtimeDecision(sets, matchUpFormat);
  const setsWinner = () =>
    (reachedSetsToWin && maxSetsInstances === 1 && setsWinCounts.indexOf(maxSetsCount) + 1) || undefined;
  // a level aggregate is settled by its decider (set N + 1), whose point is not part of the aggregate
  let calculatedWinningSide = aggregate
    ? (aggregateWinningSide(aggregateScores) ?? aggregateWinningSide(deciderScores))
    : setsWinner();
  if (overtime) calculatedWinningSide = (overtime.complete && overtime.winningSide) || undefined;

  // the aggregate branch above does not consult set counts, and neither may this check: an aggregate
  // is routinely won on fewer segments (2026-10-17: a 25-24 INN4XA win on one inning of three, and
  // INTENNSE's 132-78 on fewer bolts), which made every such result "not a validated winning score"
  const validMatchUpWinningSide = (!!aggregate || winningSideLeadsSets) && matchUpWinningSide === calculatedWinningSide;

  // an exactly-N aggregate's decider is played only on a level total of the N sets
  // no calculated winning side (never 0) leaves the outcome undefined
  const validMatchUpOutcome = calculatedWinningSide
    ? completedSetsHaveValidOutcomes && validMatchUpWinningSide && !unlevelDeciderRefusal(matchUpScoringFormat, sets)
    : undefined;

  return {
    completedSetsHaveValidOutcomes,
    validMatchUpWinningSide,
    calculatedWinningSide,
    aggregateScores,
    matchUpScoringFormat,
    validMatchUpOutcome,
    isLastSetWithValues,
    completedSetsCount,
    isCompletedMatchUp,
    isValidSideNumber,
    hasExistingValue,
    existingValue,
    isExistingSet,
    isActiveSet,
    ...specifiedSetAnalysis,
  };
}

/** A combined point total format is one set, scored by its total; its sets are not counted. */
function analyzeCombinedPointMatchUp({
  matchUpScoringFormat,
  setFormat,
  matchUp,
}: {
  matchUpScoringFormat: ParsedFormat;
  setFormat: Parameters<typeof analyzeCombinedPointSet>[1];
  matchUp: NonNullable<AnalyzeMatchUpArgs['matchUp']>;
}): AnalyzeMatchUpResult {
  const sets = matchUp.score?.sets ?? [];
  const analysis =
    sets.length === 1
      ? analyzeCombinedPointSet(sets[0], setFormat)
      : { valid: false, complete: false, winningSide: undefined };
  const irregular = new Set<string | undefined>([DEFAULTED, RETIRED, WALKOVER]).has(matchUp.matchUpStatus);
  const validWinner = irregular || matchUp.winningSide === analysis.winningSide;
  return {
    isCompletedMatchUp: analysis.complete,
    calculatedWinningSide: analysis.winningSide,
    validMatchUpWinningSide: analysis.valid && validWinner,
    validMatchUpOutcome: analysis.valid && analysis.complete && validWinner,
    completedSetsHaveValidOutcomes: analysis.valid,
    completedSetsCount: Number(analysis.complete),
    matchUpScoringFormat,
  };
}

/** Whether a set carries any score at all, and is therefore one of the sets that were played. */
function hasSetValues(set: SetType): boolean {
  return [set?.side1Score, set?.side2Score, set?.side1TiebreakScore, set?.side2TiebreakScore].some(
    (value) => value !== undefined && value !== null,
  );
}

/**
 * Both sides' points, summed across every set that was played.
 *
 * `undefined` where the format expects more sets than have been recorded: *"INTENNSE
 * requires all sets recorded to be included in the aggregate total"* — a running total taken before
 * the last bolt is in would name a leader, and a leader is not a winner.
 *
 * Which fields carry the points is asked of `analyzeSet` rather than assumed, because it differs by
 * set and it already applies the deciding-set rule. Measured: a timed bolt reports 22-21 in
 * `sideGameScores`, while a tiebreak decider reports its point in `sideTiebreakScores` and 0-0 games,
 * so reading the games alone would silently drop the one point that settles a tie.
 */
function aggregateSideScores(
  sets: SetType[] | undefined,
  matchUpScoringFormat: ParsedFormat | undefined,
): number[] | undefined {
  const played = (sets ?? []).filter(hasSetValues);
  const expected = matchUpScoringFormat?.exactly ?? matchUpScoringFormat?.bestOf;
  if (expected !== undefined && played.length < expected) return undefined;
  if (!played.length) return undefined;

  return sidePoints(played, matchUpScoringFormat);
}

/** Both sides' points summed across `sets`, read from the fields `analyzeSet` names for each set's format. */
function sidePoints(sets: SetType[], matchUpScoringFormat: ParsedFormat | undefined): number[] | undefined {
  if (!sets.length) return undefined;
  return sets.reduce(
    (totals, setObject) => {
      const { setFormat, sideGameScores, sideTiebreakScores } = analyzeSet({ setObject, matchUpScoringFormat });
      const points = setFormat?.tiebreakSet ? sideTiebreakScores : sideGameScores;
      return [totals[0] + (points?.[0] ?? 0), totals[1] + (points?.[1] ?? 0)];
    },
    [0, 0],
  );
}

/**
 * The decider is set N + 1 of an aggregate format with a final-set format (`SET3XA-S:T10-F:TB1`), or the decider after
 * a finite overtime (`-O:1SD/T5P-F:SO5`). Its point or shootout goals settle a level aggregate and are never part of it
 * (scoring spec § 9.8). Without an `-F:` there is no decider set: INTENNSE's implicit
 * sudden-death point is scored in the last bolt, and is part of the sum.
 */
function deciderSetNumberOf(matchUpScoringFormat: ParsedFormat | undefined): number | undefined {
  return matchUpScoringFormat?.finalSetFormat ? aggregateDeciderSetNumber(matchUpScoringFormat) : undefined;
}

/** The side ahead on aggregate, or `undefined` while the totals are level and a decider is owed. */
function aggregateWinningSide(totals?: number[]): number | undefined {
  if (!totals || totals[0] === totals[1]) return undefined;
  return totals[0] > totals[1] ? 1 : 2;
}
