import { at, attempt, clear, drawId, enter, expectSameAsNewDraw, generate, generateTeams } from './standingDraw';
import { loserGoesTo, loserOf, played, players, present, refused, win, winnerGoesTo, winnerOf } from './standingDraw';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FEED_IN_CHAMPIONSHIP, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE, SCORE, STATUS } from '@Constants/matchUpActionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { HydratedMatchUp } from '@Types/hydrated';

/**
 * EXITS AND CARRYING THEM. A walkover or a default can be carried: the player who is out goes to the next structure
 * with the exit, and whoever meets them there wins by it. `propagateExitStatus` on the call decides whether this
 * result is carried.
 */

const carry = { propagateExitStatus: true };
const keep = { propagateExitStatus: false };
const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };
const firstRound = { drawType: FIRST_ROUND_LOSER_CONSOLATION };
const exits = [WALKOVER, DEFAULTED] as const;
const other = (matchUpStatus: string) => (matchUpStatus === WALKOVER ? DEFAULTED : WALKOVER);
const first = () => at('Main', 1, 1);
const second = () => at('Main', 1, 2);
/** the match the losers of the first two matches meet in */
const receiver = () => loserGoesTo(first());

describe.each(exits)('a carried %s entered again for the same winner', (matchUpStatus) => {
  const exit = { matchUpStatus, winningSide: 1 };
  function carried() {
    generate(consolation);
    enter(second(), played(1));
    enter(first(), exit, carry);
    expect(receiver()).toMatchObject({ matchUpStatus });
    expect(winnerOf(receiver())).toBe(loserOf(second()));
  }
  const notCarried = () => {
    generate(consolation);
    enter(second(), played(1));
    enter(first(), exit, keep);
  };

  it('is no longer carried when the flag is false: the draw is the one in which it never was', () => {
    carried();
    enter(first(), exit, keep);

    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(receiver().winningSide).toBeUndefined();
    expect(players(receiver())).toEqual([loserOf(first()), loserOf(second())]);
    expectSameAsNewDraw(notCarried);
  });

  it('stays carried when the flag is left out', () => {
    carried();
    enter(first(), exit);

    expect(receiver()).toMatchObject({ matchUpStatus });
    expect(winnerOf(receiver())).toBe(loserOf(second()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(second(), played(1));
      enter(first(), exit, carry);
    });
  });

  it('leaves the exit carried from the neighbouring match as it was decided there', () => {
    generate(consolation);
    enter(first(), exit, carry);
    enter(second(), exit, carry);
    // both losers are out: nobody wins the match they meet in
    expect(receiver().winningSide).toBeUndefined();

    enter(first(), exit, keep);

    // the first loser is back in play and wins by the exit the neighbour's loser still carries
    expect(receiver()).toMatchObject({ matchUpStatus });
    expect(winnerOf(receiver())).toBe(loserOf(first()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(first(), exit, keep);
      enter(second(), exit, carry);
    });
  });

  it('is refused with an error while the player it advanced has played on, and accepted once that is cleared', () => {
    generate(firstRound);
    enter(second(), played(1));
    enter(first(), exit, carry);
    const laterResults = () => {
      enter(at('Main', 1, 3), played(1));
      enter(at('Main', 1, 4), played(1));
      enter(loserGoesTo(at('Main', 1, 3)), played(1));
    };
    laterResults();
    const next = () => winnerGoesTo(receiver());
    expect(players(next())).toContain(loserOf(second()));
    expect(present(next())).toBe(2);
    enter(next(), played(1));

    const answer = refused(first(), exit, keep);
    expect(answer.error.code).toBeDefined();
    expect(receiver()).toMatchObject({ matchUpStatus });

    enter(next(), clear);
    enter(first(), exit, keep);
    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expectSameAsNewDraw(() => {
      generate(firstRound);
      enter(second(), played(1));
      enter(first(), exit, keep);
      laterResults();
    });
  });
});

