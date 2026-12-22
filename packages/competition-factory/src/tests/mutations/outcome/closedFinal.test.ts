import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { prepareDraw, replay } from '@Tests/testHarness/exitPropagation/sweep';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { won } from '@Tests/testHarness/outcome/directionFixtures';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import path from 'node:path';
import fs from 'node:fs';

// constants and types
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  BYE,
  COMPLETED,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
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
  const { config, steps, policyDefinitions } = schedules.find((s) => s.seed === seed);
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
