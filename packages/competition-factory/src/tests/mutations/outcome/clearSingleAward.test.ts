import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { usePreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { draw, drawId, expectBlockedClear, expectRestored, frozenInstant, snapshot, stored } from './clearRecord';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { POLICY_TYPE_PROGRESSION, POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP } from '@Constants/topicConstants';
import { CANNOT_CHANGE_OUTCOME } from '@Constants/errorConditionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import type { MockDrawProfile } from '@Types/mocksTypes';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

const draws = [FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP] as const;
const forms: MatchUpOutcome[] = [
  { matchUpStatus: TO_BE_PLAYED },
  { matchUpStatus: TO_BE_PLAYED, score: undefined },
  { matchUpStatus: TO_BE_PLAYED, winningSide: undefined },
  { matchUpStatus: TO_BE_PLAYED, score: undefined, winningSide: undefined },
  { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } },
  { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
];
const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const played: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 6, side2Score: 3, winningSide: 1 })) },
};
const opposite: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 2,
  score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 3, side2Score: 6, winningSide: 2 })) },
};
const live: MatchUpOutcome = { matchUpStatus: IN_PROGRESS, score: partial };
const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: 1 };
const retirement: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 1, score: partial };
const exits: { exit: MatchUpOutcome; pending: string; carry: boolean }[] = [
  { exit: walkover, pending: WALKOVER, carry: false },
  { exit: { matchUpStatus: DEFAULTED, winningSide: 1 }, pending: DEFAULTED, carry: false },
  { exit: retirement, pending: TO_BE_PLAYED, carry: false },
  { exit: retirement, pending: WALKOVER, carry: true },
];

function prepare(
  drawType: MockDrawProfile['drawType'],
  team = false,
  drawSize = 8,
  participantsCount?: number,
  valueGoal = 2,
) {
  const tieFormat: MockDrawProfile['tieFormat'] = {
    winCriteria: { valueGoal },
    collectionDefinitions: [
      {
        collectionName: 'Singles',
        collectionId: 'singles',
        matchUpType: SINGLES,
        matchUpFormat: 'SET3-S:6/TB7',
        matchUpCount: 2 * valueGoal - 1,
        matchUpValue: 1,
      },
    ],
  };
  const profile = team ? { eventType: TEAM, tieFormat, ...(participantsCount && { participantsCount }) } : {};
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType, drawSize, ...profile }],
      setState: true,
      nonRandom: 1,
    }).success,
  ).toBe(true);
  if (team) {
    const policyDefinitions = { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } };
    expect(engine.attachPolicies({ policyDefinitions }).success).toBe(true);
  }
}

const opening = (position: number) =>
  defined(matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === 1 && m.roundPosition === position));
const receiver = () => stored(defined(opening(2).loserMatchUpId));
const request = (matchUpId: string, outcome: MatchUpOutcome) =>
  playFixtureResult({ drawId, matchUpId, propagateExitStatus: true, outcome: structuredClone(outcome) });
const write = (id: string, outcome: MatchUpOutcome) => {
  const result = request(id, outcome);
  expect(result.success, JSON.stringify(result.error)).toBe(true);
};
const offered = (matchUpId: string) =>
  !!engine.matchUpActions({ drawId, matchUpId }).validActions?.some((action) => action.type === CLEAR_SCORE);

// Each side of West arrives from a different East match. When West awards
// the match to the second arrival, its other side travels to South.
function carry(drawType: typeof COMPASS | typeof OLYMPIC, which: string, drawSize = 8) {
  const team = which !== 'singles';
  const line = which === 'deciding line';
  prepare(drawType, team, drawSize);
  const origin = opening(1).matchUpId;
  const dual = opening(2).matchUpId;
  const [first, second] = opening(2).tieMatchUps?.map((m) => m.matchUpId) ?? [];
  const id = line ? second : dual;
  const enter = (matchUpId: string) => {
    if (!team) return write(matchUpId, played);
    for (const m of defined(stored(matchUpId).tieMatchUps).slice(0, 2)) write(m.matchUpId, played);
  };
  const south = () => stored(defined(receiver().loserMatchUpId));
  return { origin, dual, id, enter, first, second, line, team, south };
}

// Each form starts with the very same record. Preserve absent keys and explicit undefined.
function forEachClear(check: (outcome: MatchUpOutcome) => void) {
  const before = structuredClone(storedRecord());
  for (const form of forms) {
    expect(engine.setState(structuredClone(before), false).success).toBe(true);
    check(form);
  }
}

// A dual clear also writes each decided line. Check the stored lines and their individual notifications.
function checkLineClears(first: string, second: string, clear: () => void) {
  const notified = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
  try {
    clear();
  } finally {
    setSubscriptions({ subscriptions: {} });
  }
  const items = notified.mock.calls.flatMap(([batch]) => batch);
  for (const matchUpId of [first, second]) {
    const line = stored(matchUpId);
    expect(line.matchUpStatus).toBe(TO_BE_PLAYED);
    for (const key of ['winningSide', 'score', 'orderOfFinish']) expect(Object.hasOwn(line, key)).toBe(false);
    expect(line.schedule?.scoredTime).toBeUndefined();
    expect(items.filter(({ matchUp }) => matchUp?.matchUpId === matchUpId)).toHaveLength(1);
  }
}

