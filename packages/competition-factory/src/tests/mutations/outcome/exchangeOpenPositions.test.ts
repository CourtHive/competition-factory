import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { at, drawId, loserGoesTo, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { afterEach, expect, it } from 'vitest';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import { ABANDONED, BYE, CANCELLED, DEFAULTED, DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const change = { allowChangePropagation: true };
const carry = { propagateExitStatus: true };
const walkover = { matchUpStatus: WALKOVER, winningSide: 2 };
const cons = (round: number, position = 1) => at('Consolation', round, position).matchUpId;

for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  const profile = { drawType: FIRST_MATCH_LOSER_CONSOLATION, eventType };
  for (const freePass of [false, true]) {
    const entry = freePass ? 'a BYE' : 'a walkover';
    it(`${eventType} exchanges two unnamed positions after ${entry} and reserves only the ineligible loss`, () => {
      function opening() {
        const { put, score } = start(
          freePass ? { ...profile, byes: [2, 7], keep: () => false, doubleExitPropagateBye: false } : profile,
        );
        if (!freePass) put(main(1), walkover, carry);
        score(main(1, 2), freePass ? 1 : 2);
        return score;
      }
      function state(bye: boolean) {
        const receiver = stored(cons(2));
        expect(receiver.matchUpStatus === BYE).toBe(bye);
        expect(receiver).not.toHaveProperty('winningSide');
        expect(receiver).not.toHaveProperty('sideExitProvenance');
        expect(receiver).not.toHaveProperty('score');
        expect(stored(cons(3)).drawPositions ?? []).toEqual(bye ? [4] : []);
        return read();
      }
      const score = opening();
      const before = freePass ? 1 : 2;
      const after = freePass ? 2 : 1;
      score(main(2), before);
      const first = state(freePass);
      score(main(2), after, change);
      const second = state(!freePass);
      if (!freePass) {
        const prepared = structuredClone(storedRecord());
        for (const attempt of [
          { outcome: played(1) },
          { outcome: walkover, ...carry },
          { outcome: { matchUpStatus: ABANDONED } },
          { outcome: { matchUpStatus: CANCELLED } },
        ]) {
          const call = playCall({
            prepared,
            params: {
              drawId,
              matchUpId: cons(2),
              ...attempt,
              ...(eventType === TEAM && { disableAutoCalc: true }),
            },
          });
          expect(call.result.error).toEqual(INVALID_MATCHUP_STATUS);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(call.notices).toStrictEqual([]);
        }
      }
      const prefix = opening();
      prefix(main(2), before);
      expect(first).toStrictEqual(state(freePass));
      const fresh = opening();
      fresh(main(2), after);
      expect(second).toStrictEqual(state(!freePass));
    });
  }

  it(`${eventType} releases a reservation even before its opponent is known`, () => {
    function play(exchange: boolean) {
      const { score, put } = start({ ...profile, keep: () => false });
      score(main(1), 1);
      put(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 1 });
      if (exchange) {
        score(main(2), 2);
        expect(stored(cons(2)).matchUpStatus).toBe(BYE);
        expect(stored(cons(3)).drawPositions ?? []).toEqual([]);
      }
      score(main(2), 1, exchange ? change : {});
      expect(stored(cons(2)).matchUpStatus).not.toBe(BYE);
      expect(stored(cons(3)).drawPositions ?? []).toEqual([]);
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });

  for (const matchUpStatus of [ABANDONED, CANCELLED]) {
    const stopped = { matchUpStatus };
    it.each([true, false])(
      `${eventType} keeps ${matchUpStatus} when an open loser replaces a named one, adjacent BYE %s`,
      (beside) => {
        function play(exchange: boolean) {
          const { put, score } = start({ ...profile, byes: beside ? [2] : [], keep: (n) => n !== 5 });
          const target = cons(1, 2);
          if (exchange) {
            score(main(1, 3), 1);
            put(target, stopped);
            expect(stored(target)).toMatchObject(stopped);
            expect(stored(target)).not.toHaveProperty('sideExitProvenance');
          }
          put(main(1, 3), walkover, carry);
          if (!exchange) put(target, stopped);
          expect(stored(target)).toMatchObject(stopped);
          expect(stored(target)).not.toHaveProperty('sideExitProvenance');
          expect(stored(target)).not.toHaveProperty('winningSide');
          return read();
        }
        expect(play(true)).toStrictEqual(play(false));
      },
    );
    for (const beside of [false, true]) {
      for (const lines of eventType === TEAM ? [false, true] : [false]) {
        it(`${eventType}${lines ? ' lines' : ''} withdraws the double exit receipt under ${matchUpStatus} with a named loser, adjacent BYE ${beside}`, () => {
          function play(replace: boolean) {
            const { put } = start({
              ...profile,
              lines,
              doubleExitPropagateBye: false,
              ...(beside && { byes: [2], drawType: FIRST_ROUND_LOSER_CONSOLATION }),
            });
            const source = main(1, beside ? 3 : 1);
            const target = cons(1, beside ? 2 : 1);
            if (replace) {
              put(target, stopped);
              put(source, { matchUpStatus: DOUBLE_DEFAULT });
              expect(stored(target)).toMatchObject(stopped);
              expect(Object.values(stored(target).sideExitProvenance ?? {})).toStrictEqual([
                { sourceMatchUpId: source, matchUpStatus: DEFAULTED, previousMatchUpStatus: DOUBLE_DEFAULT },
              ]);
            }
            put(source, walkover);
            if (!replace) put(target, stopped);
            expect(stored(target)).toMatchObject(stopped);
            expect(stored(target)).not.toHaveProperty('sideExitProvenance');
            expect(stored(main(2, beside ? 2 : 1))).not.toHaveProperty('sideExitProvenance');
            return read();
          }
          expect(play(true)).toStrictEqual(play(false));
        });
      }
    }
  }

  it(`${eventType} releases the BYE produced beyond a waiting receipt and keeps its neighbour`, () => {
    function play(replace: boolean) {
      const { put } = start({ drawType: OLYMPIC, drawSize: 16, byes: [2], eventType, doubleExitPropagateBye: false });
      const source = at('East', 1, 3);
      const receiver = loserGoesTo(source);
      const byes = () =>
        loserGoesTo(receiver)
          .sides?.filter((side) => side.bye)
          .map((side) => side.drawPosition);
      const stopped = { matchUpStatus: ABANDONED };
      expect(byes()).toEqual([1]);
      if (replace) {
        put(receiver.matchUpId, stopped);
        put(source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
        expect(byes()).toEqual([1, 2]);
        expect(stored(receiver.matchUpId)).toMatchObject(stopped);
      }
      put(source.matchUpId, walkover);
      if (!replace) put(receiver.matchUpId, stopped);
      expect(stored(receiver.matchUpId)).toMatchObject(stopped);
      expect(stored(receiver.matchUpId)).not.toHaveProperty('sideExitProvenance');
      expect(byes()).toEqual([1]);
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
}
