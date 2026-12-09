import { keyValueScore } from '@Scoring/entry/keyValueScore/keyValueScore';
import { describe, expect, it } from 'vitest';
import { enterValues } from './primitives';

// constants
import { RETIRED } from '@Constants/matchUpStatusConstants';

/**
 * Regressions for keyed score entry found by a type-annotation pass.
 *
 * - A backspace in timed entry stored `true` as a score and removed two characters.
 * - A backspace dropped a zero match-tiebreak score.
 * - A timed 4-0 score could not take an outcome key.
 * - Omitting `sets` threw.
 * - The valid-key check tested substrings of the joined key list, so "hift" was accepted.
 */

const TIMED1x10 = 'SET1-S:T10';
const MATCH_TIEBREAK_FORMAT = 'SET3-S:6/TB7-F:TB10';

function newMatchUp(matchUpFormat: string) {
  return { scoreString: undefined, sets: [], matchUpFormat };
}

describe('keyed score entry', () => {
  it('a backspace in timed entry keeps a numeric score and removes one character', () => {
    const { matchUp } = enterValues({
      values: [{ value: 1 }, { value: 2 }, { value: '-' }, { value: 'backspace' }],
      matchUp: newMatchUp(TIMED1x10),
    });

    expect(matchUp.scoreString?.trim()).toEqual('12');
    expect(matchUp.sets?.length).toEqual(1);
    expect(typeof matchUp.sets?.[0].side1Score).toEqual('number');
    expect(matchUp.sets?.[0].side1Score).toEqual(12);
  });

  it('a backspace on a timed score leaves the remaining digits as a number', () => {
    const { matchUp } = enterValues({
      values: [{ value: 1 }, { value: 2 }, { value: 'backspace' }],
      matchUp: newMatchUp(TIMED1x10),
    });

    expect(matchUp.scoreString?.trim()).toEqual('1');
    expect(matchUp.sets?.[0].side1Score).toEqual(1);
  });

  it('a backspace keeps a zero match-tiebreak score', () => {
    const values = [
      { lowSide: 2, value: 3 },
      { lowSide: 1, value: 3 },
      { lowSide: 1, value: 0 },
    ];
    let { matchUp } = enterValues({ values, matchUp: newMatchUp(MATCH_TIEBREAK_FORMAT) });
    expect(matchUp.scoreString?.trim()).toEqual('6-3 3-6 [0-10');

    // the derived high score goes first, leaving the entered zero
    ({ matchUp } = enterValues({ values: [{ value: 'backspace' }], matchUp }));
    expect(matchUp.scoreString?.trim()).toEqual('6-3 3-6 [0');
    expect(matchUp.sets?.[2].side1TiebreakScore).toEqual(0);

    ({ matchUp } = enterValues({ values: [{ value: 'backspace' }], matchUp }));
    expect(matchUp.scoreString?.trim()).toEqual('6-3 3-6');
    expect(matchUp.sets?.length).toEqual(2);
  });

  it('a backspace removes a match-tiebreak score whose high score is side 2', () => {
    const values = [
      { lowSide: 2, value: 3 },
      { lowSide: 1, value: 3 },
      { lowSide: 1, value: 3 },
    ];
    let { matchUp } = enterValues({ values, matchUp: newMatchUp(MATCH_TIEBREAK_FORMAT) });
    expect(matchUp.scoreString?.trim()).toEqual('6-3 3-6 [3-10');

    ({ matchUp } = enterValues({ values: [{ value: 'backspace' }], matchUp }));
    expect(matchUp.scoreString?.trim()).toEqual('6-3 3-6 [3');
    expect(matchUp.sets?.[2].side1TiebreakScore).toEqual(3);
  });

  it('a timed 4-0 score takes an outcome key', () => {
    const { matchUp, messages } = enterValues({
      values: [{ value: 4 }, { value: '-' }, { value: 0 }, { value: 'r', lowSide: 2 }],
      matchUp: newMatchUp(TIMED1x10),
    });

    expect(messages).toEqual([]);
    expect(matchUp.matchUpStatus).toEqual(RETIRED);
    expect(matchUp.scoreString?.trim()).toEqual('4-0 RET');
    expect(matchUp.winningSide).toEqual(1);
  });

  it('a timed 0-4 score takes an outcome key', () => {
    const { matchUp, messages } = enterValues({
      values: [{ value: 0 }, { value: '-' }, { value: 4 }, { value: 'r', lowSide: 1 }],
      matchUp: newMatchUp(TIMED1x10),
    });

    expect(messages).toEqual([]);
    expect(matchUp.matchUpStatus).toEqual(RETIRED);
    expect(matchUp.winningSide).toEqual(2);
  });

  it('omitted sets are treated as no sets', () => {
    const result: any = keyValueScore({ value: '3', lowSide: 2, matchUpFormat: 'SET3-S:6/TB7' } as any);
    expect(result.updated).toEqual(true);
    expect(result.sets.length).toEqual(1);
  });

  it.each(['hift', 'shif', ',', ''])('rejects the key %j', (value) => {
    const result: any = keyValueScore({ value, sets: [], matchUpFormat: 'SET3-S:6/TB7' } as any);
    expect(result.updated).toEqual(false);
    expect(result.info).toEqual('invalid key');
  });
});
