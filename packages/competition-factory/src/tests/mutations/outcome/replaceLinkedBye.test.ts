import { at, drawId, generateTeams, played, standing } from './ruleExamples/standingDraw';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored, clear, draw } from './clearRecord';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { ADAPTIVE } from '@Constants/drawDefinitionConstants';
import {
  BYE,
  COMPLETED,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  DEFAULTED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MISSING_ASSIGNMENTS } from '@Constants/errorConditionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(eventType: typeof DOUBLES | typeof SINGLES | typeof TEAM) {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock('2026-10-25T00:00:00.000Z');
  const profile = { drawId, drawType: ADAPTIVE, eventType, drawSize: 10 };
  if (eventType === TEAM) generateTeams(profile);
  else
    expect(mocks.generateTournamentRecord({ drawProfiles: [profile], nonRandom: 935449, setState: true }).success).toBe(
      true,
    );
  const scoring = { requireParticipantsForScoring: false, propagateExitStatus: false };
  expect(engine.attachPolicies({ policyDefinitions: { scoring }, allowReplacement: true }).success).toBe(true);
  const source = at('East', 1, 4);
  return { source, target: at('West', 1, 2) };
}

function observed(matchUpId: string, outcome: MatchUpOutcome, extra: object = {}) {
  const prepared = structuredClone(storedRecord());
  const params = { drawId, matchUpId, outcome: structuredClone(outcome), ...extra };
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params });
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  if (call.result.error) expect(call.notices).toStrictEqual([]);
  return { rec, old, call };
}

function submit(...args: Parameters<typeof observed>) {
  const { rec, old, call } = observed(...args);
  expect.soft(rec).not.toHaveBeenCalled();
  expect.soft(old).not.toHaveBeenCalled();
  return call.result;
}

const state = () => ({ record: snapshot().record, standings: standing() });

const exit: MatchUpOutcome = {
  matchUpStatus: DOUBLE_WALKOVER,
  score: { scoreStringSide1: '3-1', scoreStringSide2: '1-3' },
};
const win = (): MatchUpOutcome => ({ ...played(2, '6-1 6-2'), matchUpStatus: COMPLETED });
const defaulted: MatchUpOutcome = {
  matchUpStatus: DEFAULTED,
  winningSide: 2,
  score: { sets: [{ setNumber: 1, side1Score: 1, side2Score: 3 }], scoreStringSide1: '1-3', scoreStringSide2: '3-1' },
};
const allow = { allowChangePropagation: true, disableScoreValidation: true };

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each([exit, { matchUpStatus: DOUBLE_DEFAULT }] as const)(
    `${eventType} releases the loser reservation when a winner replaces $matchUpStatus`,
    (prior) => {
      function run(before: boolean) {
        const { source, target } = start(eventType);
        if (before) {
          expect(submit(source.matchUpId, prior).success).toBe(true);
          expect(stored(target.matchUpId).matchUpStatus).toBe(BYE);
        }
        const result = submit(source.matchUpId, win());
        expect(result.success).toBe(true);
        const receiver = stored(target.matchUpId);
        expect.soft(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
        expect(receiver).not.toHaveProperty('winningSide');
        expect(receiver).not.toHaveProperty('sideExitProvenance');
        return { result, ...state() };
      }
      expect(run(true)).toStrictEqual(run(false));
    },
  );

  it(`${eventType} leaves the same open seats as clearing the exit first`, () => {
    const play = (remove: boolean) => {
      const { source } = start(eventType);
      expect(submit(source.matchUpId, exit).success).toBe(true);
      if (remove) expect(submit(source.matchUpId, { ...clear, matchUpStatus: TO_BE_PLAYED }).success).toBe(true);
      const result = submit(source.matchUpId, played(1));
      expect(result.success).toBe(true);
      return { result, ...state() };
    };
    expect(play(true)).toStrictEqual(play(false));
  });
}