function repeat(id: string, before: ReturnType<typeof storedRecord>, form: MatchUpOutcome) {
  expect(engine.setState(structuredClone(before), false).success).toBe(true);
  expect(offered(id)).toBe(false);
  const previous = stored(id).updatedAt;
  const modified = vi.fn();
  const announced = vi.fn();
  setSubscriptions({ subscriptions: { [MODIFY_DRAW_DEFINITION]: announced, [MODIFY_MATCHUP]: modified } });
  let result: ReturnType<typeof request>;
  try {
    result = request(id, form);
    expect(result.success).toBe(true);
    expect(result.error).toBeUndefined();
  } finally {
    setSubscriptions({ subscriptions: {} });
  }
  expect(announced).toHaveBeenCalledTimes(1);
  expect(modified).toHaveBeenCalledTimes(1);
  expect(modified.mock.calls[0][0]).toMatchObject([{ matchUp: { matchUpId: id } }]);
  expect(offered(id)).toBe(false);
  const cleared = stored(id);
  expect(cleared.updatedAt).not.toBe(previous);
  expect(Object.hasOwn(cleared, 'score')).toBe(false);
  expect(Object.hasOwn(cleared, 'matchUpStatusCodes')).toBe(false);
  return { result, cleared: structuredClone(cleared) };
}

afterEach(() => {
  engine.reset();
  vi.restoreAllMocks();
  setClock();
});

it.each([1, 2] as const)('changes the team advancing from semifinal %i by correcting the deciding line', (position) => {
  setClock(frozenInstant);
  prepare(SINGLE_ELIMINATION, true, 4);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const source = opening(position);
  const final = defined(source.winnerMatchUpId);
  const [first, second, last] = defined(source.tieMatchUps).map((m) => m.matchUpId);
  write(opening(3 - position).matchUpId, { winningSide: 1 });
  write(first, played);
  write(second, opposite);
  const undecided = structuredClone(storedRecord());
  write(last, opposite);
  const fresh = snapshot();
  const finalists = structuredClone(defined(stored(final).sides));

  expect(engine.setState(undecided, false).success).toBe(true);
  write(last, played);
  expect(stored(source.matchUpId).winningSide).toBe(1);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  write(last, opposite);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId).winningSide).toBe(2);
  expect(stored(source.matchUpId).score?.scoreStringSide1).toBe('1-2');
  expect(stored(final).drawPositions).toEqual(position === 1 ? [2, 3] : [1, 4]);
  expect(stored(final).sides).toStrictEqual(finalists);
  expectRestored(fresh);
});

it('clearing an empty line keeps the team double walkover until the exit is cleared', () => {
  setClock(frozenInstant);
  prepare(SINGLE_ELIMINATION, true, 4);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const source = opening(1);
  const [empty, second, last] = defined(source.tieMatchUps).map((m) => m.matchUpId);
  const final = defined(source.winnerMatchUpId);
  write(second, walkover);
  write(last, walkover);
  const decided = structuredClone(storedRecord());
  write(source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(final).matchUpStatus).toBe(WALKOVER);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const calledOff = snapshot();
  write(empty, forms[0]);
  expect(stored(source.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(stored(source.matchUpId).winningSide).toBeUndefined();
  expect(stored(final).matchUpStatus).toBe(WALKOVER);
  expectRestored(calledOff);
  write(empty, played);
  expect(stored(source.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
  write(source.matchUpId, forms[0]);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source.matchUpId).winningSide).toBe(1);
  expect(stored(final).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(final).drawPositions).toEqual([1]);
  expect(stored(final).sideExitProvenance).toBeUndefined();
  const reopened = snapshot();
  expect(engine.setState(decided, false).success).toBe(true);
  write(empty, played);
  expectRestored(reopened);
});

it.each([5, 6, 7])(
  'clearing the double exit over a deciding line frees the seat beyond its BYE with %i of 8 teams',
  (teams) => {
    setClock(frozenInstant);
    prepare(FIRST_MATCH_LOSER_CONSOLATION, true, 8, teams);
    const source = defined([1, 2, 3, 4].map(opening).find((m) => m.matchUpStatus !== BYE));
    const [first, second] = defined(source.tieMatchUps).map((line) => line.matchUpId);
    const policyDefinitions = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } };
    const final = () => {
      const matches = defined(matchUpsOf(draw().structures?.find((s) => s.structureName === 'Consolation')));
      return defined(matches.find((m) => m.roundNumber === 3));
    };
    write(first, played);
    const base = structuredClone(storedRecord());
    write(second, played);
    const seats = structuredClone(final().drawPositions?.filter(Boolean) ?? []);
    const fresh = snapshot();

    expect(engine.setState(base, false).success).toBe(true);
    const outcome = { matchUpStatus: DOUBLE_WALKOVER };
    expect(engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome, policyDefinitions }).success).toBe(
      true,
    );
    expect(final().matchUpStatus).toBe(WALKOVER);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const line = structuredClone(played);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: second, outcome: line, policyDefinitions }).success).toBe(true);
    expect(stored(source.matchUpId).matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(
      engine.setMatchUpStatus({ drawId, matchUpId: source.matchUpId, outcome: forms[0], policyDefinitions }).success,
    ).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(source.matchUpId).winningSide).toBe(1);
    expect(final().matchUpStatus).toBe(TO_BE_PLAYED);
    expect(final().drawPositions?.filter(Boolean) ?? []).toStrictEqual(seats);
    expectRestored(fresh);
  },
);

