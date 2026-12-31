import { at, clear, enter, expectSameAsNewDraw, generate, loserGoesTo, loserOf } from './standingDraw';
import { played, players, present, refused, winnerGoesTo, winnerOf } from './standingDraw';
import { describe, expect, it } from 'vitest';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';

/**
 * CLEARS. Two players who each carry an exit can meet: the match they meet in is then a double exit that nobody
 * entered. Either of the two results that made it can be cleared, unless a result has been entered further on that
 * depends on it. What the exits themselves decided further on is not such a result.
 */

const carry = { propagateExitStatus: true };
const doubleExits: (string | undefined)[] = [DOUBLE_WALKOVER, DOUBLE_DEFAULT];

describe('either of two carried exits that met can be cleared while nothing further on is entered', () => {
  const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };
  const origin = (roundPosition: number) => at('Main', 1, roundPosition);
  const cases = [WALKOVER, DEFAULTED].flatMap((status) => [1, 2].map((cleared) => [status, cleared] as const));

  it.each(cases)('two carried %s: clearing the result of match %i leaves the other on its own', (status, cleared) => {
    const exit = { matchUpStatus: status, winningSide: 1 };
    const kept = 3 - cleared;
    generate(consolation);
    enter(origin(1), exit, carry);
    enter(origin(2), exit, carry);
    const met = () => loserGoesTo(origin(1));
    expect(doubleExits).toContain(met().matchUpStatus);
    expect(met().winningSide).toBeUndefined();

    enter(origin(cleared), clear);

    expect(origin(cleared).matchUpStatus).toBe(TO_BE_PLAYED);
    // the exit that stands waits there for whoever loses the cleared match
    expect(met().matchUpStatus).toBe(status);
    expect(met().winningSide).toBeUndefined();
    expect(players(met()).filter(Boolean)).toEqual([loserOf(origin(kept))]);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(origin(kept), exit, carry);
    });
  });

  it('the two exits need not be of one kind', () => {
    generate(consolation);
    enter(origin(1), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    enter(origin(2), { matchUpStatus: DEFAULTED, winningSide: 1 }, carry);
    expect(loserGoesTo(origin(1)).winningSide).toBeUndefined();

    enter(origin(2), clear);

    expect(loserGoesTo(origin(1)).matchUpStatus).toBe(WALKOVER);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(origin(1), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    });
  });
});

describe('only a result entered further on holds the two exits that met', () => {
  const four = { drawType: COMPASS, drawSize: 16 };
  const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
  const origin = (roundPosition: number) => at('East', 1, roundPosition);
  /** the match the two players who are out meet in, and the two matches beyond it */
  const met = () => loserGoesTo(origin(1));
  const awarded = () => winnerGoesTo(met());
  const beyond = () => winnerGoesTo(awarded());

  /** two carried exits meet; their neighbours play, so that somebody is awarded the match after the double exit */
  function metAndAwarded() {
    generate(four);
    enter(origin(1), exit, carry);
    enter(origin(2), exit, carry);
    for (const roundPosition of [3, 4]) enter(origin(roundPosition), played(1));
    enter(loserGoesTo(origin(3)), played(1));
    expect(met().matchUpStatus).toBe(DOUBLE_WALKOVER);
    // decided by the exits alone: nobody entered this
    expect(awarded()).toMatchObject({ matchUpStatus: WALKOVER });
    expect(winnerOf(awarded())).toBe(winnerOf(loserGoesTo(origin(3))));
    expect(players(beyond())).toContain(winnerOf(awarded()));
  }
  const withoutTheFirst = () => {
    generate(four);
    enter(origin(2), exit, carry);
    for (const roundPosition of [3, 4]) enter(origin(roundPosition), played(1));
    enter(loserGoesTo(origin(3)), played(1));
  };

  it('a clear is accepted while the exits alone have decided what follows', () => {
    metAndAwarded();
    enter(origin(1), clear);

    expect(origin(1).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(met().matchUpStatus).toBe(WALKOVER);
    expect(awarded().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(present(beyond())).toBe(0);
    expectSameAsNewDraw(withoutTheFirst);
  });

  it('a change to a played result is accepted while the exits alone have decided what follows', () => {
    metAndAwarded();
    enter(origin(1), played(1));

    expect(met().matchUpStatus).toBe(WALKOVER);
    expect(winnerOf(met())).toBe(loserOf(origin(1)));
    expectSameAsNewDraw(() => {
      generate(four);
      enter(origin(1), played(1));
      enter(origin(2), exit, carry);
      for (const roundPosition of [3, 4]) enter(origin(roundPosition), played(1));
      enter(loserGoesTo(origin(3)), played(1));
    });
  });

  it('a clear and a change are refused once the player the exits sent on has a result, until it is cleared', () => {
    metAndAwarded();
    for (const roundPosition of [5, 6, 7, 8]) enter(origin(roundPosition), played(1));
    for (const roundPosition of [5, 7]) enter(loserGoesTo(origin(roundPosition)), played(1));
    enter(winnerGoesTo(loserGoesTo(origin(5))), played(1));
    expect(present(beyond())).toBe(2);
    enter(beyond(), played(1));

    for (const roundPosition of [1, 2]) {
      refused(origin(roundPosition), clear);
      refused(origin(roundPosition), played(1));
    }

    enter(beyond(), clear);
    enter(origin(1), clear);
    expect(origin(1).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(met().matchUpStatus).toBe(WALKOVER);
  });
});