it('keeps the same score and downstream reply after a later default', () => {
  const run = (replace: boolean) => {
    const { source, target } = start(DOUBLES);
    if (replace) {
      expect(submit(source.matchUpId, exit).success).toBe(true);
      expect(submit(source.matchUpId, win()).success).toBe(true);
    }
    const result = submit(source.matchUpId, defaulted, allow);
    expect(result.success).toBe(true);
    const before = snapshot();
    const refusal = submit(
      target.matchUpId,
      { matchUpStatus: WALKOVER, winningSide: 1, score: exit.score },
      { allowChangePropagation: true, propagateExitStatus: false },
    );
    expect.soft(refusal.error).toStrictEqual(MISSING_ASSIGNMENTS);
    expect(snapshot()).toStrictEqual(before);
    return { result, refusal, ...state() };
  };
  expect(run(true)).toStrictEqual(run(false));
});

it.each([true, false])('a decided team match already releases the loser reservation, manual %s', (manual) => {
  const play = (prior: boolean) => {
    const { source, target } = start(TEAM);
    const { matchUpId } = source;
    if (manual) expect(engine.disableTieAutoCalc({ drawId, matchUpId }).success).toBe(true);
    if (prior) {
      expect(submit(matchUpId, { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
      expect(stored(target.matchUpId).matchUpStatus).toBe(BYE);
    }
    const outcome: MatchUpOutcome = { matchUpStatus: manual ? COMPLETED : WALKOVER, winningSide: 2 };
    const { call } = observed(matchUpId, outcome);
    expect(call.result.success).toBe(true);
    expect(stored(matchUpId).winningSide).toBe(2);
    expect(stored(target.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
    return { result: call.result, ...state() };
  };
  expect(play(true)).toStrictEqual(play(false));
});

function startPlayers(drawSize: number) {
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock('2026-10-25T00:01:00.000Z');
  const profile = { drawId, drawType: ADAPTIVE, eventType: SINGLES, drawSize };
  expect(mocks.generateTournamentRecord({ drawProfiles: [profile], nonRandom: 1, setState: true }).success).toBe(true);
}

for (const [drawSize, peer, receiver, other] of [
  [6, 1, 1, DOUBLE_WALKOVER],
  [10, 5, 2, DOUBLE_DEFAULT],
] as const) {
  it.each(['replace', 'clear'])(
    'keeps the other double exit’s shared BYE in a draw of ' + drawSize + ' on %s',
    (action) => {
      function play(previous: boolean, reverse = false) {
        startPlayers(drawSize);
        const source = at('East', 1, 3);
        const peerId = at('East', 1, peer).matchUpId;
        const target = at('West', 1, receiver);
        const seat = () =>
          positionAssignmentsOf(draw().structures?.find((s) => s.structureId === target.structureId))?.find(
            (p) => p.drawPosition === receiver * 2 - 1,
          );
        const won = { ...played(1, '6-1 6-2'), matchUpStatus: COMPLETED } as const;
        const second = () => submit(peerId, { matchUpStatus: other });
        if (previous) expect(submit(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
        if (!reverse) expect(second().success).toBe(true);
        if (previous) {
          expect(seat()).toMatchObject({ bye: true, byeFromPropagation: true });
          expect(stored(target.matchUpId).matchUpStatus).toBe(BYE);
        }
        let result: ReturnType<typeof submit> | undefined;
        if (action === 'replace') result = submit(source.matchUpId, won);
        else if (previous) result = submit(source.matchUpId, { ...clear, matchUpStatus: TO_BE_PLAYED });
        if (result) expect(result.success).toBe(true);
        if (reverse) expect(second().success).toBe(true);
        expect.soft(seat()).toMatchObject({ bye: true, byeFromPropagation: true });
        expect.soft(stored(target.matchUpId).matchUpStatus).toBe(BYE);
        expect(stored(peerId).matchUpStatus).toBe(other);
        if (drawSize === 10) expect.soft(stored(at('South', 1).matchUpId).matchUpStatus).toBe(BYE);
        return { ...state(), reply: action === 'replace' ? result : undefined };
      }
      const fresh = play(false);
      if (action === 'replace') expect.soft(play(false, true)).toStrictEqual(fresh);
      expect(play(true)).toStrictEqual(fresh);
    },
  );
}

it.each(['replace', 'clear'])('keeps a shared BYE one loser link further on when we %s the first exit', (action) => {
  function play(previous: boolean) {
    startPlayers(14);
    const first = at('East', 1, 1).matchUpId;
    const second = at('East', 1, 5).matchUpId;
    const west = at('West', 1, 1).matchUpId;
    const south = at('South', 1, 1).matchUpId;
    if (previous) expect(submit(first, { matchUpStatus: DOUBLE_WALKOVER }).success).toBe(true);
    expect(submit(second, { matchUpStatus: DOUBLE_DEFAULT }).success).toBe(true);
    if (previous) expect(stored(west).matchUpStatus).toBe(BYE);
    expect(stored(south).matchUpStatus).toBe(BYE);
    if (action === 'replace') expect(submit(first, played(1, '6-1 6-2')).success).toBe(true);
    else if (previous) expect(submit(first, { ...clear, matchUpStatus: TO_BE_PLAYED }).success).toBe(true);
    expect.soft(stored(west).matchUpStatus).toBe(TO_BE_PLAYED);
    expect.soft(stored(south).matchUpStatus).toBe(BYE);
    expect(stored(second).matchUpStatus).toBe(DOUBLE_DEFAULT);
    return state();
  }
  const fresh = play(false);
  expect(play(true)).toStrictEqual(fresh);
});

function drawState() {
  return { structures: snapshot().record.events?.[0].drawDefinitions?.[0].structures, standings: standing() };
}

function east(position: number, clearing = false) {
  const { matchUpId } = at('East', 1, position);
  const outcome: MatchUpOutcome = clearing
    ? { ...clear, matchUpStatus: TO_BE_PLAYED }
    : { matchUpStatus: DOUBLE_DEFAULT };
  expect(submit(matchUpId, outcome).success).toBe(true);
}

it('releases the fourth seat beside the third double exit', () => {
  startPlayers(9);
  east(3);
  const standingThird = state();
  startPlayers(9);
  east(4);
  east(3);
  east(4, true);
  expect(state()).toStrictEqual(standingThird);
});

it('takes the last linked BYE back after clearing three double defaults', () => {
  startPlayers(9);
  const empty = drawState();
  east(4);
  east(3);
  const pair = state();
  east(5);
  east(5, true);
  expect.soft(state()).toStrictEqual(pair);
  east(4, true);
  east(3, true);
  expect(stored(at('West', 1, 2).matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(drawState()).toStrictEqual(empty);
});

it('keeps the generated BYE already held by another loser link', () => {
  startPlayers(13);
  const empty = drawState();
  east(5);
  expect(stored(at('West', 1, 3).matchUpId).matchUpStatus).toBe(BYE);
  east(5, true);
  expect(drawState()).toStrictEqual(empty);
});

it.each([
  [17, 3, 4],
  [18, 1, 2],
] as const)('reopens the match on both links when two BYEs part in a draw of %i', (size, first, second) => {
  startPlayers(size);
  const empty = drawState();
  east(second);
  const one = state();
  startPlayers(size);
  east(first);
  east(second);
  expect(stored(at('West', 2, 1).matchUpId).matchUpStatus).toBe(BYE);
  east(first, true);
  expect(state()).toStrictEqual(one);
  east(second, true);
  expect(drawState()).toStrictEqual(empty);
});

it.each([
  [17, 2, 5, 6],
  [17, 2, 5, 7],
  [18, 3, 1, 4],
  [18, 1, 6, 2],
] as const)('keeps the opposite BYE in a draw of %i after %i, clearing %i beside %i', (size, first, removed, last) => {
  startPlayers(size);
  const empty = drawState();
  east(first);
  const single = state();
  east(last);
  const pair = state();
  startPlayers(size);
  for (const position of [first, removed, last].sort((a, b) => a - b)) east(position);
  east(removed, true);
  expect.soft(state()).toStrictEqual(pair);
  east(last, true);
  expect.soft(state()).toStrictEqual(single);
  east(first, true);
  expect(drawState()).toStrictEqual(empty);
});
