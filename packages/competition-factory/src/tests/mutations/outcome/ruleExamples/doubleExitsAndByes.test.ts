import { at, drawId, enter, expectSameAsNewDraw, generate, generateTeams } from './standingDraw';
import { loserGoesTo, loserOf, played, players, present, refused, win, winnerGoesTo, winnerOf } from './standingDraw';
import { getTournamentRecords } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { HydratedMatchUp } from '@Types/hydrated';
import {
  ABANDONED,
  BYE,
  CANCELLED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

/**
 * DOUBLE EXITS AND BYES. Nobody comes out of a double walkover or a double default. Whether the place its loser would
 * have taken shows a BYE or the exit is a matter of the `doubleExitPropagateBye` policy.
 */

const carry = { propagateExitStatus: true };
const consolation = { drawType: FIRST_MATCH_LOSER_CONSOLATION };
const elimination = { drawType: SINGLE_ELIMINATION };
const loserPlaceTakes = (doubleExitPropagateBye: boolean) => ({
  [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye },
});
const doubles = [DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const;
const first = () => at('Main', 1, 1);
const second = () => at('Main', 1, 2);
const singleExits: (string | undefined)[] = [WALKOVER, DEFAULTED];
const byes = (matchUp: HydratedMatchUp) => (matchUp.sides ?? []).filter((side) => side.bye).length;

describe('a player who is out reaches a final that nobody else can reach', () => {
  const lastFour = { drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 4 };
  const exit = { matchUpStatus: WALKOVER, winningSide: 1 };
  /** both semifinal losers are sent to one match, the final of the second structure */
  const final = () => loserGoesTo(first());

  it.each([
    ['the single exit first', [1, 2]],
    ['the double exit first', [2, 1]],
  ])('the final is a double walkover and nobody wins it: %s', (_name, order) => {
    const results: Record<number, object> = { 1: exit, 2: { matchUpStatus: DOUBLE_WALKOVER } };
    generate(lastFour, loserPlaceTakes(false));
    expect(final().matchUpId).toBe(loserGoesTo(second()).matchUpId);
    for (const roundPosition of order) enter(at('Main', 1, roundPosition), results[roundPosition], carry);

    expect(final().matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(final().winningSide).toBeUndefined();
    expect(players(final()).filter(Boolean)).toEqual([loserOf(first())]);
    expectSameAsNewDraw(() => {
      generate(lastFour, loserPlaceTakes(false));
      for (const roundPosition of [...order].reverse())
        enter(at('Main', 1, roundPosition), results[roundPosition], carry);
    });
  });
});

it('a BYE placed where a BYE already is changes nothing and is not an error', () => {
  generate({ ...elimination, participantsCount: 7 });
  const beside = first();
  const position = beside.sides?.find((side) => side.bye)?.drawPosition;
  expect(position).toBeDefined();
  const before = canonicalJson(getTournamentRecords());

  const answer = engine.assignDrawPositionBye({ drawId, structureId: beside.structureId, drawPosition: position });

  expect(answer.error).toBeUndefined();
  expect(answer.success).toBe(true);
  expect(canonicalJson(getTournamentRecords())).toEqual(before);
  expect(first().matchUpStatus).toBe(BYE);
});

describe('two teams that are both present can both go out', () => {
  it.each(doubles)('%s is accepted, and the team that comes from the neighbouring match goes through', (status) => {
    generateTeams(elimination);
    expect(present(first())).toBe(2);
    enter(first(), { matchUpStatus: status });

    expect(first().matchUpStatus).toBe(status);
    expect(first().winningSide).toBeUndefined();
    const next = () => winnerGoesTo(first());
    expect(present(next())).toBe(0);

    win(second(), 1);
    expect(winnerOf(next())).toBe(winnerOf(second()));
    expect(players(winnerGoesTo(next()))).toContain(winnerOf(second()));
    expectSameAsNewDraw(() => {
      generateTeams(elimination);
      win(second(), 1);
      enter(first(), { matchUpStatus: status });
    });
  });

  it.each(doubles)('%s is refused while one of the teams has still to arrive', (status) => {
    generateTeams(elimination);
    win(first(), 1);
    expect(present(at('Main', 2, 1))).toBe(1);
    refused(at('Main', 2, 1), { matchUpStatus: status });
  });
});

describe('the place a double exit leaves for its loser', () => {
  describe.each(doubles)('%s', (status) => {
    const out = { matchUpStatus: status };

    it('is a BYE by default, and whoever is sent beside it goes on without a result', () => {
      generate(consolation);
      enter(first(), out, carry);
      const place = () => loserGoesTo(first());
      expect(byes(place())).toBe(1);

      enter(second(), played(1));
      expect(place().matchUpStatus).toBe(BYE);
      expect(place().winningSide).toBeUndefined();
      expect(players(place())).toContain(loserOf(second()));
      expect(players(winnerGoesTo(place()))).toContain(loserOf(second()));
      expectSameAsNewDraw(() => {
        generate(consolation);
        enter(second(), played(1));
        enter(first(), out, carry);
      });
    });

    it('is a BYE by default when the policy is stated as well', () => {
      generate(consolation, loserPlaceTakes(true));
      enter(first(), out, carry);
      expect(byes(loserGoesTo(first()))).toBe(1);
      expectSameAsNewDraw(() => {
        generate(consolation);
        enter(first(), out, carry);
      });
    });

    it('two such BYEs that meet make a BYE, which is sent on', () => {
      generate(consolation);
      enter(first(), out, carry);
      enter(second(), out, carry);
      const place = () => loserGoesTo(first());
      expect(place().matchUpStatus).toBe(BYE);
      expect(byes(place())).toBe(2);
      expect(byes(winnerGoesTo(place()))).toBeGreaterThan(0);
    });

    it('shows the exit and no BYE with the policy off, and whoever is sent beside it wins by that exit', () => {
      generate(consolation, loserPlaceTakes(false));
      enter(first(), out, carry);
      const place = () => loserGoesTo(first());
      expect(byes(place())).toBe(0);
      expect(singleExits).toContain(place().matchUpStatus);
      expect(place().winningSide).toBeUndefined();
      const produced = place().matchUpStatus;

      enter(second(), played(1));
      expect(place().matchUpStatus).toBe(produced);
      expect(winnerOf(place())).toBe(loserOf(second()));
      expectSameAsNewDraw(() => {
        generate(consolation, loserPlaceTakes(false));
        enter(second(), played(1));
        enter(first(), out, carry);
      });
    });

    it('with the policy off, a BYE that was there before stays and the exit travels on past it', () => {
      const withBye = { ...consolation, participantsCount: 7 };
      generate(withBye, loserPlaceTakes(false));
      // the first match of the draw is a BYE, and so is the place its loser would have taken
      expect(first().matchUpStatus).toBe(BYE);
      const place = () => loserGoesTo(second());
      expect(byes(place())).toBe(1);

      enter(second(), out, carry);

      expect(place().matchUpStatus).toBe(BYE);
      expect(byes(place())).toBe(1);
      expect(present(place())).toBe(0);
      const beyond = [winnerGoesTo(place()), winnerGoesTo(winnerGoesTo(place()))];
      expect(beyond.some((m) => singleExits.includes(m.matchUpStatus) && !m.winningSide)).toBe(true);
    });
  });
});

describe('a double exit entered on a match needs both of its places reached', () => {
  describe.each(doubles)('%s', (status) => {
    it.each([
      ['carried', carry],
      ['not carried', { propagateExitStatus: false }],
      ['with the flag left out', {}],
    ])('is refused with nobody there and with one there, and accepted with both, %s', (_name, flag) => {
      generate(consolation);
      refused(at('Main', 2, 1), { matchUpStatus: status }, flag);
      enter(first(), played(1));
      expect(present(at('Main', 2, 1))).toBe(1);
      refused(at('Main', 2, 1), { matchUpStatus: status }, flag);
      enter(second(), played(1));
      enter(at('Main', 2, 1), { matchUpStatus: status }, flag);
      expect(at('Main', 2, 1).matchUpStatus).toBe(status);
    });
  });
});

describe('where nobody can play, nobody is reported as stranded', () => {
  const reported = () => engine.getDrawInconsistencies({ drawId });

  it('a double walkover that two exits made, holding the one player who was sent there, is a finished state', () => {
    generate(consolation, loserPlaceTakes(false));
    enter(first(), { matchUpStatus: DOUBLE_WALKOVER }, carry);
    enter(second(), { matchUpStatus: WALKOVER, winningSide: 1 }, carry);

    const met = loserGoesTo(second());
    expect(met.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(met.winningSide).toBeUndefined();
    expect(players(met).filter(Boolean)).toEqual([loserOf(second())]);
    expect(reported()).toMatchObject({ valid: true, inconsistencies: [] });
  });

  it.each([CANCELLED, ABANDONED])('a %s match and the match it feeds are not reported', (matchUpStatus) => {
    generate(elimination);
    enter(first(), { matchUpStatus });
    for (const roundPosition of [2, 3, 4]) enter(at('Main', 1, roundPosition), played(1));
    enter(at('Main', 2, 2), played(1));

    // one player waits in each of the two matches behind the match that was called off
    expect(at('Main', 2, 1)).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
    expect(present(at('Main', 2, 1))).toBe(1);
    expect(present(at('Main', 3, 1))).toBe(1);
    expect(reported()).toMatchObject({ valid: true, inconsistencies: [] });
  });
});
