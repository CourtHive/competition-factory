import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { setSubscriptions } from '@Global/state/globalState';
import { at, clear, drawId, loserGoesTo, loserOf, players, winnerGoesTo } from './ruleExamples/standingDraw';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { main, read, start } from './openReceiver';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLES } from '@Constants/eventConstants';
import { CANCELLED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  DOUBLE_ELIMINATION,
  PLAYOFF,
  ADAPTIVE,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

const change = { allowChangePropagation: true };

it('a selected loser does not play in the entered walkover on the other path', () => {
  const { put, score } = start({ drawType: ADAPTIVE, drawSize: 6, keep: (n) => n !== 6 });
  const east = (n: number) => at('East', 1, n);
  for (const n of [1, 2, 3]) score(east(n).matchUpId, 1);
  const source = east(1);
  const participantId = defined(loserOf(source));
  expect(
    engine.luckyDrawAdvancement({
      drawId,
      structureId: source.structureId,
      participantId,
      roundNumber: 1,
      random: () => 0,
    }).success,
  ).toBe(true);
  const west = loserGoesTo(east(1));
  expect(players(west)).toStrictEqual([loserOf(east(2)), undefined]);
  put(west.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
  expect(stored(west.matchUpId).winningSide).toBe(1);

  put(source.matchUpId, clear);
  expect(stored(source.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(source.matchUpId).winningSide).toBeUndefined();
});

it('a winner without a score on the waiting match allows the double exit to be corrected', () => {
  const { put, score } = start({
    drawType: ADAPTIVE,
    drawSize: 11,
    byes: [12],
    keep: (n) => n % 2 === 0,
    doubleExitPropagateBye: false,
  });
  const source = at('East', 1);
  put(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  score(at('East', 1, 2).matchUpId, 2);
  const receiver = winnerGoesTo(at('East', 1)).matchUpId;
  put(receiver, { winningSide: 1 });
  expect(stored(receiver).winningSide).toBe(1);
  expect(stored(receiver).score?.scoreStringSide1).toBeFalsy();

  score(source.matchUpId, 1, change);
  expect(stored(source.matchUpId).winningSide).toBe(1);
  expect(stored(receiver).drawPositions).toStrictEqual([1, 4]);
});

it.each([false, true])(
  'allows the correction beside an entered exit when the loser was unnamed at entry (late assignment %s)',
  (late) => {
    const { put, score } = start({
      drawType: FIRST_ROUND_LOSER_CONSOLATION,
      keep: (n) => n === 4 || (late && n === 1),
    });
    score(main(1), 1);
    score(main(1, 2), 1);
    const receiver = loserGoesTo(at('Main', 1));
    put(receiver.matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
    if (late) {
      const participantId = defined(defined(draw().entries)[1]).participantId;
      expect(
        engine.assignDrawPosition({ drawId, structureId: at('Main', 1).structureId, drawPosition: 2, participantId })
          .success,
      ).toBe(true);
      expect(loserOf(at('Main', 1))).toBe(participantId);
    }
    expect(players(loserGoesTo(at('Main', 1)))).toStrictEqual([undefined, loserOf(at('Main', 1, 2))]);
    expect(stored(receiver.matchUpId).winningSide).toBe(2);

    score(main(1), 2, change);
    expect(stored(main(1)).winningSide).toBe(2);
    expect(stored(main(2)).drawPositions).toStrictEqual([2, 3]);
    expect(stored(receiver.matchUpId).matchUpStatus).toBe(WALKOVER);
    if (!late) expect(stored(receiver.matchUpId).winningSide).toBe(2);
  },
);

it('a separately assigned player already holds the position beside the entered exit', () => {
  const { put, score } = start({ drawType: FIRST_ROUND_LOSER_CONSOLATION, keep: (n) => n === 1 || n === 3 });
  score(main(1), 1);
  const receiver = loserGoesTo(at('Main', 1));
  const participantId = defined(defined(draw().entries)[4]).participantId;
  expect(
    engine.assignDrawPosition({ drawId, structureId: receiver.structureId, drawPosition: 1, participantId }).success,
  ).toBe(true);
  score(main(1, 2), 1);
  put(receiver.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
  expect(players(loserGoesTo(at('Main', 1)))).toStrictEqual([participantId, undefined]);
  expect(stored(receiver.matchUpId).winningSide).toBe(1);
  score(main(1), 2, change);
  expect(stored(main(1)).winningSide).toBe(2);
  expect(stored(main(2)).drawPositions).toStrictEqual([2, 3]);
});

it.each([false, true])('same as dev when a double exit reaches a cancelled match (named %s)', (named) => {
  const { put } = start({ drawType: DOUBLE_ELIMINATION, named, keep: () => false });
  const receiver = main(2, 2);
  const source = main(1, 4);
  put(receiver, { matchUpStatus: CANCELLED });
  put(source, { matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(receiver).matchUpStatus).toBe(named ? CANCELLED : WALKOVER);
  expect(stored(receiver).winningSide).toBeUndefined();
  expect(Object.values(stored(receiver).sideExitProvenance ?? {})).toMatchObject([
    { sourceMatchUpId: source, matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
  ]);
  if (named) return;
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  put(source, clear);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(receiver).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(receiver).sideExitProvenance).toBeUndefined();
  const after = read();
  start({ drawType: DOUBLE_ELIMINATION, keep: () => false });
  expect(after).toStrictEqual(read());
});

it('same as dev when a scored double exit reaches a cancelled final and the other winner leaves', () => {
  function play(withdraw: boolean) {
    const { put, score } = start({ drawType: PLAYOFF, eventType: DOUBLES, byes: [2, 7], named: true });
    const match = (round: number, position = 1) => at('1-8', round, position).matchUpId;
    const source = match(2);
    const receiver = match(3);
    score(match(1, 2), 1);
    put(receiver, { matchUpStatus: CANCELLED });
    score(match(1, 3), 1);
    put(
      source,
      { matchUpStatus: DOUBLE_WALKOVER, score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }] } },
      { propagateExitStatus: false },
    );
    expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
    expect(stored(receiver).winningSide).toBeUndefined();
    const receipt = structuredClone(defined(stored(receiver).sideExitProvenance));
    expect(Object.values(receipt)).toMatchObject([
      { sourceMatchUpId: source, matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
    ]);
    if (withdraw) {
      score(match(2, 2), 1);
      expect(stored(receiver)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [5] });
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      put(match(2, 2), clear);
      expect(recorder).not.toHaveBeenCalled();
      expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
      expect(stored(receiver).winningSide).toBeUndefined();
      expect(stored(receiver).sideExitProvenance).toStrictEqual(receipt);
    }
    return read();
  }
  expect(play(true)).toStrictEqual(play(false));
});