it('keeps the finishing order when the first of three wins is corrected in place', () => {
  setClock(frozenInstant);
  prepare(SINGLE_ELIMINATION, true, 4, 4, 3);
  const dual = opening(1);
  const [first, second, third] = defined(dual.tieMatchUps).map((line) => line.matchUpId);
  const initial = structuredClone(storedRecord());
  write(first, opposite);
  write(second, played);
  write(third, played);
  const fresh = snapshot();

  expect(engine.setState(initial, false).success).toBe(true);
  for (const id of [first, second, third]) write(id, played);
  expect(stored(dual.matchUpId).winningSide).toBe(1);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  write(first, opposite);
  expect(recorder).not.toHaveBeenCalled();
  expect([first, second, third].map((id) => stored(id).orderOfFinish)).toEqual([1, 2, 3]);
  expect(stored(dual.matchUpId).score?.scoreStringSide1).toBe('2-1');
  expectRestored(fresh);
});

it('returns a one-line dual to its unplayed state when its only result is cleared', () => {
  setClock(frozenInstant);
  prepare(SINGLE_ELIMINATION, true, 4, 4, 1);
  const dual = opening(1);
  const id = defined(dual.tieMatchUps?.[0]).matchUpId;
  const fresh = snapshot();
  write(id, played);
  expect(stored(dual.matchUpId).winningSide).toBe(1);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  write(id, forms[4]);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(dual.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.hasOwn(stored(dual.matchUpId), 'score')).toBe(false);
  expectRestored(fresh);
});

it('withdraws one of two automatic walkovers without losing the other team’s exit', () => {
  prepare(FEED_IN_CHAMPIONSHIP, true, 8, 5);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  const source = opening(2);
  const other = defined(opening(4).winnerMatchUpId);
  const target = defined(receiver().winnerMatchUpId);
  write(other, { matchUpStatus: WALKOVER, winningSide: 2 });
  const pending = structuredClone(stored(target));
  expect(pending.matchUpStatus).toBe(WALKOVER);
  expect(pending.winningSide).toBeUndefined();
  write(defined(source.tieMatchUps?.[0]).matchUpId, played);
  write(source.matchUpId, { winningSide: 1 });
  const standing = structuredClone(stored(target));
  write(source.matchUpId, walkover);
  expect(stored(target).matchUpStatus).toBe(DOUBLE_WALKOVER);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      outcome: forms[4],
      propagateExitStatus: false,
    }).success,
  ).toBe(true);
  expect(whole).not.toHaveBeenCalled();
  expect(stored(target).matchUpStatus).toBe(WALKOVER);
  expect(stored(target).winningSide).toBe(standing.winningSide);
  expect(stored(target).sideExitProvenance).toStrictEqual(standing.sideExitProvenance);
  expect(stored(target).sides).toStrictEqual(standing.sides);
  expect(stored(defined(standing.winnerMatchUpId)).matchUpStatus).toBe(TO_BE_PLAYED);
});

