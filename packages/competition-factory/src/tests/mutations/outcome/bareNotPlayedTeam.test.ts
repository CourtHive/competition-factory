import { drawId, enter, generateTeams, lines, matches, played, standing } from './ruleExamples/standingDraw';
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

// constants and types
import { INVALID_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { FIRST_ROUND_LOSER_CONSOLATION, ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import {
  ABANDONED,
  CANCELLED,
  COMPLETED,
  DOUBLE_DEFAULT,
  IN_PROGRESS,
  NOT_PLAYED,
  RETIRED,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(drawType: string, drawSize = 8) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-10-25T00:01:00.000Z');
  generateTeams({ drawType, drawSize, structureOptions: { groupSize: 4 } });
  const dual = defined(matches().find((m) => m.roundNumber === 1 && m.sides?.every((s) => s.participantId)));
  const [first, second] = lines(dual);
  return { dual, first, second };
}

function unplayed(matchUpId: string, propagateExitStatus: boolean) {
  const prepared = structuredClone(storedRecord());
  const params = { matchUpId, drawId, outcome: { matchUpStatus: NOT_PLAYED }, propagateExitStatus };
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params });
  expect(call.result.success).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  return call.result;
}

const state = () => ({ record: snapshot().record, teams: standing() });

for (const drawType of [SINGLE_ELIMINATION, FIRST_ROUND_LOSER_CONSOLATION, ROUND_ROBIN]) {
  it.each(['team', 'line'] as const)(`${drawType} marks a %s not played without a score and repeats it`, (kind) => {
    const { dual, first } = start(drawType);
    const { matchUpId } = kind === 'team' ? dual : first;
    const result = unplayed(matchUpId, true);
    const initial = state();
    if (kind === 'line') {
      expect(result).toStrictEqual({
        success: true,
        tieMatchUpResult: {
          success: true,
          score: { scoreStringSide1: '0-0', scoreStringSide2: '0-0', sets: [{ side1Score: 0, side2Score: 0 }] },
          winningSide: undefined,
          removeWinningSide: false,
          tieFormatRemoved: true,
        },
      });
      expect(stored(dual.matchUpId)).not.toHaveProperty('score');
    } else expect(result).toStrictEqual({ success: true });
    const raw = stored(matchUpId);
    expect(raw.matchUpStatus).toBe(NOT_PLAYED);
    expect(raw).not.toHaveProperty('winningSide');
    expect(raw).not.toHaveProperty('sideExitProvenance');
    if (kind === 'line') expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(unplayed(matchUpId, false)).toStrictEqual(result);
    expect(state()).toStrictEqual(initial);
    const fresh = start(drawType);
    expect(unplayed((kind === 'team' ? fresh.dual : fresh.first).matchUpId, false)).toStrictEqual(result);
    expect(state()).toStrictEqual(initial);
  });

  it(`${drawType} keeps the other line's points when a line is not played`, () => {
    const run = (wonFirst: boolean) => {
      const { dual, first, second } = start(drawType);
      if (wonFirst) enter(first, played(2));
      const result = unplayed(second.matchUpId, false);
      if (!wonFirst) enter(first, played(2));
      expect(stored(dual.matchUpId).matchUpStatus).toBe(IN_PROGRESS);
      expect(stored(first.matchUpId).winningSide).toBe(2);
      expect(stored(second.matchUpId).matchUpStatus).toBe(NOT_PLAYED);
      expect(result).toMatchObject({
        tieMatchUpResult: { success: true, score: { scoreStringSide1: wonFirst ? '0-1' : '0-0' } },
      });
      return state();
    };
    expect(run(true)).toStrictEqual(run(false));
  });
}

it.each([CANCELLED, ABANDONED] as const)('replaces a team %s without leaving its score behind', (matchUpStatus) => {
  const play = (previous: boolean) => {
    const { dual } = start(SINGLE_ELIMINATION);
    if (previous) enter(dual, { matchUpStatus });
    const result = unplayed(dual.matchUpId, false);
    expect.soft(stored(dual.matchUpId)).not.toHaveProperty('score');
    return { result, ...state() };
  };
  expect(play(true)).toStrictEqual(play(false));
});

it('does not switch a manual team match back to automatic scoring', () => {
  const { dual } = start(SINGLE_ELIMINATION);
  const { matchUpId } = dual;
  expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
  const result = unplayed(matchUpId, false);
  const raw = stored(matchUpId);
  expect(raw.matchUpStatus).toBe(NOT_PLAYED);
  expect(raw.disableAutoCalc).toBe(true);
  const initial = state();
  expect(unplayed(matchUpId, false)).toStrictEqual(result);
  expect(state()).toStrictEqual(initial);
});

it('keeps a team match in progress when its first line has already scored', () => {
  const { dual, first } = start(SINGLE_ELIMINATION);
  enter(first, played(2));
  const initial = state();
  const result = unplayed(dual.matchUpId, false);
  expect(result).toStrictEqual({ success: true });
  const team = stored(dual.matchUpId);
  expect(team.matchUpStatus).toBe(IN_PROGRESS);
  expect(team.score?.scoreStringSide1).toBe('0-1');
  expect(state()).toStrictEqual(initial);
});

