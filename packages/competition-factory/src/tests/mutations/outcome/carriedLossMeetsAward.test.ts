import * as legacy from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import { draw, drawId, expectRestored, frozenInstant, snapshot, stored } from './clearRecord';

// constants and types
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import {
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import type { DrawTypeUnion, MatchUp, MatchUpStatusUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

type Result = [position: number, winner: number, status?: MatchUpStatusUnion, carry?: boolean, round?: number];
type History = {
  nonRandom: number;
  drawType: DrawTypeUnion;
  drawSize: number;
  participantsCount?: number;
  doubleExitPropagateBye?: boolean;
  first: Result[];
  award: [winner: number, status: MatchUpStatusUnion, carry?: boolean];
  last: Result;
};
const histories: History[] = [
  {
    nonRandom: 740055,
    drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
    drawSize: 8,
    first: [[3, 2, DEFAULTED]],
    award: [2, DEFAULTED, true],
    last: [4, 2, DEFAULTED, true],
  },
  {
    nonRandom: 740098,
    drawType: CURTIS_CONSOLATION,
    drawSize: 16,
    first: [[8, 1, undefined, false]],
    award: [1, DEFAULTED, true],
    last: [7, 2, WALKOVER, true],
  },
  {
    nonRandom: 740102,
    drawType: DOUBLE_ELIMINATION,
    drawSize: 8,
    first: [[2, 1, RETIRED, true]],
    award: [1, DEFAULTED, true],
    last: [1, 2, WALKOVER, true],
  },
  {
    nonRandom: 740112,
    drawType: DOUBLE_ELIMINATION,
    drawSize: 16,
    participantsCount: 13,
    doubleExitPropagateBye: true,
    first: [[5, 2, WALKOVER, false]],
    award: [2, DEFAULTED, true],
    last: [6, 1, WALKOVER, true],
  },
  {
    nonRandom: 740127,
    drawType: FEED_IN_CHAMPIONSHIP,
    drawSize: 8,
    participantsCount: 6,
    first: [
      [3, 2, undefined, true],
      [2, 2, undefined, false],
    ],
    award: [1, WALKOVER],
    last: [2, 2, WALKOVER, true, 2],
  },
  {
    nonRandom: 740140,
    drawType: OLYMPIC,
    drawSize: 16,
    participantsCount: 15,
    first: [[3, 1, WALKOVER]],
    award: [2, WALKOVER, true],
    last: [4, 1, WALKOVER, true],
  },
];

function start(history: History, eventType: typeof SINGLES | typeof DOUBLES) {
  setClock(frozenInstant);
  const { drawType, drawSize, participantsCount = drawSize, nonRandom, doubleExitPropagateBye = false } = history;
  const policyDefinitions = {
    [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false },
    [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye },
  };
  const drawProfiles = [{ drawId, drawType, drawSize, eventType, participantsCount }];
  expect(mocks.generateTournamentRecord({ drawProfiles, nonRandom, setState: true }).success).toBe(true);
  engine.attachPolicies({ policyDefinitions });
  const clean = structuredClone(storedRecord());
  const restart = () => expect(engine.setState(structuredClone(clean)).success).toBe(true);
  const main = draw().structures![0];
  const find = (position: number, round = 1) =>
    matchUpsOf(main)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
  const last = find(history.last[0], history.last[4]);
  const meeting = last.loserMatchUpId!;
  const enter = (matchUpId: string, outcome: MatchUpOutcome, carry?: boolean) => {
    const { stack, ...answer } = engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome,
      policyDefinitions,
      ...(carry !== undefined && { propagateExitStatus: carry }),
    });
    expect(answer.success, JSON.stringify(answer)).toBe(true);
    return answer;
  };
  const play = ([pos, winningSide, matchUpStatus, carry, round]: Result) =>
    enter(find(pos, round).matchUpId, { winningSide, ...(matchUpStatus && { matchUpStatus }) }, carry);
  const [winningSide, matchUpStatus, carry] = history.award;
  const award = () => enter(meeting, { winningSide, matchUpStatus }, carry);
  return { restart, play, award, enter, meeting, last, find, policyDefinitions, structureId: main.structureId };
}

