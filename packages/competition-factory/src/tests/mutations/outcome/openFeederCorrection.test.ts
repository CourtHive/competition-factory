import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it } from 'vitest';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { at, players, loserGoesTo, drawId, played } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { SINGLES, DOUBLES, TEAM } from '@Constants/eventConstants';
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { DEFAULTED, WALKOVER, COMPLETED } from '@Constants/matchUpStatusConstants';
import {
  SINGLE_ELIMINATION,
  ADAPTIVE,
  FEED_IN_CHAMPIONSHIP,
  FIRST_ROUND_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const change = { allowChangePropagation: true };
const win = { winningSide: 2 };
const walk = { matchUpStatus: WALKOVER, winningSide: 1 };

for (const named of [false, true]) {
  for (const winnerOnly of [true, false]) {
    it(
      'releases the losing position when the player wins again, named ' + named + ', winner only ' + winnerOnly,
      () => {
        const profile = {
          drawType: FEED_IN_CHAMPIONSHIP,
          byes: [2],
          keep: (n: number) => n % 2 === 0,
          doubleExitPropagateBye: false,
          named,
        };
        const { put, score } = start(profile);
        const source = main(1, 3);
        const player = players(at('Main', 1, 3))[1];
        const receiver = () => loserGoesTo(at('Main', 1, 3));
        put(source, { ...win, matchUpStatus: WALKOVER }, { propagateExitStatus: true });
        put(source, { ...walk, matchUpStatus: DEFAULTED }, change);
        expect(players(receiver())).toContain(player);
        if (winnerOnly) {
          put(source, win, change);
          expect(players(receiver())).not.toContain(player);
        }
        score(source, 2, change);
        expect(players(receiver())).not.toContain(player);
        expect(stored(receiver().matchUpId)).not.toHaveProperty('sideExitProvenance');
        const corrected = read();
        start(profile).score(main(1, 3), 2);
        expect(corrected).toStrictEqual(read());
      },
    );
  }

  it('removes a former loser across a second structure, named ' + named, () => {
    const profile = {
      drawType: ADAPTIVE,
      drawSize: 11,
      byes: [12],
      keep: (n: number) => n % 2 === 0,
      doubleExitPropagateBye: false,
      named,
    };
    const { put, score } = start(profile);
    const source = at('East', 1, 4);
    const participant = players(source)[1];
    score(source.matchUpId, 2);
    put(source.matchUpId, walk);
    expect(players(loserGoesTo(source))).toContain(participant);
    score(source.matchUpId, 2, change);
    expect(players(loserGoesTo(source))).not.toContain(participant);
    const corrected = read();
    start(profile).score(at('East', 1, 4).matchUpId, 2);
    expect(corrected).toStrictEqual(read());
  });

  it('returns the loser while a later walkover on the winning path stands, named ' + named, () => {
    function play(correct: boolean) {
      const { put } = start({ drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 16, named });
      put(main(1), correct ? { ...win, matchUpStatus: WALKOVER } : walk);
      put(main(1, 2), win);
      put(main(2), walk);
      const before = structuredClone(stored(main(2)));
      if (correct) put(main(1), walk, change);
      expect(stored(main(2))).toMatchObject({ matchUpStatus: before.matchUpStatus, winningSide: before.winningSide });
      expect(stored(main(2)).drawPositions).toContain(1);
      expect(players(at('Consolation', 1))).not.toContain(players(at('Main', 1))[0]);
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
}

for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  for (const named of [false, true]) {
    it(eventType + ' keeps a waiting walkover when its opposing feeder changes twice, named ' + named, () => {
      const profile = { drawType: SINGLE_ELIMINATION, eventType, byes: [2], named };
      const { score, put } = start(profile);
      const source = main(1, 3);
      const receiver = main(2, 2);
      const award = { matchUpStatus: WALKOVER, winningSide: 2 };
      const propagate = { propagateExitStatus: true };
      function blocked(side: number, flags: object) {
        const prepared = structuredClone(storedRecord());
        const outcome =
          eventType === TEAM
            ? {
                matchUpStatus: COMPLETED,
                winningSide: 2,
                score: { sets: [{ setNumber: 1, side1Score: 0, side2Score: 2, winningSide: 2 }] },
              }
            : played(side, '7-5 7-5');
        const call = playCall({
          prepared,
          params: {
            drawId,
            matchUpId: source,
            outcome,
            ...(eventType === TEAM && { disableAutoCalc: true }),
            ...flags,
          },
        });
        expect(call.result.error).toStrictEqual(CANNOT_CHANGE_WINNING_SIDE);
        expect(call.result.context?.blockingMatchUpId).toBe(receiver);
        expect(call.notices).toStrictEqual([]);
        expect(storedRecord()).toStrictEqual(prepared);
      }
      score(source, 1);
      put(receiver, award, propagate);
      const receipt = structuredClone(stored(receiver).sideExitProvenance);
      expect(Object.values(receipt ?? {})).toMatchObject([{ sourceMatchUpId: receiver, matchUpStatus: WALKOVER }]);
      if (eventType === TEAM) blocked(2, change);
      else score(source, 2, change);
      expect(stored(receiver).drawPositions).toEqual([eventType === TEAM ? 5 : 6]);
      expect(stored(receiver).sideExitProvenance).toStrictEqual(receipt);
      if (named && eventType !== TEAM) blocked(1, {});
      else score(source, 1, {}, '7-5 7-5');
      expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
      expect(stored(receiver).winningSide).toBeUndefined();
      expect(stored(receiver).sideExitProvenance).toStrictEqual(receipt);
      const actual = read();
      const fresh = start(profile);
      if (named && eventType !== TEAM) fresh.score(main(1, 3), 2);
      else fresh.score(main(1, 3), 1, {}, '7-5 7-5');
      fresh.put(main(2, 2), award, propagate);
      expect(actual).toStrictEqual(read());
    });
  }
}
