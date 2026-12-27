import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import { findTarget, won } from '@Tests/testHarness/outcome/directionFixtures';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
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
import { BYE, DEFAULTED, DOUBLE_WALKOVER, RETIRED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, FIRST_ROUND_LOSER_CONSOLATION, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function opening(
  eventType: typeof SINGLES | typeof DOUBLES,
  propagateRetirementAsExit: boolean,
  drawType: typeof COMPASS | typeof FIRST_ROUND_LOSER_CONSOLATION = FIRST_ROUND_LOSER_CONSOLATION,
  drawSize = 8,
) {
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, eventType, drawType, drawSize }],
    policyDefinitions: { [POLICY_TYPE_SCORING]: { propagateRetirementAsExit } },
    nonRandom: 1,
    setState: true,
  });
  const first = (structureName: string, roundPosition: number) =>
    findTarget({ structureName, roundNumber: 1, roundPosition });
  if (drawType === COMPASS) return { source: first('East', 1), other: first('East', 2), receiver: first('West', 1) };
  return { source: first('Main', 1), other: first('Main', 2), receiver: first('Consolation', 1) };
}

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus = true) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), propagateExitStatus });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

/** the loser has an entered result further on: an exit carried there now would take them out of it */
function expectHeld(matchUpId: string, outcome: MatchUpOutcome) {
  const before = structuredClone(storedRecord());
  const { error } = engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
  expect(error).toEqual(CANNOT_CHANGE_OUTCOME);
  expect(storedRecord()).toEqual(before);
}

function reenter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const prepared = structuredClone(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const writer = vi.spyOn(stateWriter, 'setMatchUpState').mockClear();
  const actual = playCall({
    prepared,
    params: { drawId, matchUpId, outcome, ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }) },
  });
  expect(actual.result.success, JSON.stringify(actual.result)).toBe(true);
  assertResultNotices({ ...actual, recordBefore: JSON.stringify(prepared) });
  expect(recorder).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
  return actual.result;
}

