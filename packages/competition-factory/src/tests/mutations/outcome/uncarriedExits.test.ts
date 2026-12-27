import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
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
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  PLAYOFF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  CURTIS_CONSOLATION,
  OLYMPIC,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  DEFAULTED,
  WALKOVER,
  RETIRED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';
const exit = { matchUpStatus: DOUBLE_WALKOVER } as const;
const walk = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(
  drawType: DrawTypeUnion,
  doubleExitPropagateBye: boolean,
  drawSize = 8,
  participantsCount = drawSize,
  nonRandom = 1,
) {
  setClock('2026-10-25T00:01:00.000Z');
  const drawProfiles = [{ drawId, drawSize, drawType, participantsCount }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom }).success).toBe(true);
  const start = structuredClone(storedRecord());
  const structureName = start.events![0].drawDefinitions![0].structures![0].structureName;
  const at = (roundPosition: number, roundNumber = 1, structure = structureName) =>
    findTarget({ roundNumber, roundPosition, structureName: structure });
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
    expect(drawInvariants(storedRecord())).toEqual([]);
    expect.soft(rec.mock.calls).toHaveLength(0);
    expect.soft(old.mock.calls).toHaveLength(0);
    return { result: call.result, record: snapshot().record };
  }
  return { at, enter, reset: () => expect(engine.setState(structuredClone(start)).success).toBe(true) };
}
const won = { winningSide: 1 } as const;
const scored = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
const defaulted = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
const bothDefaulted = { matchUpStatus: DOUBLE_DEFAULT } as const;

it.each([
  ['a win', won, false, true, exit, false],
  ['a win without a carry flag', won, null, false, bothDefaulted, false],
  ['a scored win', scored, true, true, exit, false],
  ['the same walkover', walk, false, false, exit, false],
  ['a default', defaulted, false, true, bothDefaulted, false],
  ['a retirement under the carry policy', retired, false, false, exit, true],
  ['a retirement without that policy', retired, false, true, exit, false],
] as [string, MatchUpOutcome, boolean | null, boolean, MatchUpOutcome, boolean][])(
  'withdraws the carried loss on %s and keeps the entered double exit',
  (_, outcome, carry, bye, later, retirement) => {
    const { at, enter, reset } = open(PLAYOFF, bye);
    const source = at(4);
    const opponent = at(3);
    const next = at(2, 2);
    const loss = at(2, 1, '5-8');
    enter(source, walk);
    enter(opponent, won);
    enter(next, later);
    const held = structuredClone(stored(next));
    expect(stored(loss)).toMatchObject({ matchUpStatus: WALKOVER });
    const changed = enter(source, outcome, carry, retirement);
    expect(stored(next)).toStrictEqual(held);
    expect(stored(loss)).toMatchObject({ matchUpStatus: TO_BE_PLAYED });
    expect(stored(loss)).not.toHaveProperty('sideExitProvenance');
    expect(stored(loss)).not.toHaveProperty('score');
    reset();
    const fresh = enter(source, outcome, carry, retirement);
    enter(opponent, won);
    const standing = enter(next, later);
    expect(fresh.result).toStrictEqual({ success: true, context: {} });
    expect(changed.result).toStrictEqual({ success: true });
    expect(changed.record).toStrictEqual(standing.record);
  },
);

it('holds the losing path until its entered result is cleared', () => {
  const { at, enter, reset } = open(PLAYOFF, true);
  const source = at(4);
  const final = at(1, 2, '5-8');
  const prepare = (outcome: MatchUpOutcome) => {
    enter(at(1), won);
    enter(at(2), won);
    enter(at(1, 1, '5-8'), won);
    enter(at(3), won);
    enter(source, outcome);
    return enter(at(2, 2), exit);
  };
  const standing = prepare(won);
  reset();
  const carried = prepare(walk);
  enter(final, exit);
  const prepared = structuredClone(storedRecord());
  const rec = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const old = vi.spyOn(writer, 'setMatchUpState').mockClear();
  const call = playCall({ prepared, params: { drawId, matchUpId: source, outcome: won, propagateExitStatus: false } });
  expect(call.result.error).toStrictEqual(CANNOT_CHANGE_OUTCOME);
  expect(storedRecord()).toStrictEqual(prepared);
  expect(call.notices).toStrictEqual([]);
  expect(rec).not.toHaveBeenCalled();
  expect(old).not.toHaveBeenCalled();
  expect(enter(final, clear).record).toStrictEqual(carried.record);
  expect(enter(source, won, false).record).toStrictEqual(standing.record);
});

