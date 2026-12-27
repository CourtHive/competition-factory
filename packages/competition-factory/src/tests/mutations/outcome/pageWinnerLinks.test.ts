import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { draw, snapshot, stored, frozenInstant } from './clearRecord';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';
const first = 'Qualifier 1',
  second = 'Qualifier 2',
  other = 'Eliminator',
  final = 'Final';
const win = { winningSide: 1 } as const;
const exit = { matchUpStatus: DOUBLE_WALKOVER } as const;
const walk = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(doubleExitPropagateBye = true) {
  setClock(frozenInstant);
  const drawProfiles = [{ drawId, drawSize: 4, drawType: PAGE_PLAYOFF }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 1 }).success).toBe(true);
  const start = structuredClone(storedRecord());
  const at = (structureName: string) => findTarget({ roundNumber: 1, roundPosition: 1, structureName });
  const placed = (name: string) =>
    positionAssignmentsOf(draw().structures!.find((s) => s.structureName === name))!.map((s) => s.participantId);
  function enter(
    matchUpId: string,
    outcome: MatchUpOutcome,
    propagateExitStatus: boolean | null = true,
    propagateRetirementAsExit?: boolean,
  ) {
    const prepared = structuredClone(storedRecord());
    const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
    const policyDefinitions = { progression: { doubleExitPropagateBye } };
    const call = playCall({
      prepared,
      params: {
        drawId,
        matchUpId,
        policyDefinitions,
        propagateRetirementAsExit,
        propagateExitStatus: propagateExitStatus ?? undefined,
        outcome,
      },
    });
    expect(call.result.success, JSON.stringify(call.result)).toBe(true);
    assertResultNotices({ ...call, recordBefore: JSON.stringify(prepared) });
    expect(drawInvariants(storedRecord(), prepared)).toEqual([]);
    expect.soft(rec.mock.calls).toHaveLength(0);
    expect.soft(old.mock.calls).toHaveLength(0);
    return { result: call.result, record: snapshot().record };
  }
  return { at, placed, enter, reset: () => expect(engine.setState(structuredClone(start)).success).toBe(true) };
}

it.each([first, other, second])('withdraws an exit across the winner link from %s', (name) => {
  const { at, enter } = open(false);
  if (name === second) {
    enter(at(first), win);
    enter(at(other), win);
  }
  const before = snapshot();
  const target = at(name === other ? second : final);
  enter(at(name), exit);
  const result = stored(target);
  expect(result.matchUpStatus).toBe(WALKOVER);
  expect(Object.values(result.sideExitProvenance ?? {})).toContainEqual({
    sourceMatchUpId: at(name),
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: DOUBLE_WALKOVER,
  });
  const cleared = enter(at(name), clear);
  const original = before.record.events![0].drawDefinitions![0];
  original.factory = {
    ...original.factory,
    version: engine.version(),
    timeStamp: Date.parse('2026-10-25T00:01:00.000Z'),
  };
  expect(cleared.record).toStrictEqual(before.record);
});

it.each([true, false])('awards the final through a linked loss in either order, byes %s', (byes) => {
  const { at, placed, enter, reset } = open(byes);
  const winner = placed(other)[0];
  const q = at(first),
    e = at(other);
  enter(q, exit);
  const last = enter(e, win);
  const match = stored(at(final));
  expect(match).toMatchObject({ matchUpStatus: WALKOVER });
  expect(placed(final)[match.winningSide! - 1]).toBe(winner);
  reset();
  enter(e, win);
  const earlier = enter(q, exit);
  if (!byes) expect(earlier.record).toStrictEqual(last.record);
  else {
    expect(placed(second)).toStrictEqual([winner, undefined]);
    expect(placed(final)[stored(at(final)).winningSide! - 1]).toBe(winner);
    expect(stored(at(final))).toStrictEqual({ ...match, updatedAt: expect.any(String) });
  }
});

it.each([true, false])('reopens both positions when replacing a double default, byes %s', (byes) => {
  const { at, enter, reset } = open(byes);
  const q = at(first),
    e = at(other);
  enter(e, win);
  const fresh = enter(q, win);
  reset();
  enter(e, win);
  enter(q, { matchUpStatus: DOUBLE_DEFAULT });
  expect(enter(q, win)).toStrictEqual(fresh);
});

it('uses the free seat when the loser carries a walkover into an occupied round', () => {
  const { at, enter, placed } = open();
  const e = at(other),
    q = at(first);
  const before = enter(e, walk);
  const player = placed(other)[0];
  const next = enter(q, walk);
  expect(next.result).toStrictEqual({ success: true, context: {} });
  expect(stored(at(second))).toMatchObject({ winningSide: 1, matchUpStatus: WALKOVER });
  expect(placed(second)).toStrictEqual([player, placed(first)[1]]);
  expect(placed(final)).toStrictEqual([placed(first)[0], player]);
  expect(enter(q, clear).record).toStrictEqual(before.record);
});

