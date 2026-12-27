import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedReceiptKey } from '@Tests/testHarness/outcome/storedReceiptKey';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';

import { objectGraph, storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { captureReturn, expectReturnParity } from '@Tests/testHarness/outcome/returnParity';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { MODIFY_MATCHUP, topicConstants } from '@Constants/topicConstants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { observeClockReads, setClock } from '@Tools/clock';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { createHash } from 'node:crypto';
import {
  backdrawWinner,
  compassArrival,
  curtisAward,
  incomingCarry,
  oneReceiver,
  scoredArrival,
  terminalWithoutLanding,
  twoReceivers,
} from './protectedReceiverFixtures';

import { COMPLETED, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { RecordedCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { TIEBREAK_POINTS_NOT_RECORDED } from '@Constants/scoreWarningConstants';
import type { Tournament } from '@Types/tournamentTypes';

afterEach(() => {
  vi.restoreAllMocks();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function play(call: RecordedCall) {
  setSubscriptions({ subscriptions: {} });
  setClock('2026-11-22T00:00:00Z');
  expect(engine.setState(structuredClone(call.prepared), false).success).toBe(true);
  const before = digest(storedGraph());
  deleteNotices();
  const notices: { topic: string; count: number; batchDigest: string }[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (batch: unknown[]) => {
          notices.push({ topic, count: batch.length, batchDigest: digest(objectGraph(batch)) });
        },
      ]),
    ),
  });
  const sourceReads: number[] = [];
  setClock(() => {
    const ms = Date.UTC(2026, 10, 22, 1) + 100 * sourceReads.length;
    sourceReads.push(ms);
    return ms;
  });
  const observed: unknown[] = [],
    errors: unknown[] = [];

  const answer = observeClockReads(
    (effect) => (reading) => observed.push([effect?.kind, reading]),
    () => engine.setMatchUpStatus(structuredClone(call.params)),
    errors,
  );
  expect(errors).toEqual([]);
  const returned = captureReturn(answer);
  return {
    ...returned,
    pristine: before === digest(storedGraph()),
    notices,
    sourceReads,
    observed,
    bytes: digest(storedRecord()),
    graph: digest(storedGraph(returned.result)),
    record: storedRecord(),
  };
}

function compare(call: RecordedCall, native: boolean | 'refused') {
  const reference = play(call);
  if (native === 'refused') {
    expect(reference.result.error?.code).toBe('ERR_OCCUPIED_DRAW_POSITION');
    expect(reference.pristine).toBe(true);
  } else expect(reference.result.success).toBe(true);
  expect(reference.sourceReads).toHaveLength(1);
  expect(reference.observed).toHaveLength(1);
  if (native !== 'refused') expect(reference.notices.length).toBeGreaterThan(0);
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockReturnValue(undefined);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  try {
    {
      recorder.mockClear();
      writer.mockClear();
      const actual = play(call);
      expectReturnParity(actual, reference);
      for (const field of ['bytes', 'graph', 'notices', 'sourceReads', 'observed'] as const)
        expect(actual[field], field).toStrictEqual(reference[field]);
      if (native === 'refused') {
        expect(actual.pristine).toBe(true);
      } else {
        expect(recorder.mock.calls.length === 0, 'native').toBe(native);
        expect(writer.mock.calls.length === 0, 'v2 native writer').toBe(native);
      }
    }
  } finally {
    writer.mockRestore();
    recorder.mockRestore();
  }
  return reference;
}

function at(record: Tournament, name: string, round: number, position: number) {
  return matchUpsOf(record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!)!.find(
    (match) => match.roundNumber === round && match.roundPosition === position,
  )!;
}

it('delivers the linked loser past a structural BYE to a standing foreign default', () => {
  const call = oneReceiver();
  const before = at(call.prepared, 'Consolation', 2, 2);
  expect(before.sideExitProvenance?.[storedReceiptKey(call.prepared, before, 1)]?.matchUpStatus).toBe(DEFAULTED);
  const { record } = compare(call, true);
  expect(at(record, 'Consolation', 2, 2)).toMatchObject({
    winningSide: 2,
    sideExitProvenance: before.sideExitProvenance,
  });
  expect(at(record, 'Consolation', 3, 1).drawPositions).toEqual([6]);
});
it('delivers the winner through two independently produced walkovers', () => {
  const call = twoReceivers();
  const { record } = compare(call, true);
  for (const [round, position] of [
    [2, 2],
    [3, 1],
  ]) {
    const before = at(call.prepared, 'Main', round, position);
    expect(before.sideExitProvenance?.[storedReceiptKey(call.prepared, before, 1)]?.previousMatchUpStatus).toBe(
      DOUBLE_WALKOVER,
    );
    expect(at(record, 'Main', round, position)).toMatchObject({
      winningSide: 2,
      drawPositions: [7],
      sideExitProvenance: before.sideExitProvenance,
    });
  }
  expect(at(record, 'Main', 4, 1).drawPositions).toEqual([7]);
});
// Decide the pending walkover on arrival, following the carrier’s loser link.
it('resolves the COMPASS arrival with and without the earlier propagated BYE', () => {
  compare(compassArrival(true), true);
  const call = compassArrival(false);
  const receiver = at(call.prepared, 'West', 2, 1);
  expect(receiver).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [2] });
  expect(receiver.winningSide).toBeUndefined();
  const structures = call.prepared.events![0].drawDefinitions![0].structures!;
  const west = structures.find((s) => s.structureName === 'West')!;
  const carrier = positionAssignmentsOf(west)!.find((a) => a.drawPosition === 2)!.participantId;
  expect(carrier).toBeDefined();
  const southwest = structures.find((s) => s.structureName === 'Southwest')!;
  expect(positionAssignmentsOf(southwest)!.some((a) => a.participantId === carrier)).toBe(false);

  const { record } = compare(call, true);
  expect(at(record, 'West', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [2, 3] });
  expect(at(record, 'West', 3, 1).drawPositions).toContain(3);
  const landing = at(record, 'Southwest', 2, 1);
  expect(landing.matchUpStatus).toBe(WALKOVER);
  expect(landing.winningSide).toBeUndefined();
  const landed = record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Southwest')!;
  const seat = positionAssignmentsOf(landed)!.find((a) => a.participantId === carrier)!;
  expect(landing.drawPositions).toContain(seat.drawPosition);
});

