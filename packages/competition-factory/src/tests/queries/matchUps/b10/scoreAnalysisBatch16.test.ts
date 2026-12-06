import { getScoreComponents } from '@Query/matchUp/scoreComponents';
import { analyzeMatchUp } from '@Query/matchUp/analyzeMatchUp';
import { describe, expect, it } from 'vitest';

describe('score analysis', () => {
  it('reports a recorded zero game score as an existing value', () => {
    const matchUp = {
      matchUpFormat: 'SET3-S:6/TB7',
      score: { sets: [{ setNumber: 1, side1Score: 0, side2Score: 3 }] },
    };
    const result: any = analyzeMatchUp({ matchUp, sideNumber: 1, setNumber: 1 } as any);
    expect(result.hasExistingValue).toEqual(true);
    expect(result.existingValue).toEqual(0);
  });

  it('reports a recorded zero tiebreak score as an existing value', () => {
    const matchUp = {
      matchUpFormat: 'SET3-S:6/TB7',
      score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 7, side1TiebreakScore: 0, side2TiebreakScore: 7 }] },
    };
    const result: any = analyzeMatchUp({ matchUp, sideNumber: 1, setNumber: 1, isTiebreakValue: true } as any);
    expect(result.hasExistingValue).toEqual(true);
    expect(result.existingValue).toEqual(0);
  });

  it('credits no game for a level, unfinished match tiebreak', () => {
    const score = {
      sets: [
        { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
        { setNumber: 2, side1Score: 3, side2Score: 6, winningSide: 2 },
        { setNumber: 3, side1TiebreakScore: 5, side2TiebreakScore: 5 },
      ],
    };
    expect(getScoreComponents({ score } as any).games).toEqual([9, 9]);
  });
});