describe.each([COMPASS, OLYMPIC, FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP] as const)(
  'a pending TEAM exit in %s',
  (drawType) => {
    it.each(['dual', 'deciding line'])('ends when the %s confirms the winner by play', (which) => {
      setClock(frozenInstant);
      prepare(drawType, true);
      expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
      const source = opening(1);
      const landing = defined(source.loserMatchUpId);
      const [first, second] = defined(source.tieMatchUps);
      const line = which === 'deciding line';
      const initial = structuredClone(storedRecord());
      const finish = () => {
        if (line) write(first.matchUpId, played);
        const result = playFixtureResult({
          drawId,
          matchUpId: line ? second.matchUpId : source.matchUpId,
          outcome: line ? structuredClone(played) : { winningSide: 1 },
        });
        expect(result.success, JSON.stringify(result.error)).toBe(true);
      };
      finish();
      const fresh = snapshot();
      expect(engine.setState(initial, false).success).toBe(true);
      write(source.matchUpId, walkover);
      expect(stored(landing).matchUpStatus).toBe(WALKOVER);
      expect(stored(landing).winningSide).toBeUndefined();
      const whole = vi.spyOn(recording, 'recordWholeCall');
      finish();
      if (line) write(source.matchUpId, forms[0]);
      expect(whole).not.toHaveBeenCalled();
      expect(stored(landing).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(stored(landing).sideExitProvenance).toBeUndefined();
      expectRestored(fresh);
    });
  },
);

describe.each([COMPASS, OLYMPIC] as const)('a team crosses two loser links in %s', (drawType) => {
  beforeEach(() => setClock(frozenInstant));

  it.each(['clear', 'empty score', 'correct'])('reopens a dual on a line %s and retains the other result', (action) => {
    const { first, second, dual, origin } = carry(drawType, 'deciding line');
    write(origin, action === 'clear' ? walkover : { winningSide: 1 });
    const initial = structuredClone(storedRecord());
    // Replay just the standing lines. Clearing the earlier one renumbers its sibling.
    if (action === 'correct') write(first, played);
    write(second, action === 'correct' ? opposite : played);
    const fresh = snapshot();

    expect(engine.setState(initial, false).success).toBe(true);
    write(first, played);
    write(second, played);
    expect(stored(dual).winningSide).toBe(1);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const notified = vi.fn();
    setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notified } });
    try {
      if (action === 'clear') write(first, forms[4]);
      else if (action === 'empty score') write(first, { score: { scoreStringSide1: '', scoreStringSide2: '' } });
      else write(second, opposite);
    } finally {
      setSubscriptions({ subscriptions: {} });
    }
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(dual).winningSide).toBeUndefined();
    expect(stored(dual).matchUpStatus).toBe(IN_PROGRESS);
    expect(stored(dual).score?.scoreStringSide1).toBe(action === 'correct' ? '1-1' : '1-0');
    const notices = notified.mock.calls.flatMap(([batch]) => batch).map(({ matchUp }) => matchUp.matchUpId);
    expect(notices).toEqual(expect.arrayContaining([dual, second]));
    if (action !== 'correct') {
      expect(Object.hasOwn(stored(first), 'score')).toBe(false);
      expect(notices).toContain(first);
      expect(stored(second).orderOfFinish).toBe(1);
    }
    expectRestored(fresh);
  });

  it('switches both team assignments and the line-up crossing the loser link', () => {
    const { dual, first, second, origin } = carry(drawType, 'deciding line');
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const last = defined(opening(2).tieMatchUps?.[2]).matchUpId;
    write(origin, { winningSide: 1 });
    write(first, played);
    write(second, opposite);
    const before = structuredClone(storedRecord());
    write(last, opposite);
    const fresh = snapshot();
    const west = structuredClone(defined(receiver().sides));
    const next = defined(opening(2).winnerMatchUpId);
    const east = structuredClone(defined(stored(next).sides));

    expect(engine.setState(before, false).success).toBe(true);
    write(last, played);
    expect(stored(dual).winningSide).toBe(1);
    expect(receiver().sides).not.toStrictEqual(west);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(last, opposite);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(dual).winningSide).toBe(2);
    expect(receiver().sides).toStrictEqual(west);
    expect(stored(next).sides).toStrictEqual(east);
    expectRestored(fresh);
  });

  it('removes the vacated position when the next dual has already been cleared', () => {
    prepare(drawType, true);
    expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    const source = opening(3).matchUpId;
    const next = defined(opening(3).winnerMatchUpId);
    write(opening(4).matchUpId, { winningSide: 2 });
    write(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
    write(next, { matchUpStatus: DEFAULTED, winningSide: 1 });
    write(next, forms[4]);
    write(opening(2).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
    const staying = structuredClone(defined(stored(next).sides?.find((s) => s.sideNumber === 2)?.lineUp));
    const whole = vi.spyOn(recording, 'recordWholeCall');
    write(source, forms[4]);
    expect(whole).not.toHaveBeenCalled();
    expect(stored(next).drawPositions).toEqual([8]);
    expect(stored(next).sides?.find((s) => s.sideNumber === 1)).toStrictEqual({ sideNumber: 1 });
    expect(stored(next).sides?.find((s) => s.sideNumber === 2)?.lineUp).toStrictEqual(staying);
  });

  it.each(['none', 'source', 'landing'])('a deciding line with a losing line-up on %s', (where) => {
    const { first, second } = carry(drawType, 'deciding line');
    if (where === 'source') {
      expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
    }
    write(first, played);
    const source = opening(2).sides?.find((s) => s.sideNumber === 2)?.lineUp;
    expect(!!source?.length).toBe(where === 'source');
    const team = defined(
      positionAssignmentsOf(draw().structures?.[0])?.find((a) => a.drawPosition === 4)?.participantId,
    );
    if (where === 'landing') {
      // A stored line-up for the incoming team can already be on its side of West.
      const generated = engine.generateLineUps({ drawId, useDefaultEventRanking: true });
      const lineUp = defined(generated.lineUps?.[team]);
      expect(lineUp.length).toBeGreaterThan(0);
      receiver().sides = [{ sideNumber: 1 }, { sideNumber: 2, lineUp }];
    }
    const landing = () => receiver().sides?.find((s) => s.sideNumber === 2);
    const expected = structuredClone(source ?? landing()?.lineUp);
    const whole = vi.spyOn(recording, 'recordWholeCall');
    write(second, played);
    expect(whole).not.toHaveBeenCalled();
    expect(opening(2).winningSide).toBe(1);
    const west = draw().structures?.find((s) => matchUpsOf(s)?.includes(receiver()));
    expect(positionAssignmentsOf(west)?.find((a) => a.drawPosition === 2)?.participantId).toBe(team);
    if (expected) expect(landing()?.lineUp).toStrictEqual(expected);
    else expect(landing()).toStrictEqual({ sideNumber: 2 });
  });

  it('retallies an independent West line when its award is withdrawn', () => {
    const { origin, dual, first, second } = carry(drawType, 'deciding line');
    const west = receiver().matchUpId;
    const rubber = defined(receiver().tieMatchUps?.[0]).matchUpId;
    write(origin, { winningSide: 1 });
    const initial = structuredClone(storedRecord());
    write(first, played);
    write(second, played);
    write(rubber, walkover);
    const fresh = snapshot();

    expect(engine.setState(initial, false).success).toBe(true);
    write(dual, walkover);
    write(first, played);
    write(rubber, walkover);
    expect(stored(west).matchUpStatus).toBe(WALKOVER);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(second, played);
    expect(stored(west).matchUpStatus).toBe(WALKOVER);
    write(dual, forms[0]);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(west).matchUpStatus).toBe(IN_PROGRESS);
    expect(stored(west).score?.scoreStringSide1).toBe('1-0');
    expect(stored(west).winningSide).toBeUndefined();
    expectRestored(fresh);
  });

  it('keeps a later East default and withdraws only the West award', () => {
    const { origin, dual } = carry(drawType, 'dual');
    const next = defined(opening(2).winnerMatchUpId);
    write(origin, { winningSide: 1 });
    const initial = structuredClone(storedRecord());
    const later: MatchUpOutcome = { winningSide: 1, matchUpStatus: DEFAULTED };
    write(dual, { winningSide: 1 });
    write(next, later);
    const fresh = snapshot();

    expect(engine.setState(initial, false).success).toBe(true);
    write(dual, walkover);
    write(next, later);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(dual, { winningSide: 1 });
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(next).matchUpStatus).toBe(DEFAULTED);
    expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
    expectRestored(fresh);
  });

  it('withdraws an automatic West award without creating team line-ups', () => {
    const { origin, dual } = carry(drawType, 'dual');
    const initial = structuredClone(storedRecord());
    write(origin, { winningSide: 1 });
    write(dual, { winningSide: 1 });
    const fresh = snapshot();

    expect(engine.setState(initial, false).success).toBe(true);
    write(dual, walkover);
    write(origin, { winningSide: 1 });
    expect(receiver().winningSide).toBe(1);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    write(dual, { winningSide: 1, matchUpStatus: COMPLETED });
    expect(recorder).not.toHaveBeenCalled();
    expectRestored(fresh);
  });

  describe.each(['dual', 'deciding line'])('entered by the %s', (which) => {
    describe.each([WALKOVER, DEFAULTED] as const)('correcting an East %s', (matchUpStatus) => {
      it.each([true, false, undefined])('withdraws the West award with propagation %s', (flag) => {
        const { origin, dual, first, id, line, south } = carry(drawType, which);
        expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
        const initial = structuredClone(storedRecord());
        const finish = () => {
          const result = playFixtureResult({
            drawId,
            matchUpId: id,
            outcome: line ? structuredClone(played) : { winningSide: 1 },
            ...(flag === undefined ? {} : { propagateExitStatus: flag }),
          });
          expect(result.success, JSON.stringify(result.error)).toBe(true);
        };
        // Only standing results in the reference draw, with the very same teams.
        if (line) write(first, played);
        write(origin, { winningSide: 1 });
        finish();
        const fresh = snapshot();

        expect(engine.setState(structuredClone(initial), false).success).toBe(true);
        write(dual, { matchUpStatus, winningSide: 1 });
        if (line) write(first, played);
        write(origin, { winningSide: 1 });
        expect(receiver().winningSide).toBe(1);
        expect(south().matchUpStatus).toBe(matchUpStatus);
        const west = structuredClone(receiver().sides?.map((side) => side.lineUp));
        const whole = vi.spyOn(recording, 'recordWholeCall');
        finish();
        if (line) write(dual, forms[0]);
        expect(whole).not.toHaveBeenCalled();
        expect(stored(dual).matchUpStatus).toBe(COMPLETED);
        expect(receiver().matchUpStatus).toBe(TO_BE_PLAYED);
        expect(receiver().sides?.map((side) => side.lineUp)).toStrictEqual(west);
        expect(south().sideExitProvenance).toBeUndefined();
        expectRestored(fresh);
      });
    });

    it('refuses before changing the line or dual once the West final has been played', () => {
      const { origin, dual, first, id, line } = carry(drawType, which);
      write(dual, walkover);
      if (line) write(first, played);
      for (const opener of [origin, opening(3).matchUpId, opening(4).matchUpId]) write(opener, { winningSide: 1 });
      const blockingMatchUpId = receiver().matchUpId;
      const final = defined(receiver().winnerMatchUpId);
      const other = stored(defined(opening(3).loserMatchUpId));
      write(other.matchUpId, { winningSide: 1 });
      write(final, { winningSide: 1 });
      const before = structuredClone(storedRecord());
      const whole = vi.spyOn(recording, 'recordWholeCall');
      const notify = vi.fn();
      setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notify, [MODIFY_DRAW_DEFINITION]: notify } });
      try {
        const result = engine.setMatchUpStatus({
          drawId,
          matchUpId: id,
          outcome: line ? structuredClone(played) : { winningSide: 1 },
          propagateExitStatus: false,
        });
        if (line) {
          expect(result.success).toBe(true);
          expect(stored(id).winningSide).toBe(1);
          expect(stored(dual).matchUpStatus).toBe(WALKOVER);
          expect(stored(final).winningSide).toBeDefined();
          expect(whole).not.toHaveBeenCalled();
          return;
        }
        expect(result.error).toEqual(CANNOT_CHANGE_OUTCOME);
        expect(result.context).toMatchObject({ blockingMatchUpId });
        expect(whole).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();
        expect(storedRecord()).toStrictEqual(before);
      } finally {
        setSubscriptions({ subscriptions: {} });
      }
    });

    it.each([WALKOVER, DEFAULTED] as const)('sends the team that lost West to South with its %s', (matchUpStatus) => {
      const { origin, dual, first, second, south } = carry(drawType, which);
      expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
      write(origin, { matchUpStatus, winningSide: 1 });
      const west = receiver();
      const source = draw().structures?.find((s) => matchUpsOf(s)?.includes(west));
      const participantId = defined(positionAssignmentsOf(source)?.find((a) => a.drawPosition === 1)?.participantId);
      const lineUp = structuredClone(defined(west.sides?.find((s) => s.sideNumber === 1)?.lineUp));
      expect(lineUp.length).toBeGreaterThan(0);
      const waiting = structuredClone(west.sideExitProvenance);
      const lines = structuredClone(south().tieMatchUps);
      if (which === 'deciding line') write(first, played);
      const whole = vi.spyOn(recording, 'recordWholeCall');
      if (which === 'deciding line') write(second, played);
      else write(dual, { winningSide: 1 });
      expect(whole).not.toHaveBeenCalled();
      expect(receiver().winningSide).toBe(2);
      expect(receiver().sideExitProvenance).toStrictEqual(waiting);

      const target = south();
      const owner = draw().structures?.find((s) => matchUpsOf(s)?.includes(target));
      expect(positionAssignmentsOf(owner)?.find((a) => a.drawPosition === 1)?.participantId).toBe(participantId);
      expect(target.sides?.find((s) => s.sideNumber === 1)?.lineUp).toStrictEqual(lineUp);
      expect(target.matchUpStatus).toBe(matchUpStatus);
      expect(target.winningSide).toBeUndefined();
      expect(target.tieMatchUps).toStrictEqual(lines);
      expect(Object.values(target.sideExitProvenance ?? {})).toStrictEqual([
        { matchUpStatus, previousMatchUpStatus: matchUpStatus, sourceMatchUpId: west.matchUpId },
      ]);
    });
  });
});