it('keeps a proved West award when an unrelated Northeast pointer is missing', () => {
  const call = compassArrival(false);
  const other = at(call.prepared, 'Northeast', 1, 1);
  expect(other.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(other.winnerMatchUpId).toBeDefined();
  delete other.winnerMatchUpId;
  const { record } = compare(call, true);
  expect(at(record, 'West', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(at(record, 'Northeast', 1, 1)).not.toHaveProperty('winnerMatchUpId');
});

it('leaves an undecided feeder’s missing loser link and old blank score untouched', () => {
  const call = compassArrival(false);
  const other = at(call.prepared, 'North', 1, 1);
  expect(other.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(other.loserMatchUpId).toBeDefined();
  delete other.loserMatchUpId;
  other.score = { scoreStringSide1: '', scoreStringSide2: '' };
  const { record } = compare(call, true);
  expect(at(record, 'West', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(at(record, 'North', 1, 1)).toStrictEqual(other);
});

it('a later caller cannot switch off an exit already carried to West', () => {
  const call = compassArrival(false);
  call.params.propagateExitStatus = false;
  const { record } = compare(call, true);
  expect(at(record, 'West', 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  const landing = at(record, 'Southwest', 2, 1);
  expect(landing.matchUpStatus).toBe(WALKOVER);
  expect(landing.winningSide).toBeUndefined();
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'delivers the scored arrival through two %s results with live subscribers',
  (exit) => {
    const { notices } = compare(scoredArrival(exit), true);
    expect(notices.filter(({ topic }) => topic === MODIFY_MATCHUP).map(({ count }) => count)).toEqual([4]);
  },
);

it('plans a matrix arrival which itself sends a carry', () => {
  compare(incomingCarry(), true);
});

it('reports missing tiebreak points on arrival and drops the warning once supplied', () => {
  const original = oneReceiver();
  const withWarning = structuredClone(original);
  withWarning.params.outcome = {
    winningSide: 2,
    score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 6, side2Score: 7, winningSide: 2 })) },
  };
  const answer = compare(withWarning, true);
  expect(answer.result.warnings).toEqual([{ code: TIEBREAK_POINTS_NOT_RECORDED, setNumbers: [1, 2] }]);
  const recovered = structuredClone(withWarning);
  recovered.params.outcome = {
    winningSide: 2,
    score: {
      sets: [1, 2].map((setNumber) => ({
        setNumber,
        side1Score: 6,
        side2Score: 7,
        side1TiebreakScore: 5,
        side2TiebreakScore: 7,
        winningSide: 2,
      })),
    },
  };
  expect(compare(recovered, true).result.warnings).toBeUndefined();
});

it('plans the arrival with and without a scheduled time', () => {
  const original = oneReceiver();
  const scheduled = structuredClone(original);
  scheduled.params.schedule = { scheduledTime: '16:00' };
  compare(scheduled, true);
  compare(original, true);
});

it('refuses an occupied loser assignment and recovers when that place is released', () => {
  const original = oneReceiver();
  const changed = structuredClone(original);
  const structures = changed.prepared.events![0].drawDefinitions![0].structures!;
  const consolation = structures.find((s) => s.structureName === 'Consolation')!;
  const assignment = positionAssignmentsOf(consolation)!.find((a) => a.drawPosition === 6)!;
  expect(assignment.participantId).toBeUndefined();
  assignment.participantId = positionAssignmentsOf(structures.find((s) => s.structureName === 'Main')!)!.find(
    (a) => a.drawPosition === 8,
  )!.participantId;
  compare(changed, 'refused');
  compare(original, true);
});

function standingPlaces(record: Tournament) {
  return record.events![0].drawDefinitions![0].structures!.map((structure) => ({
    seats: positionAssignmentsOf(structure),
    matches: matchUpsOf(structure)?.map(({ updatedAt, schedule, ...m }) => m),
  }));
}

it.each(['clear', 'played'] as const)(
  'a contradictory exit blocks an arrival until its source is saved as %s',
  (status) => {
    const call = oneReceiver();
    const receiver = at(call.prepared, 'Consolation', 2, 2);
    const feeder = at(call.prepared, 'Main', 2, 1);
    const receipt = receiver.sideExitProvenance![storedReceiptKey(call.prepared, receiver, 1)];
    expect(receipt).toMatchObject({ sourceMatchUpId: feeder.matchUpId, matchUpStatus: DEFAULTED });
    feeder.matchUpStatus = COMPLETED;
    const first = play(call);
    expect(first.result.error?.code).toBe('ERR_INVALID_VALUES');
    expect(first.result.info).toContain(receiver.matchUpId);
    expect(first.result.info).toContain(feeder.matchUpId);
    expect(first.pristine).toBe(true);
    expect(first.notices).toStrictEqual([]);

    const fresh = oneReceiver(status);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    const outcome = status === 'clear' ? { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } } : { winningSide: 2 };
    const saved = play({ prepared: call.prepared, params: { ...call.params, matchUpId: feeder.matchUpId, outcome } });
    expect(saved.result.success).toBe(true);
    expect(saved.notices.length).toBeGreaterThan(0);
    expect(standingPlaces(saved.record)).toStrictEqual(standingPlaces(fresh.prepared));
    const actual = play({ ...call, prepared: saved.record });
    expect(actual.result.success).toBe(true);
    expect(actual.notices.length).toBeGreaterThan(0);
    expect(writer).not.toHaveBeenCalled();
    expect(recorder).not.toHaveBeenCalled();
    const expected = play(fresh);
    expectReturnParity(actual, expected);
    expect(standingPlaces(actual.record)).toStrictEqual(standingPlaces(expected.record));
  },
);

it('uses the terminal paired feeder to witness the award without stored sides', () => {
  const call = terminalWithoutLanding();
  const terminal = at(call.prepared, 'Consolation', 3, 1);
  expect(terminal).toMatchObject({ matchUpStatus: DEFAULTED, drawPositions: [2] });
  expect(terminal.sides).toBeUndefined();
  expect(terminal.winnerMatchUpId).toBeUndefined();
  const { record } = compare(call, true);
  expect(at(record, 'Consolation', 3, 1)).toMatchObject({ winningSide: 2, drawPositions: terminal.drawPositions });
});

// The carried walkover waits, pending, on the protected receiver: side 1 is still empty, so no winner is set. The
// `Main|2|1` result seats its loser there, and that arrival decides the walkover for them.
it('plans a CURTIS arrival on its protected receiver natively, with no positional codes to create', () => {
  const call = curtisAward();
  const receiver = at(call.prepared, 'Consolation 1', 2, 4);
  expect(receiver).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [4, 11] });
  expect(receiver.winningSide).toBeUndefined();
  const { record } = compare(call, true);
  const after = at(record, 'Consolation 1', 2, 4);
  expect(after).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [4, 11] });
  const consolation = record.events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Consolation 1',
  )!;
  const arrived = positionAssignmentsOf(consolation)!.find((a) => a.drawPosition === 4)!.participantId;
  const decider = at(record, 'Main', 2, 1);
  const deciderLoser = positionAssignmentsOf(
    record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Main')!,
  )!.find(
    (a) => a.drawPosition === decider.drawPositions!.find((_, index) => index + 1 !== decider.winningSide),
  )!.participantId;
  expect(arrived).toBeDefined();
  expect(arrived).toBe(deciderLoser);
  expect(Object.hasOwn(after, 'matchUpStatusCodes')).toBe(false);
  expect(after.sideExitProvenance).toStrictEqual(receiver.sideExitProvenance);
});

it('stamps the Main structure when a Backdraw winner reaches the linked decider', () => {
  const call = backdrawWinner();
  const decider = at(call.prepared, 'Main', 4, 1);
  expect(at(call.prepared, 'Backdraw', 4, 1).winnerMatchUpId).toBe(decider.matchUpId);
  expect(decider.drawPositions).toEqual([8]);
  const { record, sourceReads } = compare(call, true);
  expect(at(record, 'Main', 4, 1).drawPositions).toEqual([5, 8]);
  const stampedAt = new Date(sourceReads[0]).toISOString();
  for (const name of ['Backdraw', 'Main']) {
    const before = call.prepared.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!;
    const after = record.events![0].drawDefinitions![0].structures!.find((s) => s.structureId === before.structureId)!;
    expect(before.updatedAt).not.toBe(stampedAt);
    expect(after.updatedAt).toBe(stampedAt);
  }
});
