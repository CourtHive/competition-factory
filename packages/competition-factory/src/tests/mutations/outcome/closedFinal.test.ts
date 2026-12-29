import { relabelsClosedPath, withClosedFinalRelabel } from '@Mutate/matchUps/outcome/closedFinalRelabel';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { prepareDraw, replay } from '@Tests/testHarness/exitPropagation/sweep';
import * as settlement from '@Mutate/matchUps/matchUpStatus/reconcileDecider';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { retired, won } from '@Tests/testHarness/outcome/directionFixtures';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { toEngineOutcome } from '../../../scoreEntryState/engineOutcome';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import path from 'node:path';
import fs from 'node:fs';

// constants and types
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { MODIFY_MATCHUP, topicConstants } from '@Constants/topicConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import {
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'closed-final';
const clear = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const schedules = fs
  .readFileSync(path.join(__dirname, '../../fixtures/exitPropagation/stallScaleSchedules20261008b.jsonl'), 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  deleteNotices();
  setClock();
});

function structure(name: string) {
  return storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!;
}

function at(name: string, round: number, position = 1) {
  return matchUpsOf(structure(name))!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function enter(outcome: object, propagateExitStatus: boolean, round = 3, position = 1) {
  const before = structuredClone(storedRecord());
  const matchUpId = at('Main', round, position).matchUpId;
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: structuredClone(outcome),
    propagateExitStatus,
    allowChangePropagation: false,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(drawInvariants(storedRecord(), before)).toEqual([]);
}

// Play the original histories. A pending exit on the opposite side of
// Backdraw 4/1 awards its walkover to the loser of Main 3/1.
function start(seed: number, count: number) {
  setClock('2026-10-24T00:00:00.000Z');
  if (seed === 1) {
    const config = { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 2, seed, propagateExitStatus: true };
    expect(prepareDraw(config, drawId, { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } })).toBe(true);
    enter({ winningSide: 1 }, true);
    return true;
  }
  const { config, steps, policyDefinitions } = schedules.find(
    (s) => s.seed === seed && s.policyDefinitions?.progression?.doubleExitPropagateBye === false,
  );
  const played = replay(config, steps.slice(0, count), drawId, policyDefinitions, undefined, {
    relational: false,
    stopOnFailure: true,
    allowChangePropagation: false,
  });
  expect(played.findings).toEqual([]);
  expect(played.counts.scheduleAttempted).toBe(count);
  return config.propagateExitStatus as boolean;
}

function nativeWrites() {
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  return () => {
    expect(writer).not.toHaveBeenCalled();
    expect(whole).not.toHaveBeenCalled();
  };
}

function decider(status: string, people: (string | undefined)[] = [undefined, undefined]) {
  const match = at('Decider', 1);
  expect(match.matchUpStatus).toBe(status);
  expect(match).not.toHaveProperty('winningSide');
  expect(match).not.toHaveProperty('score');
  expect(match.schedule?.scoredTime).toBeUndefined();
  const seats = positionAssignmentsOf(structure('Decider'))!;
  expect(seats.map((s) => s.participantId)).toEqual(people);
  expect(seats.some((s) => s.bye || s.byeFromPropagation)).toBe(false);
  if (status === TO_BE_PLAYED || people.some(Boolean)) expect(match).not.toHaveProperty('sideExitProvenance');
  else
    expect(Object.values(match.sideExitProvenance ?? {})).toEqual([
      expect.objectContaining({
        sourceMatchUpId: at('Main', 4).matchUpId,
        previousMatchUpStatus: at('Main', 4).matchUpStatus,
      }),
    ]);
}

function withoutTimes(record: object) {
  const copy = structuredClone(record);
  function visit(value: unknown) {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      if (['updatedAt', 'scoredTime', 'timeStamp'].includes(key)) Reflect.deleteProperty(value, key);
      else visit(child);
    }
  }
  visit(copy);
  return copy;
}

function listen() {
  deleteNotices();
  const announced: string[] = [];
  setSubscriptions({
    subscriptions: {
      ...Object.fromEntries(Object.values(topicConstants).map((topic) => [topic, () => announced.push(topic)])),
      [MODIFY_MATCHUP]: (payloads: any[]) => payloads.forEach((p) => announced.push(p.matchUp.matchUpId)),
    },
  });
  return announced;
}