function watch() {
  const changes = new Set<string>();
  let announced = false;
  deleteNotices();
  setSubscriptions({
    subscriptions: {
      [MODIFY_DRAW_DEFINITION]: () => {
        announced = true;
      },
      [MODIFY_MATCHUP]: (batch: { matchUp: MatchUp }[]) =>
        batch.forEach(({ matchUp }) => changes.add(matchUp.matchUpId)),
    },
  });
  const record = vi.spyOn(recording, 'recordWholeCall');
  return (...ids: string[]) => {
    expect(record).not.toHaveBeenCalled();
    expect(announced).toBe(true);
    for (const id of ids) expect(changes.has(id), id).toBe(true);
  };
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each(histories)(`${eventType} loss meets an earlier award in $drawType ($nonRandom)`, (history) => {
    const { restart, play, award, enter, meeting, last, structureId, find } = start(history, eventType);
    const { first, last: arrival } = history;
    const double = history.award[1] === DEFAULTED && arrival[2] === DEFAULTED ? DOUBLE_DEFAULT : DOUBLE_WALKOVER;
    // On a new draw the feeder results stand, but the two exits are entered
    // together at the meeting. Only the carried version should name its feeder.
    function fresh(order: Result[]) {
      restart();
      order.forEach(play);
      enter(meeting, { matchUpStatus: double }, history.award[2]);
      expect(stored(meeting)).not.toHaveProperty('sideExitProvenance');
      return snapshot().record;
    }
    const plain: Result = [arrival[0], arrival[1], arrival[2], false, arrival[4]];
    const expected = fresh([...first, plain]);
    expect(fresh(arrival[4] ? [...first].reverse().concat([plain]) : [plain, ...first])).toStrictEqual(expected);
    restart();
    first.forEach(play);
    award();
    expect(stored(meeting).matchUpStatus).toBe(history.award[1]);
    const delivered = find(first[first.length - 1][0]);
    const throughBye = delivered.loserMatchUpId!;
    const receiver = draw().structures!.find((s) => matchUpsOf(s)?.some((m) => m.matchUpId === meeting))!;
    const localKey =
      throughBye === meeting
        ? JSON.stringify(['loser', structureId, delivered.matchUpId])
        : JSON.stringify(['winner', receiver.structureId, throughBye]);
    const local = {
      sourceMatchUpId: meeting,
      matchUpStatus: history.award[1],
      previousMatchUpStatus: history.award[1],
    };
    if (throughBye === meeting && !stored(meeting).loserMatchUpId) {
      expect(stored(meeting)).not.toHaveProperty('winningSide');
      expect(stored(meeting).sideExitProvenance).toStrictEqual({ [localKey]: local });
    }
    const check = watch();
    expect(play(arrival)).toStrictEqual({ success: true, context: {} });
    check(last.matchUpId, meeting, stored(meeting).winnerMatchUpId!);
    const record = snapshot();
    const match = record.entities.get('match ' + meeting)!.content as MatchUp;
    expect(match).not.toHaveProperty('winningSide');
    expect(match.sideExitProvenance).toStrictEqual({
      [localKey]: local,
      [JSON.stringify(['loser', structureId, last.matchUpId])]: {
        sourceMatchUpId: last.matchUpId,
        matchUpStatus: arrival[2],
        previousMatchUpStatus: arrival[2],
      },
    });
    delete match.sideExitProvenance;
    expect(record.record).toStrictEqual(expected);
  });
}

