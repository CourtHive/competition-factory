import { getSetComplement, getTiebreakComplement } from '@Helpers/matchUpFormatCode/setRules/setComplement';
import { aggregateDeciderSetNumber, finalSetGoverns } from '@Helpers/matchUpFormatCode/aggregateDecider';
import { generateOvertimeOutcome } from '@Assemblies/generators/simulation/generateOvertimeOutcome';
import type { ParsedFormat, SetFormat } from '@Helpers/matchUpFormatCode/parse';
import { governingSetFormat } from '@Helpers/matchUpFormatCode/numberedSets';
import { isValidMatchUpFormat } from '@Validators/isValidMatchUpFormat';
import { resolveFormat } from '@Helpers/matchUpFormatCode/matchRule';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { matchUpScore } from '@Scoring/views/matchUpScore';
import { parse } from '@Helpers/matchUpFormatCode/parse';
import { generateRange, randomPop } from '@Tools/arrays';
import { randomInt, weightedRandom } from '@Tools/math';
import { analyzeSet } from '@Query/matchUp/analyzeSet';
import { isExit } from '@Validators/isExit';

// constants, fixtures and types
import { INVALID_MATCHUP_FORMAT, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { MatchUpStatusUnion, Score, Set as SetType } from '@Types/tournamentTypes';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import type { GenerateOutcomeArgs } from '@Types/mocksTypes';
import type { ResultType } from '@Types/factoryTypes';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
  INCOMPLETE,
  SUSPENDED,
  matchUpStatusConstants,
  completedMatchUpStatuses,
  DOUBLE_DEFAULT,
} from '@Constants/matchUpStatusConstants';

// percentages rounded to the nearest whole number
const defaultStatusProfile = {
  [WALKOVER]: 2,
  [DOUBLE_WALKOVER]: 1,
  [DOUBLE_DEFAULT]: 1,
  [RETIRED]: 1,
  [DEFAULTED]: 4,
};

const incompleteStatuses = new Set([RETIRED, DEFAULTED, INCOMPLETE, SUSPENDED]);
const doubleStatuses = new Set([DOUBLE_WALKOVER, DOUBLE_DEFAULT]);
const statusConstantKeys = new Set(Object.keys(matchUpStatusConstants));

type OutcomeOptions = GenerateOutcomeArgs & {
  matchUpFormat: string;
  pointsPerMinute: number;
  sideWeight: number;
};

type AggregateArgs = {
  sets: SetType[];
  parsedFormat: ParsedFormat;
  winningSide?: number;
  adjustSet: number;
  random?: () => number;
};

type SetGeneration = {
  matchUpStatus: MatchUpStatusUnion;
  random?: () => number;
  weightedRange: number[];
  reverseScores: number;
  weightIndex: number;
  incomplete?: boolean;
  set: SetType;
};

function validateOutcomeParams({
  matchUpStatusProfile,
  winningSide,
  defaultWithScorePercent,
  pointsPerMinute,
  sideWeight,
  matchUpFormat,
}: OutcomeOptions) {
  if (!isValidMatchUpFormat({ matchUpFormat }) && !overtimeRule(matchUpFormat))
    return { error: INVALID_MATCHUP_FORMAT };
  if (typeof matchUpStatusProfile !== 'object' || matchUpStatusProfile === null) return { error: INVALID_VALUES };
  // falsy means no winner was asked for (completion passes `!randomWinningSide && 1`)
  if (winningSide && winningSide !== 1 && winningSide !== 2)
    return { error: INVALID_VALUES, info: 'winningSide must be 1 or 2' };
  if (
    Number.isNaN(Number(defaultWithScorePercent)) ||
    Number.isNaN(Number(pointsPerMinute)) ||
    Number.isNaN(Number(sideWeight))
  )
    return { error: INVALID_VALUES };

  return undefined;
}

/**
 * An overtime format the scoring engine scores. A mock outcome is not a new use of the format: it is generated
 * for one a matchUp already carries, so the new-use refusal does not apply.
 */
function overtimeRule(matchUpFormat: string) {
  return parse(matchUpFormat)?.overtimeFormat ? resolveFormat(matchUpFormat, { allowOvertime: true }) : undefined;
}