const cases = [
  { seed: 1, count: 0, side: 1, original: COMPLETED },
  { seed: 20076968, count: 18, side: 2, original: COMPLETED },
  { seed: 20099337, count: 10, side: 2, original: WALKOVER },
  { seed: 20099337, count: 26, side: 1, original: COMPLETED },
];
it.each(cases)(
  'withdraws both paths to the final and restores each result ($seed step $count)',
  ({ seed, count, side, original }) => {
    const carry = start(seed, count);
    const positions = seed === 1 ? [3, 6] : [1, 8];
    expect(at('Main', 3)).toMatchObject({ matchUpStatus: original, winningSide: side, drawPositions: positions });
    expect(at('Backdraw', 4).matchUpStatus).toBe(seed === 1 ? BYE : WALKOVER);
    expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: positions });
    decider(TO_BE_PLAYED);
    const before = structuredClone(storedRecord());
    const native = nativeWrites();
    setClock('2026-10-25T00:00:00.000Z');
    enter({ matchUpStatus: DOUBLE_WALKOVER }, carry);
    const final = at('Main', 4);
    expect(final).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [] });
    expect(final).not.toHaveProperty('winningSide');
    expect(final).not.toHaveProperty('score');
    decider(DEAD_RUBBER);
    const closed = structuredClone(storedRecord());
    const matchUpId = at('Decider', 1).matchUpId;
    setClock('2026-10-26T00:00:00.000Z');
    const announced = listen();
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { winningSide: 1 } }).error).toEqual(
      CANNOT_CHANGE_OUTCOME,
    );
    expect(storedRecord()).toStrictEqual(closed);
    expect(announced).toEqual([]);
    for (const outcome of [
      won(1),
      { matchUpStatus: WALKOVER, winningSide: 1 },
      { matchUpStatus: DOUBLE_WALKOVER },
    ] as const) {
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).error).toEqual(CANNOT_CHANGE_OUTCOME);
      expect(storedRecord()).toStrictEqual(closed);
      expect(announced).toEqual([]);
    }
    native();
    // No other match has two live players. Change the schedule elsewhere,
    // then run settlement again by repeating the correction.
    const settled = structuredClone(structure('Decider'));
    const other = at('Main', 1, 2).matchUpId;
    expect(
      engine.addMatchUpScheduleItems({
        drawId,
        matchUpId: other,
        schedule: { scheduledDate: '2026-10-30', scheduledTime: '10:00' },
      }).success,
    ).toBe(true);
    expect(at('Main', 1, 2).schedule?.scheduledTime).toEqual('10:00');
    expect(structure('Decider')).toStrictEqual(settled);
    expect(announced).not.toContain(matchUpId);
    setClock('2026-10-27T00:00:00.000Z');
    enter({ matchUpStatus: DOUBLE_WALKOVER }, carry);
    expect(structure('Decider')).toStrictEqual(settled);
    expect(announced).not.toContain(matchUpId);
    setSubscriptions({ subscriptions: {} });
    vi.restoreAllMocks();
    const reopenNative = nativeWrites();
    for (const outcome of [
      clear,
      { winningSide: 1 },
      { winningSide: 2 },
      { matchUpStatus: WALKOVER, winningSide: 2 },
    ]) {
      expect(engine.setState(structuredClone(closed), false).success).toBe(true);
      enter(outcome, carry);
      reopenNative();
      const status = 'matchUpStatus' in outcome ? outcome.matchUpStatus : COMPLETED;
      expect(at('Main', 3).matchUpStatus).toBe(status);
      const reopened = at('Main', 4);
      if (status === WALKOVER && carry) {
        // The carried loser either loses for a second time in the
        // rematch or meets a pending exit and cannot come back at all.
        const [loser, winner] = positions.map(
          (p) => positionAssignmentsOf(structure('Main'))!.find((s) => s.drawPosition === p)!.participantId,
        );
        expect(winner).toBeDefined();
        expect(loser).toBeDefined();
        expect(reopened).toMatchObject({
          matchUpStatus: WALKOVER,
          winningSide: 2,
          drawPositions: seed === 1 ? positions : [positions[1]],
        });
        decider(DEAD_RUBBER, [winner, seed === 1 ? loser : undefined]);
      } else {
        expect(reopened).toMatchObject({
          matchUpStatus: TO_BE_PLAYED,
          drawPositions: status === TO_BE_PLAYED ? [] : positions,
        });
        expect(reopened).not.toHaveProperty('sideExitProvenance');
        expect(reopened).not.toHaveProperty('winningSide');
        const loser = 'winningSide' in outcome ? positions[2 - outcome.winningSide] : undefined;
        restoredBackdraw(seed === 1, loser);
        decider(TO_BE_PLAYED);
      }
      if (status === original && 'winningSide' in outcome && outcome.winningSide === side)
        expect(withoutTimes(storedRecord())).toStrictEqual(withoutTimes(before));
    }
  },
);

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER])(
  'a direct %s in the final closes only its rematch and can be cleared',
  (matchUpStatus) => {
    start(1, 0);
    const native = nativeWrites();
    enter({ matchUpStatus }, true, 4);
    expect(at('Main', 4)).toMatchObject({ matchUpStatus, drawPositions: [3, 6] });
    decider(DEAD_RUBBER);
    enter(clear, true, 4);
    expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [3, 6] });
    decider(TO_BE_PLAYED);
    native();
  },
);

