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
import { PLAYOFF, FEED_IN_CHAMPIONSHIP_TO_QF } from '@Constants/drawDefinitionConstants';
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
  drawType: typeof PLAYOFF | typeof FEED_IN_CHAMPIONSHIP_TO_QF,
  doubleExitPropagateBye: boolean,
  drawSize = 8,
  participantsCount = drawSize,
) {
  setClock('2026-10-25T00:01:00.000Z');
  const drawProfiles = [{ drawId, drawSize, drawType, participantsCount }];
  expect(mocks.generateTournamentRecord({ drawProfiles, setState: true, nonRandom: 1 }).success).toBe(true);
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
it.each([PLAYOFF, FEED_IN_CHAMPIONSHIP_TO_QF] as const)(
  'settles a double exit beside a carried walkover in %s',
  (drawType) => {
    const { at, enter, reset } = open(drawType, false);
    const source = at(3),
      paired = at(4);
    enter(paired, walk);
    const last = enter(source, exit, false);
    expect(last.result).toStrictEqual({ success: true });
    expect(stored(at(2, 2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [7] });
    reset();
    enter(source, exit, false);
    const first = enter(paired, walk);
    expect(first.record).toStrictEqual(last.record);
  },
);

it('replaces an exit beside a bye without keeping the former loser', () => {
  const { at, enter, reset } = open(PLAYOFF, true, 8, 5);
  const source = at(3);
  const direct = enter(source, exit);
  reset();
  enter(source, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(enter(source, exit)).toStrictEqual(direct);
});

it('changes a double exit while both places in the linked draw are still open', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP_TO_QF, false);
  const source = at(3);
  const direct = enter(source, exit);
  reset();
  enter(source, { matchUpStatus: DOUBLE_DEFAULT });
  expect(enter(source, exit)).toStrictEqual(direct);
});

it('replaces a walkover when both losers carried an exit into the same match', () => {
  const { at, enter, reset } = open(PLAYOFF, true);
  const first = at(3),
    second = at(4);
  const award = { matchUpStatus: DEFAULTED, winningSide: 1 } as const;
  const double = { matchUpStatus: DOUBLE_DEFAULT } as const;
  enter(first, award);
  const direct = enter(second, double, false);
  reset();
  enter(second, walk);
  enter(first, award);
  expect(enter(second, double, false)).toStrictEqual(direct);
});

it('uses the same exit on both losing paths when two double exits meet', () => {
  const { at, enter, reset } = open(PLAYOFF, false);
  const left = at(3),
    right = at(4);
  const double = { matchUpStatus: DOUBLE_DEFAULT } as const;
  enter(right, exit);
  const first = enter(left, double);
  reset();
  enter(left, double);
  expect(enter(right, exit)).toStrictEqual(first);
});

it('keeps the winning path and withdraws the carried loss on completion', () => {
  const { at, enter, reset } = open(PLAYOFF, true);
  const source = at(3);
  enter(at(4), { winningSide: 2 });
  const fresh = enter(source, { winningSide: 1 });
  reset();
  enter(at(4), { winningSide: 2 });
  enter(source, walk);
  const again = enter(source, { winningSide: 1 });
  expect(again.result).toStrictEqual({ success: true });
  expect(again.record).toStrictEqual(fresh.record);
});

it('clears the loss after changing a default to a walkover', () => {
  const { at, enter } = open(FEED_IN_CHAMPIONSHIP_TO_QF, true, 16);
  const source = at(2);
  const other = at(1);
  const standing = enter(other, { winningSide: 1 });
  enter(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
  enter(source, { matchUpStatus: WALKOVER, winningSide: 2 }, null);
  expect(enter(source, clear, false).record).toStrictEqual(standing.record);
});

it.each([true, false])('keeps the points when replacing a double default with a retirement, carry %s', (carry) => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP_TO_QF, true);
  const source = at(2);
  const other = at(1);
  const played = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 2 }).outcome;
  const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
  enter(other, walk);
  const standing = enter(source, { ...retired, score: played.score }, true, carry);
  reset();
  enter(other, walk);
  enter(source, played);
  enter(source, { matchUpStatus: DOUBLE_DEFAULT });
  const actual = enter(source, retired, true, carry);
  expect(actual.record).toStrictEqual(standing.record);
});

it.each([{ winningSide: 2 }, { matchUpStatus: RETIRED, winningSide: 2 }] as const)(
  'updates both loser receipts after the awardee played on with %o',
  (result) => {
    const { at, enter, reset } = open(PLAYOFF, true);
    const source = at(3);
    const run = (outcome: MatchUpOutcome) => {
      enter(at(1), { winningSide: 1 });
      enter(at(2), { winningSide: 1 });
      enter(at(1, 1, '5-8'), { winningSide: 1 });
      enter(source, outcome);
      enter(at(4), { winningSide: 1 });
      return enter(at(1, 2, '5-8'), result);
    };
    const change = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
    const standing = run(change);
    reset();
    run({ matchUpStatus: WALKOVER, winningSide: 2 });
    expect(enter(source, change).record).toStrictEqual(standing.record);
  },
);