it('keeps a manual decision available after NOT_PLAYED with a score and enableAutoCalc', () => {
  const play = (prior: boolean) => {
    const { dual } = start(SINGLE_ELIMINATION, 2);
    const { matchUpId } = dual;
    expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
    const call = (params: object) => {
      const prepared = structuredClone(storedRecord());
      const actual = playCall({ prepared, params: { drawId, matchUpId, ...params } });
      assertResultNotices({ ...actual, recordBefore: JSON.stringify(prepared) });
      expect(actual.result.success).toBe(true);
      return actual.result;
    };
    if (prior) {
      const score = { scoreStringSide1: '1-3', scoreStringSide2: '3-1' };
      call({ outcome: { matchUpStatus: NOT_PLAYED, score }, enableAutoCalc: true, disableScoreValidation: true });
      expect(stored(matchUpId).matchUpStatus).toBe(NOT_PLAYED);
    }
    const result = call({ outcome: { matchUpStatus: COMPLETED, winningSide: 1 }, disableScoreValidation: true });
    return { result, ...state() };
  };
  expect(play(true)).toStrictEqual(play(false));
});

it('keeps the standing line tally when a retirement is replaced with NOT_PLAYED', () => {
  const play = (retired: boolean) => {
    const { dual, first } = start(ROUND_ROBIN);
    const { matchUpId } = dual;
    const score = {
      sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }],
      scoreStringSide1: '3-1',
      scoreStringSide2: '1-3',
    };
    enter(first, { matchUpStatus: DOUBLE_DEFAULT, score });
    expect(stored(matchUpId).score?.scoreStringSide1).toBe('0-0');
    if (retired) enter(dual, { matchUpStatus: RETIRED, winningSide: 2 }, { propagateExitStatus: false });
    const prepared = structuredClone(storedRecord());
    const params = {
      drawId,
      matchUpId,
      outcome: { matchUpStatus: NOT_PLAYED },
      allowChangePropagation: true,
      propagateExitStatus: false,
    };
    const call = playCall({ prepared, params });
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    expect(call.result.success).toBe(true);
    expect(stored(first.matchUpId).matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(stored(matchUpId).score?.scoreStringSide1).toBe('0-0');
    return { result: call.result, ...state() };
  };
  expect(play(true)).toStrictEqual(play(false));
});

it.each([false, true])(
  'NOT_PLAYED with disableAutoCalc leaves automatic scoring on, prior cancellation %s',
  (cancelled) => {
    function play(follow: 'dual' | 'line', disable: boolean) {
      const { dual, first } = start(SINGLE_ELIMINATION);
      if (cancelled) enter(dual, { matchUpStatus: CANCELLED });
      const send = (matchUpId: string, params: object) => {
        const prepared = structuredClone(storedRecord());
        const call = playCall({ prepared, params: { drawId, matchUpId, ...params } });
        assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
        return call;
      };
      const opening = send(dual.matchUpId, {
        outcome: { matchUpStatus: NOT_PLAYED },
        ...(disable && { disableAutoCalc: true }),
      });
      expect(opening.result.success).toBe(true);
      const waiting = state();
      expect(stored(dual.matchUpId).matchUpStatus).toBe(NOT_PLAYED);
      expect.soft(stored(dual.matchUpId)).not.toHaveProperty('disableAutoCalc');
      // The flag keeps this call on the recorded path, including the blank score after cancellation.
      if (cancelled && disable)
        expect.soft(stored(dual.matchUpId).score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
      else expect.soft(stored(dual.matchUpId)).not.toHaveProperty('score');
      if (follow === 'dual') {
        const call = send(dual.matchUpId, { outcome: { matchUpStatus: COMPLETED, winningSide: 1 } });
        expect.soft(call.result.error).toStrictEqual(INVALID_MATCHUP_STATUS);
        expect.soft(call.notices).toStrictEqual([]);
        expect.soft(state()).toStrictEqual(waiting);
        return { waiting: waiting.teams, first: opening.result, reply: call.result };
      }
      const call = send(first.matchUpId, { outcome: played(1) });
      expect.soft(call.result).toMatchObject({ success: true, tieMatchUpResult: { success: true } });
      expect.soft(stored(dual.matchUpId)).toMatchObject({
        matchUpStatus: IN_PROGRESS,
        score: { scoreStringSide1: '1-0', scoreStringSide2: '0-1', sets: [{ side1Score: 1, side2Score: 0 }] },
      });
      return { waiting: waiting.teams, first: opening.result, reply: call.result, ...state() };
    }
    for (const follow of ['line', 'dual'] as const) {
      const fresh = play(follow, false);
      expect.soft(play(follow, true)).toStrictEqual(fresh);
    }
  },
);