// Older records may have a propagated BYE in the otherwise empty
// Decider. A clear has no replacement arrivals to remove that BYE.
it.each([clear, { winningSide: 1 }])('withdraws an earlier propagated vacancy on %j', (outcome) => {
  start(20099337, 10);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, false);
  const old = at('Decider', 1);
  old.matchUpStatus = BYE;
  delete old.sideExitProvenance;
  Object.assign(positionAssignmentsOf(structure('Decider'))![0], { bye: true, byeFromPropagation: true });
  expect(engine.setState(structuredClone(storedRecord()), false).success).toBe(true);
  expect(at('Decider', 1).matchUpStatus).toBe(BYE);
  const native = nativeWrites();
  enter(outcome, false);
  expect(at('Main', 4).drawPositions).toEqual('winningSide' in outcome ? [1, 8] : []);
  decider(TO_BE_PLAYED);
  native();
});

it.each([1, 2] as const)('restores the scored winner on side %i after a double default', (side) => {
  const config = {
    drawType: DOUBLE_ELIMINATION,
    drawSize: 8,
    participantsCount: 2,
    seed: 1,
    propagateExitStatus: true,
  };
  expect(prepareDraw(config, drawId, { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } })).toBe(true);
  enter(won(side), true);
  const before = structuredClone(storedRecord());
  const native = nativeWrites();
  enter({ matchUpStatus: DOUBLE_DEFAULT }, true);
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: DOUBLE_DEFAULT, drawPositions: [] });
  decider(DEAD_RUBBER);
  enter(won(side), true);
  decider(TO_BE_PLAYED);
  expect(withoutTimes(storedRecord())).toStrictEqual(withoutTimes(before));
  native();
});

it.each([1, 2])('takes both players out of an unplayed rematch when winner %i becomes a double exit', (winningSide) => {
  start(1, 0);
  enter({ winningSide }, true, 4);
  expect(positionAssignmentsOf(structure('Decider'))!.filter((s) => s.participantId)).toHaveLength(2);
  const native = nativeWrites();
  enter({ matchUpStatus: DOUBLE_WALKOVER }, true, 4);
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [3, 6] });
  decider(DEAD_RUBBER);
  native();
});

function entrant(position: number) {
  const id = positionAssignmentsOf(structure('Main'))!.find((seat) => seat.drawPosition === position)?.participantId;
  expect(id).toBeDefined();
  return id;
}

function key(link: 'winner' | 'loser', name: string, round: number) {
  return JSON.stringify([link, structure(name).structureId, at(name, round).matchUpId]);
}

function origin(name: string, round: number, previousMatchUpStatus: string) {
  return {
    sourceMatchUpId: at(name, round).matchUpId,
    matchUpStatus: previousMatchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER,
    previousMatchUpStatus,
  };
}

function backdrawClaim() {
  return { [key('winner', 'Backdraw', 3)]: origin('Backdraw', 3, DOUBLE_WALKOVER) };
}

function restoredBackdraw(structural: boolean, loser?: number) {
  const home = positionAssignmentsOf(structure('Backdraw'))!.find((s) => s.drawPosition === 1)!;
  expect(home.participantId).toBe(loser ? entrant(loser) : undefined);
  expect(home.bye || home.byeFromPropagation).toBeFalsy();
  const back = at('Backdraw', 4);
  expect(back.drawPositions).toEqual(structural ? [1, 2] : [1]);
  expect(back.matchUpStatus).toBe(structural ? BYE : WALKOVER);
  expect(back.winningSide).toBe(!structural && loser ? 1 : undefined);
  if (structural) expect(back).not.toHaveProperty('sideExitProvenance');
  else expect(back.sideExitProvenance).toStrictEqual(backdrawClaim());
}

it('protects only the closed paths on the draw being written and releases them on failure', () => {
  const propagate = start(1, 0);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, propagate);
  closedPaths(true, DOUBLE_WALKOVER);
  const draw = storedRecord().events![0].drawDefinitions![0];
  const matches = draw.structures!.flatMap((s) => matchUpsOf(s) ?? []);
  const source = at('Main', 3).matchUpId;
  const final = at('Main', 4).matchUpId;
  const closed = new Set([final]);
  const protectedPath = (id: string) => relabelsClosedPath(draw, id);
  const relabel = (id: string, write: () => void) =>
    withClosedFinalRelabel(draw, matches, closed, id, DOUBLE_DEFAULT, write);
  expect(withClosedFinalRelabel(draw, matches, closed, source, DOUBLE_WALKOVER, () => protectedPath(source))).toBe(
    false,
  );
  expect(() =>
    relabel(source, () => {
      expect(protectedPath(source)).toBe(true);
      expect(protectedPath(final)).toBe(true);
      expect(protectedPath(at('Backdraw', 4).matchUpId)).toBe(true);
      expect(protectedPath(at('Decider', 1).matchUpId)).toBe(true);
      expect(protectedPath(at('Main', 1).matchUpId)).toBe(false);
      expect(relabelsClosedPath(structuredClone(draw), source)).toBe(false);
      relabel(final, () => {
        expect(protectedPath(source)).toBe(false);
        expect(protectedPath(final)).toBe(true);
      });
      expect(protectedPath(source)).toBe(true);
      throw new Error('interrupted relabel');
    }),
  ).toThrow('interrupted relabel');
  expect(matches.filter((m) => protectedPath(m.matchUpId))).toEqual([]);
});

