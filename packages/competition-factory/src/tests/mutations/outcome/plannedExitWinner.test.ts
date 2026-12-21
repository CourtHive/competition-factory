import { expectPlayedParity, playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { objectGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as unwind from '@Mutate/matchUps/outcome/plan/dissolvedConvergence';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as replacement from '@Mutate/matchUps/outcome/plan/replacedExit';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { setSubscriptions } from '@Global/state/globalState';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  findTarget,
  play,
  standaloneFull,
  INDIRECT_COMPOUND_CLEARS,
  UNWOUND_CONVERGENCE,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { BYE, WALKOVER, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT } from '@Constants/errorConditionConstants';
import { topicConstants } from '@Constants/topicConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function ordered(play: ReturnType<typeof playCall>) {
  const notices = play.notices
    .map((item) => {
      const at = item.indexOf(' ');
      const topic = item.slice(0, at);
      const value = JSON.parse(item.slice(at + 1));
      if (topic === topicConstants.MODIFY_MATCHUP) delete value.context;
      if (topic === topicConstants.MODIFY_DRAW_DEFINITION) delete value.structureId;
      return topic + ' ' + JSON.stringify(value);
    })
    .sort();
  return { ...play, notices };
}

// The recorder first clears the pending award on reentry. A default has no
// points to store. Compare every other field and alias on a detached copy.
function unscoredDefault(reference: ReturnType<typeof playCall>) {
  const copy = structuredClone([toBePlayed.score, storedRecord(), reference.result] as const);
  const targetId = match(3, 1).matchUpId;
  const draw = copy[1].events![0].drawDefinitions![0];
  const receiver = draw
    .structures!.flatMap((s) => ('matchUps' in s ? (s.matchUps ?? []) : []))
    .find((m) => m.matchUpId === targetId)!;
  const blank = { scoreStringSide1: '', scoreStringSide2: '' };
  expect(receiver.matchUpStatus).toBe(DEFAULTED);
  expect(receiver.score).toStrictEqual(blank);
  delete receiver.score;
  reference.record = canonicalJson(copy[1]);
  reference.graph = objectGraph(copy);
  const before = reference.notices.length;
  reference.notices = reference.notices.flatMap((item) => {
    const i = item.indexOf(' ');
    const topic = item.slice(0, i);
    const payload = JSON.parse(item.slice(i + 1), (_, value) => {
      if (value?.matchUpId === targetId && value.score) {
        expect(value.score).toStrictEqual(topic === topicConstants.UPDATE_INCONTEXT_MATCHUP ? {} : blank);
        delete value.score;
      }
      return value;
    });
    // Only the recorder announces the cleared score on the pending default.
    if (topic === topicConstants.UPDATE_INCONTEXT_MATCHUP && payload.inContextMatchUp.matchUpId === targetId) {
      expect(payload.inContextMatchUp.matchUpStatus).toBe(DEFAULTED);
      expect(payload.inContextMatchUp.winningSide).toBeUndefined();
      return [];
    }
    return [topic + ' ' + canonicalJson(payload)];
  });
  expect(reference.notices).toHaveLength(before - 1);
}

function check(build: Parameters<typeof prepareCall>[0], unscored = false) {
  const call = prepareCall(build);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const held = vi.spyOn(replacement, 'replacementAfterExit').mockReturnValue(undefined);
  const projection = vi.spyOn(unwind, 'dissolvedConvergence').mockReturnValue(undefined);
  const old = playCall(call);
  if (unscored) unscoredDefault(old);
  projection.mockRestore();
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  held.mockRestore();
  expect(old.result.success).toBe(true);
  expect(writer).toHaveBeenCalled();
  expect(whole).toHaveReturnedWith(expect.anything());
  vi.clearAllMocks();
  const actual = playCall(call);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(writer.mock.calls).toHaveLength(0);
  expect(whole.mock.calls).toHaveLength(0);
  expectPlayedParity(ordered(actual), ordered(old));
}

function match(roundNumber: number, roundPosition: number) {
  const structure = storedRecord().events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Consolation',
  )!;
  if (!('matchUps' in structure)) throw Error('expected a consolation draw');
  return structure.matchUps!.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition)!;
}