function resolveMatchUpStatus({
  matchUpStatusProfile,
  random,
}: {
  matchUpStatusProfile: Record<string, number>;
  random?: () => number;
}) {
  const matchUpStatuses = Object.keys(matchUpStatusProfile).filter(
    (matchUpStatus): matchUpStatus is keyof typeof matchUpStatusConstants =>
      statusConstantKeys.has(matchUpStatus) && matchUpStatus !== COMPLETED,
  );
  // the weights themselves: summed over Object.keys of the ARRAY (its indices), the total was NaN and
  // the guard never fired, so { WALKOVER: 80, RETIRED: 80 } and negative weights passed (M8, 2026-10-17)
  const weights = matchUpStatuses.map((matchUpStatus) => matchUpStatusProfile[matchUpStatus]);
  if (!weights.every((weight) => typeof weight === 'number' && Number.isFinite(weight) && weight >= 0))
    return { error: INVALID_VALUES, info: 'status weights must be non-negative percentages', matchUpStatusProfile };
  const matchUpStatusTotals = weights.reduce((total, weight) => total + weight, 0);
  if (matchUpStatusTotals > 100)
    return { error: INVALID_VALUES, info: 'status weights exceed 100', matchUpStatusProfile };

  const matchUpStatusMap = matchUpStatuses.reduce(
    (statusMap: { pointer: number; valueMap: [number, MatchUpStatusUnion][] }, matchUpStatus) => {
      statusMap.pointer = statusMap.pointer + matchUpStatusProfile[matchUpStatus];
      statusMap.valueMap.push([statusMap.pointer, matchUpStatus]);
      return statusMap;
    },
    { pointer: 0, valueMap: [] },
  );

  const outcomePointer = randomInt(1, 100, random);
  const matchUpStatus: MatchUpStatusUnion = (matchUpStatusMap.valueMap.find((item) => outcomePointer <= item[0]) ?? [
    100,
    COMPLETED,
  ])[1];

  return { matchUpStatus };
}

/**
 * Whether a set is scored in its tiebreak fields: a tiebreak-only set carries its points there and no games, so an
 * aggregate totals those (as `analyzeMatchUp` does).
 */
function isTiebreakOnlySet(parsedFormat: ParsedFormat | undefined, set: SetType) {
  const { setNumber } = set;
  const isFinalSet = finalSetGoverns(
    parsedFormat,
    setNumber,
    setNumber === (parsedFormat?.exactly ?? parsedFormat?.bestOf),
  );
  const setFormat = governingSetFormat(parsedFormat, setNumber, isFinalSet);
  return !!setFormat?.tiebreakSet && !setFormat?.timed;
}

/** A side's aggregate points: tiebreak points for a tiebreak-only set, games otherwise. */
function aggregateTotal(sets: SetType[], side: 1 | 2, parsedFormat: ParsedFormat | undefined) {
  return sets.reduce((sum, set) => sum + setPoints(set, side, parsedFormat), 0);
}

function setPoints(set: SetType, side: 1 | 2, parsedFormat: ParsedFormat | undefined) {
  const points = isTiebreakOnlySet(parsedFormat, set) ? set[`side${side}TiebreakScore`] : set[`side${side}Score`];
  return points ?? 0;
}

function resolveAggregateWinningSide({ parsedFormat, winningSide, adjustSet, random, sets }: AggregateArgs) {
  const side1Total = aggregateTotal(sets, 1, parsedFormat);
  const side2Total = aggregateTotal(sets, 2, parsedFormat);
  const maxSetScore = parsedFormat?.setFormat?.outs ? parsedFormat.setFormat.outs * 3 : undefined;

  // A tiebreak-only set is valid only as a finished tiebreak, so its points are never adjusted: whole sets swap sides
  if (sets.some((set) => isTiebreakOnlySet(parsedFormat, set))) {
    const side = winningSide || (side1Total === side2Total ? randomInt(1, 2, random) : undefined);
    if (side) swapAggregateToward({ sets, side, side1Total, side2Total, parsedFormat });
    return side ?? (side1Total > side2Total ? 1 : 2);
  }

  if (winningSide) {
    const needsAdjustment =
      (winningSide === 1 && side1Total <= side2Total) || (winningSide === 2 && side2Total <= side1Total);

    if (needsAdjustment) {
      adjustAggregateForWinningSide({ sets, winningSide, side1Total, side2Total, maxSetScore, adjustSet, random });
    }
    return winningSide;
  }

  if (side1Total === side2Total) {
    const side = randomInt(1, 2, random);
    adjustAggregateBounded(sets, side, 1, maxSetScore, adjustSet);
    return side;
  }

  return side1Total > side2Total ? 1 : 2;
}