function closedPaths(structural: boolean, label: string) {
  const status = structural ? label : DOUBLE_WALKOVER;
  expect(at('Main', 3).matchUpStatus).toBe(label);
  const final = at('Main', 4);
  expect(final).toMatchObject({ matchUpStatus: status, drawPositions: [] });
  expect(final.winningSide).toBeUndefined();
  const main = origin('Main', 3, label);
  expect(final.sideExitProvenance).toStrictEqual({
    [key('winner', 'Main', 3)]: main,
    [key('winner', 'Backdraw', 4)]: structural ? main : origin('Backdraw', 3, DOUBLE_WALKOVER),
  });
  const back = at('Backdraw', 4);
  expect(back.matchUpStatus).toBe(BYE);
  expect(back.sideExitProvenance).toStrictEqual(structural ? { [key('loser', 'Main', 3)]: main } : backdrawClaim());
  const home = positionAssignmentsOf(structure('Backdraw'))!.find((s) => s.drawPosition === 1)!;
  expect(home.participantId).toBeUndefined();
  expect(!!home.bye).toBe(!structural);
  expect(!!home.byeFromPropagation).toBe(!structural);
  decider(DEAD_RUBBER);
  expect(at('Decider', 1).sideExitProvenance).toStrictEqual({ [key('loser', 'Main', 4)]: origin('Main', 4, status) });
}

for (const first of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
  const other = first === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT;
  it.each(cases)(
    `relabels ${first} in both directions and reopens after either change ($seed step $count)`,
    ({ seed, count }) => {
      const carry = start(seed, count);
      const native = nativeWrites();
      enter({ matchUpStatus: first }, carry);
      closedPaths(seed === 1, first);
      for (const label of [other, first]) {
        enter({ matchUpStatus: label }, carry);
        closedPaths(seed === 1, label);
        const closed = structuredClone(storedRecord());
        enter(clear, carry);
        expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [] });
        expect(at('Main', 4)).not.toHaveProperty('sideExitProvenance');
        restoredBackdraw(seed === 1);
        decider(TO_BE_PLAYED);
        native();
        expect(engine.setState(closed, false).success).toBe(true);
      }
    },
  );

  it(`keeps both original finalists when relabelling a direct ${first}`, () => {
    start(1, 0);
    const native = nativeWrites();
    for (const label of [first, other, first]) {
      enter({ matchUpStatus: label }, true, 4);
      expect(at('Main', 4)).toMatchObject({ matchUpStatus: label, drawPositions: [3, 6] });
      decider(DEAD_RUBBER);
      expect(at('Decider', 1).sideExitProvenance).toStrictEqual({
        [key('loser', 'Main', 4)]: origin('Main', 4, label),
      });
    }
    enter(clear, true, 4);
    expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [3, 6] });
    decider(TO_BE_PLAYED);
    native();
  });
}

it.each([cases[0], cases[1]])(
  'withdraws a relabelled exit before Decider settlement on a clear with notes ($seed)',
  ({ seed, count }) => {
    const propagateExitStatus = start(seed, count);
    enter({ matchUpStatus: DOUBLE_WALKOVER }, propagateExitStatus);
    const matchUpId = at('Main', 3).matchUpId;
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const before = structuredClone(storedRecord());
    function noted(outcome: object) {
      recorder.mockClear();
      expect(
        engine.setMatchUpStatus({
          drawId,
          matchUpId,
          propagateExitStatus,
          notes: 'correction',
          outcome: structuredClone(outcome),
        }).success,
      ).toBe(true);
      expect(recorder).not.toHaveBeenCalled();
      expect(at('Main', 3).notes).toBe('correction');
      expect(drawInvariants(storedRecord())).toEqual([]);
    }
    for (const label of [DOUBLE_DEFAULT, DOUBLE_WALKOVER]) {
      noted({ matchUpStatus: label });
      closedPaths(seed === 1, label);
    }
    const pass = vi.spyOn(settlement, 'reconcileDeciders');
    noted(clear);
    expect(pass).not.toHaveBeenCalled();
    expect(at('Decider', 1)).not.toHaveProperty('sideExitProvenance');
    expect(at('Decider', 1)).not.toHaveProperty('score');
    expect(at('Main', 4)).not.toHaveProperty('winningSide');
    const after = withoutCorrectionNotes();
    expect(engine.setState(before, false).success).toBe(true);
    enter(clear, propagateExitStatus);
    expect(withoutTimes(storedRecord())).toStrictEqual(after);
    expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [] });
    expect(at('Main', 4)).not.toHaveProperty('sideExitProvenance');
    restoredBackdraw(seed === 1);
    decider(TO_BE_PLAYED);
  },
);