it.each([SINGLES, DOUBLES] as const)('%s keeps the entered consolation result when the source is retired', (type) => {
  const { source, other, receiver } = opening(type, false);
  const start = structuredClone(storedRecord());
  const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
  enter(source, retired);
  enter(other, won(1));
  enter(receiver, won(2));
  const fresh = snapshot().record;

  expect(engine.setState(start, false).success).toBe(true);
  enter(source, { winningSide: 1 });
  enter(other, won(1));
  enter(receiver, won(2));
  expect(stored(receiver).winningSide).toBe(2);
  expect(reenter(source, retired, true)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([WALKOVER, DEFAULTED] as const)('repeating an awarded %s leaves its feeder in charge', (matchUpStatus) => {
  const { source, other, receiver } = opening(SINGLES, false, COMPASS);
  enter(source, { winningSide: 1 });
  enter(other, { matchUpStatus, winningSide: 1 });
  const award = stored(receiver);
  expect(award.matchUpStatus).toBe(matchUpStatus);
  expect(Object.values(award.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: other }),
  );
  const fresh = snapshot().record;
  for (const propagate of [true, false, undefined]) {
    expect(reenter(receiver, { winningSide: award.winningSide, matchUpStatus }, propagate)).toStrictEqual({
      success: true,
      context: {},
    });
    expect(Object.hasOwn(stored(receiver), 'score')).toBe(false);
    expect(snapshot().record).toStrictEqual(fresh);
  }
});

it('drops the default score without replacing an independently entered walkover', () => {
  const { source, other, receiver } = opening(DOUBLES, false);
  const empty = structuredClone(storedRecord());
  const walkover = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  function play(outcome: MatchUpOutcome) {
    enter(source, outcome, false);
    enter(other, won(1));
    enter(receiver, { winningSide: 1, matchUpStatus: WALKOVER }, false);
    return snapshot().record;
  }
  const fresh = play(walkover);
  expect(engine.setState(empty, false).success).toBe(true);
  play({ ...won(1), matchUpStatus: DEFAULTED });
  expect(stored(source).score?.sets).toHaveLength(2);
  expectHeld(source, walkover);
  expect(reenter(source, walkover, false)).toStrictEqual({ success: true });
  expect(Object.hasOwn(stored(source), 'score')).toBe(false);
  expect(snapshot().record).toStrictEqual(fresh);
});

it('scores a retirement as a completed win after the loser has played', () => {
  const { source, other, receiver } = opening(SINGLES, false);
  const empty = structuredClone(storedRecord());
  function play(outcome: MatchUpOutcome) {
    enter(source, outcome);
    enter(other, won(1));
    enter(receiver, won(2));
    return snapshot().record;
  }
  const fresh = play(won(1));
  expect(engine.setState(empty, false).success).toBe(true);
  play({ winningSide: 1, matchUpStatus: RETIRED });
  expect(reenter(source, won(1), true)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it('scores the same winner beside a double walkover without changing the award', () => {
  const { source, other, receiver } = opening(SINGLES, false);
  enter(source, won(1));
  enter(other, won(1));
  for (const roundPosition of [3, 4]) {
    enter(findTarget({ structureName: 'Main', roundNumber: 1, roundPosition }), won(1));
  }
  const adjacent = findTarget({ structureName: 'Consolation', roundNumber: 1, roundPosition: 2 });
  enter(adjacent, { matchUpStatus: DOUBLE_WALKOVER });
  const start = structuredClone(storedRecord());
  enter(receiver, won(1));
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(receiver, { winningSide: 1 });
  expect(reenter(receiver, won(1), true)).toStrictEqual({ success: true, context: {} });
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([DEFAULTED, RETIRED] as const)(
  'takes back the old %s before the other loser carries a walkover',
  (matchUpStatus) => {
    const { source, other, receiver } = opening(SINGLES, matchUpStatus === RETIRED);
    const next = findTarget({ structureName: 'Main', roundNumber: 2, roundPosition: 1 });
    const walkover = { winningSide: 1, matchUpStatus: WALKOVER } as const;
    const empty = structuredClone(storedRecord());
    function play(outcome: MatchUpOutcome, propagate: boolean) {
      expect(engine.setState(structuredClone(empty), false).success).toBe(true);
      enter(source, walkover, propagate);
      enter(other, outcome);
      enter(next, { winningSide: 2, matchUpStatus: RETIRED }, false);
      return snapshot().record;
    }
    const played = { winningSide: 1 };
    const fresh = play(played, false);
    const carried = play(played, true);
    play({ winningSide: 1, matchUpStatus }, false);
    expect(stored(receiver).matchUpStatus).toBe(matchUpStatus === RETIRED ? WALKOVER : DEFAULTED);
    expect(reenter(other, played)).toStrictEqual({ success: true });
    expect(stored(receiver).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(snapshot().record).toStrictEqual(fresh);
    expect(reenter(source, walkover, true)).toStrictEqual({ success: true });
    expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
    expect(snapshot().record).toStrictEqual(carried);
  },
);

it('resolves an earlier saved award whose opposite feeder has since recorded a played win', () => {
  const { source, other, receiver } = opening(SINGLES, false, FIRST_ROUND_LOSER_CONSOLATION, 4);
  const next = findTarget({ structureName: 'Main', roundNumber: 2, roundPosition: 1 });
  const walkover = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  const empty = structuredClone(storedRecord());
  function play(outcome: MatchUpOutcome, propagate: boolean) {
    expect(engine.setState(structuredClone(empty), false).success).toBe(true);
    enter(source, walkover, propagate);
    enter(other, outcome);
    enter(next, { winningSide: 2, matchUpStatus: RETIRED }, false);
  }
  play({ winningSide: 1 }, true);
  const fresh = snapshot().record;
  play({ winningSide: 1, matchUpStatus: DEFAULTED }, false);
  const earlier = structuredClone(stored(receiver));
  play({ winningSide: 1 }, false);
  // Load the state saved when the correction left the receiver untouched.
  Object.assign(stored(receiver), earlier);
  expect(reenter(source, walkover, true)).toStrictEqual({ success: true, context: {} });
  expect(snapshot().record).toStrictEqual(fresh);
});

it('relabels a carried award after its winner retired in the next round', () => {
  const { source, other, receiver } = opening(SINGLES, false);
  const start = structuredClone(storedRecord());
  function play(matchUpStatus: typeof DEFAULTED | typeof WALKOVER) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(source, { winningSide: 1, matchUpStatus });
    enter(other, won(1));
    for (const roundPosition of [3, 4])
      enter(findTarget({ structureName: 'Main', roundNumber: 1, roundPosition }), won(1));
    enter(findTarget({ structureName: 'Consolation', roundNumber: 1, roundPosition: 2 }), won(1));
    enter(
      findTarget({ structureName: 'Consolation', roundNumber: 2, roundPosition: 1 }),
      { matchUpStatus: RETIRED, winningSide: 2 },
      false,
    );
    return snapshot().record;
  }
  const fresh = play(DEFAULTED);
  play(WALKOVER);
  expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
  expect(reenter(source, { winningSide: 1, matchUpStatus: DEFAULTED }, true)).toStrictEqual({ success: true });
  expect(stored(receiver).matchUpStatus).toBe(DEFAULTED);
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([RETIRED, DEFAULTED] as const)(
  'withdraws the old walkover on a non-carrying %s beside a retirement',
  (matchUpStatus) => {
    const { source, other, receiver } = opening(DOUBLES, false);
    const next = findTarget({ structureName: 'Main', roundNumber: 2, roundPosition: 1 });
    const start = structuredClone(storedRecord());
    const change = { winningSide: 1, matchUpStatus };
    function play(outcome: MatchUpOutcome, propagate: boolean) {
      expect(engine.setState(structuredClone(start), false).success).toBe(true);
      enter(source, outcome, propagate);
      enter(other, won(1));
      enter(next, { winningSide: 1, matchUpStatus: RETIRED }, false);
      return snapshot().record;
    }
    const fresh = play(change, false);
    play({ winningSide: 1, matchUpStatus: WALKOVER }, true);
    expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
    expect(reenter(source, change, false)).toStrictEqual({ success: true });
    expect(stored(receiver).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('follows the loser through a bye to an entered result before carrying a new default', () => {
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: OLYMPIC, drawSize: 8, participantsCount: 7 }],
    setState: true,
    nonRandom: 1,
  });
  const start = structuredClone(storedRecord());
  const east = (roundPosition: number) => findTarget({ structureName: 'East', roundNumber: 1, roundPosition });
  const source = east(2);
  const receiver = findTarget({ structureName: 'West', roundNumber: 2, roundPosition: 1 });
  const change = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
  function play(outcome: MatchUpOutcome) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(source, outcome, false);
    enter(east(3), won(2));
    enter(east(4), { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(receiver, change, false);
    return snapshot().record;
  }
  const fresh = play(change);
  play({ matchUpStatus: WALKOVER, winningSide: 2 });
  const bye = findTarget({ structureName: 'West', roundNumber: 1, roundPosition: 1 });
  expect(stored(bye).matchUpStatus).toBe(BYE);
  expect(stored(receiver).winningSide).toBe(2);
  expectHeld(source, change);
  expect(reenter(source, change, false)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});