it.each([walk, defaulted])('reserves the place of an ineligible loser on %o', (outcome) => {
  const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, true);
  const decide = (carry: boolean) => {
    enter(at(1), walk, false);
    enter(at(2), won);
    return enter(at(1, 2), outcome, carry);
  };
  const fresh = decide(false);
  reset();
  const actual = decide(true);
  expect(actual.result).toStrictEqual({ success: true, context: {} });
  expect(actual.record).toStrictEqual(fresh.record);
});

it('keeps a scored win and its reserved place on re-entry without a score', () => {
  const { at, enter } = open(FIRST_MATCH_LOSER_CONSOLATION, false);
  enter(at(1), won);
  enter(at(2), scored);
  const standing = enter(at(1, 2), scored);
  expect(enter(at(1, 2), won, null)).toStrictEqual(standing);
});

it.each([exit, bothDefaulted])('clears %o when its bye advanced a carried exit', (both) => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP, false, 8, 5, 6);
  const source = at(2, 2);
  const other = at(1, 2);
  enter(at(2), walk);
  const fresh = enter(other, walk);
  reset();
  enter(at(2), walk);
  enter(source, both);
  enter(other, walk);
  const cleared = enter(source, clear, null);
  expect(cleared.result).toStrictEqual({ success: true });
  expect(cleared.record).toStrictEqual(fresh.record);
});

it.each([walk, { ...walk, winningSide: 2 }] as const)(
  'takes back a provisional bye when a counted win becomes %o',
  (outcome) => {
    const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, true);
    const source = at(4);
    enter(at(3), scored);
    const fresh = enter(source, outcome);
    reset();
    enter(source, { winningSide: 2 }, false);
    enter(at(3), scored);
    const corrected = enter(source, outcome);
    expect(corrected).toStrictEqual(fresh);
  },
);

it('withdraws both byes when the two paths of a double exit met', () => {
  const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, true, 8, 5, 6);
  const source = at(2);
  const other = at(2, 2);
  const fresh = enter(other, walk);
  const replacement = enter(source, { ...walk, winningSide: 2 });
  reset();
  enter(other, walk);
  enter(source, bothDefaulted);
  expect(enter(source, clear).record).toStrictEqual(fresh.record);
  enter(source, bothDefaulted);
  expect(enter(source, { ...walk, winningSide: 2 })).toStrictEqual(replacement);
});

it('keeps the other feeder when a player who advanced through a bye is replaced', () => {
  const { at, enter, reset } = open(PLAYOFF, false, 16, 12);
  const source = at(5);
  enter(at(7), bothDefaulted);
  const fresh = enter(source, walk);
  reset();
  enter(at(7), bothDefaulted);
  enter(source, { winningSide: 2 }, false);
  expect(enter(source, walk)).toStrictEqual(fresh);
});

it.each([
  [exit, bothDefaulted],
  [bothDefaulted, exit],
] as const)('renames the pending double exit through both links from %o to %o', (before, after) => {
  const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, false, 16, 10, 6);
  const source = at(1, 2);
  const fresh = enter(source, after, false);
  reset();
  enter(source, before);
  expect(enter(source, after, false)).toStrictEqual(fresh);
});