it.each([8, 6])(
  'releases the earlier walkover of a player now holding a played result, %i entrants',
  (participants) => {
    const { at, enter, reset } = open(PLAYOFF, true, 8, participants);
    const source = at(2);
    const peer = at(participants === 6 ? 3 : 1);
    const award = at(1, 1, '5-8');
    const pending = participants === 6 ? [award, at(1, 2, '5-8')] : [award];
    const played = { winningSide: 1 } as const;
    enter(source, played, false);
    const expected = enter(peer, walk);
    reset();
    // Restore the pending records that an earlier completion could leave
    // behind. Their feeder keys and the player's seat come from the draw.
    enter(source, walk);
    const earlier = pending.map((id) => structuredClone(stored(id)));
    enter(source, played, false);
    pending.forEach((id, i) => Object.assign(stored(id), earlier[i]));
    expect(enter(peer, walk)).toStrictEqual(expected);
  },
);

it('uses both origins when the waiting loss still names the last default', () => {
  const { at, enter, reset } = open(PLAYOFF, false);
  const source = at(1),
    left = at(3),
    right = at(4),
    final = at(1, 1, '7-8');
  const double = { matchUpStatus: DOUBLE_DEFAULT } as const;
  enter(right, double);
  enter(left, double);
  const earlier = structuredClone(stored(final));
  reset();
  enter(right, exit);
  enter(left, double);
  const expected = enter(source, exit);
  reset();
  enter(right, exit);
  enter(left, double);
  Object.assign(stored(final), earlier);
  expect(enter(source, exit)).toStrictEqual(expected);
});

const bothDefaulted = { matchUpStatus: DOUBLE_DEFAULT } as const;
const secondWalk = { matchUpStatus: WALKOVER, winningSide: 2 } as const;

it('keeps a playoff winner who came through the same bye when a double walkover becomes a double default', () => {
  const { at, enter, reset } = open(PLAYOFF, true, 16);
  const award = at(2, 2, '9-16');
  const next = at(1, 3, '9-16');
  function play(double: MatchUpOutcome) {
    enter(at(6), walk, false);
    enter(at(5), double, null);
    enter(at(8), { matchUpStatus: DEFAULTED, winningSide: 2 });
    return enter(at(7), secondWalk);
  }
  const fresh = play(bothDefaulted);
  reset();
  play(exit);
  expect(stored(award)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [6] });
  expect(stored(next).drawPositions).toStrictEqual([6]);
  const changed = enter(at(5), bothDefaulted, null);
  expect(changed.result).toStrictEqual({ success: true });
  expect(changed.record).toStrictEqual(fresh.record);
});

it('keeps the award opposite two carried walkovers when a double default becomes a double walkover', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP_TO_QF, true);
  const award = at(1, 2, 'Consolation');
  function play(double: MatchUpOutcome) {
    enter(at(4), double);
    enter(at(1), walk);
    enter(at(2), secondWalk);
    return enter(at(3), { matchUpStatus: RETIRED, winningSide: 1 });
  }
  const fresh = play(exit);
  reset();
  play(bothDefaulted);
  expect(stored(award)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [3] });
  const changed = enter(at(4), exit);
  expect(changed.result).toStrictEqual({ success: true });
  expect(changed.record).toStrictEqual(fresh.record);
});

it('keeps the winner of a fed match in the next round after a double exit changes', () => {
  const { at, enter, reset } = open(FEED_IN_CHAMPIONSHIP_TO_QF, true, 16);
  const award = at(2, 2, 'Consolation');
  const next = at(1, 3, 'Consolation');
  function play(double: MatchUpOutcome) {
    enter(at(5), { matchUpStatus: DEFAULTED, winningSide: 1 }, false);
    enter(at(4), { winningSide: 2 });
    enter(at(6), { matchUpStatus: DEFAULTED, winningSide: 1 });
    enter(at(3), double);
    return enter(at(3, 2), secondWalk);
  }
  const fresh = play(exit);
  reset();
  play(bothDefaulted);
  expect(stored(award)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [2, 8] });
  expect(stored(next).drawPositions).toStrictEqual([8]);
  const changed = enter(at(3), exit);
  expect(changed.result).toStrictEqual({ success: true });
  expect(changed.record).toStrictEqual(fresh.record);
});

it.each([2, 3, 4])(
  'keeps the waiting winner when an entered double walkover in round %i becomes a double default',
  (round) => {
    const { at, enter, reset } = open(PLAYOFF, true, 2 ** (round + 2), 2 ** (round + 1));
    const source = at(3, round);
    const award = at(1, 2, '5-8');
    function play(double: MatchUpOutcome) {
      for (let earlier = 2; earlier < round; earlier++) {
        for (let position = 1; position <= 4 * 2 ** (round - earlier); position++)
          enter(at(position, earlier), { winningSide: 1 });
      }
      enter(at(1, round), { winningSide: 2 });
      enter(at(4, round), { winningSide: 2 });
      enter(at(2, round), walk, false);
      enter(at(1, 1, '5-8'), bothDefaulted);
      return enter(source, double, null);
    }
    const fresh = play(bothDefaulted);
    reset();
    play(exit);
    expect(stored(award)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 2, drawPositions: [4] });
    const changed = enter(source, bothDefaulted, null);
    expect(changed.result).toStrictEqual({ success: true });
    expect(changed.record).toStrictEqual(fresh.record);
  },
);