it.each([SINGLES, DOUBLES] as const)('%s losing player is withdrawn before two exits meet', (eventType) => {
  const { restart, play, enter, award, meeting, last } = start(
    {
      nonRandom: 740098,
      drawType: CURTIS_CONSOLATION,
      drawSize: 16,
      first: [],
      award: [1, DEFAULTED, true],
      last: [7, 2, WALKOVER, true],
    },
    eventType,
  );
  const source = matchUpsOf(draw().structures![0])!.find((m) => m.roundNumber === 1 && m.roundPosition === 8)!;
  const close = () => enter(source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, true);
  const arrive = () => play([7, 2, WALKOVER, true]);
  restart();
  close();
  const pending = snapshot().record;
  expect(stored(meeting).matchUpStatus).toBe(DEFAULTED);
  const answer = arrive();
  const together = snapshot().record;
  expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(
    Object.values(stored(meeting).sideExitProvenance!)
      .map((r) => r.sourceMatchUpId)
      .sort(),
  ).toEqual([source.matchUpId, last.matchUpId].sort());
  restart();
  arrive();
  close();
  expect(snapshot().record).toStrictEqual(together);
  restart();
  const empty = snapshot();
  play([8, 1, undefined, false]);
  award();
  const changed = watch();
  enter(source.matchUpId, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, false);
  expectRestored(empty);
  changed(source.matchUpId, meeting);
  vi.restoreAllMocks();
  restart();
  play([8, 1, undefined, false]);
  award();
  const check = watch();
  close();
  expect(snapshot().record).toStrictEqual(pending);
  expect(arrive()).toStrictEqual(answer);
  check(source.matchUpId, last.matchUpId, meeting, stored(meeting).winnerMatchUpId!);
  expect(snapshot().record).toStrictEqual(together);
});

for (const eventType of [SINGLES, DOUBLES] as const) {
  it(`${eventType} a replacement loser does not inherit the earlier default`, () => {
    const { restart, play, award, meeting, last } = start(
      {
        drawSize: 16,
        drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
        nonRandom: 740016,
        doubleExitPropagateBye: true,
        first: [],
        award: [1, DEFAULTED],
        last: [4, 1, RETIRED, true],
      },
      eventType,
    );
    const replace = () => play([4, 1, RETIRED, true]);
    const answer = replace();
    const fresh = snapshot().record;
    expect(stored(meeting).matchUpStatus).toBe(TO_BE_PLAYED);
    restart();
    play([4, 2]);
    award();
    expect(stored(meeting).matchUpStatus).toBe(DEFAULTED);
    const check = watch();
    expect(replace()).toStrictEqual(answer);
    check(last.matchUpId, meeting);
    expect(snapshot().record).toStrictEqual(fresh);
  });

  it(`${eventType} a withdrawn award stays withdrawn through a clear and later arrivals`, () => {
    const { restart, play, enter, award, meeting, last } = start(
      {
        nonRandom: 740034,
        drawType: FIRST_ROUND_LOSER_CONSOLATION,
        drawSize: 16,
        doubleExitPropagateBye: true,
        first: [],
        award: [1, WALKOVER],
        last: [6, 2, WALKOVER, true],
      },
      eventType,
    );
    const empty = snapshot();
    const replace = () => play([6, 2, undefined, true]);
    const first = () => play([5, 2, WALKOVER, false]);
    const arrive = () => play([6, 2, WALKOVER, true]);
    const answer = replace();
    const swapped = snapshot().record;
    restart();
    first();
    const pending = snapshot().record;
    const arrived = arrive();
    const fresh = snapshot().record;
    restart();
    arrive();
    first();
    expect(snapshot().record).toStrictEqual(fresh);
    restart();
    play([6, 1, RETIRED, true]);
    award();
    const check = watch();
    expect(replace()).toStrictEqual(answer);
    check(last.matchUpId, meeting);
    expect(snapshot().record).toStrictEqual(swapped);
    enter(last.matchUpId, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, false);
    expectRestored(empty);
    first();
    expect(snapshot().record).toStrictEqual(pending);
    expect(arrive()).toStrictEqual(arrived);
    expect(snapshot().record).toStrictEqual(fresh);
    expect(stored(meeting)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
    check(last.matchUpId, meeting);
  });

  it.each([
    {
      nonRandom: 740038,
      drawType: CURTIS_CONSOLATION,
      drawSize: 8,
      participantsCount: 7,
      position: 2,
      side: 1,
      carry: undefined,
    },
    { nonRandom: 740099, drawType: COMPASS, drawSize: 16, participantsCount: 12, position: 7, side: 2, carry: true },
  ] as const)(`${eventType} repeating an award retains its linked BYE in $drawType`, (history) => {
    const { side, position, carry } = history;
    const { restart, find, enter, meeting, last } = start(
      {
        ...history,
        doubleExitPropagateBye: true,
        first: [],
        award: [1, DEFAULTED],
        last: [Math.ceil(position / 2), side, WALKOVER, carry, 2],
      },
      eventType,
    );
    const close = () => enter(find(position).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, false);
    close();
    const fresh = snapshot().record;
    expect(stored(meeting).matchUpStatus).toBe('BYE');
    expect(stored(last.matchUpId)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: side });
    restart();
    close();
    const check = watch();
    expect(enter(last.matchUpId, { matchUpStatus: WALKOVER, winningSide: side }, carry)).toStrictEqual({
      success: true,
      context: {},
    });
    check(last.matchUpId);
    expect(snapshot().record).toStrictEqual(fresh);
  });

  it(`${eventType} only the played match beyond a double exit holds a correction`, () => {
    const { play, enter, award, meeting, last, policyDefinitions } = start(
      {
        nonRandom: 740127,
        drawType: FEED_IN_CHAMPIONSHIP,
        drawSize: 8,
        participantsCount: 6,
        first: [],
        award: [1, WALKOVER],
        last: [2, 2, WALKOVER, true, 2],
      },
      eventType,
    );
    play([3, 1, WALKOVER, true]);
    play([2, 2, undefined, false]);
    award();
    play([2, 2, WALKOVER, true, 2]);
    play([1, 2, DEFAULTED, undefined, 2]);
    play([1, 2, WALKOVER, undefined, 3]);
    const advance = stored(meeting).winnerMatchUpId!;
    const blockingMatchUpId = stored(advance).winnerMatchUpId!;
    enter(blockingMatchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, true);
    expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(stored(advance).matchUpStatus).toBe(WALKOVER);
    const before = structuredClone(storedRecord());
    const changed = vi.fn();
    deleteNotices();
    setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: changed, [MODIFY_MATCHUP]: changed } });
    const record = vi.spyOn(recording, 'recordWholeCall');
    const result = engine.setMatchUpStatus({
      drawId,
      policyDefinitions,
      matchUpId: last.matchUpId,
      outcome: { winningSide: 2 },
      propagateExitStatus: true,
    });
    expect(result.error?.code).toBe('ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME');
    expect(result.context).toStrictEqual({ blockingMatchUpId, currentMatchUpStatus: WALKOVER });
    expect(changed).not.toHaveBeenCalled();
    expect(storedRecord()).toStrictEqual(before);
    expect(record).not.toHaveBeenCalled();
  });
}