it('leaves the closed rematch alone when a Backdraw result changes to a scored retirement', () => {
  const carry = start(20067292, 26);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, carry, 4);
  decider(DEAD_RUBBER);
  const closed = structuredClone(structure('Decider'));
  const id = at('Decider', 1).matchUpId;
  const other = at('Backdraw', 1);
  expect(other.matchUpStatus).toBe(COMPLETED);
  setClock('2026-10-26T00:00:00.000Z');
  const announced = listen();
  const outcome = retired(2);
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: other.matchUpId,
      propagateExitStatus: carry,
      outcome: structuredClone(outcome),
    }).success,
  ).toBe(true);
  expect(at('Backdraw', 1)).toMatchObject({ matchUpStatus: RETIRED, winningSide: 2, score: outcome.score });
  expect(announced).toContain(other.matchUpId);
  expect(announced).not.toContain(id);
  expect(structure('Decider')).toStrictEqual(closed);
  expect(drawInvariants(storedRecord())).toEqual([]);
});

it('keeps the rematch open when a semifinal walkover becomes a double default', () => {
  const carry = start(20096063, 27);
  expect(at('Main', 3)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [3, 8] });
  expect(at('Backdraw', 4).matchUpStatus).toBe(WALKOVER);
  decider(TO_BE_PLAYED);
  const untouched = structuredClone(structure('Decider'));
  const check = nativeWrites();
  const announced = listen();
  setClock('2026-10-25T00:00:00.000Z');
  enter({ matchUpStatus: DOUBLE_DEFAULT }, carry);
  check();

  expect(at('Main', 3).matchUpStatus).toBe(DOUBLE_DEFAULT);
  const final = at('Main', 4);
  expect(final).toMatchObject({ matchUpStatus: DEFAULTED, drawPositions: [] });
  expect(final.winningSide).toBeUndefined();
  expect(final.sideExitProvenance).toStrictEqual({ [key('winner', 'Main', 3)]: origin('Main', 3, DOUBLE_DEFAULT) });
  expect(at('Backdraw', 4)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1] });
  expect(positionAssignmentsOf(structure('Backdraw'))!.find((s) => s.drawPosition === 1)).toMatchObject({
    bye: true,
    byeFromPropagation: true,
  });
  decider(TO_BE_PLAYED);
  expect(structure('Decider')).toStrictEqual(untouched);
  expect(announced).toContain(final.matchUpId);
  expect(announced).not.toContain(at('Decider', 1).matchUpId);
});

it('withdraws an advanced winner without reserving the Decider while the Backdraw remains open', () => {
  const config = {
    drawType: DOUBLE_ELIMINATION,
    drawSize: 8,
    participantsCount: 6,
    seed: 20072949,
    propagateExitStatus: false,
  };
  expect(prepareDraw(config, drawId, { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } })).toBe(true);
  enter({ winningSide: 1 }, false, 1, 2);
  enter({ matchUpStatus: DEFAULTED, winningSide: 1 }, false, 2);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, false, 1, 3);
  enter({ winningSide: 2 }, false);
  expect(at('Main', 4).drawPositions?.filter(Boolean)).toHaveLength(1);
  decider(TO_BE_PLAYED);
  const untouched = structuredClone(structure('Decider'));
  const check = nativeWrites();
  enter({ matchUpStatus: DOUBLE_DEFAULT }, false);
  check();
  const final = at('Main', 4);
  expect(final.matchUpStatus).toBe(DEFAULTED);
  expect(final.drawPositions?.filter(Boolean) ?? []).toEqual([]);
  expect(final.winningSide).toBeUndefined();
  expect(final.sideExitProvenance).toStrictEqual({ [key('winner', 'Main', 3)]: origin('Main', 3, DOUBLE_DEFAULT) });
  expect(at('Backdraw', 4).matchUpStatus).toBe(BYE);
  decider(TO_BE_PLAYED);
  expect(structure('Decider')).toStrictEqual(untouched);
});

it('seats only the champion after a mixed pair of double exits is reopened by a walkover', () => {
  const carry = start(20092051, 4);
  const native = nativeWrites();
  enter({ matchUpStatus: DOUBLE_DEFAULT }, carry);
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [] });
  decider(DEAD_RUBBER);
  enter({ matchUpStatus: WALKOVER, winningSide: 1 }, carry);
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [1] });
  decider(DEAD_RUBBER, [entrant(1), undefined]);
  native();
});