function adjustAggregateForWinningSide({
  maxSetScore,
  side1Total,
  side2Total,
  winningSide,
  adjustSet,
  random,
  sets,
}: Omit<AggregateArgs, 'parsedFormat'> & {
  maxSetScore?: number;
  side1Total: number;
  side2Total: number;
  winningSide: number;
}) {
  if (maxSetScore) {
    // Bounded format: swap scores if wrong side leads (preserves bounds)
    if (side1Total !== side2Total) {
      for (const s of sets) {
        [s.side1Score, s.side2Score] = [s.side2Score, s.side1Score];
        if (s.winningSide) s.winningSide = s.winningSide === 1 ? 2 : 1;
      }
    }
    // Break any remaining tie within bounds
    const newSide1Total = sets.reduce((sum: number, s: SetType) => sum + (s.side1Score ?? 0), 0);
    const newSide2Total = sets.reduce((sum: number, s: SetType) => sum + (s.side2Score ?? 0), 0);
    if (newSide1Total === newSide2Total) {
      adjustAggregateBounded(sets, winningSide, 1, maxSetScore, adjustSet);
    }
  } else {
    const diff = Math.abs(side1Total - side2Total) + randomInt(1, 3, random);
    const winKey = winningSide === 1 ? 'side1Score' : 'side2Score';
    sets[adjustSet][winKey] = (sets[adjustSet][winKey] ?? 0) + diff;
  }
}

/**
 * Puts `side` ahead on aggregate by swapping whole sets, which keeps every set a valid result. A trailing side takes
 * every set's scores from its opponent and so leads; a level aggregate swaps one set its opponent won on points.
 */
function swapAggregateToward({
  parsedFormat,
  side1Total,
  side2Total,
  sets,
  side,
}: {
  parsedFormat?: ParsedFormat;
  side1Total: number;
  side2Total: number;
  sets: SetType[];
  side: number;
}) {
  const sideTotal = side === 1 ? side1Total : side2Total;
  const opponentTotal = side === 1 ? side2Total : side1Total;
  if (sideTotal > opponentTotal) return;

  if (sideTotal < opponentTotal) {
    sets.forEach(swapSides);
    return;
  }

  const opponent = side === 1 ? 2 : 1;
  const opponentSet = sets.find(
    (set) => setPoints(set, opponent, parsedFormat) > setPoints(set, side as 1 | 2, parsedFormat),
  );
  if (opponentSet) swapSides(opponentSet);
}

/**
 *
 * @param {string} matchUpFormat - optional - TODS matchUpFormat code string - defaults to 'SET3-S:6/TB7'
 * @param {object} matchUpStatusProfile - optional - whole number percent for each target matchUpStatus { [matchUpStatus]: percentLikelihood }
 * @param {integer} pointsPerMinute - optional - value used for generating timed sets scores
 * @param {integer} sideWeight - optional - the larger the number the less likely a deciding (e.g. 3rd) set is generated
 * @param {integer} winningSide - optional - 1 or 2 forces the winningSide
 * @param {integer} defaultWithScorePercent - optional - percentage of the time a DEFAULT should include a score
 *
 * @returns {object} outcome - { score, winningSide, matchUpStatus }
 */
/** a generated outcome, as `setMatchUpStatus` takes it; a double exit carries no winningSide */
export type GeneratedOutcome = {
  matchUpStatus: MatchUpStatusUnion;
  winningSide?: number;
  score: Score;
};

export function generateOutcome(params: GenerateOutcomeArgs): ResultType & { outcome?: GeneratedOutcome };
// eslint-disable-next-line no-redeclare -- overload implementation
export function generateOutcome(params: GenerateOutcomeArgs) {
  const { winningSide: paramWinningSide, defaultWithScorePercent: rawDefaultPercent = 2 } = params;
  const {
    matchUpStatusProfile: givenStatusProfile, // { matchUpStatusProfile: {} } will always return only { matchUpStatus: COMPLETED }
    matchUpFormat = FORMAT_STANDARD,
    pointsPerMinute = 2.5,
    sideWeight = 4,
    random,
  } = params;

  const clampedDefaultPercent = Math.min(rawDefaultPercent, 100);

  // A double exit has no winner, so a forced winningSide leaves them out of the DEFAULT profile, which drew one about
  // 2 % of the time: a "won" matchUp came back with no winner. A caller's own profile is honoured as written —
  // completeDrawMatchUps forces side 1 and passes { DOUBLE_WALKOVER: 10 } meaning "side 1 wins whatever has a winner".
  const matchUpStatusProfile =
    givenStatusProfile ??
    (paramWinningSide
      ? Object.fromEntries(Object.entries(defaultStatusProfile).filter(([status]) => !doubleStatuses.has(status)))
      : defaultStatusProfile);

  const validation = validateOutcomeParams({
    winningSide: paramWinningSide,
    defaultWithScorePercent: clampedDefaultPercent,
    matchUpStatusProfile,
    pointsPerMinute,
    matchUpFormat,
    sideWeight,
  });
  if (validation?.error) return validation;

  const statusResult = resolveMatchUpStatus({ matchUpStatusProfile, random });
  if (statusResult.error) return statusResult;
  const { matchUpStatus } = statusResult as { matchUpStatus: MatchUpStatusUnion };

  const earlyOutcome = resolveEarlyOutcome({
    defaultWithScorePercent: clampedDefaultPercent,
    winningSide: paramWinningSide,
    matchUpStatus,
    random,
  });
  if (earlyOutcome) return earlyOutcome;

  const winningSide = isExit(matchUpStatus) ? paramWinningSide || randomInt(1, 2, random) : paramWinningSide;

  return generateScoredOutcome({
    pointsPerMinute,
    matchUpFormat,
    matchUpStatus,
    winningSide,
    sideWeight,
    random,
  });
}

