import { generateScoreString } from '@Scoring/views/generateScoreString';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';

// Fixtures
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';

type SetValues = readonly (readonly (number | undefined)[])[];

function generateSetScores(setValues: SetValues) {
  return setValues.map(([side1Score, side2Score, side1TiebreakScore, side2TiebreakScore], index) => {
    return {
      side1Score,
      side2Score,
      side1TiebreakScore,
      side2TiebreakScore,
      setNumber: index + 1,
    };
  });
}

type GenerateMatchUpOutcomeArgs = {
  matchUpFormat?: string;
  setValues: SetValues;
};

export function generateMatchUpOutcome({
  matchUpFormat = FORMAT_STANDARD,
  setValues,
}: GenerateMatchUpOutcomeArgs): any {
  const generatedSets = generateSetScores(setValues);
  const sets = generatedSets.map((set) => {
    const { setNumber } = set;
    const { winningSide } = analyzeMatchUp({
      matchUp: {
        score: { sets: generatedSets },
        matchUpFormat,
      },
      setNumber,
    });
    return Object.assign(set, { winningSide });
  });
  const analysis = analyzeMatchUp({
    matchUp: { score: { sets }, matchUpFormat },
  });
  const { calculatedWinningSide: winningSide } = analysis;
  const outcome = {
    matchUpFormat,
    sets,
  };
  // without a winningSide the sets are written in side order, so each string already reads from its own side
  const scoreStringSide1 = generateScoreString(outcome);
  const scoreStringSide2 = generateScoreString({
    ...outcome,
    reversed: true,
  });
  const score = {
    sets,
    scoreStringSide1,
    scoreStringSide2,
  };
  Object.assign(outcome, { score, winningSide });
  return outcome;
}
