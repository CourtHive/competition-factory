import {
  at,
  byId,
  clear,
  drawId,
  enter,
  generate,
  loserOf,
  matches,
  played,
  players,
  standing,
  winnerOf,
} from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import {
  CANNOT_CHANGE_WINNING_SIDE,
  INCOMPATIBLE_MATCHUP_STATUS,
  NO_VALID_ACTIONS,
  RESULTS_DOWNSTREAM,
} from '@Constants/errorConditionConstants';
import { DOUBLE_DEFAULT, IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { ADAPTIVE, LUCKY_DRAW, ROUND_ROBIN } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const win = played(1, '6-1 6-2');
const change = played(2, '6-1 6-2');
const correction = played(1, '6-3 6-1');
const started = { matchUpStatus: IN_PROGRESS, score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] } };

for (const [drawType, name] of [
  [ADAPTIVE, 'East'],
  [LUCKY_DRAW, 'Main'],
]) {
  const first = () => at(name, 1);
  const next = () => at(name, 2);
  const other = () => at(name, 2, 2);

  function prepare(eventType: string, score = win, roundNumber = 1, selectedResult = win) {
    setClock('2026-10-25T00:01:00.000Z');
    generate({ drawType, drawSize: roundNumber === 1 ? 6 : 12, eventType });
    if (roundNumber === 2) {
      for (let position = 1; position <= 6; position++) enter(at(name, 1, position), win);
    }
    const source = () => at(name, roundNumber);
    enter(source, score);
    enter(at(name, roundNumber, 2), win);
    enter(at(name, roundNumber, 3), selectedResult);
    const { structureId, matchUpId } = source();
    const participantId = defined(loserOf(at(name, roundNumber, 3)));
    const params = { drawId, structureId, roundNumber, participantId, random: () => 0 };
    expect(engine.luckyDrawAdvancement(params).success).toBe(true);
    expect(source().winnerMatchUpId).toBeUndefined();
    expect(players(at(name, roundNumber + 1))).toStrictEqual([participantId, winnerOf(source)]);
    expect(players(at(name, roundNumber + 1, 2))).not.toContain(winnerOf(source));
    return matchUpId;
  }

  for (const eventType of [SINGLES, DOUBLES]) {
    const label = `${drawType} ${eventType}`;
    const cases = [
      ['clear', win, clear, RESULTS_DOWNSTREAM],
      ['reverse', win, change, CANNOT_CHANGE_WINNING_SIDE],
      ['empty', win, {}, NO_VALID_ACTIONS],
      ['double exit', win, { matchUpStatus: DOUBLE_DEFAULT, score: { sets: [] } }, INCOMPATIBLE_MATCHUP_STATUS],
      ['clear during play', started, clear, RESULTS_DOWNSTREAM],
      ['reverse after a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }, change, CANNOT_CHANGE_WINNING_SIDE],
      ['clear after selection in round two', win, clear, RESULTS_DOWNSTREAM, 2],
      ['reverse after selection in round two', win, change, CANNOT_CHANGE_WINNING_SIDE, 2],
    ] as const;

    for (const [arrival, position] of [
      ['winner', 1],
      ['selected loser', 3],
    ] as const)
      it.each(cases)(
        `${label} %s cannot displace the ${arrival} from an entered result`,
        (_, entry, outcome, error, round: number = 1) => {
          prepare(eventType, win, round);
          const source = at(name, round, position);
          const { matchUpId } = source;
          if (position === 3) {
            expect(players(at(name, round + 1))).toContain(loserOf(source));
            expect(players(at(name, round + 1, 2))).toContain(winnerOf(source));
          }
          enter(at(name, round + 1), entry);
          const fresh = standing();
          const prepared = structuredClone(storedRecord());
          const matchUp = structuredClone(stored(matchUpId));
          const blockingMatchUpId = at(name, round + 1).matchUpId;
          const copy = vi.spyOn(recording, 'recordWholeCall');
          const oldWrite = vi.spyOn(writer, 'setMatchUpState');
          const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
          expect(call.arrayStack).toBe(true);
          expect(call.result.error).toStrictEqual(error);
          if (error === NO_VALID_ACTIONS) expect(call.result).toStrictEqual({ error });
          else if (error === CANNOT_CHANGE_WINNING_SIDE) {
            expect(call.result).toStrictEqual({ error, context: { winningSide: 2, matchUp, blockingMatchUpId } });
          } else {
            const extra =
              error === INCOMPATIBLE_MATCHUP_STATUS ? { activeDownstream: true, winningSide: undefined } : {};
            expect(call.result).toStrictEqual({ error, context: { blockingMatchUpId }, ...extra });
          }
          expect(call.notices).toStrictEqual([]);
          expect(storedRecord()).toStrictEqual(prepared);
          expect(standing()).toStrictEqual(fresh);
          expect(copy).not.toHaveBeenCalled();
          expect(oldWrite).not.toHaveBeenCalled();
        },
      );

    it.each([clear, change])(`${label} keeps the winner as blocker when both arrivals played`, (outcome) => {
      prepare(eventType);
      const source = at(name, 1, 3);
      expect(players(next)).toContain(loserOf(source));
      expect(players(other)).toContain(winnerOf(source));
      enter(next, win);
      enter(other, win);
      const prepared = structuredClone(storedRecord());
      const call = playCall({ prepared, params: { drawId, matchUpId: source.matchUpId, outcome } });
      expect(call.result.context?.blockingMatchUpId).toBe(other().matchUpId);
      expect(call.notices).toStrictEqual([]);
      expect(storedRecord()).toStrictEqual(prepared);
    });

    it(`${label} allows the selected loser's source to change after the blocking result is cleared`, () => {
      prepare(eventType);
      const source = () => at(name, 1, 3);
      enter(next, win);
      const before = structuredClone(stored(next().matchUpId));
      enter(source, correction);
      expect(stored(next().matchUpId)).toStrictEqual(before);
      enter(next, clear);
      enter(source, clear);
      expect(source().winningSide).toBeUndefined();
    });

    it(`${label} permits a score correction keeping the advanced winner`, () => {
      prepare(eventType, correction);
      enter(next, win);
      const fresh = defined(snapshot().entities.get('match ' + first().matchUpId)).content;
      const expected = standing();
      const matchUpId = prepare(eventType);
      enter(next, win);
      const prepared = structuredClone(storedRecord());
      const copy = vi.spyOn(recording, 'recordWholeCall');
      const oldWrite = vi.spyOn(writer, 'setMatchUpState');
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome: correction } });
      expect(copy).not.toHaveBeenCalled();
      expect(oldWrite).not.toHaveBeenCalled();
      expect(call.result).toStrictEqual({ success: true, context: {} });
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      expect(call.notices.some((notice) => notice.startsWith('modifyMatchUp ') && notice.includes(matchUpId))).toBe(
        true,
      );
      expect(defined(snapshot().entities.get('match ' + matchUpId)).content).toStrictEqual(fresh);
      expect(players(next)).toContain(winnerOf(first));
      expect(standing().filter((m) => m.at.startsWith(name + ' '))).toStrictEqual(
        expected.filter((m) => m.at.startsWith(name + ' ')),
      );
    });

    it(`${label} accepts a correction that keeps the winner after the selected loser plays`, () => {
      prepare(eventType, win, 1, correction);
      enter(next, win);
      const fresh = snapshot().record;
      const expected = standing();

      prepare(eventType);
      const source = at(name, 1, 3);
      expect(players(next)).toContain(loserOf(source));
      enter(next, win);
      const prepared = structuredClone(storedRecord());
      const { matchUpId } = source;
      const call = playCall({ prepared, params: { drawId, matchUpId, outcome: correction } });
      expect(call.arrayStack).toBe(true);
      expect(call.result).toStrictEqual({ success: true, context: {} });
      expect(standing()).toStrictEqual(expected);
      expect(snapshot().record).toStrictEqual(fresh);
      assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual([
        'modifyDrawDefinition',
        'modifyMatchUp',
        'updateInContextMatchUp',
      ]);
      for (const notice of call.notices.slice(1)) expect(notice).toContain(matchUpId);
    });

    for (const playedElsewhere of [false, true]) {
      it(`${label} permits a clear with only a place held, other match played ${playedElsewhere}`, () => {
        const matchUpId = prepare(eventType);
        if (playedElsewhere) enter(other, win);
        const unrelated = structuredClone(stored(other().matchUpId));
        const prepared = structuredClone(storedRecord());
        const call = playCall({ prepared, params: { drawId, matchUpId, outcome: clear } });
        expect(call.result.success).toBe(true);
        expect(first().winningSide).toBeUndefined();
        expect(stored(other().matchUpId)).toStrictEqual(unrelated);
        assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
      });
    }
  }
}

it('clears a group result even when the loser has played the next round without advancing by selection', () => {
  function open() {
    setClock('2026-10-25T00:01:00.000Z');
    generate({ drawType: ROUND_ROBIN, drawSize: 4 });
  }
  open();
  const source = defined(matches().find((m) => m.roundNumber === 1));
  const { matchUpId } = source;
  enter(source, win);
  const loser = defined(loserOf(byId(matchUpId)));
  const later = defined(matches().find((m) => m.roundNumber === 2 && players(m).includes(loser)));
  enter(later, win);
  const prepared = structuredClone(storedRecord());
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome: clear } });
  expect(call.arrayStack).toBe(true);
  expect(call.result).toStrictEqual({ success: true, connectedStructures: undefined });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(call.notices.map((notice) => notice.split(' ')[0])).toStrictEqual([
    'modifyDrawDefinition',
    'modifyPositionAssignments',
    'modifyMatchUp',
    'updateInContextMatchUp',
  ]);
  const result = snapshot().record;
  const after = standing();

  open();
  enter(byId(later.matchUpId), win);
  expect(standing()).toStrictEqual(after);
  expect(snapshot().record).toStrictEqual(result);
});