function resolveEarlyOutcome({
  matchUpStatus,
  winningSide,
  defaultWithScorePercent,
  random,
}: {
  matchUpStatus: MatchUpStatusUnion;
  winningSide?: number;
  defaultWithScorePercent: number;
  random?: () => number;
}) {
  const noScore = { sets: [], scoreStringSide1: '', scoreStringSide2: '' };

  if (isExit(matchUpStatus)) {
    const resolvedWinningSide = winningSide || randomInt(1, 2, random);
    const outcome = {
      score: noScore,
      matchUpStatus,
      winningSide: resolvedWinningSide,
    };

    const scoreDefaulted = matchUpStatus === DEFAULTED && randomInt(1, 100, random) > 100 - defaultWithScorePercent;
    if (!scoreDefaulted) return { outcome };
  } else if (doubleStatuses.has(matchUpStatus)) {
    return { outcome: { score: noScore, matchUpStatus } };
  }

  return undefined;
}

function generateScoredOutcome({
  pointsPerMinute,
  matchUpFormat,
  matchUpStatus,
  winningSide,
  sideWeight,
  random,
}: OutcomeOptions & { matchUpStatus: MatchUpStatusUnion }) {
  const parsedFormat = parse(matchUpFormat);
  const { bestOf = 1, exactly, finalSetFormat } = parsedFormat ?? {};

  const sets: SetType[] = [];
  const weightedSide = randomInt(0, 1, random);
  const weightedRange = winningSide
    ? [winningSide - 1]
    : [...generateRange(0, sideWeight).map(() => weightedSide), 1 - weightedSide];

  const incompleteSet = incompleteStatuses.has(matchUpStatus);

  // if there is to be an incomplete set randomize which set is incomplete
  // for 3 sets this will always be setNumber 1 or setNumber 2
  // because it is not known in advance whether 3 sets will be generated
  const incompleteAt = incompleteSet && (randomPop(generateRange(1, exactly || bestOf), random) || 1);

  const rule = parsedFormat?.overtimeFormat ? overtimeRule(matchUpFormat) : undefined;
  if (parsedFormat && rule)
    return generateOvertimeOutcome({
      incompleteAt: incompleteAt || undefined,
      pointsPerMinute,
      matchUpFormat,
      matchUpStatus,
      parsedFormat,
      winningSide,
      random,
      rule,
    });

  // used to capture winner by RETIREMENT or DEFAULT
  let weightedWinningSide;

  const setsToGenerate = generateRange(1, (exactly ?? bestOf) + 1);
  for (const setNumber of setsToGenerate) {
    const isFinalSet = finalSetGoverns(parsedFormat, setNumber, setNumber === (exactly ?? bestOf));
    const { set, incomplete, winningSideNumber } = generateSet({
      setFormat: governingSetFormat(parsedFormat, setNumber, isFinalSet),
      incomplete: incompleteAt === setNumber,
      pointsPerMinute,
      matchUpStatus,
      weightedRange,
      setNumber,
      random,
    });
    sets.push(set);

    if (incomplete) {
      weightedWinningSide = winningSideNumber;
      break;
    }

    const analysis = analyzeMatchUp({ matchUp: { score: { sets }, matchUpFormat } });
    // For aggregate formats (e.g. SET2XA-S:T10), always play all sets — winner is by total points
    if (analysis.calculatedWinningSide && !parsedFormat?.aggregate) break;
  }

  // A level aggregate goes to the sudden-death decider, set N + 1, where the format names one
  const deciderSetNumber = aggregateDeciderSetNumber(parsedFormat);
  if (deciderSetNumber && finalSetFormat && !weightedWinningSide && aggregateIsLevel(sets, parsedFormat)) {
    const { set } = generateSet({
      weightedRange: winningSide ? [winningSide - 1] : weightedRange,
      setFormat: finalSetFormat,
      setNumber: deciderSetNumber,
      incomplete: false,
      pointsPerMinute,
      matchUpStatus,
      random,
    });
    if (winningSide && set.winningSide !== winningSide) swapSides(set);
    sets.push(set);
    weightedWinningSide = set.winningSide; // the decider settles it: no bolt is adjusted after it
  }

  const matchUpWinningSide = determineMatchUpWinningSide({
    weightedWinningSide,
    matchUpFormat,
    parsedFormat,
    winningSide,
    random,
    sets,
  });

  // add the side perspective stringScores
  const { score } = matchUpScore({
    winningSide: matchUpWinningSide,
    score: { sets },
    matchUpStatus,
  });

  const outcome = {
    winningSide: matchUpWinningSide,
    matchUpStatus,
    score,
  };

  return { outcome };
}

