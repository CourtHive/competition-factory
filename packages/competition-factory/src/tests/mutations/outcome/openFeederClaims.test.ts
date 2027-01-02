import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it } from 'vitest';
import { at, players } from './ruleExamples/standingDraw';
import { read, start } from './openReceiver';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

it('a win at the same number in another structure does not earn this open position', () => {
  const { score, put } = start({ drawType: PAGE_PLAYOFF, drawSize: 4 });
  score(at('Qualifier 1', 1).matchUpId, 2);
  score(at('Eliminator', 1).matchUpId, 2);
  const target = at('Qualifier 2', 1).matchUpId;
  put(target, { matchUpStatus: WALKOVER, winningSide: 2 });
  const waiting = stored(target);
  expect(waiting.matchUpStatus).toBe(WALKOVER);
  expect(waiting.winningSide).toBeUndefined();
  expect(Object.values(waiting.sideExitProvenance ?? {})).toMatchObject([
    { sourceMatchUpId: target, matchUpStatus: WALKOVER },
  ]);
});

it('a received walkover is not an entered result protecting the losing feeder', () => {
  function play(remove: boolean) {
    const { score, put } = start({ drawType: PAGE_PLAYOFF, drawSize: 4 });
    const source = at('Qualifier 1', 1).matchUpId;
    const other = at('Eliminator', 1).matchUpId;
    const target = at('Qualifier 2', 1).matchUpId;
    if (remove) score(source, 2);
    put(other, { matchUpStatus: DOUBLE_WALKOVER });
    if (remove) {
      expect(stored(target).winningSide).toBe(1);
      put(source, {
        matchUpStatus: TO_BE_PLAYED,
        winningSide: undefined,
        score: { scoreStringSide1: '', scoreStringSide2: '' },
      });
    }
    expect(stored(target).winningSide).toBeUndefined();
    expect(Object.values(stored(target).sideExitProvenance ?? {})).toMatchObject([
      { sourceMatchUpId: other, matchUpStatus: WALKOVER },
    ]);
    return read();
  }
  expect(play(true)).toStrictEqual(play(false));
});

it('withdraws an unnamed winner by its position and releases the former loser', () => {
  function play(correct: boolean) {
    const { put, score } = start({ drawType: COMPASS, keep: (n) => n % 2 === 0 });
    const source = at('East', 1).matchUpId;
    const target = at('West', 1).matchUpId;
    if (correct) {
      put(source, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
      expect(stored(target).matchUpStatus).toBe(WALKOVER);
    }
    score(source, 2, { allowChangePropagation: true });
    expect(stored(target)).not.toHaveProperty('sideExitProvenance');
    expect(players(at('West', 1)).filter(Boolean)).toEqual([]);
    return read();
  }
  expect(play(true)).toStrictEqual(play(false));
});