for (const eventType of [SINGLES, DOUBLES] as const) {
  it.each([WALKOVER, DEFAULTED] as const)(
    `${eventType} a carried correction keeps the earlier %s and follows its new double label`,
    (local) => {
      const { restart, play, award, meeting, last } = start(
        {
          drawType: DOUBLE_ELIMINATION,
          drawSize: 8,
          nonRandom: 740102,
          first: [],
          award: [1, local, true],
          last: [1, 2, WALKOVER, true],
        },
        eventType,
      );
      const enter = (status: MatchUpStatusUnion) => play([1, 2, status, true]);
      function fresh(status: MatchUpStatusUnion) {
        restart();
        play([2, 1, RETIRED, true]);
        award();
        const answer = enter(status);
        return { answer, record: snapshot().record };
      }
      const expected = fresh(DEFAULTED);
      const next = stored(meeting).winnerMatchUpId!;
      expect(stored(meeting).matchUpStatus).toBe(local === DEFAULTED ? DOUBLE_DEFAULT : DOUBLE_WALKOVER);
      expect(stored(next).matchUpStatus).toBe(local);
      const initial = fresh(WALKOVER);
      const check = watch();
      expect(enter(DEFAULTED)).toStrictEqual(expected.answer);
      check(last.matchUpId, meeting, ...(local === DEFAULTED ? [next] : []));
      expect(snapshot().record).toStrictEqual(expected.record);
      expect(enter(WALKOVER)).toStrictEqual(initial.answer);
      expect(snapshot().record).toStrictEqual(initial.record);
    },
  );

  it(`${eventType} a saved double with one receipt has no second label to infer`, () => {
    const { play, award, meeting, last } = start(
      {
        drawType: DOUBLE_ELIMINATION,
        drawSize: 8,
        nonRandom: 740102,
        first: [],
        award: [1, DEFAULTED, true],
        last: [1, 2, WALKOVER, true],
      },
      eventType,
    );
    play([2, 1, RETIRED, true]);
    award();
    play([1, 2, WALKOVER, true]);
    // Reopen a copy with the one receipt available in earlier saves.
    const saved = structuredClone(storedRecord());
    const receiver = saved
      .events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === meeting)!;
    const receipts = receiver.sideExitProvenance!;
    const key = Object.keys(receipts).find((k) => receipts[k].sourceMatchUpId === last.matchUpId)!;
    receiver.sideExitProvenance = { [key]: receipts[key] };
    expect(engine.setState(saved).success).toBe(true);
    const next = stored(meeting).winnerMatchUpId!;
    const before = structuredClone(stored(next));
    const check = watch();
    expect(play([1, 2, DEFAULTED, true])).toStrictEqual({ success: true });
    check(last.matchUpId, meeting);
    expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(stored(meeting).sideExitProvenance).toStrictEqual({
      [key]: { sourceMatchUpId: last.matchUpId, matchUpStatus: DEFAULTED, previousMatchUpStatus: DEFAULTED },
    });
    expect(stored(next)).toStrictEqual(before);
  });

  it(`${eventType} a walkover entered here stands when the same player's carry changes`, () => {
    const { restart, play, award, enter, meeting, last, structureId, find } = start(
      {
        drawType: MODIFIED_FEED_IN_CHAMPIONSHIP,
        drawSize: 8,
        nonRandom: 740025,
        doubleExitPropagateBye: true,
        first: [],
        award: [2, WALKOVER, true],
        last: [1, 1, WALKOVER, true],
      },
      eventType,
    );
    const carry = () => play([1, 1, WALKOVER, true]);
    const plain = () => play([1, 1, undefined, true]);
    const arrive = () => play([2, 1, undefined, false]);
    const key = JSON.stringify(['loser', structureId, last.matchUpId]);
    const receipt = (sourceMatchUpId: string) => ({
      [key]: { sourceMatchUpId, matchUpStatus: WALKOVER, previousMatchUpStatus: WALKOVER },
    });
    plain();
    award();
    const plainRecord = snapshot().record;
    expect(stored(meeting)).not.toHaveProperty('winningSide');
    expect(stored(meeting).sideExitProvenance).toStrictEqual(receipt(meeting));
    restart();
    const carriedAnswer = carry();
    const carried = snapshot().record;
    expect(stored(meeting).sideExitProvenance).toStrictEqual(receipt(last.matchUpId));
    const checkEntry = watch();
    expect(award()).toStrictEqual({ success: true, context: {} });
    checkEntry(meeting);
    const both = snapshot().record;
    expect(stored(meeting)).not.toHaveProperty('winningSide');
    expect(stored(meeting).sideExitProvenance).toStrictEqual(receipt(meeting));
    const arrivedAnswer = arrive();
    const together = snapshot().record;
    expect(stored(meeting).winningSide).toBe(2);
    function earlier() {
      restart();
      play([1, 1, DEFAULTED, false]);
      award();
      expect(carry()).toStrictEqual(carriedAnswer);
      expect(snapshot().record).toStrictEqual(both);
    }
    earlier();
    plain();
    expect(snapshot().record).toStrictEqual(plainRecord);
    earlier();
    const checkClear = watch();
    enter(meeting, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, false);
    checkClear(meeting);
    expect(stored(meeting).matchUpStatus).toBe(TO_BE_PLAYED);
    for (const key of ['score', 'winningSide', 'sideExitProvenance']) expect(stored(meeting)).not.toHaveProperty(key);
    expect(stored(last.matchUpId).matchUpStatus).toBe(WALKOVER);
    carry();
    expect(snapshot().record).toStrictEqual(carried);
    earlier();
    const check = watch();
    expect(arrive()).toStrictEqual(arrivedAnswer);
    check(find(2).matchUpId, meeting);
    expect(snapshot().record).toStrictEqual(together);
  });
}