function swapSides(set: SetType) {
  [set.side1Score, set.side2Score] = [set.side2Score, set.side1Score];
  [set.side1TiebreakScore, set.side2TiebreakScore] = [set.side2TiebreakScore, set.side1TiebreakScore];
  set.winningSide = set.winningSide === 1 ? 2 : 1;
}

/** whether an aggregate is level on points, so its decider is owed; exported for its regression test */
export function aggregateIsLevel(sets: SetType[], parsedFormat: ParsedFormat | undefined): boolean {
  return sets.length > 0 && aggregateTotal(sets, 1, parsedFormat) === aggregateTotal(sets, 2, parsedFormat);
}

function determineMatchUpWinningSide({
  weightedWinningSide,
  matchUpFormat,
  parsedFormat,
  winningSide,
  random,
  sets,
}: {
  weightedWinningSide?: number;
  matchUpFormat: string;
  parsedFormat?: ParsedFormat;
  winningSide?: number;
  random?: () => number;
  sets: SetType[];
}) {
  if (weightedWinningSide) {
    return winningSide || weightedWinningSide;
  }

  if (parsedFormat?.aggregate && sets.length > 0) {
    const adjustSet = randomInt(0, sets.length - 1, random);
    return resolveAggregateWinningSide({
      parsedFormat,
      winningSide,
      adjustSet,
      random,
      sets,
    });
  }

  const analysis = analyzeMatchUp({ matchUp: { score: { sets }, matchUpFormat, winningSide } });
  return analysis.calculatedWinningSide;
}

/**
 *
 * @param {integer} setNumber
 * @param {object} setFormat
 * @param {integer[]} weightedRange - weights one side to reduce the number of "deciding sets", e.g. 3 set matchUps
 * @returns
 */
function generateSet({
  weightedRange = [0, 1],
  pointsPerMinute,
  matchUpStatus,
  incomplete,
  setFormat,
  setNumber,
  random,
}: {
  weightedRange?: number[];
  pointsPerMinute: number;
  matchUpStatus: MatchUpStatusUnion;
  incomplete: boolean;
  setFormat: SetFormat;
  setNumber: number;
  random?: () => number;
}): { set: SetType; incomplete?: boolean; winningSideNumber?: number } {
  const set: SetType = { setNumber };
  const { setTo, tiebreakFormat, tiebreakAt, tiebreakSet, timed, minutes, outs, combinedPointTotal } = setFormat;

  // will tend to be more likely to either reverse or not revderse all sets
  // preserves randomness of winningSide while reducing deciding set outcomes
  const weightIndex = randomInt(0, weightedRange.length - 1, random);
  const reverseScores = weightedRange[weightIndex];

  // a combined point total has no games, no setTo and no tiebreak: it fell through to the standard
  // set and came back COMPLETED with no score and no winner (30 of 30 seeds, 2026-10-17 assessment M4).
  // Placed after the draws every format makes, so no other format's stream moves
  if (combinedPointTotal) {
    return generateCombinedPointSet({
      combinedPointTotal,
      reverseScores,
      weightedRange,
      matchUpStatus,
      weightIndex,
      incomplete,
      random,
      set,
    });
  }

  if (timed) {
    return generateTimedSet({
      set,
      minutes,
      pointsPerMinute,
      reverseScores,
      weightedRange,
      weightIndex,
      incomplete,
      matchUpStatus,
      random,
    });
  }

  if (outs) {
    return generateOutsSet({ set, outs, reverseScores, weightedRange, weightIndex, incomplete, matchUpStatus, random });
  }

  if (incomplete) {
    return generateIncompleteStandardSet({
      tiebreakSet,
      weightedRange,
      matchUpStatus,
      weightIndex,
      tiebreakAt,
      random,
      setTo,
      set,
    });
  }

  return generateStandardSet({
    tiebreakFormat,
    reverseScores,
    weightedRange,
    weightIndex,
    tiebreakSet,
    tiebreakAt,
    setFormat,
    random,
    setTo,
    set,
  });
}