describe.each([
  ['players', generate, (target: HydratedMatchUp) => enter(target, played(1))],
  ['teams', generateTeams, (target: HydratedMatchUp) => win(target, 1)],
] as const)('a carried exit whose kind is changed for the same winner, flag left out: %s', (_kind, build, play) => {
  it.each(exits)('a carried %s stays carried and reads as the other kind where it was carried to', (from) => {
    const to = other(from);
    build(consolation);
    play(second());
    enter(first(), { matchUpStatus: from, winningSide: 1 }, carry);
    expect(receiver()).toMatchObject({ matchUpStatus: from });

    enter(first(), { matchUpStatus: to, winningSide: 1 });

    expect(first()).toMatchObject({ matchUpStatus: to, winningSide: 1 });
    expect(receiver()).toMatchObject({ matchUpStatus: to });
    expect(winnerOf(receiver())).toBe(loserOf(second()));
    expectSameAsNewDraw(() => {
      build(consolation);
      play(second());
      enter(first(), { matchUpStatus: to, winningSide: 1 }, carry);
    });
  });
});

describe('an exit is changed where it was entered, never at the match that received it', () => {
  const others: [string, object][] = [
    ['a played score for the same winner', played(2)],
    ['a played score for the player who is out', played(1)],
    ['a bare winner', { winningSide: 1 }],
    ['a retirement', { matchUpStatus: RETIRED, winningSide: 2 }],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
    ['an exit won by the player who is out', { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ];

  describe.each(exits)('a carried %s', (matchUpStatus) => {
    const exit = { matchUpStatus, winningSide: 1 };
    function carried() {
      generate(consolation);
      enter(second(), played(1));
      enter(first(), exit, carry);
      expect(receiver()).toMatchObject({ matchUpStatus, winningSide: 2 });
    }

    it.each(others)('%s is refused at the match that received it', (_name, outcome) => {
      carried();
      refused(receiver(), outcome);
      refused(receiver(), outcome, carry);
    });

    it('offers no way to score, change or clear it at the match that received it', () => {
      carried();
      const offered = (matchUpId: string): string[] =>
        (engine.matchUpActions({ drawId, matchUpId }).validActions ?? []).map(
          (action: { type: string }) => action.type,
        );
      // the same kind of match offers these when it holds no carried exit
      expect(offered(at('Main', 1, 3).matchUpId)).toEqual(expect.arrayContaining([SCORE, STATUS]));
      const here = offered(receiver().matchUpId);
      for (const action of [SCORE, STATUS, CLEAR_SCORE]) expect(here).not.toContain(action);
      // it is offered where the exit was entered
      expect(offered(first().matchUpId)).toEqual(expect.arrayContaining([SCORE, CLEAR_SCORE]));
    });

    it('is not turned into the other kind of exit for the side that carried it', () => {
      carried();
      refused(receiver(), { matchUpStatus: other(matchUpStatus), winningSide: 2 });
    });

    it('changes at its origin, and the match that received it follows', () => {
      carried();
      enter(first(), played(1));
      expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
      expectSameAsNewDraw(() => {
        generate(consolation);
        enter(second(), played(1));
        enter(first(), played(1));
      });
    });
  });

  it.each(others)('%s is refused where a double walkover has given the opponent a walkover', (_name, outcome) => {
    generate({ drawType: SINGLE_ELIMINATION });
    enter(first(), { matchUpStatus: DOUBLE_WALKOVER });
    enter(second(), played(1));
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    refused(at('Main', 2, 1), outcome);
  });
});

describe('a walkover nobody stands behind any more', () => {
  const produced = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
  const reasons = () =>
    (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [])
      .filter((m: HydratedMatchUp) => m.structureId !== first().structureId)
      .map((m: HydratedMatchUp & { sideStatusCodes?: object }) => [m.roundNumber, m.roundPosition, m.sideStatusCodes]);

  it('keeps no reason of the player who carried it there before', () => {
    generate(consolation, produced);
    enter(first(), { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } }, carry);
    // the loser waits in the consolation with the walkover and its reason
    expect(players(receiver())).toContain(loserOf(first()));
    expect(reasons().filter(([, , codes]) => codes)).toHaveLength(1);

    // both are out now: the consolation walkover is no longer anybody's
    enter(first(), { matchUpStatus: DOUBLE_WALKOVER }, carry);

    expect(receiver().matchUpStatus).toBe(WALKOVER);
    expect(present(receiver())).toBe(0);
    expect(reasons().filter(([, , codes]) => codes)).toEqual([]);
    const left = reasons();
    expectSameAsNewDraw(() => {
      generate(consolation, produced);
      enter(first(), { matchUpStatus: DOUBLE_WALKOVER }, carry);
    });
    expect(left).toStrictEqual(reasons());
  });
});

describe('an exit that waits for an opponent', () => {
  it.each(exits)('a carried %s has no winner until somebody arrives to meet it', (matchUpStatus) => {
    const exit = { matchUpStatus, winningSide: 1 };
    generate(consolation);
    enter(first(), exit, carry);

    expect(receiver()).toMatchObject({ matchUpStatus });
    expect(receiver().winningSide).toBeUndefined();
    expect(players(receiver())).toContain(loserOf(first()));
    expect(present(winnerGoesTo(receiver()))).toBe(0);

    enter(second(), played(1));
    expect(winnerOf(receiver())).toBe(loserOf(second()));
    expect(players(winnerGoesTo(receiver()))).toContain(loserOf(second()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(second(), played(1));
      enter(first(), exit, carry);
    });
  });

  it('a walkover that holds nobody decides nothing', () => {
    generate({ drawType: SINGLE_ELIMINATION });
    enter(first(), { matchUpStatus: DOUBLE_WALKOVER });

    // nobody comes out of the double walkover, and nobody has come from the neighbouring match yet
    const next = () => winnerGoesTo(first());
    expect(next().matchUpStatus).toBe(WALKOVER);
    expect(next().winningSide).toBeUndefined();
    expect(present(next())).toBe(0);
    expect(present(winnerGoesTo(next()))).toBe(0);

    enter(second(), played(1));
    expect(winnerOf(next())).toBe(winnerOf(second()));
    expect(players(winnerGoesTo(next()))).toContain(winnerOf(second()));
    expectSameAsNewDraw(() => {
      generate({ drawType: SINGLE_ELIMINATION });
      enter(second(), played(1));
      enter(first(), { matchUpStatus: DOUBLE_WALKOVER });
    });
  });
});

describe('an exit recorded before the second opponent arrives', () => {
  const feedIn = { drawType: FEED_IN_CHAMPIONSHIP };
  const flags: [string, object][] = [
    ['carried', carry],
    ['not carried', keep],
    ['with the flag left out', {}],
  ];

  describe.each(exits)('%s', (matchUpStatus) => {
    it.each(flags)('is accepted against the one present, %s', (_name, flag) => {
      const exit = { matchUpStatus, winningSide: 2 };
      generate(feedIn);
      enter(first(), played(1));
      expect(present(at('Main', 2, 1))).toBe(1);
      enter(at('Main', 2, 1), exit, flag);
      expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus });
      expect(at('Main', 2, 1).winningSide).toBeUndefined();

      enter(second(), played(1));
      expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus, winningSide: 2 });
      expect(winnerOf(at('Main', 2, 1))).toBe(winnerOf(second()));
      expect(players(at('Main', 3, 1))).toContain(winnerOf(second()));
    });

    it.each(flags.slice(1))('leaves the draw of the same results entered after the arrival, %s', (_name, flag) => {
      const exit = { matchUpStatus, winningSide: 2 };
      generate(feedIn);
      enter(first(), played(1));
      enter(at('Main', 2, 1), exit, flag);
      enter(second(), played(1));
      expectSameAsNewDraw(() => {
        generate(feedIn);
        enter(first(), played(1));
        enter(second(), played(1));
        enter(at('Main', 2, 1), exit, flag);
      });
    });
  });

  it.each(exits)('a %s for the one present is still refused', (matchUpStatus) => {
    generate(feedIn);
    enter(first(), played(1));
    for (const flag of [carry, keep, {}]) refused(at('Main', 2, 1), { matchUpStatus, winningSide: 1 }, flag);
  });
});