// Main's last double exit leaves Backdraw 4/1 a feed BYE. Backdraw 3/1 can
// still produce a champion. Whichever is entered last, only that champion
// reaches the Main final and its conditional rematch.
for (const propagateExitStatus of [true, false]) {
  it(`settles a lone finalist in both orders with exit propagation ${propagateExitStatus}`, () => {
    const config = { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8, seed: 1, propagateExitStatus };
    expect(prepareDraw(config, drawId)).toBe(true);
    const exit = { matchUpStatus: DOUBLE_WALKOVER };
    enter(won(1), propagateExitStatus, 1, 4);
    enter(exit, propagateExitStatus, 1, 2);
    enter(won(1), propagateExitStatus, 1, 1);
    enter(exit, propagateExitStatus, 1, 3);
    for (const position of [1, 4]) expect(at('Main', 1, position).matchUpStatus).toBe(COMPLETED);
    for (const name of ['Main', 'Backdraw']) expect(at(name, 3).matchUpStatus).toBe(TO_BE_PLAYED);
    const initial = structuredClone(storedRecord());
    const untouched = structuredClone(structure('Decider'));
    const matchUpId = at('Backdraw', 3).matchUpId;
    const sidesOf = (id: string) =>
      engine.allDrawMatchUps({ drawId, inContext: true }).matchUps!.find((m) => m.matchUpId === id)!.sides!;
    const sides = sidesOf(matchUpId);
    const winners = [1, 2] as const;
    for (const winningSide of winners) {
      const champion = sides.find((s) => s.sideNumber === winningSide)!.participantId;
      expect(champion).toBeDefined();
      const seats = positionAssignmentsOf(structure('Main'))!;
      const position = seats.find((s) => s.participantId === champion)!.drawPosition;
      const backdraw = () => {
        const outcome = { matchUpStatus: WALKOVER, winningSide };
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        expect(drawInvariants(storedRecord())).toEqual([]);
      };
      const main = () => enter(exit, propagateExitStatus);
      let reference: object | undefined;
      for (const [first, second] of [
        [backdraw, main],
        [main, backdraw],
      ]) {
        expect(engine.setState(structuredClone(initial), false).success).toBe(true);
        const checkFirst = nativeWrites();
        first();
        checkFirst();
        decider(TO_BE_PLAYED);
        expect(structure('Decider')).toStrictEqual(untouched);
        if (first === main) {
          expect(at('Backdraw', 4).matchUpStatus).toBe(BYE);
          expect(at('Main', 4).matchUpStatus).toBe(WALKOVER);
          expect(at('Main', 4).winningSide).toBeUndefined();
          expect(at('Main', 4).drawPositions?.filter(Boolean) ?? []).toEqual([]);
        }
        const checkSecond = nativeWrites();
        second();
        checkSecond();
        const final = at('Main', 4);
        expect(final.matchUpStatus).toBe(WALKOVER);
        expect(final.winningSide).toBeDefined();
        const winner = sidesOf(final.matchUpId).find((s) => s.sideNumber === final.winningSide);
        expect(winner?.participantId).toBe(champion);
        expect(final.drawPositions?.filter(Boolean)).toStrictEqual([position]);
        expect(final).not.toHaveProperty('score');
        const receipt = final.sideExitProvenance?.[key('winner', 'Main', 3)];
        expect(receipt).toStrictEqual(origin('Main', 3, DOUBLE_WALKOVER));
        decider(DEAD_RUBBER, [champion, undefined]);
        const settled = withoutTimes({ final, decider: structure('Decider') });
        reference ??= settled;
        expect(settled).toStrictEqual(reference);
      }
    }
  });
}

// The second double exit really closes both routes. Correcting that entry
// must take its BYE back before the only finalist can be placed.
for (const propagateExitStatus of [true, false]) {
  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT])(
    `withdraws the rematch BYE on a Backdraw %s correction with propagation ${propagateExitStatus}`,
    (matchUpStatus) => {
      const config = {
        drawType: DOUBLE_ELIMINATION,
        drawSize: 8,
        participantsCount: 8,
        seed: 7000049,
        propagateExitStatus,
      };
      expect(prepareDraw(config, drawId)).toBe(true);
      const play = (round: number, position: number, outcome: object) => {
        const matchUpId = at('Backdraw', round, position).matchUpId;
        const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
      };
      for (const position of [1, 2, 3, 4])
        enter(position === 3 ? { matchUpStatus } : won(1), propagateExitStatus, 1, position);
      enter(won(1), propagateExitStatus, 2);
      enter({ matchUpStatus }, propagateExitStatus);
      play(1, 2, won(1));
      play(2, 1, won(1));
      decider(TO_BE_PLAYED);
      const pending = structuredClone(storedRecord());
      const single = matchUpStatus === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
      const result = { matchUpStatus: single, winningSide: 1 };
      const check = nativeWrites();
      play(3, 1, result);
      const direct = withoutTimes(storedRecord());
      const champion = positionAssignmentsOf(structure('Decider'))![0].participantId;
      expect(champion).toBeDefined();
      decider(DEAD_RUBBER, [champion, undefined]);
      expect(engine.setState(pending, false).success).toBe(true);
      play(3, 1, { matchUpStatus });
      expect(at('Decider', 1).matchUpStatus).toBe(BYE);
      expect(positionAssignmentsOf(structure('Decider'))![0].byeFromPropagation).toBe(true);
      play(3, 1, result);
      check();
      decider(DEAD_RUBBER, [champion, undefined]);
      expect(withoutTimes(storedRecord())).toStrictEqual(direct);
    },
  );
}

