import { keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';
import { describe, expect, it } from 'vitest';

// constants
import { IN_PROGRESS } from '@Constants/matchUpStatusConstants';

/**
 * Every keyed result says whether the key changed the score (`updated` is a boolean) and carries a matchUp status only
 * when there is one: a caller's empty status is no status. A key the entry declines leaves the score as it was.
 */
const matchUpFormat = 'SET3-S:6/TB7';
const states: any[] = [
  { scoreString: undefined, sets: [] },
  { scoreString: '2-1', sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] },
  { scoreString: '6-3 ', sets: [{ setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 }] },
];
const keys = [' ', '-', '/', '(', ')', 'i', 's', 'r', 'w', 'd', 'a', 'backspace', 0, 1, 7, 9];

describe('a keyed result states whether it updated, and no empty status', () => {
  for (const matchUpStatus of ['', undefined, IN_PROGRESS] as any[]) {
    it(`given status ${JSON.stringify(matchUpStatus)}`, () => {
      const wrong: string[] = [];
      for (const state of states)
        for (const value of keys)
          for (const lowSide of [1, 2]) {
            const result = keyValueScore({ ...state, matchUpStatus, value, lowSide, matchUpFormat });
            const declined =
              !result.updated && result.scoreString !== undefined && result.scoreString !== state.scoreString;
            if (typeof result.updated !== 'boolean' || (result.matchUpStatus as string) === '' || declined)
              wrong.push(JSON.stringify({ scoreString: state.scoreString, value, lowSide, result }));
          }
      expect(wrong).toEqual([]);
    });
  }

  it('a declined digit after a game score keeps the score and the status', () => {
    const result = keyValueScore({ ...states[1], matchUpStatus: IN_PROGRESS, value: 7, lowSide: 1, matchUpFormat });
    expect(result).toMatchObject({ updated: false, scoreString: '2-1', matchUpStatus: IN_PROGRESS });
  });
});