describe('an exit that comes to rest beside a BYE', () => {
  const byeFirst = { drawType: COMPASS, participantsCount: 7 };
  const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
  /** the first match of the first structure is a BYE, so the place its loser would take next door is a BYE as well */
  const beside = () => loserGoesTo(at('East', 1, 2));

  describe.each([true, false])('a double exit gives the loser place a BYE: %s', (doubleExitPropagateBye) => {
    const policy = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } };

    it('is sent on past the BYE, which stays, and waits where the other feeder can still deliver', () => {
      generate(byeFirst, policy);
      enter(at('East', 1, 2), exit, carry);

      expect(beside().sides?.some((side) => side.bye)).toBe(true);
      expect(players(beside())).toContain(loserOf(at('East', 1, 2)));
      const next = () => winnerGoesTo(beside());
      expect(next().matchUpStatus).toBe(WALKOVER);
      expect(next().winningSide).toBeUndefined();
      expect(players(next())).toContain(loserOf(at('East', 1, 2)));
    });

    it.each([
      ['the exit beside the BYE first', [2, 3]],
      ['the exit that awaits an arrival first', [3, 2]],
    ])('goes on to a place that another exit will give to whoever arrives: %s', (_name, order) => {
      generate(byeFirst, policy);
      for (const roundPosition of order) enter(at('East', 1, roundPosition), exit, carry);

      // the other feeder holds an exit and awaits the loser of the last first round match
      const feeder = () => loserGoesTo(at('East', 1, 3));
      expect(feeder().matchUpStatus).toBe(WALKOVER);
      expect(feeder().winningSide).toBeUndefined();
      const next = () => winnerGoesTo(beside());
      expect(next().matchUpId).toBe(winnerGoesTo(feeder()).matchUpId);
      expect(next().matchUpStatus).toBe(WALKOVER);
      expect(next().winningSide).toBeUndefined();
      expect(players(next())).toContain(loserOf(at('East', 1, 2)));

      // that loser arrives, wins by the first exit, goes on and wins by the one that was sent on
      enter(at('East', 1, 4), played(1));
      const arrived = loserOf(at('East', 1, 4));
      expect(winnerOf(feeder())).toBe(arrived);
      expect(winnerOf(next())).toBe(arrived);
      expectSameAsNewDraw(() => {
        generate(byeFirst, policy);
        enter(at('East', 1, 4), played(1));
        for (const roundPosition of [...order].reverse()) enter(at('East', 1, roundPosition), exit, carry);
      });
    });
  });
});