it.each([true, false])('takes back a linked award when its double exit is cleared, byes %s', (byes) => {
  const { at, enter, reset } = open(byes);
  const q = at(first),
    e = at(other);
  const alone = enter(q, win);
  const fresh = enter(e, win);
  reset();
  enter(e, exit);
  enter(q, win);
  expect(enter(e, clear).record).toStrictEqual(alone.record);
  expect(enter(e, win)).toStrictEqual(fresh);
});

it.each([DEFAULTED, RETIRED] as const)(
  'switches a carried %s off when the winner is entered again',
  (matchUpStatus) => {
    const { at, enter, reset } = open();
    const q = at(first),
      e = at(other);
    const result = { winningSide: 1, matchUpStatus };
    enter(e, win);
    const fresh = enter(q, result, false, true);
    reset();
    enter(e, win);
    enter(q, result, true, true);
    expect(enter(q, result, false, true).record).toStrictEqual(fresh.record);
  },
);

it.each([true, false])(
  'keeps the changed label on omission and releases it on explicit false, first arrival %s',
  (arrived) => {
    const { at, enter, reset } = open();
    const q = at(first),
      e = at(other);
    const loss = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
    function play(outcome: MatchUpOutcome, carry: boolean) {
      if (arrived) enter(e, win);
      return enter(q, outcome, carry);
    }
    const retained = play(loss, true);
    reset();
    const withdrawn = play(loss, false);
    reset();
    play(walk, true);
    expect(enter(q, loss, null).record).toStrictEqual(retained.record);
    reset();
    play(walk, true);
    expect(enter(q, loss, false).record).toStrictEqual(withdrawn.record);
  },
);

it('keeps the earlier receipt when an awarded winner is entered again after the final', () => {
  const { at, enter } = open(false);
  enter(at(first), walk);
  enter(at(other), win);
  const played = enter(at(final), win);
  const repeated = enter(at(second), { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(repeated.record).toStrictEqual(played.record);
});

it.each([true, false])('replaces the player who reached the final after a double exit, byes %s', (byes) => {
  const { at, enter, placed, reset } = open(byes);
  const q = at(first),
    e = at(other);
  const only = enter(q, exit);
  const fresh = enter(e, walk);
  reset();
  enter(q, exit);
  enter(e, { ...walk, winningSide: 2 });
  const changed = enter(e, walk);
  expect(changed).toStrictEqual(fresh);
  expect(placed(final)).toStrictEqual([placed(other)[0], undefined]);
  expect(enter(e, clear).record).toStrictEqual(only.record);
});

const games = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
it.each([true, false])('keeps played points and follows the retirement policy, carry %s', (asExit) => {
  const { at, enter, reset } = open();
  const q = at(first),
    e = at(other);
  enter(e, win);
  const retired = { matchUpStatus: RETIRED, winningSide: 1, score: games } as const;
  const expected = enter(q, retired, true, asExit);
  expect(stored(q).score?.sets).toMatchObject(games.sets);
  expect(stored(at(second)).matchUpStatus).toBe(asExit ? WALKOVER : TO_BE_PLAYED);
  reset();
  enter(e, win);
  enter(q, exit);
  expect(enter(q, retired, true, asExit)).toStrictEqual(expected);
});

it('keeps played points on a double default and drops them on a double walkover', () => {
  const { at, enter, reset } = open(false);
  const q = at(first);
  const fresh = enter(q, exit);
  reset();
  enter(q, { matchUpStatus: DOUBLE_DEFAULT, score: games });
  expect(stored(q).score?.sets).toMatchObject(games.sets);
  const changed = enter(q, exit);
  expect(stored(q)).not.toHaveProperty('score');
  expect(changed).toStrictEqual(fresh);
});

it('leaves an entered final intact if a clear would take away one of its players', () => {
  const { at, enter } = open();
  const q = at(first),
    e = at(other);
  enter(q, exit);
  enter(e, win);
  enter(q, win);
  enter(at(second), win);
  enter(at(final), win);
  const prepared = structuredClone(storedRecord());
  const blocked = playCall({ prepared, params: { drawId, matchUpId: at(second), outcome: clear } });
  expect(blocked.result.error?.code).toBe('ERR_RESULTS_DOWNSTREAM');
  expect(blocked.result.context).toStrictEqual({ blockingMatchUpId: at(final) });
  expect(storedRecord()).toStrictEqual(prepared);
});

it.each([true, false])('combines two exits from different winner links and withdraws just one, byes %s', (byes) => {
  const { at, enter, reset } = open(byes);
  const q = at(first),
    e = at(other);
  const bothDefaulted = { matchUpStatus: DOUBLE_DEFAULT } as const;
  const alone = enter(e, bothDefaulted);
  const fresh = enter(q, exit);
  expect(stored(at(final))).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(at(final))).not.toHaveProperty('winningSide');
  expect(
    Object.values(stored(at(final)).sideExitProvenance ?? {})
      .map((m) => m.sourceMatchUpId)
      .sort(),
  ).toStrictEqual([q, at(second)].sort());
  reset();
  enter(q, exit);
  expect(enter(e, bothDefaulted)).toStrictEqual(fresh);
  expect(enter(q, clear).record).toStrictEqual(alone.record);
});

it('requires an explicit clear to release an unearned player from an unplayed final', () => {
  const { at, enter, reset } = open();
  const e = at(other),
    q = at(first);
  const fresh = enter(q, { ...walk, winningSide: 2 }, false);
  reset();
  enter(e, win);
  enter(q, exit);
  const finalStructure = draw().structures!.find((s) => s.structureName === final)!;
  const earlier = structuredClone(positionAssignmentsOf(finalStructure)![0]);
  enter(e, clear);
  // An older clear could leave this participant and lose the other draw position.
  const last = draw().structures!.find((s) => s.structureName === final)!;
  Object.assign(positionAssignmentsOf(last)![0], earlier);
  // The old writer left the label without a feeder receipt.
  delete stored(at(final)).sideExitProvenance;
  stored(at(final)).drawPositions = [1];
  expectUnearned(q, { ...walk, winningSide: 2 });
  enter(at(final), clear);
  expect(enter(q, { ...walk, winningSide: 2 }, false)).toStrictEqual(fresh);
});

// An earlier correction could leave a player in a linked final
// before the match that sends that player had a winner.
function expectUnearned(matchUpId: string, outcome: MatchUpOutcome) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId, outcome } });
  expect(call.result.error?.code).toBe('ERR_INVALID_VALUES');
  expect(call.result.info).toContain('has not earned');
  expect(call.notices).toStrictEqual([]);
  expect(storedRecord()).toStrictEqual(prepared);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
}

