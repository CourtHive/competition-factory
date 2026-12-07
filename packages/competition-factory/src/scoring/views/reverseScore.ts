import { generateScoreString } from '@Scoring/views/generateScoreString';
import { definedAttributes } from '@Tools/definedAttributes';

// constants
import { ErrorType, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { SUCCESS } from '@Constants/resultConstants';

// types
import type { Score, Set } from '@Types/tournamentTypes';

/** the score from side 2's perspective; a score string is the generator's refusal when the sets could not be read */
export type ReversedScore = {
  sets: Set[];
  scoreStringSide1: ReturnType<typeof generateScoreString>;
  scoreStringSide2: ReturnType<typeof generateScoreString>;
};

type ReverseScoreResult = {
  reversedScore?: ReversedScore;
  success?: boolean;
  error?: ErrorType;
};

// the declared request; a score with no sets reverses to the empty score
export function reverseScore(params?: { score?: Score; setTBlast?: boolean }): ReverseScoreResult;
// eslint-disable-next-line no-redeclare -- overload implementation
export function reverseScore(params?: { score?: Score; setTBlast?: boolean }): ReverseScoreResult {
  if (!params?.score) return { error: MISSING_VALUE };
  const sets: Set[] = params.score.sets ?? [];
  // every other attribute of the set (notes, duration, games) is carried forward, so two reversals restore the set
  const reversedSets: Set[] = sets.map((set) => {
    const {
      side1TiebreakScore,
      side2TiebreakScore,
      side1PointScore,
      side2PointScore,
      winningSide,
      side1Score,
      side2Score,
      setNumber,
    } = set;
    return definedAttributes({
      ...set,
      winningSide: winningSide ? 3 - winningSide : undefined,
      side1TiebreakScore: side2TiebreakScore,
      side2TiebreakScore: side1TiebreakScore,
      side1PointScore: side2PointScore,
      side2PointScore: side1PointScore,
      side1Score: side2Score,
      side2Score: side1Score,
      setNumber,
    });
  });

  const setTBlast = params?.setTBlast;
  const scoreStringSide1 = generateScoreString({ setTBlast, sets: reversedSets });
  const scoreStringSide2 = generateScoreString({
    sets: reversedSets,
    reversed: true,
    setTBlast,
  });

  return {
    reversedScore: { sets: reversedSets, scoreStringSide1, scoreStringSide2 },
    ...SUCCESS,
  };
}