function openBackdraw(propagateBye: boolean) {
  const config = {
    drawType: DOUBLE_ELIMINATION,
    drawSize: 8,
    participantsCount: 8,
    seed: 400101,
    propagateExitStatus: true,
  };
  expect(prepareDraw(config, drawId, { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: propagateBye } })).toBe(
    true,
  );
  for (const position of [1, 2, 3, 4]) enter({ winningSide: 1 }, true, 1, position);
  for (const position of [1, 2]) enter({ winningSide: 1 }, true, 2, position);
}

for (const propagateBye of [false, true]) {
  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT])(
    `leaves the Decider open on %s and on clear with BYE propagation ${propagateBye}`,
    (label) => {
      openBackdraw(propagateBye);
      const untouched = structuredClone(structure('Decider'));
      const id = at('Decider', 1).matchUpId;
      const check = nativeWrites();
      const announced = listen();
      setClock('2026-10-25T00:00:00.000Z');
      enter({ matchUpStatus: label }, true);
      check();
      const final = at('Main', 4);
      expect(final.matchUpStatus).toBe(label === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER);
      expect(final.winningSide).toBeUndefined();
      expect(final.drawPositions?.filter(Boolean) ?? []).toEqual([]);
      expect(final.sideExitProvenance).toStrictEqual({ [key('winner', 'Main', 3)]: origin('Main', 3, label) });
      expect(at('Backdraw', 4).matchUpStatus).toBe(BYE);
      expect(announced).toContain(final.matchUpId);
      expect(announced).not.toContain(id);
      decider(TO_BE_PLAYED);
      expect(structure('Decider')).toStrictEqual(untouched);

      announced.length = 0;
      const checkClear = nativeWrites();
      enter(clear, true);
      checkClear();
      expect(at('Main', 4).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(at('Main', 4)).not.toHaveProperty('sideExitProvenance');
      expect(at('Backdraw', 4).matchUpStatus).toBe(TO_BE_PLAYED);
      decider(TO_BE_PLAYED);
      expect(announced).not.toContain(id);
      expect(structure('Decider')).toStrictEqual(untouched);
    },
  );
}

it.each(['native', 'old'] as const)('removes undefined result keys on the reopened Decider through %s', (writer) => {
  openBackdraw(true);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, true);
  decider(TO_BE_PLAYED);
  // Preserve the withdrawal case on a record saved with the former provisional BYE.
  at('Decider', 1).matchUpStatus = BYE;
  Object.assign(positionAssignmentsOf(structure('Decider'))![0], { bye: true, byeFromPropagation: true });
  expect(engine.setState(structuredClone(storedRecord()), false).success).toBe(true);
  const rematch = at('Decider', 1);
  expect(rematch.matchUpStatus).toBe(BYE);
  const fields = ['winningSide', 'score', 'matchUpFormat'] as const;
  Object.assign(rematch, { winningSide: undefined, score: undefined, matchUpFormat: undefined });
  for (const field of fields) expect(Object.hasOwn(at('Decider', 1), field)).toBe(true);
  const live = storedRecord().events![0].drawDefinitions![0];
  const state = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  if (writer === 'old') vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  enter({ matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }, true);
  expect(whole).not.toHaveBeenCalled();
  if (writer === 'old') expect(state.mock.calls.some(([args]) => args.drawDefinition === live)).toBe(true);
  else expect(state).not.toHaveBeenCalled();
  decider(TO_BE_PLAYED);
  for (const field of fields) expect(Object.hasOwn(at('Decider', 1), field), field).toBe(false);
});

it('removes the propagated Decider BYE on an opposite-winner correction under the default policy', () => {
  const config = {
    drawType: DOUBLE_ELIMINATION,
    drawSize: 8,
    participantsCount: 2,
    seed: 1,
    propagateExitStatus: true,
  };
  expect(prepareDraw(config, drawId)).toBe(true);
  enter({ winningSide: 1 }, true);
  enter({ matchUpStatus: DOUBLE_WALKOVER }, true);
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [] });
  expect(at('Decider', 1).matchUpStatus).toBe(BYE);
  expect(at('Decider', 1)).not.toHaveProperty('score');
  expect(positionAssignmentsOf(structure('Decider'))![0]).toMatchObject({ bye: true, byeFromPropagation: true });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter({ winningSide: 2 }, true);
  expect(recorder).not.toHaveBeenCalled();
  expect(at('Main', 3)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [3, 6] });
  expect(at('Main', 4)).not.toHaveProperty('sideExitProvenance');
  restoredBackdraw(true, 3);
  const rematch = at('Decider', 1);
  expect(rematch.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(rematch).not.toHaveProperty('score');
  expect(rematch).not.toHaveProperty('sideExitProvenance');
  expect(rematch.winningSide).toBeUndefined();
  expect(
    positionAssignmentsOf(structure('Decider'))!.some((s) => s.bye || s.byeFromPropagation || s.participantId),
  ).toBe(false);
});

