import { findTarget, POLICY_OFF, won } from '@Tests/testHarness/outcome/directionFixtures';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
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
import { DOUBLES, SINGLES } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
  DOUBLE_ELIMINATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import {
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
  BYE,
  DEFAULTED,
  RETIRED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';
let policy = POLICY_OFF;
const at = (structureName: string, roundNumber: number, roundPosition = 1) =>
  findTarget({ structureName, roundNumber, roundPosition });

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(
  drawType:
    | typeof FEED_IN_CHAMPIONSHIP
    | typeof COMPASS
    | typeof DOUBLE_ELIMINATION
    | typeof SINGLE_ELIMINATION
    | typeof FIRST_MATCH_LOSER_CONSOLATION,
  drawSize: number,
  participantsCount: number,
  eventType: typeof SINGLES | typeof DOUBLES = SINGLES,
  nonRandom = 1,
) {
  policy = POLICY_OFF;
  setClock('2026-10-25T00:01:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType, drawSize, participantsCount, eventType }],
    nonRandom,
    setState: true,
  });
  return structuredClone(storedRecord());
}

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus = true) {
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: structuredClone(outcome),
    policyDefinitions: policy,
    propagateExitStatus,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

function correct(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const prepared = structuredClone(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const writer = vi.spyOn(stateWriter, 'setMatchUpState').mockClear();
  const actual = playCall({
    prepared,
    params: {
      drawId,
      matchUpId,
      outcome,
      policyDefinitions: policy,
      ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }),
    },
  });
  expect(actual.result.success, JSON.stringify(actual.result)).toBe(true);
  assertResultNotices({ ...actual, recordBefore: JSON.stringify(prepared) });
  expect(recorder).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
  return actual.result;
}