it.each([true, false])('does not replace an unearned finalist, with a final result %s', (played) => {
  const { at, enter, reset } = open();
  const q = at(first),
    e = at(other),
    q2 = at(second),
    last = at(final);
  enter(q, win);
  const waiting = enter(e, win);
  const standing = enter(q2, win);
  if (played) enter(last, win);
  const previous = structuredClone(draw().structures!.find((s) => s.structureName === final)!);
  reset();
  enter(q, win);
  enter(e, win);
  Object.assign(
    draw().structures!.find((s) => s.structureName === final)!,
    previous,
  );
  expectUnearned(q2, { winningSide: 2 });
  if (!played) expectUnearned(last, walk);
  expect(enter(last, clear).record).toStrictEqual(waiting.record);
  expect(enter(q2, win)).toStrictEqual(standing);
});

it('checks the later winner link before admitting an earlier result', () => {
  const { at, enter, reset } = open(false);
  const q = at(first),
    e = at(other),
    q2 = at(second),
    last = at(final);
  enter(q, win);
  enter(e, win);
  enter(q2, { winningSide: 2 });
  enter(last, walk);
  const previous = structuredClone(draw().structures!.find((s) => s.structureName === final)!);
  reset();
  const waiting = enter(q, win);
  Object.assign(
    draw().structures!.find((s) => s.structureName === final)!,
    previous,
  );
  expectUnearned(e, walk);
  expect(enter(last, clear).record).toStrictEqual(waiting.record);
  enter(e, walk);
});

it('refuses a result in a linked match holding a different player, leaving both positions untouched', () => {
  const { at, enter, placed } = open();
  enter(at(first), win);
  enter(at(other), win);
  const next = draw().structures!.find((s) => s.structureName === second)!;
  positionAssignmentsOf(next)![1].participantId = placed(other)[1];
  expectUnearned(at(second), win);
  // Clear the feeder's decision before sending its winner again.
  enter(at(other), clear);
  expect(placed(second)).toStrictEqual([placed(first)[1], undefined]);
  enter(at(other), win);
  expect(placed(second)).toStrictEqual([placed(first)[1], placed(other)[0]]);
});

it.each([first, other])('opens only the vacated side on clearing %s and restores it on reentry', (name) => {
  const { at, enter, placed } = open(false);
  const departed = at(name),
    waiting = at(name === first ? other : first);
  enter(departed, win);
  const fresh = enter(waiting, win);
  const seats = placed(second);
  expect(seats.every(Boolean)).toBe(true);
  enter(departed, clear);
  expect(placed(second)).toStrictEqual([undefined, seats[1]]);
  expect(enter(departed, win).record).toStrictEqual(fresh.record);
});