it.each([SINGLES, DOUBLES] as const)('%s changing a scored win keeps the other loss in a play-off', (eventType) => {
  const { play, restart, find, award, enter, meeting, last } = start(
    {
      drawType: CURTIS_CONSOLATION,
      nonRandom: 740088,
      drawSize: 8,
      first: [],
      award: [1, WALKOVER, true],
      last: [2, 1, WALKOVER, true, 2],
    },
    eventType,
  );
  const first = () => {
    play([4, 2]);
    play([3, 1, DEFAULTED, false]);
  };
  function meet() {
    play([2, 1, WALKOVER, true]);
    play([1, 1, WALKOVER, true, 2]);
    award();
    play([1, 2, WALKOVER, true]);
    expect(stored(meeting).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(
      Object.values(stored(meeting).sideExitProvenance!)
        .map((r) => r.sourceMatchUpId)
        .sort(),
    ).toEqual([find(1, 2).matchUpId, meeting].sort());
    play([1, 1, RETIRED, undefined, 3]);
  }
  first();
  play([2, 1, WALKOVER, false, 2]);
  meet();
  const fresh = snapshot().record;
  restart();
  first();
  const { outcome } = mocks.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
  enter(last.matchUpId, outcome!);
  meet();
  expect(stored(last.matchUpId).score?.sets).toHaveLength(2);
  const check = watch();
  expect(play([2, 1, WALKOVER, true, 2])).toStrictEqual({ success: true });
  check(last.matchUpId);
  expect(snapshot().record).toStrictEqual(fresh);
});

const pastBye: History = {
  nonRandom: 740037,
  drawType: FEED_IN_CHAMPIONSHIP,
  drawSize: 8,
  participantsCount: 7,
  first: [],
  award: [1, WALKOVER, false],
  last: [2, 1, DEFAULTED, true],
};

it.each([SINGLES, DOUBLES] as const)('%s an unopposed loss through a BYE leaves with its player', (eventType) => {
  const { restart, play, enter, meeting: bye, last } = start(pastBye, eventType);
  const receiver = stored(bye).winnerMatchUpId!;
  const replace = () => play(pastBye.last);
  const answer = replace();
  expect(stored(receiver)).not.toHaveProperty('winningSide');
  expect(stored(receiver).matchUpStatus).toBe(DEFAULTED);
  const fresh = snapshot().record;
  restart();
  play([2, 2, undefined, false]);
  enter(receiver, { winningSide: 1, matchUpStatus: WALKOVER }, false);
  const check = watch();
  expect(replace()).toStrictEqual(answer);
  check(last.matchUpId, bye, receiver);
  expect(snapshot().record).toStrictEqual(fresh);

  restart();
  play([2, 2, undefined, false]);
  enter(receiver, { winningSide: 1, matchUpStatus: WALKOVER }, false);
  const changes = watch();
  const notes = 'Replaced the award';
  const { stack: _stack, ...noted } = engine.setMatchUpStatus({
    drawId,
    matchUpId: last.matchUpId,
    outcome: { winningSide: 1, matchUpStatus: DEFAULTED },
    propagateExitStatus: true,
    notes,
  });
  expect(noted).toStrictEqual(answer);
  changes(last.matchUpId, bye, receiver);
  const after = snapshot();
  const source = after.entities.get('match ' + last.matchUpId)!.content;
  expect(source).toHaveProperty('notes', notes);
  if ('notes' in source) delete source.notes;
  expect(after.record).toStrictEqual(fresh);
});

it.each([SINGLES, DOUBLES] as const)('%s checks the schedule before replacing a winner past a BYE', (eventType) => {
  const { restart, play, enter, meeting: bye, last } = start(pastBye, eventType);
  const receiver = stored(bye).winnerMatchUpId!;
  const answer = play(pastBye.last);
  const fresh = snapshot().record;
  restart();
  play([2, 2, undefined, false]);
  enter(receiver, { winningSide: 1, matchUpStatus: WALKOVER }, false);
  const request = {
    drawId,
    matchUpId: last.matchUpId,
    outcome: { winningSide: 1, matchUpStatus: DEFAULTED },
    propagateExitStatus: true,
  };
  const before = structuredClone(storedRecord());
  const notice = vi.fn();
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice, [MODIFY_DRAW_DEFINITION]: notice } });
  const writer = vi.spyOn(legacy, 'setMatchUpState');
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const refused = engine.setMatchUpStatus({ ...request, schedule: { scheduledDate: 'not-a-date' } });
  expect(refused).toMatchObject({
    error: { code: 'ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME' },
    info: 'a result recorded downstream fixes whether this outcome is an exit or a played result',
    context: { currentMatchUpStatus: 'COMPLETED', blockingMatchUpId: receiver, matchUpStatus: DEFAULTED },
    stack: ['setMatchUpStatus'],
  });
  expect(storedRecord()).toStrictEqual(before);
  expect(notice).not.toHaveBeenCalled();
  expect(recorder).not.toHaveBeenCalled();

  const changes = watch();
  const { stack, ...accepted } = engine.setMatchUpStatus({ ...request, schedule: { startTime: '10:00' } });
  expect(stack).toEqual(['setMatchUpStatus']);
  expect(accepted).toStrictEqual(answer);
  changes(last.matchUpId, bye, receiver);
  expect(writer).not.toHaveBeenCalled();
  const after = snapshot();
  const source = after.entities.get('match ' + last.matchUpId)!.content as MatchUp;
  expect(source.timeItems).toEqual([expect.objectContaining({ itemType: 'SCHEDULE.TIME.START', itemValue: '10:00' })]);
  delete source.timeItems;
  expect(after.record).toStrictEqual(fresh);
});