function generateTimedSet({
  pointsPerMinute,
  reverseScores,
  weightedRange,
  matchUpStatus,
  weightIndex,
  incomplete,
  minutes,
  random,
  set,
}: SetGeneration & { minutes?: number; pointsPerMinute: number }) {
  // parseTimedSet sets minutes whenever it sets timed.
  const calcPoints = Math.round(minutes! * pointsPerMinute); // T45 at 2.5 a minute scored 112.5
  const pointsVariation = Math.round(calcPoints * 0.2);
  const totalPoints = calcPoints + randomPop([1, -1], random)! * pointsVariation;
  // the use of weightedRandom applies a bell curve distribution to the difference in side scores
  // the larger the second value, the more pronounced the bell curve will be
  const sidePoints = weightedRandom(totalPoints, 2, undefined, random);
  const scores = [sidePoints, totalPoints - sidePoints];

  if (reverseScores) scores.reverse();
  const winningSideNumber = weightedRange[weightIndex] + 1;

  if (incomplete) {
    const [side1Score, side2Score] = scores;
    Object.assign(set, { side1Score, side2Score });
    if (completedMatchUpStatuses.includes(matchUpStatus)) {
      return { set, incomplete, winningSideNumber };
    }

    return { set, incomplete };
  }

  // sides could be tied
  const highSide = (scores[0] > scores[1] && 1) || (scores[1] > scores[0] && 2) || 0;
  if (!highSide) scores[randomInt(0, 1, random)] += 1;
  const resolvedHighSide = scores[0] > scores[1] ? 1 : 2; // sides are not tied
  if (resolvedHighSide !== winningSideNumber) scores.reverse();

  const [side1Score, side2Score] = scores;
  Object.assign(set, {
    side1Score,
    side2Score,
    winningSide: winningSideNumber,
  });

  return { set };
}

/**
 * A rally segment to a combined total: the loser takes fewer than half of it and the winner the rest,
 * which is complete and decisive under every tie resolution (ALLOW, DP, WB). A tie is never generated:
 * whether a level ALLOW total is legal depends on the structure (a winner-advancing draw refuses it),
 * which an outcome generator cannot see. An incomplete segment stops short of the total.
 */
function generateCombinedPointSet({
  combinedPointTotal,
  reverseScores,
  weightedRange,
  matchUpStatus,
  weightIndex,
  incomplete,
  random,
  set,
}: SetGeneration & { combinedPointTotal: number }) {
  const winningSideNumber = weightedRange[weightIndex] + 1;

  if (incomplete) {
    const played = randomInt(0, combinedPointTotal - 1, random);
    const side1Score = randomInt(0, played, random);
    Object.assign(set, { side1Score, side2Score: played - side1Score });
    if (completedMatchUpStatuses.includes(matchUpStatus)) return { set, incomplete, winningSideNumber };
    return { set, incomplete };
  }

  const loserScore = randomInt(0, Math.floor((combinedPointTotal - 1) / 2), random);
  const scores = [combinedPointTotal - loserScore, loserScore];
  if (weightedRange.length === 1) {
    if (winningSideNumber === 2) scores.reverse();
  } else if (reverseScores) {
    scores.reverse();
  }
  const [side1Score, side2Score] = scores;
  Object.assign(set, { side1Score, side2Score, winningSide: side1Score > side2Score ? 1 : 2 });
  return { set };
}