it.each([first, other])(
  'uses the standing winner’s position after an entered double exit replaces the win in %s',
  (name) => {
    const { at, enter, reset, placed } = open(false);
    const departed = at(name),
      waiting = at(name === first ? other : first);
    enter(waiting, win);
    const fresh = enter(departed, exit, null);
    reset();
    enter(departed, exit, null);
    expect(enter(waiting, win).record).toStrictEqual(fresh.record);
    reset();
    enter(departed, walk);
    enter(waiting, win);
    expect(enter(departed, exit, null).record).toStrictEqual(fresh.record);
    expect(placed(second)[0]).toBeTruthy();
  },
);

function heldCorrection(
  matchUpId: string,
  outcome: MatchUpOutcome,
  blockingMatchUpId: string,
  code = 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME',
) {
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({
    prepared,
    params: {
      drawId,
      matchUpId,
      outcome,
      propagateExitStatus: true,
      policyDefinitions: { progression: { doubleExitPropagateBye: false } },
    },
  });
  expect(call.result.error?.code).toBe(code);
  expect(call.result.context).toMatchObject({ blockingMatchUpId });
  expect(call.notices).toStrictEqual([]);
  expect(storedRecord()).toStrictEqual(prepared);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
}

it.each([win, exit])(
  'protects a finalist from a new carried walkover until the entered result %o is cleared',
  (result) => {
    const { at, enter, reset } = open(false);
    const q = at(first),
      e = at(other),
      last = at(final);
    enter(q, walk);
    const fresh = enter(e, exit);
    reset();
    enter(q, win);
    const waiting = enter(e, exit);
    enter(last, result);
    heldCorrection(q, walk, last);
    expect(enter(last, clear).record).toStrictEqual(waiting.record);
    const corrected = enter(q, walk);
    expect(corrected.record).toStrictEqual(fresh.record);
    expect(corrected.result).toStrictEqual({ success: true, context: {} });
  },
);

it.each([win, exit])(
  'holds an awarded place while the final has an entered result %o and releases it on clear',
  (result) => {
    const { at, enter, reset } = open(false);
    const q = at(first),
      e = at(other),
      last = at(final);
    const retirement = { matchUpStatus: RETIRED, winningSide: 1 } as const;
    enter(q, retirement);
    const fresh = enter(e, win);
    reset();
    enter(q, walk);
    const waiting = enter(e, win);
    enter(last, result);
    heldCorrection(q, retirement, last);
    expect(enter(last, clear).record).toStrictEqual(waiting.record);
    const corrected = enter(q, retirement);
    expect(corrected.record).toStrictEqual(fresh.record);
    expect(corrected.result).toStrictEqual({ success: true, context: {} });
  },
);

it('distinguishes a correction that keeps both finalists from one that changes a finalist', () => {
  const { at, enter, reset } = open(false);
  const q = at(first),
    e = at(other),
    last = at(final);
  const swapped = { winningSide: 2, matchUpStatus: DEFAULTED } as const;
  const same = { winningSide: 1, matchUpStatus: DEFAULTED } as const;
  enter(q, swapped);
  const fresh = enter(e, win);
  reset();
  enter(q, same);
  enter(e, win);
  const standing = enter(last, win);
  reset();
  enter(q, walk);
  enter(e, win);
  enter(last, win);
  expect(enter(q, same, null).record).toStrictEqual(standing.record);
  heldCorrection(q, swapped, last, 'ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE');
  enter(last, clear);
  expect(enter(q, swapped).record).toStrictEqual(fresh.record);
});

it('allows a correction to withdraw a produced final walkover and its award', () => {
  const { at, enter, reset } = open(false);
  const q = at(first),
    e = at(other),
    last = at(final);
  enter(q, win);
  const fresh = enter(e, exit);
  reset();
  enter(q, walk);
  enter(e, exit);
  expect(stored(at(second))).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(last).matchUpStatus).toBe(WALKOVER);
  expect(enter(q, win).record).toStrictEqual(fresh.record);
});

it('does not turn an automatic walkover into an entered one when the award is repeated', () => {
  const { at, enter, reset } = open(false);
  const q = at(first),
    e = at(other),
    q2 = at(second),
    last = at(final);
  const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
  enter(q, retired);
  const fresh = enter(e, win);
  reset();
  enter(q, walk);
  enter(e, win);
  const before = enter(last, win);
  const repeat = enter(q2, { matchUpStatus: WALKOVER, winningSide: 2 }, false);
  expect(repeat.record).toStrictEqual(before.record);
  heldCorrection(q, retired, last);
  enter(last, clear);
  expect(enter(q, retired).record).toStrictEqual(fresh.record);
});