it.each([SINGLES, DOUBLES] as const)('%s takes an exit back past the bye on explicit withdrawal only', (eventType) => {
  const start = open(COMPASS, 8, 6, eventType);
  const source = at('East', 1, 2);
  const other = at('East', 1, 3);
  const bye = at('West', 1);
  const award = at('West', 2);
  const result = { winningSide: 2, matchUpStatus: WALKOVER } as const;
  function play(outcome: MatchUpOutcome, carry: boolean) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(source, outcome, carry);
    enter(other, result);
    enter(at('East', 2), { matchUpStatus: DOUBLE_WALKOVER });
    return snapshot().record;
  }
  const fresh = play(result, false);
  const played = play(won(2), false);
  const playedSource = structuredClone(stored(source));
  const both = play(result, true);
  const saved = structuredClone(storedRecord());
  expect(stored(bye).matchUpStatus).toBe(BYE);
  expect(stored(award).matchUpStatus).toBe(DOUBLE_WALKOVER);
  correct(source, result);
  expect(snapshot().record).toStrictEqual(both);
  correct(source, won(2), false);
  expect(snapshot().record).toStrictEqual(played);
  correct(source, result, false);
  expect(stored(award).matchUpStatus).toBe(WALKOVER);
  expect(snapshot().record).toStrictEqual(fresh);

  // Older draws kept the exit on both receiving matches after a
  // correction to a played win. Replay the same request on that record.
  expect(engine.setState(saved, false).success).toBe(true);
  Object.assign(stored(source), playedSource);
  expect(correct(source, result, false)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([WALKOVER, DEFAULTED, RETIRED, DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'enters %s on a closed rematch with both finalists still seated',
  (matchUpStatus) => {
    open(DOUBLE_ELIMINATION, 4, 4);
    for (const id of [
      at('Main', 1),
      at('Main', 1, 2),
      at('Main', 2),
      at('Backdraw', 1),
      at('Backdraw', 2),
      at('Main', 3),
    ])
      enter(id, won(1));
    const id = at('Decider', 1);
    expect(stored(id).matchUpStatus).toBe(DEAD_RUBBER);
    const final = structuredClone(stored(at('Main', 3)));
    const double = matchUpStatus === DOUBLE_DEFAULT || matchUpStatus === DOUBLE_WALKOVER;
    expect(correct(id, double ? { matchUpStatus } : { matchUpStatus, winningSide: 2 }, true)).toStrictEqual(
      double ? { success: true } : { success: true, context: {} },
    );
    expect(stored(id).matchUpStatus).toBe(matchUpStatus);
    expect(stored(id).winningSide).toBe(double ? undefined : 2);
    expect(stored(at('Main', 3))).toStrictEqual(final);
    expect(Object.hasOwn(stored(id), 'score')).toBe(false);
  },
);

it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'changes %s without moving the player advanced through a bye',
  (matchUpStatus) => {
    const start = open(SINGLE_ELIMINATION, 8, 6);
    policy = { progression: { doubleExitPropagateBye: true } };
    const source = at('Main', 1, 2);
    const change: MatchUpOutcome = {
      matchUpStatus: matchUpStatus === DOUBLE_DEFAULT ? DOUBLE_WALKOVER : DOUBLE_DEFAULT,
    };
    function play(result: MatchUpOutcome) {
      expect(engine.setState(structuredClone(start), false).success).toBe(true);
      enter(source, result);
      return snapshot().record;
    }
    const fresh = play(change);
    play({ matchUpStatus });
    expect(correct(source, change, true)).toStrictEqual({ success: true });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('changes the exit produced by two defaults without taking back a prior reservation', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION, 16, 9);
  policy = { progression: { doubleExitPropagateBye: true } };
  const source = at('Main', 2, 4);
  const change = { matchUpStatus: DOUBLE_WALKOVER } as const;
  function play(result: MatchUpOutcome) {
    expect(engine.setState(structuredClone(start), false).success).toBe(true);
    enter(at('Main', 2), won(1), false);
    enter(at('Main', 1, 7), { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    enter(source, result);
    enter(at('Main', 2, 3), { matchUpStatus: DOUBLE_DEFAULT });
    return snapshot().record;
  }
  const fresh = play(change);
  play({ matchUpStatus: DOUBLE_DEFAULT });
  expect(stored(at('Main', 3, 2)).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(correct(source, change)).toStrictEqual({ success: true });
  expect(snapshot().record).toStrictEqual(fresh);
});

it('drops the points of a double default when corrected to a double walkover', () => {
  const start = open(SINGLE_ELIMINATION, 8, 6);
  policy = { progression: { doubleExitPropagateBye: true } };
  const source = at('Main', 1, 2);
  const change = { matchUpStatus: DOUBLE_WALKOVER } as const;
  enter(source, change);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(source, {
    matchUpStatus: DOUBLE_DEFAULT,
    score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }], scoreStringSide1: '3-1', scoreStringSide2: '1-3' },
  });
  expect(stored(source).score?.sets?.length).toBeGreaterThan(0);
  expect(correct(source, change, true)).toStrictEqual({ success: true });
  expect(Object.hasOwn(stored(source), 'score')).toBe(false);
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([
  [SINGLES, DOUBLE_DEFAULT, DOUBLE_WALKOVER, false],
  [DOUBLES, DOUBLE_WALKOVER, DOUBLE_DEFAULT, true],
] as const)(
  '%s records both finalists when the opposite exit changes from %s to %s',
  (eventType, prior, next, doubleExitPropagateBye) => {
    open(FEED_IN_CHAMPIONSHIP, 8, 8, eventType);
    policy = { progression: { doubleExitPropagateBye } };
    const source = at('Main', 2, 2);
    const other = at('Main', 2);
    const final = at('Main', 3);
    const change = { matchUpStatus: next };
    enter(at('Main', 1), { matchUpStatus: DOUBLE_WALKOVER });
    enter(at('Main', 1, 3), won(2));
    enter(at('Main', 1, 4), won(1));
    const start = structuredClone(storedRecord());
    const advance = () => enter(at('Main', 1, 2), { winningSide: 2, matchUpStatus: WALKOVER });

    advance();
    enter(source, change);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, { matchUpStatus: prior });
    advance();
    expect(stored(final).winningSide).toBe(1);
    expect(correct(source, change)).toStrictEqual({ success: true });
    expect(Object.values(stored(final).sideExitProvenance ?? {})).toContainEqual({
      sourceMatchUpId: other,
      previousMatchUpStatus: WALKOVER,
    });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it.each([SINGLES, DOUBLES] as const)(
  '%s seats the champion alone when a corrected exit closes the rematch',
  (eventType) => {
    open(DOUBLE_ELIMINATION, 8, 5, eventType, 3);
    policy = { progression: { doubleExitPropagateBye: true } };
    const source = at('Main', 2, 2);
    const rematch = at('Decider', 1);
    const change = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
    enter(at('Main', 2), change);
    enter(at('Main', 1, 3), change);
    const start = structuredClone(storedRecord());
    const close = () => enter(at('Main', 3), { matchUpStatus: DOUBLE_WALKOVER });
    correct(source, change, false);
    close();
    const fresh = snapshot().record;

    expect(engine.setState(start, false).success).toBe(true);
    enter(source, { matchUpStatus: WALKOVER, winningSide: 2 });
    close();
    expect(stored(rematch).matchUpStatus).toBe(BYE);
    expect(correct(source, change, false)).toStrictEqual({ success: true });
    expect(stored(rematch).matchUpStatus).toBe(DEAD_RUBBER);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