function generateOutsSet({
  reverseScores,
  weightedRange,
  matchUpStatus,
  weightIndex,
  incomplete,
  random,
  outs,
  set,
}: SetGeneration & { outs: number }) {
  // Outs-based scoring (e.g., wiffle ball innings with 3 outs)
  // Generates single-digit scores (0 to outs * 3)
  const maxScore = outs * 3;
  const scores = [randomInt(0, maxScore, random), randomInt(0, maxScore, random)];

  const winningSideNumber = weightedRange[weightIndex] + 1;
  if (reverseScores) scores.reverse();

  if (incomplete) {
    const [side1Score, side2Score] = scores;
    Object.assign(set, { side1Score, side2Score });
    if (completedMatchUpStatuses.includes(matchUpStatus)) {
      return { set, incomplete, winningSideNumber };
    }
    return { set, incomplete };
  }

  const [side1Score, side2Score] = scores;
  Object.assign(set, { side1Score, side2Score });
  if (side1Score !== side2Score) {
    set.winningSide = side1Score > side2Score ? 1 : 2;
  }

  return { set };
}

function generateIncompleteStandardSet({
  matchUpStatus,
  weightedRange,
  tiebreakSet,
  tiebreakAt,
  weightIndex,
  random,
  setTo,
  set,
}: Omit<SetGeneration, 'reverseScores'> & {
  tiebreakAt?: number;
  setTo?: number;
  tiebreakSet?: SetFormat['tiebreakSet'];
}) {
  if (tiebreakSet?.tiebreakTo) {
    // a tiebreak-only set carries its points in the tiebreak fields, and an unfinished one has not reached its target
    set.side1TiebreakScore = randomInt(0, tiebreakSet.tiebreakTo - 1, random);
    set.side2TiebreakScore = randomInt(0, tiebreakSet.tiebreakTo - 1, random);
  } else {
    // an advantage set has no tiebreak threshold: its games run up to the set's target
    const gamesCeiling = tiebreakAt ?? setTo ?? 0;
    set.side1Score = randomInt(0, gamesCeiling, random);
    set.side2Score = randomInt(0, gamesCeiling, random);
  }

  let winningSideNumber;
  if (completedMatchUpStatuses.includes(matchUpStatus)) {
    winningSideNumber = weightedRange[weightIndex] + 1;
  }

  return { set, incomplete: true, winningSideNumber };
}

type TiebreakFormat = NonNullable<SetFormat['tiebreakFormat']>;

type StandardSetGeneration = Omit<SetGeneration, 'matchUpStatus' | 'incomplete'> & {
  tiebreakFormat?: TiebreakFormat;
  tiebreakSet?: TiebreakFormat;
  tiebreakAt?: number;
  setFormat: SetFormat;
  setTo?: number;
};

/**
 * A draw that is made and discarded: a set with nothing to draw a value from still takes its draw from the seeded
 * stream, as it always has, so every draw after it lands where it did.
 */
function discardDraw(random?: () => number) {
  randomInt(0, 0, random);
}

function generateStandardSet({
  tiebreakFormat,
  reverseScores,
  weightedRange,
  weightIndex,
  tiebreakSet,
  tiebreakAt,
  setFormat,
  random,
  setTo,
  set,
}: StandardSetGeneration) {
  // weight the range of possible low scores such that tiebreak sets are less likely
  // A one-game margin with no tiebreak (`5WB1`) ends the moment a side reaches setTo, so the loser holds
  // at most setTo - 1; with setTo itself in the range and no `winBy` passed to the complement it
  // generated 5-7, a set that should have ended at 5-4 (5 of 30 seeds, assessment M4). Only that
  // format's range changes, so no other format's draws move.
  const { winBy } = setFormat;
  // a tiebreak-only set has no games: there is no low games value to draw, and its points are the tiebreak's
  let lowValue: number | undefined;
  if (setTo) {
    const lowCeiling = winBy === 1 && !tiebreakAt ? setTo - 1 : setTo;
    const range = generateRange(1, lowCeiling + 1).flatMap((value) =>
      generateRange(0, setTo + 2 - value).map(() => value),
    );
    lowValue = range[randomInt(0, range.length - 1, random)];
  } else {
    discardDraw(random);
  }

  const scores = setTo
    ? getSetComplement({
        isSide1: true,
        tiebreakAt,
        lowValue,
        setTo,
        winBy,
      })
    : false;
  const isTiebreakSet = !scores;
  const specifiedWinningSide = weightedRange.length === 1 && weightedRange[weightIndex] + 1;

  if (scores) {
    applyScoreOrientation({ scores, specifiedWinningSide, reverseScores });
    const [side1Score, side2Score] = scores;
    Object.assign(set, { side1Score, side2Score });
  }

  const setAnalysis = analyzeSet({
    matchUpScoringFormat: { setFormat },
    setObject: set,
  });

  let tiebreakWinningSide;
  if (setAnalysis.hasTiebreakCondition || isTiebreakSet) {
    tiebreakWinningSide = applyTiebreak({
      specifiedWinningSide,
      tiebreakFormat,
      reverseScores,
      isTiebreakSet,
      tiebreakSet,
      setAnalysis,
      random,
      set,
    });
  }

  set.winningSide = setAnalysis.winningSide || setAnalysis.leadingSide || specifiedWinningSide || tiebreakWinningSide;
  return { set };
}

