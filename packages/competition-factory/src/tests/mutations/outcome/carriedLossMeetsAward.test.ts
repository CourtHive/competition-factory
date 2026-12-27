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
  CURTIS_CONSOLATION,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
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
  replaceBeforeArrival?: boolean;
};
const histories: History[] = [
  {
    nonRandom: 740034,
    drawType: FIRST_ROUND_LOSER_CONSOLATION,
    drawSize: 16,
    doubleExitPropagateBye: true,
    first: [[5, 2, WALKOVER, false]],
    award: [1, WALKOVER],
    last: [6, 2, WALKOVER, true],
    replaceBeforeArrival: true,
  },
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
  return { restart, play, award, enter, meeting, last, structureId: main.structureId };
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
    const { restart, play, award, enter, meeting, last, structureId } = start(history, eventType);
    const { first, last: arrival, replaceBeforeArrival } = history;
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
    if (replaceBeforeArrival) {
      enter(last.matchUpId, { winningSide: 1, matchUpStatus: RETIRED }, true);
      award();
      enter(last.matchUpId, { winningSide: 2 }, true);
      enter(last.matchUpId, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, false);
      expect(stored(meeting)).not.toHaveProperty('winningSide');
    }
    first.forEach(play);
    if (!replaceBeforeArrival) award();
    expect(stored(meeting).matchUpStatus).toBe(history.award[1]);
    expect(stored(meeting)).not.toHaveProperty('sideExitProvenance');
    const check = watch();
    expect(play(arrival)).toStrictEqual({ success: true, context: {} });
    check(last.matchUpId, meeting, stored(meeting).winnerMatchUpId!);
    const record = snapshot();
    const match = record.entities.get('match ' + meeting)!.content as MatchUp;
    expect(match).not.toHaveProperty('winningSide');
    expect(match.sideExitProvenance).toStrictEqual({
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