// A result on an empty, closed rematch is still forbidden after
// either route into the final has been relabelled.
function refusesClosedResults() {
  const matchUpId = at('Decider', 1).matchUpId;
  const before = structuredClone(storedRecord());
  const announced = listen();
  for (const outcome of [
    won(1),
    { matchUpStatus: WALKOVER, winningSide: 1 },
    { matchUpStatus: DOUBLE_WALKOVER },
  ] as const) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).error).toEqual(CANNOT_CHANGE_OUTCOME);
    expect(storedRecord()).toStrictEqual(before);
    expect(announced).toEqual([]);
  }
  setSubscriptions({ subscriptions: {} });
}

// Work from the same open draw as the direct close. Only the new
// notes and call times can distinguish the two stored results.
function withoutCorrectionNotes() {
  const record = structuredClone(storedRecord());
  for (const structure of record.events![0].drawDefinitions![0].structures!) {
    for (const match of matchUpsOf(structure) ?? []) {
      if (match.notes === 'correction') delete match.notes;
    }
  }
  return withoutTimes(record);
}

it.each(['dialog', 'strings'] as const)(
  'keeps a closed final unscored through both noted relabels with %s input',
  (input) => {
    const propagateExitStatus = start(1, 0);
    enter({ matchUpStatus: DOUBLE_WALKOVER }, propagateExitStatus);
    closedPaths(true, DOUBLE_WALKOVER);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    for (const matchUpStatus of [DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const) {
      const outcome =
        input === 'dialog'
          ? toEngineOutcome({ matchUpStatus })
          : { matchUpStatus, score: { scoreStringSide1: '', scoreStringSide2: '' } };
      recorder.mockClear();
      const result = engine.setMatchUpStatus({
        drawId,
        matchUpId: at('Main', 3).matchUpId,
        propagateExitStatus,
        notes: 'correction',
        outcome,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
      expect(recorder).not.toHaveBeenCalled();
      closedPaths(true, matchUpStatus);
      expect(at('Main', 3)).not.toHaveProperty('score');
      expect(at('Main', 4)).not.toHaveProperty('score');
      expect(at('Backdraw', 4)).not.toHaveProperty('score');
    }
  },
);

for (const first of [DOUBLE_WALKOVER, DOUBLE_DEFAULT]) {
  const other = first === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT;
  for (const extra of ['notes', 'reasons', 'schedule'] as const) {
    it.each([cases[0], cases[1]])(
      `keeps the rematch closed when changing ${first} to ${other} with ${extra} ($seed)`,
      ({ seed, count }) => {
        const propagateExitStatus = start(seed, count);
        const open = structuredClone(storedRecord());
        const native = nativeWrites();
        enter({ matchUpStatus: other }, propagateExitStatus);
        closedPaths(seed === 1, other);
        const expected = withoutTimes(storedRecord());
        expect(engine.setState(open, false).success).toBe(true);
        enter({ matchUpStatus: first }, propagateExitStatus);
        closedPaths(seed === 1, first);
        native();
        vi.restoreAllMocks();

        const recorder = vi.spyOn(recording, 'recordWholeCall');
        const code = other === DOUBLE_DEFAULT ? 'DM' : 'WOWO';
        const sideStatusCodes = { 1: code, 2: code };
        const schedule = { scheduledDate: '2026-10-30', scheduledTime: '10:00' };
        setClock('2026-10-26T00:00:00.000Z');
        const result = engine.setMatchUpStatus({
          drawId,
          matchUpId: at('Main', 3).matchUpId,
          propagateExitStatus,
          ...(extra === 'notes' && { notes: 'correction' }),
          ...(extra === 'schedule' && { schedule }),
          outcome: { matchUpStatus: other, ...(extra === 'reasons' && { sideStatusCodes }) },
        });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
        expect(recorder).not.toHaveBeenCalled();
        closedPaths(seed === 1, other);
        const source = at('Main', 3);
        const rematch = at('Decider', 1);
        expect(rematch).not.toHaveProperty('matchUpStatusCode');
        expect(rematch).not.toHaveProperty('sideStatusCodes');
        if (extra === 'notes') {
          expect(source.notes).toBe('correction');
          expect(at('Main', 4).notes).toBe('correction');
          expect(rematch.notes).toBe('correction');
          expect(at('Backdraw', 4).notes).toBeUndefined();
          expect(withoutCorrectionNotes()).toStrictEqual(expected);
        }
        if (extra === 'reasons') expect(source.sideStatusCodes).toStrictEqual(sideStatusCodes);
        if (extra === 'schedule') expect(source.schedule).toMatchObject(schedule);
        expect(source).not.toHaveProperty('score');
        expect(drawInvariants(storedRecord())).toEqual([]);
        refusesClosedResults();
        enter(clear, propagateExitStatus);
        expect(at('Main', 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [] });
        expect(at('Main', 4)).not.toHaveProperty('sideExitProvenance');
        restoredBackdraw(seed === 1);
        decider(TO_BE_PLAYED);
      },
    );
  }
}