function applyScoreOrientation({
  scores,
  specifiedWinningSide,
  reverseScores,
}: {
  scores: number[];
  specifiedWinningSide: number | false;
  reverseScores: number;
}) {
  if (specifiedWinningSide) {
    const highSide = scores[0] > scores[1] ? 1 : 2;
    if (highSide !== specifiedWinningSide) scores.reverse();
  } else if (reverseScores) {
    scores.reverse();
  }
}

type TiebreakApplication = {
  setAnalysis: ReturnType<typeof analyzeSet>;
  specifiedWinningSide: number | false;
  tiebreakFormat?: TiebreakFormat;
  tiebreakSet?: TiebreakFormat;
  random?: () => number;
  isTiebreakSet: boolean;
  reverseScores: number;
  set: SetType;
};

function applyTiebreak({
  specifiedWinningSide,
  tiebreakFormat,
  reverseScores,
  isTiebreakSet,
  tiebreakSet,
  setAnalysis,
  random,
  set,
}: TiebreakApplication) {
  const tiebreak = tiebreakFormat ?? tiebreakSet;
  const tiebreakTo = tiebreak?.tiebreakTo;
  // a set with no tiebreak target has no tiebreak points to draw
  if (!tiebreakTo) {
    discardDraw(random);
    return undefined;
  }
  const tiebreakNoAd = tiebreak.NoAD;
  const range = generateRange(1, tiebreakTo + 1).flatMap((value) =>
    generateRange(0, tiebreakTo + 2 - value).map(() => value),
  );
  const lowValue = range[randomInt(0, range.length - 1, random)];
  const scores = getTiebreakComplement({
    isSide1: true,
    tiebreakNoAd,
    tiebreakTo,
    lowValue,
  });

  if (!scores) return undefined;

  if (isTiebreakSet) {
    applyScoreOrientation({ scores, specifiedWinningSide, reverseScores });
    [set.side1TiebreakScore, set.side2TiebreakScore] = scores;
    return (scores[0] > scores[1] && 1) || (scores[1] > scores[0] && 2) || undefined;
  }

  if (setAnalysis.leadingSide === 2) {
    [set.side1TiebreakScore, set.side2TiebreakScore] = scores;
  } else {
    [set.side2TiebreakScore, set.side1TiebreakScore] = scores;
  }

  return undefined;
}

/**
 * Adjusts aggregate scores by `diff` favoring `side`, keeping all scores within bounds.
 * For unbounded formats (maxSetScore undefined), falls back to simple increment.
 */
function adjustAggregateBounded(
  sets: SetType[],
  side: number,
  diff: number,
  maxSetScore: number | undefined,
  adjustSet: number,
) {
  const winKey = side === 1 ? 'side1Score' : 'side2Score';
  const loseKey = side === 1 ? 'side2Score' : 'side1Score';

  if (!maxSetScore) {
    // a tiebreak-only set never reaches here (its sets swap instead), so an absent score is a game score of 0
    sets[adjustSet][winKey] = (sets[adjustSet][winKey] ?? 0) + diff;
    return;
  }

  let remaining = diff;
  // Prefer decrementing the losing side to stay within score bounds
  for (let i = 0; remaining > 0 && i < sets.length; i++) {
    const idx = (adjustSet + i) % sets.length;
    const available = sets[idx][loseKey] ?? 0;
    if (available > 0) {
      const sub = Math.min(remaining, available);
      sets[idx][loseKey] = available - sub;
      remaining -= sub;
    }
  }
  // If still needed, increment the winning side
  for (let i = 0; remaining > 0 && i < sets.length; i++) {
    const idx = (adjustSet + i) % sets.length;
    const score = sets[idx][winKey] ?? 0;
    const headroom = maxSetScore - score;
    if (headroom > 0) {
      const add = Math.min(remaining, headroom);
      // an absent score is a game score of 0, as the headroom reads it, never undefined + add
      sets[idx][winKey] = score + add;
      remaining -= add;
    }
  }
}