it('changes a carried walkover to a default beyond a bye after the awardee played on', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP, true, 8, 6);
  const source = at(2);
  function results(first: MatchUpOutcome) {
    enter(at(3), { ...walk, winningSide: 2 }, null);
    enter(source, first);
    enter(at(1, 2), { ...defaulted, winningSide: 2 });
    enter(at(2, 2), walk, null);
    return enter(at(1, 3, 'Consolation'), { ...retired, winningSide: 2 });
  }
  const fresh = results({ ...defaulted, winningSide: 2 });
  reset();
  results({ ...walk, winningSide: 2 });
  const corrected = enter(source, { ...defaulted, winningSide: 2 });
  expect(corrected.record).toStrictEqual(fresh.record);
});

it('withdraws an old exit across a bye after the winner has played on', () => {
  const { at, enter, reset } = open(PLAYOFF, true, 8, 7);
  const source = at(2);
  const next = at(1, 2);
  enter(source, defaulted, false);
  const fresh = enter(next, { winningSide: 2 }, null);
  reset();
  enter(source, walk);
  enter(next, { winningSide: 2 }, null);
  enter(source, retired, null);
  expect(enter(source, defaulted, false).record).toStrictEqual(fresh.record);
});

const walkSecond = { ...walk, winningSide: 2 } as const;
const defaultSecond = { ...defaulted, winningSide: 2 } as const;

it('keeps the final bye when both consolation paths reserve it together', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP_TO_SF, true, 8, 5);
  const first = at(1, 2);
  const second = at(3);
  enter(second, bothDefaulted, false);
  const fresh = enter(first, bothDefaulted);
  reset();
  enter(first, bothDefaulted);
  const actual = enter(second, bothDefaulted, false);
  const final = at(1, 3, 'Consolation');
  // Each feeder can supply either of two byes. Both orders must reserve
  // the same seats and preserve every result and receipt.
  const read = (record: typeof fresh.record) => {
    const draw = record.events![0].drawDefinitions![0];
    const matches = draw.structures!.flatMap((s) => matchUpsOf(s) ?? []);
    const { drawPositions, ...last } = matches.find((m) => m.matchUpId === final)!;
    return {
      drawPositions,
      last,
      others: matches.filter((m) => m.matchUpId !== final),
      seats: draw.structures!.map(positionAssignmentsOf),
    };
  };
  const { drawPositions: earlier, ...left } = read(fresh.record);
  const { drawPositions: later, ...right } = read(actual.record);
  expect(earlier).toStrictEqual([1, 2]);
  expect(later).toStrictEqual([1, 5]);
  expect(left).toStrictEqual(right);
  expect(actual.result).toStrictEqual(fresh.result);
});

it('keeps the standing award when a second result reserves the same consolation bye', () => {
  const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, true);
  const source = at(1, 2);
  function prepare() {
    enter(at(4), scored, null);
    enter(at(1), retired, false);
    enter(at(3), defaultSecond, false);
    enter(at(2, 1, 'Consolation'), bothDefaulted);
    enter(at(2, 2), walkSecond);
    enter(at(2), walkSecond);
  }
  prepare();
  const fresh = enter(source, bothDefaulted);
  reset();
  prepare();
  enter(source, walkSecond, null);
  expect(enter(source, bothDefaulted)).toStrictEqual(fresh);
});

it('reopens a fed bye after the consolation result was cleared', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP, true, 8, 6);
  const source = at(1, 2);
  const loss = at(1, 2, 'Consolation');
  function prepare() {
    enter(at(3), walk);
    enter(at(2, 2), scored);
    return enter(at(2), scored, null);
  }
  prepare();
  const fresh = enter(source, won, null);
  reset();
  prepare();
  const standing = enter(source, exit);
  enter(loss, bothDefaulted, false);
  const cleared = enter(loss, clear, false);
  expect(cleared.record).toStrictEqual(standing.record);
  expect(enter(source, won, null)).toStrictEqual(fresh);
});