describe.each(['planner', 'previous'])('withdraw a single exit award with the %s writer', (writer) => {
  beforeEach(() => {
    setClock(frozenInstant);
    if (writer === 'previous') {
      usePreviousExitWriter();
      vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    }
  });

  describe.each(draws)('an independent loser link in %s', (drawType) => {
    describe.each([true, false])('exit first %s', (first) => {
      it.each(exits)(
        'restores $pending after $exit.matchUpStatus, carry retirement $carry',
        ({ exit, pending, carry }) => {
          prepare(drawType);
          const origin = opening(1).matchUpId;
          const other = opening(2).matchUpId;
          const fresh = structuredClone(storedRecord());
          const enterExit = () =>
            expect(
              engine.setMatchUpStatus({
                drawId,
                matchUpId: origin,
                outcome: structuredClone(exit),
                propagateRetirementAsExit: carry,
                propagateExitStatus: true,
              }).success,
            ).toBe(true);
          enterExit();
          const expected = snapshot();
          if (!first) expect(engine.setState(fresh, false).success).toBe(true);
          const pass =
            writer === 'planner' &&
            drawType === FIRST_MATCH_LOSER_CONSOLATION &&
            exit.matchUpStatus === RETIRED &&
            carry;
          const planned = pass ? vi.spyOn(recording, 'recordWholeCall') : undefined;
          write(other, played);
          if (!first) enterExit();
          if (planned) {
            expect(planned).not.toHaveBeenCalled();
            planned.mockRestore();
          }

          expect(receiver().matchUpStatus).toBe(pending);
          expect(receiver().winningSide).toBe(pending === TO_BE_PLAYED ? undefined : 2);
          expect(offered(other)).toBe(true);
          forEachClear((form) => {
            write(other, form);
            expect(Object.hasOwn(receiver(), 'winningSide')).toBe(false);
            if (pending !== TO_BE_PLAYED) {
              expect(Object.values(receiver().sideExitProvenance ?? {})).toMatchObject([
                { sourceMatchUpId: origin, matchUpStatus: pending },
              ]);
            }
            expectRestored(expected);
          });
        },
      );
    });

    it.each([live, played])('still protects $matchUpStatus beyond the award', (outcome) => {
      prepare(drawType);
      const id = opening(2).matchUpId;
      // Games on the default close the first-match feed so the awardee
      // reaches the final without any play on the Main winner branch.
      const exit: MatchUpOutcome =
        drawType === FIRST_MATCH_LOSER_CONSOLATION
          ? { matchUpStatus: DEFAULTED, winningSide: 1, score: partial }
          : walkover;
      write(opening(1).matchUpId, exit);
      for (const position of [2, 3, 4]) write(opening(position).matchUpId, played);
      expect(receiver().winningSide).toBe(2);
      write(defined(opening(3).loserMatchUpId), played);
      if (drawType === FEED_IN_CHAMPIONSHIP) write(defined(opening(3).winnerMatchUpId), played);
      const next = stored(defined(receiver().winnerMatchUpId));
      const beyond = drawType === FIRST_MATCH_LOSER_CONSOLATION ? defined(next.winnerMatchUpId) : next.matchUpId;
      write(beyond, outcome);
      expect(stored(beyond).matchUpStatus).toBe(outcome.matchUpStatus);
      expect(offered(id)).toBe(false);
      const before = structuredClone(storedRecord());
      forEachClear((form) => {
        expectBlockedClear(request(id, form), beyond);
        expect(storedRecord()).toStrictEqual(before);
      });
    });
  });

  it.each([...draws, COMPASS, OLYMPIC])('leaves a pending exit intact on a repeated clear in %s', (drawType) => {
    prepare(drawType);
    write(opening(1).matchUpId, walkover);
    const other = opening(2).matchUpId;
    expect(opening(2).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(receiver().matchUpStatus).toBe(WALKOVER);
    expect(receiver().winningSide).toBeUndefined();
    const pending = snapshot();
    forEachClear((form) => {
      write(other, form);
      expectRestored(pending);
    });
  });

  it.each([FIRST_MATCH_LOSER_CONSOLATION, COMPASS, OLYMPIC] as const)(
    'clears an empty feeder normally beside an inherited award in %s',
    (drawType) => {
      for (const matchUpStatus of [WALKOVER, DEFAULTED] as const) {
        prepare(drawType);
        const other = opening(2);
        const id = other.matchUpId;
        if (matchUpStatus === DEFAULTED) {
          other.score = { scoreStringSide1: '', scoreStringSide2: '' };
          // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
          other.matchUpStatusCodes = ['W1'];
        }
        const untouched = structuredClone(other);
        const ordinary = structuredClone(storedRecord());
        const origin = opening(1).matchUpId;
        write(origin, { matchUpStatus, winningSide: 1 });
        const target = receiver();
        expect(target.matchUpStatus).toBe(matchUpStatus);
        expect(target.winningSide).toBeUndefined();
        expect(Object.values(target.sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: origin }]);
        // An older record named the reserved position opposite the exit as the winner.
        const owner = draw().structures?.find((s) => matchUpsOf(s)?.includes(target));
        const position = defined(target.drawPositions)[1];
        const reserved = defined(positionAssignmentsOf(owner)?.find((a) => a.drawPosition === position));
        expect(reserved.participantId).toBeUndefined();
        expect(reserved.bye).toBeFalsy();
        target.winningSide = 2;
        // The archived draws with a further loser link already carry the exit there.
        if (target.loserMatchUpId) {
          write(opening(3).matchUpId, played);
          expect(receiver().winningSide).toBe(2);
          expect(stored(target.loserMatchUpId).matchUpStatus).toBe(matchUpStatus);
        }
        expect(stored(id)).toStrictEqual(untouched);
        const inherited = structuredClone(storedRecord());

        for (const form of forms) {
          const control = repeat(id, ordinary, form);
          expect(repeat(id, inherited, form)).toStrictEqual(control);
          const expected = structuredClone(inherited);
          const original = defined(expected.events?.[0]?.drawDefinitions?.[0]);
          const source = defined(original.structures?.[0]);
          const matches = defined(matchUpsOf(source));
          matches[matches.findIndex((m) => m.matchUpId === id)] = control.cleared;
          original.updatedAt = draw().updatedAt;
          source.updatedAt = defined(draw().structures?.[0]).updatedAt;
          expect(storedRecord()).toStrictEqual(expected);
        }
      }
    },
  );

  it('keeps the dual sides when scheduling a line recalculates an unplayed dual', () => {
    const { dual, first } = carry(COMPASS, 'dual');
    const schedule = { scheduledDate: '2026-05-01' };
    expect(engine.setMatchUpStatus({ drawId, matchUpId: dual, schedule }).success).toBe(true);
    const sides = structuredClone(defined(opening(2).sides));
    expect(sides).toMatchObject([
      { sideNumber: 1, drawPosition: 3, displaySideNumber: 1 },
      { sideNumber: 2, drawPosition: 4, displaySideNumber: 2 },
    ]);
    expect(engine.setMatchUpStatus({ drawId, matchUpId: first, schedule }).success).toBe(true);
    expect(opening(2).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(opening(2).sides).toStrictEqual(sides);
    write(dual, { matchUpStatus: TO_BE_PLAYED });
    expect(opening(2).sides).toStrictEqual(sides);
  });

  describe.each([COMPASS, OLYMPIC] as const)('an onward carry in %s', (drawType) => {
    it('preserves assigned line-ups on the original dual', () => {
      const { origin, dual, enter, south } = carry(drawType, 'dual');
      expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
      write(origin, walkover);
      enter(dual);
      const sides = structuredClone(defined(opening(2).sides));
      for (const side of sides) expect(side.lineUp?.length).toBeGreaterThan(0);
      const staying = structuredClone(defined(receiver().sides?.find((s) => s.sideNumber === 1)?.lineUp));
      expect(receiver().sides?.find((s) => s.sideNumber === 2)?.lineUp?.length).toBeGreaterThan(0);
      expect(offered(dual)).toBe(true);
      const recorder = writer === 'planner' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
      write(dual, { matchUpStatus: TO_BE_PLAYED });
      if (recorder) expect(recorder).not.toHaveBeenCalled();
      expect(receiver().sides?.find((s) => s.sideNumber === 1)?.lineUp).toStrictEqual(staying);
      expect(receiver().sides?.find((s) => s.sideNumber === 2)).not.toHaveProperty('lineUp');
      expect(opening(2).sides).toStrictEqual(sides);
      expect(south().sides).toBeUndefined();
    });

    it('allows a line clear that leaves the winner standing after further play', () => {
      const { origin, dual, enter, id } = carry(drawType, 'deciding line');
      write(origin, walkover);
      enter(dual);
      write(defined(opening(2).tieMatchUps)[2].matchUpId, played);
      for (const position of [3, 4]) enter(opening(position).matchUpId);
      enter(defined(opening(3).loserMatchUpId));
      const final = defined(receiver().winnerMatchUpId);
      enter(final);
      const later = structuredClone(stored(final));
      expect(offered(id)).toBe(true);
      write(id, { matchUpStatus: TO_BE_PLAYED });
      expect(opening(2).winningSide).toBe(1);
      expect(stored(final)).toStrictEqual(later);
      expect(offered(dual)).toBe(false);
    });

    describe.each(['singles', 'dual', 'deciding line'])('clearing the %s', (which) => {
      describe.each([true, false])('exit first %s', (exitFirst) => {
        it.each([WALKOVER, DEFAULTED] as const)('restores just the pending %s in West', (status) => {
          const { origin, dual, id, enter, first, second, line, team, south } = carry(drawType, which);
          const exit = { matchUpStatus: status, winningSide: 1 };
          const fresh = structuredClone(storedRecord());
          write(origin, exit);
          if (line) write(first, played);
          const expected = snapshot(true);
          const pending = structuredClone(receiver().sideExitProvenance);
          expect(engine.setState(fresh, false).success).toBe(true);

          if (exitFirst) write(origin, exit);
          enter(dual);
          if (!exitFirst) write(origin, exit);
          expect(opening(2).winningSide).toBe(1);
          expect(receiver().winningSide).toBe(2);
          expect(Object.values(south().sideExitProvenance ?? {})).toMatchObject([
            { sourceMatchUpId: receiver().matchUpId, matchUpStatus: status },
          ]);
          expect(offered(id)).toBe(true);
          const recorder = writer === 'planner' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
          forEachClear((form) => {
            if (team && !line) checkLineClears(first, second, () => write(id, form));
            else write(id, form);
            if (recorder) expect(recorder).not.toHaveBeenCalled();
            expect(opening(2).matchUpStatus).toBe(line ? IN_PROGRESS : TO_BE_PLAYED);
            expect(opening(2).winningSide).toBeUndefined();
            expect(opening(2).score?.scoreStringSide1).toBe(line ? '1-0' : undefined);
            if (team) {
              expect(stored(first).matchUpStatus).toBe(line ? COMPLETED : TO_BE_PLAYED);
              expect(stored(second).matchUpStatus).toBe(TO_BE_PLAYED);
            }
            expect(receiver().matchUpStatus).toBe(status);
            expect(Object.hasOwn(receiver(), 'winningSide')).toBe(false);
            expect(receiver().sideExitProvenance).toStrictEqual(pending);
            expect(south().matchUpStatus).toBe(TO_BE_PLAYED);
            expect(south().sideExitProvenance).toBeUndefined();
            expectRestored(expected, true);
          });
        });
      });

      it('takes back the South award and its placements through every link', () => {
        const { origin, dual, id, enter, first, line, south } = carry(drawType, which, 16);
        write(origin, walkover);
        for (const position of [3, 4]) enter(opening(position).matchUpId);
        enter(defined(opening(3).loserMatchUpId));
        const fresh = structuredClone(storedRecord());
        if (line) write(first, played);
        const expected = snapshot();
        expect(engine.setState(fresh, false).success).toBe(true);

        const whole = writer === 'planner' && which !== 'singles' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
        enter(dual);
        if (whole) {
          expect(whole).not.toHaveBeenCalled();
          whole.mockRestore();
        }
        expect(south().winningSide).toBe(2);
        expect(stored(defined(south().winnerMatchUpId)).drawPositions).toContain(2);
        if (drawType === COMPASS) {
          const southeast = stored(defined(south().loserMatchUpId));
          expect(Object.values(southeast.sideExitProvenance ?? {})).toMatchObject([
            { sourceMatchUpId: south().matchUpId, matchUpStatus: WALKOVER },
          ]);
        }
        expect(offered(id)).toBe(true);
        const recorder = writer === 'planner' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
        forEachClear((form) => {
          write(id, form);
          if (recorder) expect(recorder).not.toHaveBeenCalled();
          expectRestored(expected);
        });
      });

      it.each([live, played, walkover])('protects a $matchUpStatus entered in South', (outcome) => {
        const { origin, dual, id, enter, south } = carry(drawType, which, 16);
        write(origin, walkover);
        enter(dual);
        for (const position of [3, 4, 5, 6, 7, 8]) enter(opening(position).matchUpId);
        for (const position of [3, 5, 7]) enter(defined(opening(position).loserMatchUpId));
        const west = stored(defined(opening(5).loserMatchUpId));
        enter(defined(west.loserMatchUpId));
        const final = defined(south().winnerMatchUpId);
        expect(south().winningSide).toBe(2);
        expect(offered(id)).toBe(true);
        if (outcome === played) enter(final);
        else write(final, outcome);
        expect(stored(final).matchUpStatus).toBe(outcome.matchUpStatus);
        expect(offered(id)).toBe(false);
        const before = structuredClone(storedRecord());
        forEachClear((form) => {
          expectBlockedClear(request(id, form), final);
          expect(storedRecord()).toStrictEqual(before);
        });
        expect(offered(final)).toBe(true);
        write(final, { matchUpStatus: TO_BE_PLAYED });
        expect(offered(id)).toBe(true);
        write(id, { matchUpStatus: TO_BE_PLAYED });
        expect(south().matchUpStatus).toBe(TO_BE_PLAYED);
        expect(south().sideExitProvenance).toBeUndefined();
      });
    });
  });

  describe.each(draws)('TEAM in %s', (drawType) => {
    it.each(['dual', 'deciding line'])('clears the %s beside a pending award', (which) => {
      prepare(drawType, true);
      const origin = opening(1).matchUpId;
      const dual = opening(2).matchUpId;
      const [first, second] = defined(opening(2).tieMatchUps).map((m) => m.matchUpId);
      write(origin, walkover);
      const pending = structuredClone(receiver().sideExitProvenance);
      const line = which === 'deciding line';
      const beforeLines = snapshot();
      write(first, played);
      const fresh = line ? snapshot() : beforeLines;
      const whole = writer === 'planner' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
      write(second, played);
      if (whole) {
        expect(whole).not.toHaveBeenCalled();
        whole.mockRestore();
        expect(receiver().sideExitProvenance).toStrictEqual(pending);
        expect(receiver().sides?.some((side) => side.lineUp?.length)).toBeFalsy();
      }
      expect(opening(2).winningSide).toBe(1);
      expect(receiver().winningSide).toBe(2);
      expect(offered(line ? second : dual)).toBe(true);
      const recorder = writer === 'planner' ? vi.spyOn(recording, 'recordWholeCall') : undefined;
      forEachClear((form) => {
        const result = request(line ? second : dual, form);
        expect(result.success).toBe(true);
        if (recorder) expect(recorder).not.toHaveBeenCalled();
        expectRestored(fresh);
        expect(opening(2).matchUpStatus).toBe(line ? IN_PROGRESS : TO_BE_PLAYED);
        expect(opening(2).winningSide).toBeUndefined();
        expect(opening(2).score?.scoreStringSide1).toBe(line ? '1-0' : undefined);
        expect(stored(first).matchUpStatus).toBe(line ? COMPLETED : TO_BE_PLAYED);
        expect(stored(second).matchUpStatus).toBe(TO_BE_PLAYED);
        expect(receiver().matchUpStatus).toBe(WALKOVER);
        expect(Object.hasOwn(receiver(), 'winningSide')).toBe(false);
        expect(receiver().sideExitProvenance).toStrictEqual(pending);
      });
    });
  });
});
