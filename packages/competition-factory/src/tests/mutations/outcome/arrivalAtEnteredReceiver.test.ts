import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { at, drawId, played, loserGoesTo, winnerGoesTo } from './ruleExamples/standingDraw';
import { main, read, start } from './openReceiver';
import { afterEach, expect, it } from 'vitest';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { UPDATE_INCONTEXT_MATCHUP } from '@Constants/topicConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import {
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  BYE,
  RETIRED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  WALKOVER,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

const carry = { propagateExitStatus: true };
const change = { allowChangePropagation: true };
const walk = { matchUpStatus: WALKOVER, winningSide: 2 };
const twoDefaults = { matchUpStatus: DOUBLE_DEFAULT };
const twoWalkovers = { matchUpStatus: DOUBLE_WALKOVER };
const competition = FIRST_MATCH_LOSER_CONSOLATION;

for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  for (const required of [true, false]) {
    const named = { eventType, required, named: true };
    const label = `${eventType} fully named, ${required ? 'default' : 'optional participants'}`;

    it(label + ' a second double exit reaches the cancelled final', () => {
      const { score, put } = start({ ...named, drawType: SINGLE_ELIMINATION });
      if (eventType === TEAM) {
        score(main(1), 1);
        score(main(1, 2), 1);
        score(main(2), 1);
      }
      score(main(1, 3), 2);
      put(main(1, 4), twoDefaults);
      put(main(3), { matchUpStatus: CANCELLED });
      expect(stored(main(3)).matchUpStatus).toBe(CANCELLED);
      put(main(1, 3), twoWalkovers, carry);
      expect(stored(main(3)).matchUpStatus).toBe(WALKOVER);
      const sources = Object.values(stored(main(3)).sideExitProvenance ?? {})
        .map((m) => m.sourceMatchUpId)
        .sort();
      expect(sources).toStrictEqual(eventType === TEAM ? [main(2), main(2, 2)].sort() : [main(2, 2)]);
      expect(stored(main(3)).winningSide).toBe(eventType === TEAM ? 1 : undefined);
    });
    it(label + ' changing the consolation winner releases the abandoned final', () => {
      const { score, put } = start({ ...named, drawType: DOUBLE_ELIMINATION, drawSize: 4 });
      score(main(1), 2);
      score(main(1, 2), 1);
      const match = loserGoesTo(at('Main', 1));
      const source = match.matchUpId;
      const target = winnerGoesTo(match).matchUpId;
      put(source, { matchUpStatus: WALKOVER, winningSide: 1 });
      put(target, { matchUpStatus: ABANDONED });
      expect(stored(target).matchUpStatus).toBe(ABANDONED);
      const reply = put(source, { winningSide: 2 }, change);
      expect(stored(target)).toHaveProperty('matchUpStatus', TO_BE_PLAYED);
      const updates = reply.notices
        .filter((s) => s.startsWith(UPDATE_INCONTEXT_MATCHUP + ' '))
        .map((s) => JSON.parse(s.slice(UPDATE_INCONTEXT_MATCHUP.length + 1)).inContextMatchUp.matchUpId);
      expect(updates.sort()).toStrictEqual([source, target].sort());
    });
    it(label + ' keeps the existing receipts when two awards meet at the final', () => {
      const { score, put } = start({ ...named, drawType: SINGLE_ELIMINATION });
      score(main(1), 1);
      score(main(1, 2), 2);
      put(main(2), twoDefaults);
      put(main(1, 3), twoWalkovers);
      put(main(1, 4), { matchUpStatus: WALKOVER, winningSide: 1 });
      expect(stored(main(3))).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2 });
      const sources = Object.values(stored(main(3)).sideExitProvenance ?? {})
        .map((m) => m.sourceMatchUpId)
        .sort();
      // Same as dev. The second receipt on the hand-entered dual is a separate decision.
      expect(sources).toStrictEqual(eventType === TEAM ? [main(2)] : [main(2), main(2, 2)].sort());
    });
  }
  for (const lines of eventType === TEAM ? [false, true] : [false]) {
    const label = eventType + (lines ? ' by lines' : '');
    it(label + ' a carried walkover cannot replace an in-progress consolation match', () => {
      const { put } = start({ eventType, lines, drawType: competition, doubleExitPropagateBye: false });
      const target = at('Consolation', 1).matchUpId;
      put(target, { matchUpStatus: IN_PROGRESS });
      expect(stored(target).matchUpStatus).toBe(IN_PROGRESS);
      const prepared = structuredClone(storedRecord());
      const call = playCall({
        prepared,
        params: {
          drawId,
          matchUpId: main(1),
          outcome: walk,
          ...carry,
          ...(eventType === TEAM && !lines && { disableAutoCalc: true }),
        },
      });
      expect(call.result.error?.code).toBe(INVALID_VALUES.code);
      expect(call.notices).toEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
    });

    for (const named of [false, true])
      for (const status of [ABANDONED, CANCELLED]) {
        it(label + (named ? ' named ' : ' open ') + status + ' receives the loser exit after a bye', () => {
          function play(first: boolean) {
            const { put } = start({ eventType, lines, drawType: competition, byes: [2], named });
            const landing = at('Consolation', 2).matchUpId;
            const bye = at('Consolation', 1).matchUpId;
            if (first) {
              put(landing, { matchUpStatus: status });
              expect(stored(landing).matchUpStatus).toBe(status);
            }
            put(main(1, 2), walk, carry);
            expect(stored(landing).matchUpStatus).toBe(WALKOVER);
            expect(stored(landing).winningSide).toBeUndefined();
            expect(Object.values(stored(landing).sideExitProvenance ?? {})).toMatchObject([
              { sourceMatchUpId: main(1, 2) },
            ]);
            expect(Object.values(stored(bye).sideExitProvenance ?? {})).toMatchObject([
              { sourceMatchUpId: main(1, 2) },
            ]);
            return read();
          }
          expect(play(true)).toStrictEqual(play(false));
        });
      }
    if (lines) continue; // The team without an entrant cannot submit a line score.
    it(label + ' an exchanged result removes the temporary bye from the loser seat', () => {
      function play(replace: boolean) {
        const { put, score } = start({ eventType, lines, drawType: competition, byes: [2], keep: (n) => n !== 5 });
        put(main(1, 4), walk, carry);
        score(main(1, 3), 1);
        if (replace) put(main(2, 2), walk);
        score(main(2, 2), 1, replace ? change : {});
        const target = at('Consolation', 2, 2);
        expect(target.matchUpStatus ?? TO_BE_PLAYED).toBe(TO_BE_PLAYED);
        expect(target.sides?.filter((s) => s.participantId)).toHaveLength(2);
        const structure = draw().structures?.find((s) => s.structureId === target.structureId);
        const seat = structure && positionAssignmentsOf(structure)?.find((a) => a.drawPosition === 2);
        expect(seat?.participantId).toBeTruthy();
        expect(seat?.bye).toBeFalsy();
        const state = read();
        // Include the source status as well as its winning side.
        const source = state.draw.find((s) => s.at === 'Main 2 2');
        expect(source?.winner).toBe(1);
        expect(source?.status).toBe(COMPLETED);
        return state;
      }
      expect(play(true)).toStrictEqual(play(false));
    });
  }
}