it('keeps the bye owed by the remaining exit when two double defaults split', () => {
  const { at, enter, reset } = open(CURTIS_CONSOLATION, false, 16, 11, 5);
  const source = at(1, 2);
  function prepare() {
    enter(at(4), walkSecond);
    enter(at(7), walkSecond);
    enter(at(5), walkSecond);
  }
  prepare();
  const fresh = enter(at(2, 2), bothDefaulted);
  reset();
  prepare();
  enter(source, bothDefaulted, null);
  enter(at(2, 2), bothDefaulted);
  expect(enter(source, clear).record).toStrictEqual(fresh.record);
});

it('keeps a repeated retirement against an automatic award in both paths', () => {
  const { at, enter } = open(OLYMPIC, false);
  const source = at(4);
  enter(source, retired, null);
  const standing = enter(at(3), exit, false);
  expect(enter(source, retired, null).record).toStrictEqual(standing.record);
});

it('takes back the walkover before the other feeder changes to a double exit', () => {
  const { at, enter, reset } = open(OLYMPIC, false, 16, 10);
  const source = at(3, 2);
  const other = at(4, 2);
  enter(at(7), walkSecond, null);
  enter(source, retired, null);
  const standing = enter(other, { winningSide: 2 }, false);
  const fresh = enter(other, exit, null);
  reset();
  enter(at(7), walkSecond, null);
  enter(source, walk);
  enter(other, { winningSide: 2 }, false);
  expect(enter(source, retired, null).record).toStrictEqual(standing.record);
  expect(enter(other, exit, null)).toStrictEqual(fresh);
});

it('follows the reopened place through the remaining exit when a double default becomes a win', () => {
  const { at, enter, reset } = open(CURTIS_CONSOLATION, false, 16);
  const source = at(6);
  function prepare() {
    enter(at(8), walkSecond);
    enter(at(1), walkSecond);
    enter(at(4), walk);
  }
  function meet() {
    enter(at(7), walkSecond, null);
    enter(at(2), walk);
    enter(at(3), walk);
    return enter(at(4, 2), walkSecond);
  }
  prepare();
  meet();
  const fresh = enter(source, won, false);
  reset();
  prepare();
  enter(source, bothDefaulted);
  meet();
  expect(enter(source, won, false)).toStrictEqual(fresh);
});

it('keeps the opposite receipt when a replacement withdraws a bye that relayed an exit', () => {
  const { at, enter, reset } = open(PLAYOFF, false, 16);
  const source = at(2);
  function prepare(carry: boolean) {
    enter(at(6), bothDefaulted);
    enter(at(8), walkSecond);
    if (carry) enter(source, walkSecond, null);
    enter(at(5), retired, false);
    enter(at(3), walkSecond);
    enter(at(7), won, false);
    enter(at(4), won);
    enter(at(2, 2, '9-16'), walkSecond);
    enter(at(1), bothDefaulted, false);
  }
  prepare(false);
  const fresh = enter(source, defaultSecond);
  reset();
  prepare(true);
  expect(enter(source, defaultSecond).record).toStrictEqual(fresh.record);
});

it('keeps both finalists when a first-round loser played through byes into the final', () => {
  const { at, enter, reset } = open(DOUBLE_ELIMINATION, true);
  const source = at(2);
  function decide(outcome: MatchUpOutcome) {
    enter(at(4), bothDefaulted);
    enter(at(3), bothDefaulted);
    enter(at(1), exit);
    enter(source, outcome, null);
    return enter(at(1, 4), walkSecond, null);
  }
  const fresh = decide(walkSecond);
  reset();
  decide(mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome);
  expect(enter(source, walkSecond).record).toStrictEqual(fresh.record);
});

it('withdraws the reserved seat advancing beside the opposite exit on a clear', () => {
  const { at, enter, reset } = open(FIRST_MATCH_LOSER_CONSOLATION, true, 16, 15);
  const source = at(7);
  function prepare() {
    enter(at(6), walkSecond);
    enter(at(8), retired);
    return enter(at(5), bothDefaulted);
  }
  const fresh = prepare();
  reset();
  enter(source, scored);
  prepare();
  expect(enter(source, clear, false).record).toStrictEqual(fresh.record);
});