it.each([
  [SINGLES, WALKOVER],
  [DOUBLES, WALKOVER],
  [SINGLES, DEFAULTED],
  [DOUBLES, DEFAULTED],
] as const)(
  'keeps a %s carried loss and its repeat independent of notes and times under %s',
  (eventType, matchUpStatus) => {
    const { restart, find, policyDefinitions } = start(histories[0], eventType);
    const opening = find(3);
    const receiver = opening.loserMatchUpId!;
    const write = (matchUpId: string, winningSide: number, extra: object = {}) =>
      engine.setMatchUpStatus({
        drawId,
        matchUpId,
        policyDefinitions,
        propagateExitStatus: true,
        outcome: { winningSide, matchUpStatus },
        ...extra,
      });
    const play = (repeat: boolean, extra: { notes?: string; schedule?: { startTime: string } }) => {
      restart();
      expect(write(opening.matchUpId, 2, { notes: 'Earlier' }).success).toBe(true);
      expect(stored(receiver).matchUpStatus).toBe(matchUpStatus);
      expect(stored(receiver).winningSide).toBeUndefined();
      const id = repeat ? opening.matchUpId : receiver;
      const writer = vi.spyOn(legacy, 'setMatchUpState');
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      const result = write(id, 2, extra);
      expect(result.success, JSON.stringify({ repeat, extra, result })).toBe(true);
      expect(writer).not.toHaveBeenCalled();
      expect(recorder).not.toHaveBeenCalled();
      writer.mockRestore();
      recorder.mockRestore();
      const { record, entities } = snapshot();
      const addressed = entities.get('match ' + id)!.content as MatchUp;
      if (extra.notes) {
        expect(addressed.notes).toBe(extra.notes);
        if (repeat) addressed.notes = 'Earlier';
        else delete addressed.notes;
      }
      if (extra.schedule) {
        expect(addressed.timeItems).toContainEqual(
          expect.objectContaining({ itemType: 'SCHEDULE.TIME.START', itemValue: extra.schedule.startTime }),
        );
        delete addressed.timeItems;
      }
      return { record, result };
    };
    for (const repeat of [true, false]) {
      const expected = play(repeat, {});
      for (const extra of [
        { notes: 'Recorded loss' },
        { notes: '' },
        { schedule: { startTime: '09:00' } },
        { notes: 'Rechecked', schedule: { startTime: '09:00' } },
      ]) {
        expect(play(repeat, extra)).toStrictEqual(expected);
      }
    }
  },
);