for (const drawType of [FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION]) {
  for (const eventType of [SINGLES, DOUBLES, TEAM]) {
    for (const winningSide of [1, 2]) {
      it(`${drawType} ${eventType} replacing a double exit with side ${winningSide} leaves the opposite BYE`, () => {
        function play(replace: boolean) {
          const { put, score } = start({ drawType, eventType, byes: [2], keep: (n) => n % 2 !== winningSide % 2 });
          const source = at('Main', 1, 2);
          const receiver = loserGoesTo(source).matchUpId;
          if (replace) put(source.matchUpId, twoWalkovers);
          score(source.matchUpId, winningSide);
          expect(stored(receiver).matchUpStatus).toBe(BYE);
          return read();
        }
        expect(play(true)).toStrictEqual(play(false));
      });
    }
  }
}

const single = { drawType: SINGLE_ELIMINATION, byes: [2] };
it('advances the unnamed winner past a walkover on a retirement', () => {
  const { put } = start(single);
  put(main(2), walk);
  put(main(1, 2), { ...played(2, '6-1 2-0'), matchUpStatus: RETIRED }, carry);
  expect(stored(main(2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [1, 4] });
  expect(stored(main(3)).drawPositions).toContain(4);
});
it('holds an unnamed walkover winner outside an in-progress match', () => {
  const { put } = start(single);
  put(main(1, 3), walk);
  put(main(2), { matchUpStatus: IN_PROGRESS });
  const before = structuredClone(stored(main(2)));
  put(main(1, 2), walk);
  expect(stored(main(2))).toStrictEqual(before);
  expect(stored(main(3)).drawPositions?.filter(Boolean) ?? []).toEqual([]);
});
for (const status of [COMPLETED, RETIRED])
  it('takes back the abandoned status on an ordinary change to ' + status, () => {
    const { put, score } = start(single);
    score(main(1, 3), 2);
    put(main(2, 2), { matchUpStatus: ABANDONED });
    put(main(1, 3), { ...played(1, status === COMPLETED ? '7-5 7-5' : '6-1 2-0'), matchUpStatus: status });
    expect(stored(main(2, 2)).matchUpStatus ?? TO_BE_PLAYED).toBe(TO_BE_PLAYED);
    expect(stored(main(2, 2)).drawPositions?.filter(Boolean)).toEqual([5]);
  });

for (const eventType of [SINGLES, DOUBLES, TEAM]) {
  it(eventType + ' follows both winner links when two double exits meet', () => {
    function play(correct: boolean) {
      const { put } = start({ eventType, drawType: SINGLE_ELIMINATION, keep: () => false });
      put(main(1, 2), {
        matchUpStatus: RETIRED,
        winningSide: 1,
        score:
          eventType === TEAM ? { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] } : played(1, '6-1 2-0').score,
      });
      if (correct) put(main(1), walk, carry);
      put(main(1), twoWalkovers);
      put(main(1, 4), twoWalkovers);
      put(main(1, 3), twoDefaults);
      if (eventType === TEAM) {
        const source = stored(main(1, 3));
        expect(source.disableAutoCalc).toBe(true);
        expect(source.sides).toStrictEqual([
          { drawPosition: 5, sideNumber: 1, displaySideNumber: 1 },
          { drawPosition: 6, sideNumber: 2, displaySideNumber: 2 },
        ]);
      }
      expect(stored(main(3))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
      expect(stored(main(3)).drawPositions?.filter(Boolean)).toStrictEqual([3]);
      const receipts = Object.values(stored(main(3)).sideExitProvenance ?? {});
      expect(receipts.map((r) => r.sourceMatchUpId).sort()).toEqual([main(2), main(2, 2)].sort());
      return read();
    }
    expect(play(true)).toStrictEqual(play(false));
  });
  for (const lines of eventType === TEAM ? [false, true] : [false])
    for (const status of [TO_BE_PLAYED, ABANDONED, CANCELLED]) {
      for (const mode of ['open', 'named', 'default']) {
        it(eventType + (lines ? ' by lines ' : ' ') + mode + ' first double exit beside a bye with ' + status, () => {
          // With the neighbouring BYE, an open position wins here as on a fresh draw.
          // The named control keeps the called-off status as it does on dev.
          function play(enter: boolean) {
            const { put } = start({
              eventType,
              lines,
              drawType: SINGLE_ELIMINATION,
              byes: [2, 7],
              named: mode !== 'open',
              required: mode === 'default',
            });
            const target = main(2);
            if (enter && status !== TO_BE_PLAYED) put(target, { matchUpStatus: status });
            put(main(1, 2), twoWalkovers);
            const award = mode === 'open' || status === TO_BE_PLAYED;
            expect(stored(target).matchUpStatus).toBe(award ? WALKOVER : status);
            expect(stored(target).winningSide).toBe(award ? 1 : undefined);
            const receipts = Object.values(stored(target).sideExitProvenance ?? {});
            expect(receipts).toHaveLength(2);
            expect(receipts).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ sourceMatchUpId: main(1), matchUpStatus: BYE }),
                expect.objectContaining({ sourceMatchUpId: main(1, 2), matchUpStatus: WALKOVER }),
              ]),
            );
            return read();
          }
          const actual = play(true);
          if (mode === 'open') expect(actual).toStrictEqual(play(false));
        });
      }
    }
}
