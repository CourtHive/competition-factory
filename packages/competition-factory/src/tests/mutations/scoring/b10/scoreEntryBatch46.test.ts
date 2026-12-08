import { submitScoreChange } from '@Mutate/score/staticScoreChange/submitScoreChange';
import { keyValueMatchUpScore } from '@Scoring/entry/keyValueScore/keyValueScore';
import { describe, expect, it } from 'vitest';

// constants and fixtures
import { INVALID_SET_NUMBER, MISSING_VALUE } from '@Constants/errorConditionConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';

function enterKeys(matchUp: any, keys: any[]) {
  for (const key of keys) ({ matchUp } = keyValueMatchUpScore({ ...key, matchUp }));
  return matchUp;
}

function decidedMatchUp(): any {
  return {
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
}

describe('submitScoreChange', () => {
  it('accepts 0 as a set score', () => {
    const matchUp = {
      score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 1, winningSide: 1 }] },
      matchUpFormat: FORMAT_STANDARD,
    };
    let result: any = submitScoreChange({ matchUp, sideNumber: 2, setNumber: 1, value: 0 } as any);
    expect(result.error).not.toEqual(MISSING_VALUE);
    expect(result.result).toEqual(true);
    expect(result.modifiedSet).toMatchObject({ side1Score: 6, side2Score: 0, winningSide: 1 });

    result = submitScoreChange({ matchUp, sideNumber: 2, setNumber: 1 } as any);
    expect(result.error).toEqual(MISSING_VALUE);
  });

  it('refuses a change to the deciding set without changing the supplied set', () => {
    const matchUp = decidedMatchUp();
    const before = structuredClone(matchUp);
    const result: any = submitScoreChange({ matchUp, sideNumber: 2, setNumber: 3, value: 2 } as any);
    expect(result.error).toEqual(INVALID_SET_NUMBER);
    expect(matchUp).toEqual(before);
  });

  it('does not change the supplied set when the change is accepted', () => {
    const matchUp = decidedMatchUp();
    const before = structuredClone(matchUp);
    const result: any = submitScoreChange({ matchUp, sideNumber: 1, setNumber: 2, value: 1 } as any);
    expect(result.result).toEqual(true);
    expect(result.modifiedSet).toMatchObject({ side1Score: 1, side2Score: 6, winningSide: 2 });
    expect(matchUp).toEqual(before);
  });

  it('accepts a score record without sets', () => {
    const matchUp = { score: {}, matchUpFormat: FORMAT_STANDARD };
    let result: any;
    expect(() => {
      result = submitScoreChange({ matchUp, sideNumber: 1, setNumber: 1, value: 6 } as any);
    }).not.toThrow();
    expect(result.modifiedSet).toMatchObject({ setNumber: 1, side1Score: 6 });
  });
});

describe('keyValueScore', () => {
  it('restores the set winner when a retirement is removed from a timed 4-0', () => {
    const matchUpFormat = 'SET3-S:T10';
    const keys = [{ value: 4 }, { value: '-' }, { value: 0 }, { lowSide: 2, value: 'r' }, { value: 'backspace' }];
    const matchUp = enterKeys({ scoreString: undefined, sets: [], matchUpFormat }, keys);
    expect(matchUp.sets[0]).toMatchObject({ side1Score: 4, side2Score: 0, winningSide: 1 });
    expect(matchUp.sets.length).toEqual(2);
  });

  it('removes one digit from a stored match tiebreak under a regular set format', () => {
    const matchUpFormat = 'SET3-S:6/TB7';
    const matchUp = enterKeys(
      {
        matchUpFormat,
        scoreString: '6-3 3-6 [12-10',
        sets: [
          { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
          { setNumber: 2, side1Score: 3, side2Score: 6, winningSide: 2 },
          { setNumber: 3, side1TiebreakScore: 12, side2TiebreakScore: 10 },
        ],
      },
      [{ value: 'backspace' }],
    );
    expect(matchUp.scoreString).not.toContain('NaN');
    expect(matchUp.scoreString).toEqual('6-3 3-6 [12-1');
    const { side1TiebreakScore, side2TiebreakScore } = matchUp.sets[2];
    expect(Number.isFinite(side1TiebreakScore)).toEqual(true);
    expect([side1TiebreakScore, side2TiebreakScore]).toEqual([12, 1]);
  });
});
