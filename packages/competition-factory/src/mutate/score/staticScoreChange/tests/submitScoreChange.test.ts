import { submitScoreChange } from '@Mutate/score/staticScoreChange/submitScoreChange';
import { expect, test } from 'vitest';

// constants and fixtures
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import {
  INVALID_VALUES,
  MISSING_VALUE,
  MISSING_MATCHUP,
  INVALID_SET_NUMBER,
  MISSING_SET_NUMBER,
  MISSING_SIDE_NUMBER,
  INVALID_SIDE_NUMBER,
} from '@Constants/errorConditionConstants';

test('submitScoreChange smoke test', () => {
  const matchUp = {
    score: {
      sets: [
        { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
        { setNumber: 2, side1Score: 3, side2Score: 6, winningSide: 2 },
        {
          setNumber: 3,
          side1Score: 7,
          side2Score: 6,
          side1TiebreakScore: 7,
          side2TiebreakScore: 3,
          winningSide: 1,
        },
      ],
    },
    winningSide: 1,
    matchUpFormat: FORMAT_STANDARD,
  };

  let { result, error } = submitScoreChange();
  expect(result).toEqual(false);
  expect(error).toEqual(MISSING_MATCHUP);

  ({ result, error } = submitScoreChange({ matchUp }));
  expect(result).toEqual(false);
  expect(error).toEqual(MISSING_SIDE_NUMBER);

  ({ result, error } = submitScoreChange({ matchUp, sideNumber: 2 }));
  expect(result).toEqual(false);
  expect(error).toEqual(MISSING_SET_NUMBER);

  ({ result, error } = submitScoreChange({
    matchUp,
    sideNumber: 2,
    setNumber: 3,
  }));
  expect(result).toEqual(false);
  expect(error).toEqual(MISSING_VALUE);

  ({ result, error } = submitScoreChange({
    matchUp,
    sideNumber: 3,
    setNumber: 3,
    value: 2,
  }));
  expect(result).toEqual(false);
  expect(error).toEqual(INVALID_SIDE_NUMBER);

  ({ result, error } = submitScoreChange({
    matchUp,
    sideNumber: 2,
    setNumber: 3,
    value: 2,
  }));
  expect(result).toEqual(false);
  expect(error).toEqual(INVALID_SET_NUMBER);

  ({ result } = submitScoreChange({
    matchUp,
    sideNumber: 1,
    setNumber: 3,
    value: 6,
  }));
  expect(result).toEqual(true);

  /*
  ({ result, error } = submitScoreChange({
    matchUp,
    sideNumber: 1,
    setNumber: 3,
    value: 4,
  }));
  console.log(result, error);
  */
});

test('a set score or tiebreak score that is not a number is refused, not written into the set', () => {
  const matchUp = () => ({
    matchUpFormat: FORMAT_STANDARD,
    score: {
      sets: [
        { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
        { setNumber: 2, side1Score: 3, side2Score: 2 },
      ],
    },
  });

  // control: a number is written into the set
  const accepted = submitScoreChange({ matchUp: matchUp(), sideNumber: 1, setNumber: 2, value: 4 });
  expect(accepted).toEqual({ result: true, modifiedSet: { setNumber: 2, side1Score: 4, side2Score: 2 } });

  for (const value of ['4', 'x']) {
    expect(submitScoreChange({ matchUp: matchUp(), sideNumber: 1, setNumber: 2, value })).toEqual({
      result: false,
      error: INVALID_VALUES,
    });
    expect(
      submitScoreChange({ matchUp: matchUp(), sideNumber: 2, setNumber: 2, value, isTiebreakValue: true }),
    ).toEqual({ result: false, error: INVALID_VALUES });
  }

  // a game's point score may be a string ('30', 'A')
  const points = submitScoreChange({ matchUp: matchUp(), sideNumber: 1, setNumber: 2, value: '30', isGameValue: true });
  expect(points.result).toEqual(true);
  expect(points.modifiedSet).toMatchObject({ side1PointScore: '30' });
});
