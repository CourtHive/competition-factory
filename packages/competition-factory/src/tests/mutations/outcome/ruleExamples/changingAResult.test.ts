import { at, attempt, clear, enter, expectSameAsNewDraw, generate, generateTeams, lines } from './standingDraw';
import { loserGoesTo, loserOf, played, players, present, refused, win, winnerGoesTo, winnerOf } from './standingDraw';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { describe, expect, it } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * CHANGING A RESULT. A result that somebody has entered further on holds the results it depends on. What an exit
 * decided by itself further on holds nothing.
 */

const carry = { propagateExitStatus: true };
const exchange = { allowChangePropagation: true };
const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };
const firstRound = { drawType: FIRST_ROUND_LOSER_CONSOLATION };
const elimination = { drawType: SINGLE_ELIMINATION };
const first = () => at('Main', 1, 1);
const second = () => at('Main', 1, 2);
/** the match the losers of the first two matches meet in */
const receiver = () => loserGoesTo(first());
type Reasoned = HydratedMatchUp & { sideStatusCodes?: object; matchUpStatusCodes?: unknown[] };

describe('a correction that would take somebody out of a later match with an entered result', () => {
  const entered: [string, object][] = [
    ['a played score', played(1)],
    ['a double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
    ['a retirement', { matchUpStatus: RETIRED, winningSide: 2 }],
  ];

  it.each(entered)('is refused while the losers match holds %s, and accepted once that is cleared', (_name, later) => {
    generate(consolation);
    enter(first(), played(1));
    enter(second(), played(1));
    enter(receiver(), later);

    refused(first(), played(2));

    enter(receiver(), clear);
    enter(first(), played(2));
    expect(first().winningSide).toBe(2);
    expect(players(receiver())).toContain(loserOf(first()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(first(), played(2));
      enter(second(), played(1));
    });
  });

  it('is refused while the match its winner went on to holds a result', () => {
    generate(elimination);
    enter(first(), played(1));
    enter(second(), played(1));
    enter(at('Main', 2, 1), played(1));
    refused(first(), played(2));
    refused(second(), { matchUpStatus: WALKOVER, winningSide: 2 });
  });

  it('is not held by a walkover that was carried to the later match', () => {
    generate(consolation);
    enter(first(), played(1));
    enter(second(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    // the loser of the first match has won the losers match by the carried walkover: nobody entered that
    expect(receiver()).toMatchObject({ matchUpStatus: WALKOVER });
    expect(winnerOf(receiver())).toBe(loserOf(first()));

    enter(first(), played(2));

    expect(winnerOf(receiver())).toBe(loserOf(first()));
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(first(), played(2));
      enter(second(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    });
  });

  it('is not held by a walkover that a double walkover gave the next opponent', () => {
    generate(elimination);
    enter(first(), played(1));
    enter(second(), { matchUpStatus: DOUBLE_WALKOVER });
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });

    enter(first(), played(2));

    expect(winnerOf(at('Main', 2, 1))).toBe(winnerOf(first()));
    expectSameAsNewDraw(() => {
      generate(elimination);
      enter(first(), played(2));
      enter(second(), { matchUpStatus: DOUBLE_WALKOVER });
    });
  });

  it('holds a team whose default is taken back while a line of its next match is a double walkover', () => {
    generateTeams(elimination);
    enter(first(), { matchUpStatus: DEFAULTED, winningSide: 1 });
    win(second(), 1);
    const [line] = lines(at('Main', 2, 1));
    enter(line, { matchUpStatus: DOUBLE_WALKOVER });
    // two lines for the team that was defaulted: recorded beneath the default, deciding nothing yet
    win(first(), 2);
    expect(first()).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });

    // taking the default back would make it a played loss and take the team out of the match with the entered line
    refused(first(), clear);

    enter(lines(at('Main', 2, 1))[0], clear);
    enter(first(), clear);
    expect(first()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(players(at('Main', 2, 1))).toContain(winnerOf(first()));
  });
});

describe('a winner changed beneath a carried walkover whose opponent played on', () => {
  /** the second match is a carried walkover; the loser of the first wins the losers match by it and plays on */
  function playedOn() {
    generate(firstRound);
    enter(first(), played(1));
    enter(second(), { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } }, carry);
    enter(at('Main', 1, 3), played(1));
    enter(at('Main', 1, 4), played(1));
    enter(loserGoesTo(at('Main', 1, 3)), played(1));
    enter(winnerGoesTo(receiver()), played(1));
  }

  it('is refused unless the exchange is asked for', () => {
    playedOn();
    refused(second(), played(2));
  });

  it('is accepted with the exchange: the incoming player takes the walkover loss, and later results stay', () => {
    playedOn();
    const went = winnerOf(second());
    const wonBy = winnerOf(receiver());
    const later = winnerGoesTo(receiver());

    enter(second(), played(2), exchange);

    expect(second()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(loserOf(second())).toBe(went);
    // the walkover stands as a result of its own, with the incoming player on the losing side and no reason
    const held: Reasoned = receiver();
    expect(held.matchUpStatus).toBe(WALKOVER);
    expect(winnerOf(held)).toBe(wonBy);
    expect(loserOf(held)).toBe(went);
    expect(held.sideStatusCodes).toBeUndefined();
    expect(held.matchUpStatusCodes ?? []).toEqual([]);
    // the result entered after it is as it was
    const after = winnerGoesTo(receiver());
    expect(after.matchUpStatus).toBe(COMPLETED);
    expect(after.winningSide).toBe(later.winningSide);
    expect(players(after)).toEqual(players(later));
    expect(after.score?.scoreStringSide1).toBe(later.score?.scoreStringSide1);

    expectSameAsNewDraw(() => {
      generate(firstRound);
      enter(first(), played(1));
      enter(second(), played(2));
      enter(at('Main', 1, 3), played(1));
      enter(at('Main', 1, 4), played(1));
      // the walkover is entered where it stands: it is nobody's carried exit any more
      enter(receiver(), { matchUpStatus: WALKOVER, winningSide: 1 });
      enter(loserGoesTo(at('Main', 1, 3)), played(1));
      enter(winnerGoesTo(receiver()), played(1));
    });
  });
});

