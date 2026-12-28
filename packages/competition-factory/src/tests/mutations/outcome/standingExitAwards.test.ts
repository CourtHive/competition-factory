import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { findTarget, won } from '@Tests/testHarness/outcome/directionFixtures';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { snapshot, stored } from './clearRecord';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  BYE,
  WALKOVER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import { SINGLES, DOUBLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  OLYMPIC,
  ADAPTIVE,
  LUCKY_DRAW,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  CURTIS_CONSOLATION,
} from '@Constants/drawDefinitionConstants';

const drawId = 'd';
const at = (roundNumber: number, roundPosition = 1, structureName = 'Main') =>
  findTarget({ roundNumber, roundPosition, structureName });
afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});
function open(drawType: string, drawSize: number, eventType: typeof SINGLES | typeof DOUBLES = SINGLES) {
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, eventType }],
    setState: true,
    nonRandom: 1,
  });
  return structuredClone(storedRecord());
}
function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
  expect(result.success, JSON.stringify(result)).toBe(true);
}
function check(
  matchUpId: string,
  outcome: MatchUpOutcome,
  propagateExitStatus?: boolean,
  allowChangePropagation?: boolean,
) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, propagateExitStatus, allowChangePropagation },
  });
  expect(call.result.success, JSON.stringify(call.result)).toBe(true);
  assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  return call.result;
}
it.each([false, true])('replaces only the pending exit and its side code, propagation %s', (carry) => {
  const start = open(FEED_IN_CHAMPIONSHIP, 16);
  const feeder = at(1),
    pending = at(2);
  const next = { winningSide: 2, matchUpStatus: DEFAULTED, sideStatusCodes: { 1: 'DM' } } as const;
  enter(feeder, { winningSide: 1 }, carry);
  expect(check(pending, next, carry)).toStrictEqual(carry ? { success: true, context: {} } : { success: true });
  const fresh = snapshot().record;
  engine.setState(start, false);
  enter(feeder, { winningSide: 1 }, carry);
  enter(pending, { winningSide: 2, matchUpStatus: WALKOVER }, carry);
  expect(check(pending, next, carry)).toStrictEqual(carry ? { success: true, context: {} } : { success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});
it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'leaves both unfilled links alone for %s when the round chooses its own entrants',
  (matchUpStatus) => {
    open(ADAPTIVE, 16);
    const id = at(1, 1, 'East');
    const before = snapshot().record;
    expect(check(id, { matchUpStatus })).toStrictEqual({ success: true });
    expect(stored(id).matchUpStatus).toBe(matchUpStatus);
    const others = (r: typeof before) =>
      r.events?.[0].drawDefinitions?.[0].structures?.map((s) => [
        positionAssignmentsOf(s),
        matchUpsOf(s)?.filter((m) => m.matchUpId !== id),
      ]);
    expect(others(snapshot().record)).toStrictEqual(others(before));
  },
);
it.each([SINGLES, DOUBLES] as const)(
  '%s replaces a waiting exit after the winner arrived without leaving the winner in the next round',
  (eventType) => {
    const start = open(LUCKY_DRAW, 8, eventType);
    const first = at(1),
      second = at(1, 2),
      source = at(2);
    const next = { matchUpStatus: DOUBLE_DEFAULT } as const;
    enter(first, won(1));
    enter(second, won(1));
    enter(source, next);
    const fresh = snapshot().record;
    engine.setState(start, false);
    enter(first, won(1));
    enter(source, { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(second, won(1));
    expect(stored(source).winningSide).toBe(2);
    expect(check(source, next)).toStrictEqual({ success: true });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
it('seats the winner opposite the pending exit before the round is complete', () => {
  const start = open(ADAPTIVE, 12);
  const first = at(1, 1, 'East'),
    second = at(1, 2, 'East'),
    source = at(2, 1, 'East');
  const exit = { winningSide: 2, matchUpStatus: WALKOVER } as const;
  enter(first, won(1));
  enter(second, won(1));
  enter(source, exit);
  const fresh = snapshot().record;
  engine.setState(start, false);
  enter(first, won(1));
  enter(source, exit);
  const receipt = structuredClone(stored(source).sideExitProvenance);
  expect(Object.values(receipt ?? {})).toStrictEqual([
    { matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER, sourceMatchUpId: source },
  ]);
  expect(check(second, won(1))).toStrictEqual({ success: true, context: {} });
  expect(stored(source).sideExitProvenance).toStrictEqual(receipt);
  expect(positions(snapshot().record, source)).toStrictEqual(positions(fresh, source));
});

// An exit entered with only one side present keeps its own receipt.
// The result entered after both arrivals needs none.
function positions(record: ReturnType<typeof snapshot>['record'], source: string) {
  return record.events?.[0].drawDefinitions?.[0].structures?.map((structure) => ({
    assignments: positionAssignmentsOf(structure),
    results: matchUpsOf(structure)?.map((m) => {
      if (m.matchUpId !== source) return m;
      const { sideExitProvenance, ...result } = m;
      return result;
    }),
  }));
}

function field(
  drawType: string,
  drawSize: number,
  participantsCount: number,
  nonRandom: number,
  doubleExitPropagateBye = true,
) {
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, participantsCount }],
    setState: true,
    nonRandom,
    policyDefinitions: { progression: { doubleExitPropagateBye } },
  });
  return structuredClone(storedRecord());
}

it('keeps an awarded winner’s onward receipt when the exit changes', () => {
  const start = field(DOUBLE_ELIMINATION, 8, 5, 33);
  const first = at(1, 2),
    opposite = at(2, 2);
  const change = { matchUpStatus: DOUBLE_DEFAULT } as const;
  const exit = { matchUpStatus: DOUBLE_WALKOVER } as const;
  enter(first, change, false);
  enter(opposite, exit, false);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(first, exit, false);
  enter(opposite, exit, false);
  expect(check(first, change, false)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'clears %s at a meeting without disturbing the opposite exit',
  (matchUpStatus) => {
    const start = field(FEED_IN_CHAMPIONSHIP, 32, 32, 1, false);
    const first = at(1);
    const enterOthers = () => {
      for (const position of [2, 5, 6, 7, 8]) enter(at(1, position), { matchUpStatus }, true);
    };
    enterOthers();
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(first, { matchUpStatus }, true);
    enterOthers();
    expect(check(first, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }, true)).toStrictEqual({ success: true });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('withdraws only the relayed default when the other winner no longer reserves a bye', () => {
  const start = field(FIRST_MATCH_LOSER_CONSOLATION, 32, 32, 1);
  const source = at(1, 2);
  const change = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
  function initial(outcome: MatchUpOutcome) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(at(1), { winningSide: 2 }, false);
    enter(source, outcome, false);
    enter(at(1, 1, 'Consolation'), { matchUpStatus: DOUBLE_DEFAULT }, false);
    return snapshot().record;
  }
  const fresh = initial(change);
  initial({ winningSide: 1 });
  expect(check(source, change, false, true)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it('awards an independent default to the arrival after a pair of byes separates', () => {
  const start = field(CURTIS_CONSOLATION, 16, 13, 20090234);
  const source = at(1, 6);
  const waiting = at(3, 2, 'Consolation 1');
  const paired = at(2, 2, 'Consolation 1');
  const onward = at(3, 1, 'Consolation 1');
  // Either of two BYEs can reserve the position in their next match.
  function standing() {
    const seats = engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find((m) => m.matchUpId === paired)?.sides;
    expect(seats?.filter((side) => side.bye && !side.participantId)).toHaveLength(2);
    expect(stored(paired).drawPositions).toContain(stored(onward).drawPositions?.[0]);
    expect(stored(onward).drawPositions).toHaveLength(1);
    expect(stored(waiting)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
    return snapshot().record.events?.[0].drawDefinitions?.[0].structures?.map((structure) => ({
      assignments: positionAssignmentsOf(structure),
      matches: matchUpsOf(structure)?.map((m) => {
        if (m.matchUpId !== onward) return m;
        const { drawPositions, ...result } = m;
        return result;
      }),
    }));
  }
  const change = { winningSide: 2 } as const;
  function initial(outcome: MatchUpOutcome) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(source, outcome, true);
    enter(at(1, 4), { matchUpStatus: DOUBLE_WALKOVER }, true);
    enter(at(1, 2), { winningSide: 2 }, true);
    enter(at(2), { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
    enter(at(1, 5), { matchUpStatus: DOUBLE_WALKOVER }, true);
    enter(at(1, 7), { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
  }
  initial(change);
  const fresh = standing();
  initial({ matchUpStatus: DOUBLE_WALKOVER });
  expect(check(source, change, true)).toStrictEqual({ success: true, context: {} });
  expect(standing()).toStrictEqual(fresh);
});

it('seats both finalists when the returning player wins the waiting walkover', () => {
  open(DOUBLE_ELIMINATION, 4);
  const back = at(2, 1, 'Backdraw');
  const final = at(3);
  const decider = at(1, 1, 'Decider');
  enter(at(1), won(1));
  enter(at(1, 2), won(2));
  enter(at(2), won(2));
  enter(at(1, 1, 'Backdraw'), won(1));
  const start = structuredClone(storedRecord());
  const arrival = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
  const exit = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
  enter(back, arrival, true);
  enter(final, exit, true);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(final, exit, true);
  const waiting = structuredClone(stored(final).sideExitProvenance);
  expect(waiting).toBeDefined();
  expect(check(back, arrival, true)).toStrictEqual({ success: true, context: {} });
  expect(stored(final).sideExitProvenance).toStrictEqual(waiting);
  expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(positions(snapshot().record, final)).toStrictEqual(positions(fresh, final));
});

it('carries the submitted reason past a bye to meet a second default', () => {
  open(OLYMPIC, 8);
  const east = (n: number) => at(1, n, 'East');
  const first = east(2);
  const other = east(3);
  const meeting = at(2, 1, 'West');
  const both = { matchUpStatus: DOUBLE_DEFAULT } as const;
  const a = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } } as const;
  const b = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } } as const;
  enter(east(1), both, true);
  enter(east(4), both, true);
  const start = structuredClone(storedRecord());
  enter(first, a, true);
  enter(other, b, true);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(other, b, true);
  expect(check(first, a, true)).toStrictEqual({ success: true, context: {} });
  expect(stored(meeting).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([SINGLES, DOUBLES] as const)('%s replaces a BYE that carried an exit into a decided final', (eventType) => {
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, participantsCount: 6, drawSize: 8, eventType }],
    setState: true,
    nonRandom: 14,
  });
  const start = structuredClone(storedRecord());
  const structureId = start.events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Consolation',
  )!.structureId;
  const final = at(3, 1, 'Consolation');
  const meeting = at(2, 2, 'Consolation');
  const loss = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
  function prepare(bye: boolean) {
    engine.setState(structuredClone(start));
    enter(at(1, 3), loss, true);
    if (bye) expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
    enter(at(1, 2), { winningSide: 2 });
    enter(at(2, 1), loss, true);
  }
  prepare(false);
  enter(at(2, 2), loss, true);
  const fresh = snapshot().record;
  prepare(true);
  expect(stored(meeting).matchUpStatus).toBe(BYE);
  expect(stored(final)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [4, 5] });
  expect(check(at(2, 2), loss, true)).toMatchObject({ success: true });
  expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(stored(final)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [4] });
  expect(snapshot().record).toStrictEqual(fresh);
});