function beforeReplacement() {
  const setup = standaloneFull.setup!;
  return prepareReplacement(standaloneFull, setup.slice(0, -2), setup.at(-2)!);
}

function prepareReplacement(
  scenario: typeof standaloneFull,
  prefix: NonNullable<typeof standaloneFull.setup>,
  correction: (typeof standaloneFull.steps)[number],
) {
  play({ ...scenario, setup: [], steps: [] });
  setClock('2026-10-25T00:00:00.000Z');
  expect(drawInvariants(storedRecord())).toEqual([]);
  for (const { target, outcome, params } of prefix) {
    const before = structuredClone(storedRecord());
    expect(engine.setMatchUpStatus({ drawId: 'd', matchUpId: findTarget(target), outcome, ...params }).success).toBe(
      true,
    );
    expect(drawInvariants(storedRecord(), before)).toEqual([]);
  }
  const { target, params } = correction;
  return { drawId: 'd', matchUpId: findTarget(target), ...params };
}

it.each([WALKOVER, DEFAULTED])(
  'a %s winner replaces a double exit while its loser still meets a walkover',
  (matchUpStatus) => {
    let stamp: string | undefined;
    check(() => {
      const params = beforeReplacement();
      expect(match(3, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(match(3, 2).winningSide).toBe(1);
      stamp = match(4, 1).schedule?.scoredTime;
      expect(stamp).toBeTruthy();
      return { ...params, outcome: { matchUpStatus, winningSide: matchUpStatus === WALKOVER ? 1 : 2 } };
    });
    expect(match(3, 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(match(4, 1).schedule?.scoredTime).toBe(stamp);
    expect(match(3, 2).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(match(3, 2)).not.toHaveProperty('winningSide');
    expect(match(4, 2).drawPositions).toEqual([2]);
    expect(match(2, 4).matchUpStatus).toBe(WALKOVER);
    expect(match(2, 4)).not.toHaveProperty('winningSide');
  },
);

it.each([WALKOVER, DEFAULTED])('re-entering a pending exit with %s keeps its original scored time', (matchUpStatus) => {
  let stamp: string | undefined;
  check(() => {
    const [, scenario] = INDIRECT_COMPOUND_CLEARS.find(([name]) =>
      name.endsWith('DOUBLE_DEFAULT/DOUBLE_WALKOVER/DOUBLE_WALKOVER'),
    )!;
    const params = prepareReplacement(scenario, scenario.setup!, scenario.steps[0]);
    stamp = match(3, 1).schedule?.scoredTime;
    expect(stamp).toBeTruthy();
    return { ...params, outcome: { matchUpStatus, winningSide: 1 } };
  }, matchUpStatus === DEFAULTED);
  expect(match(3, 1).matchUpStatus).toBe(matchUpStatus);
  expect(match(3, 1).schedule?.scoredTime).toBe(stamp);
});

it('keeps a saved draw with a broken winner path recorded', () => {
  const call = prepareCall(() => ({ ...beforeReplacement(), outcome: { matchUpStatus: WALKOVER, winningSide: 1 } }));
  const id = findTarget({ structureName: 'Main', roundNumber: 3, roundPosition: 1 });
  const main = call.prepared.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main')!;
  if (!('matchUps' in main)) throw Error('expected a main draw');
  const third = main.matchUps!.find((m) => m.matchUpId === id)!;
  expect(third.winnerMatchUpId).toBeTruthy();
  delete third.winnerMatchUpId;
  const whole = vi.spyOn(recording, 'recordWholeCall');
  expect(playCall(call).result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(whole).toHaveReturnedWith(expect.anything());
});

it('declines a saved draw where the new loser already occupies another consolation position', () => {
  const call = prepareCall(() => ({ ...beforeReplacement(), outcome: { matchUpStatus: WALKOVER, winningSide: 1 } }));
  const structures = call.prepared.events![0].drawDefinitions![0].structures!;
  function assignment(name: string, position: number) {
    const structure = structures.find((s) => s.structureName === name)!;
    if (!('positionAssignments' in structure)) throw Error('expected an elimination draw');
    return structure.positionAssignments!.find((p) => p.drawPosition === position)!;
  }
  const loser = assignment('Main', 4).participantId;
  expect(loser).toBeTruthy();
  const stale = assignment('Consolation', 1);
  expect(stale.participantId).toBeUndefined();
  expect(drawInvariants(call.prepared)).toEqual([]);
  // The same reserved position appears in both rounds. Filling it by hand puts a
  // player beyond an undecided walkover before the attempted correction.
  stale.participantId = loser;
  const before = drawInvariants(call.prepared);
  expect(before).toMatchObject([{ rule: 'advanced-without-winner', roundNumber: 4, roundPosition: 1 }]);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const played = playCall(call);
  expect(played.result.error).toEqual(EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT);
  expect(writer).toHaveBeenCalled();
  expect(drawInvariants(storedRecord(), call.prepared)).toStrictEqual(before);
  expect(storedRecord()).toStrictEqual(call.prepared);
});

it('does not stamp a saved pending exit when a propagated BYE is withdrawn', () => {
  const call = prepareCall(() => {
    const [, scenario] = UNWOUND_CONVERGENCE.find(
      ([name]) => name.startsWith('FIRST_ROUND_LOSER_CONSOLATION 8: DOUBLE_DEFAULT') && name.endsWith('WALKOVER'),
    )!;
    const step = scenario.steps[0];
    const params = prepareReplacement(scenario, scenario.setup!, step);
    expect(match(1, 1).matchUpStatus).toBe(BYE);
    const waiting = match(2, 1);
    expect(waiting.matchUpStatus).toBe(WALKOVER);
    expect(waiting.schedule?.scoredTime).toBeTruthy();
    delete waiting.schedule?.scoredTime;
    return { ...params, outcome: step.outcome };
  });
  const whole = vi.spyOn(recording, 'recordWholeCall');
  expect(playCall(call).result.success).toBe(true);
  expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
  expect(match(2, 1).schedule?.scoredTime).toBeUndefined();
  expect(whole).toHaveReturnedWith(expect.anything());
});

// R14156 and R14170 share a saved draw. A gap in the other half of Main
// does not break the indirect withdrawal proved by the two local receipts.
it.each(['matchUpStatus', 'winnerMatchUpId', 'loserMatchUpId'] as const)(
  'keeps the local award withdrawal native without Main 1/5 %s',
  (field) => {
    const [, scenario] = INDIRECT_COMPOUND_CLEARS.find(([name]) =>
      name.endsWith('DOUBLE_DEFAULT/DOUBLE_WALKOVER/DOUBLE_WALKOVER'),
    )!;
    const call = prepareCall(() => ({
      ...prepareReplacement(scenario, scenario.setup!, scenario.steps[0]),
      outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
    }));
    const main = call.prepared.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main')!;
    if (!('matchUps' in main)) throw Error('expected a main draw');
    const sibling = main.matchUps!.find((m) => m.roundNumber === 1 && m.roundPosition === 5)!;
    expect(sibling[field]).toBeTruthy();
    delete sibling[field];
    const stamp = match(3, 1).schedule?.scoredTime;
    expect(stamp).toBeTruthy();
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    const whole = vi.spyOn(recording, 'recordWholeCall');
    expect(playCall(call).result.success).toBe(true);
    expect(drawInvariants(storedRecord(), call.prepared)).toEqual([]);
    expect(match(3, 1).matchUpStatus).toBe(WALKOVER);
    expect(match(3, 1).schedule?.scoredTime).toBe(stamp);
    expect(whole).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  },
);