describe('teams are not exchanged', () => {
  function laterLine() {
    generateTeams(consolation);
    win(first(), 1);
    win(second(), 1);
    enter(lines(at('Main', 2, 1))[0], played(1));
  }

  it('asking for the exchange makes no difference to a team match with a line played further on', () => {
    const answers = [{}, exchange].map((flag) => {
      laterLine();
      const before = canonicalJson(getTournamentRecords());
      const refusals = lines(first())
        .slice(0, 2)
        .map((line) => attempt(line, played(2), flag));
      expect(canonicalJson(getTournamentRecords())).toEqual(before);
      expect(first().winningSide).toBe(1);
      return refusals.map((answer) => [answer.success, answer.error?.code, answer.info]);
    });
    expect(answers[0].every(([success, code]) => !success && code)).toBe(true);
    expect(answers[1]).toStrictEqual(answers[0]);
  });

  it('asking for the exchange makes no difference where nothing was played further on', () => {
    const corrected = (flag: object) => {
      generateTeams(consolation);
      win(first(), 1);
      win(second(), 1);
      for (const line of lines(first()).slice(0, 2)) enter(line, played(2), flag);
      expect(first().winningSide).toBe(2);
      expect(players(at('Main', 2, 1))).toContain(winnerOf(first()));
    };
    corrected(exchange);
    expectSameAsNewDraw(() => corrected({}));
  });
});

describe('a result that later results rest on is not scored again; a first entry always is accepted', () => {
  function restedOn() {
    generate(elimination);
    enter(first(), played(1));
    enter(second(), played(1));
    enter(at('Main', 2, 1), played(1));
  }

  it('another winner and a clear are refused', () => {
    restedOn();
    refused(first(), played(2));
    refused(first(), { matchUpStatus: WALKOVER, winningSide: 2 });
    refused(first(), clear);
  });

  it('the first entry of every other match is accepted, whatever already rests on its neighbours', () => {
    restedOn();
    enter(at('Main', 1, 3), played(2));
    enter(at('Main', 1, 4), { matchUpStatus: RETIRED, winningSide: 1 });
    enter(at('Main', 2, 2), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(at('Main', 3, 1), played(1));
    expect(at('Main', 3, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  it('is free again once the later result is cleared', () => {
    restedOn();
    enter(at('Main', 2, 1), clear);
    enter(first(), played(2));
    expect(players(at('Main', 2, 1))).toEqual([winnerOf(first()), winnerOf(second())]);
    expectSameAsNewDraw(() => {
      generate(elimination);
      enter(first(), played(2));
      enter(second(), played(1));
    });
  });
});

describe('a result recorded further on fixes whether the earlier result was played or was a carried exit', () => {
  it('a played result is not corrected to a carried exit while the losers match has a result', () => {
    generate(consolation);
    enter(first(), played(1));
    enter(second(), played(1));
    enter(receiver(), played(1));

    refused(first(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    refused(first(), { matchUpStatus: DEFAULTED, winningSide: 1 }, carry);

    // an exit that is not carried leaves the loser where they played, and so does a retirement
    enter(first(), { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: false });
    enter(first(), { ...played(1, '6-1 2-0'), matchUpStatus: RETIRED });
    expect(receiver()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  });

  /** a carried walkover; the player it gave the losers match to has played the next match there */
  function carriedAndPlayedOn() {
    generate(firstRound);
    enter(second(), played(1));
    enter(first(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    enter(at('Main', 1, 3), played(1));
    enter(at('Main', 1, 4), played(1));
    enter(loserGoesTo(at('Main', 1, 3)), played(1));
    expect(present(winnerGoesTo(receiver()))).toBe(2);
    enter(winnerGoesTo(receiver()), played(1));
  }

  it('a carried exit is not corrected to a played result while the player it advanced has a result', () => {
    carriedAndPlayedOn();
    refused(first(), played(1));
    refused(first(), { ...played(1, '6-1 2-0'), matchUpStatus: RETIRED });
    // the other kind of exit for the same winner is the same kind of outcome
    enter(first(), { matchUpStatus: DEFAULTED, winningSide: 1 });
    expect(receiver()).toMatchObject({ matchUpStatus: DEFAULTED });
  });

  it('the winner may still be corrected, as the same kind of outcome, when the exchange is asked for', () => {
    carriedAndPlayedOn();
    const out = loserOf(first());
    refused(first(), { matchUpStatus: WALKOVER, winningSide: 2 }, carry);

    enter(first(), { matchUpStatus: WALKOVER, winningSide: 2 }, { ...carry, ...exchange });

    expect(first()).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(winnerOf(first())).toBe(out);
    expect(players(receiver())).toContain(loserOf(first()));
    expect(receiver().matchUpStatus).toBe(WALKOVER);
    expect(winnerGoesTo(receiver()).matchUpStatus).toBe(COMPLETED);
  });

  it('with nothing recorded further on, the kind may be changed', () => {
    generate(consolation);
    enter(second(), played(1));
    enter(first(), played(1));
    enter(first(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);
    expect(receiver()).toMatchObject({ matchUpStatus: WALKOVER });
    enter(first(), played(1));
    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expectSameAsNewDraw(() => {
      generate(consolation);
      enter(second(), played(1));
      enter(first(), played(1));
    });
  });
});
