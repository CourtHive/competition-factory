import { at, loserGoesTo, players } from './ruleExamples/standingDraw';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, describe, expect, it } from 'vitest';
import { main, read, start } from './openReceiver';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { stored } from './clearRecord';

// constants
import {
  ABANDONED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  SUSPENDED,
  TO_BE_PLAYED,
  WALKOVER,
  COMPLETED,
} from '@Constants/matchUpStatusConstants';
import {
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const walk1 = { matchUpStatus: WALKOVER, winningSide: 1 };
const walk2 = { matchUpStatus: WALKOVER, winningSide: 2 };
const change = { allowChangePropagation: true };
const propagate = { propagateExitStatus: true };
const abandoned = { matchUpStatus: ABANDONED };
const even = (n: number) => n % 2 === 0;

describe.each([false, true])('all positions named %s', (named) => {
  for (const eventType of [SINGLES, DOUBLES]) {
    it(eventType + ' keeps a walkover entered before the other semifinal winner arrives', () => {
      function play(early: boolean) {
        const { put } = start({ drawType: FIRST_MATCH_LOSER_CONSOLATION, byes: [2], eventType, named });
        const source = main(1, 2);
        const next = main(2);
        const earlier = () => put(next, walk2);
        if (early) earlier();
        const pending = structuredClone(stored(next).sideExitProvenance);
        put(source, walk2);
        expect(stored(source)).toMatchObject(walk2);
        expect(players(at('Consolation', 2))).toContain(players(at('Main', 1, 2))[0]);
        if (!early) earlier();
        const receiver = stored(next);
        // Known order difference. With no name, a previously entered award still waits.
        if (early && !named) {
          expect(receiver.matchUpStatus).toBe(WALKOVER);
          expect(receiver.winningSide).toBeUndefined();
          expect(receiver.drawPositions).not.toContain(4);
          expect(receiver.sideExitProvenance).toStrictEqual(pending);
          expect(Object.values(pending ?? {})).toMatchObject([{ sourceMatchUpId: next }]);
        } else {
          expect(receiver.drawPositions).toContain(4);
          expect(receiver).toMatchObject(walk2);
        }
        return read();
      }
      const early = play(true);
      const fresh = play(false);
      if (named) {
        // The hand-entered award has its own receipt only in the early order.
        const target = main(2);
        expect(early.results.find((m) => m.matchUpId === target)?.receipts).toMatchObject({
          [JSON.stringify(['winner', at('Main', 1).structureId, main(1)])]: {
            matchUpStatus: WALKOVER,
            previousMatchUpStatus: WALKOVER,
            sourceMatchUpId: target,
          },
        });
        expect(fresh.results.find((m) => m.matchUpId === target)?.receipts).toStrictEqual({});
        expect(early.draw).toStrictEqual(fresh.draw);
        expect(early.assignments).toStrictEqual(fresh.assignments);
      }
    });
    it(eventType + ' brings a loser through a bye into a reserved seat without lifting an abandonment', () => {
      function play(early: boolean) {
        const { put, score } = start({ drawType: FIRST_MATCH_LOSER_CONSOLATION, byes: [2], eventType, named });
        const target = at('Consolation', 2).matchUpId;
        if (early) put(target, abandoned);
        score(main(1, 2), 2);
        if (!early) put(target, abandoned);
        expect(stored(target)).toMatchObject(abandoned);
        expect(players(at('Consolation', 2))).toContain(players(at('Main', 1, 2))[0]);
        return read();
      }
      expect(play(true)).toStrictEqual(play(false));
    });
  }
  it('keeps a suspension entered before an unnamed winner', () => {
    const { put } = start({ drawType: SINGLE_ELIMINATION, byes: [2, 7], keep: even, named });
    const target = main(2, 2);
    put(target, { matchUpStatus: SUSPENDED });
    put(main(1, 3), walk1);
    expect(stored(main(1, 3))).toMatchObject(walk1);
    if (named) expect(stored(target).drawPositions).toContain(5);
    else {
      expect(stored(target).matchUpStatus).toBe(SUSPENDED);
      expect(stored(target).drawPositions).not.toContain(5);
    }
  });
  it('completes a suspended feeder beside a double default', () => {
    const { put } = start({ drawType: FEED_IN_CHAMPIONSHIP, keep: even, named });
    put(main(1, 2), { matchUpStatus: SUSPENDED });
    put(main(1), { matchUpStatus: DOUBLE_DEFAULT });
    const receipts = structuredClone(stored(main(2)).sideExitProvenance);
    put(main(1, 2), walk1);
    expect(stored(main(1, 2))).toMatchObject(walk1);
    expect(stored(main(2)).winningSide).toBe(named ? 2 : undefined);
    if (!named) expect(stored(main(2)).sideExitProvenance).toStrictEqual(receipts);
  });
  it('keeps an abandonment across a direct exchange of winners', () => {
    function play(correct: boolean) {
      const { put, score } = start({ drawType: FEED_IN_CHAMPIONSHIP, named });
      score(main(1), 1);
      score(main(1, 2), correct ? 1 : 2);
      put(main(2), abandoned);
      if (correct) score(main(1, 2), 2, change);
      expect(stored(main(2))).toMatchObject(abandoned);
      expect(stored(main(2)).drawPositions).toContain(4);
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
  it('keeps the hand-entered abandonment while a team exit arrives and is withdrawn', () => {
    function play(correct: boolean) {
      const { put, score } = start({ drawType: FIRST_ROUND_LOSER_CONSOLATION, eventType: TEAM, named });
      const target = at('Consolation', 1).matchUpId;
      if (correct) {
        put(target, abandoned);
        put(main(1, 2), walk2, propagate);
        expect(stored(target)).toMatchObject(abandoned);
        expect(Object.values(stored(target).sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: main(1, 2) }]);
      }
      score(main(1, 2), 1);
      if (!correct) put(target, abandoned);
      expect(stored(target)).toMatchObject(abandoned);
      expect(Object.keys(stored(target).sideExitProvenance ?? {})).toEqual([]);
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
  it('withdraws the former loser’s walkover before the same player returns after a score', () => {
    const profile = { drawType: FIRST_ROUND_LOSER_CONSOLATION, named };
    const { put, score } = start(profile);
    const source = main(1, 2);
    const target = loserGoesTo(at('Main', 1, 2)).matchUpId;
    put(source, walk2, propagate);
    expect(Object.values(stored(target).sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: source }]);
    put(source, walk1, change);
    const swapped = read();
    score(source, 2, {}, '7-5 7-5');
    expect(stored(target).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(target)).not.toHaveProperty('sideExitProvenance');
    const actual = read();
    start(profile).score(main(1, 2), 2, {}, '7-5 7-5');
    expect(actual).toStrictEqual(read());
    if (!named) {
      start(profile).put(main(1, 2), walk1);
      expect(swapped).toStrictEqual(read());
    }
  });
  it('preserves an independently scored consolation match', () => {
    const { put, score } = start({ drawType: FIRST_ROUND_LOSER_CONSOLATION, named });
    score(main(1), 2);
    put(main(1, 2), walk2);
    const target = at('Consolation', 1).matchUpId;
    score(target, 1);
    const result = structuredClone(stored(target).score);
    put(main(1, 2), walk1, change);
    expect(stored(target)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1, score: result });
  });
  for (const [eventType, lines] of [
    [SINGLES, false],
    [DOUBLES, false],
    [TEAM, false],
    [TEAM, true],
  ] as const) {
    it(eventType + (lines ? ' by lines' : '') + ' gives the default to a position that won its semifinal', () => {
      function play(correct: boolean) {
        const { put, score } = start({
          drawType: SINGLE_ELIMINATION,
          drawSize: 4,
          keep: (n) => n !== 4,
          eventType,
          lines,
          named,
        });
        const semi = main(1, 2);
        if (lines && !correct) score(main(1), 1);
        if (lines) put(semi, walk2);
        else {
          if (correct) {
            put(semi, walk1);
            put(semi, { winningSide: 1 });
          }
          score(semi, 2, correct ? change : {});
        }
        expect(stored(main(2)).drawPositions).toContain(4);
        if (!lines || correct) score(main(1), 1);
        const before = read();
        const outcome = { matchUpStatus: DEFAULTED, winningSide: 2 };
        put(main(2), outcome, propagate);
        expect(stored(main(2))).toMatchObject(outcome);
        expect(stored(main(2))).not.toHaveProperty('sideExitProvenance');
        return [before, read()];
      }
      expect(play(true)).toStrictEqual(play(false));
    });
  }
});