describe('a carried exit that nobody has won by may vanish when its source is validly changed', () => {
  it.each(exits)('a %s that awaits an opponent leaves a match to be played', (matchUpStatus) => {
    generate(consolation);
    enter(first(), { matchUpStatus, winningSide: 1 }, carry);
    expect(receiver().matchUpStatus).toBe(matchUpStatus);

    enter(first(), played(1));

    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(players(receiver())).toContain(loserOf(first()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(first(), played(1));
    });
  });

  it.each(exits)('a %s moves with its source when the other player becomes the one who is out', (matchUpStatus) => {
    generate(consolation);
    enter(first(), { matchUpStatus, winningSide: 1 }, carry);
    const out = loserOf(first());

    enter(first(), { matchUpStatus, winningSide: 2 }, carry);

    expect(loserOf(first())).not.toBe(out);
    expect(players(receiver())).toContain(loserOf(first()));
    expect(players(receiver())).not.toContain(out);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(first(), { matchUpStatus, winningSide: 2 }, carry);
    });
  });

  it('an exit somebody has won by also goes, while nothing has been entered beyond it', () => {
    generate(consolation);
    enter(second(), played(1));
    enter(first(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    expect(winnerOf(receiver())).toBe(loserOf(second()));

    enter(first(), played(2));

    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(players(receiver())).toEqual([loserOf(first()), loserOf(second())]);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(second(), played(1));
      enter(first(), played(2));
    });
  });
});

it('the same calls are accepted at a match that holds no carried exit', () => {
  generate(consolation);
  enter(second(), played(1));
  enter(first(), played(1));
  expect(attempt(receiver(), played(2)).success).toBe(true);
  expect(attempt(receiver(), { matchUpStatus: RETIRED, winningSide: 2 }).success).toBe(true);
  expect(attempt(receiver(), { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
});
