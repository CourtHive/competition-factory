import { attachTeamLineUps, fixtureCalls } from '@Tests/testHarness/outcome/fixtureResult';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { won } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { clear, draw, drawId, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  CANNOT_CHANGE_OUTCOME,
  CANNOT_CHANGE_WINNING_SIDE,
  INVALID_VALUES,
  RESULTS_DOWNSTREAM,
  DRAW_POSITION_ASSIGNED,
  DRAW_POSITION_OCCUPIED,
} from '@Constants/errorConditionConstants';
import {
  ABANDONED,
  CANCELLED,
  BYE,
  INCOMPLETE,
  COMPLETED,
  RETIRED,
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  DEFAULTED,
  WALKOVER,
  TO_BE_PLAYED,
} from '@Constants/matchUpStatusConstants';
import {
  ADAPTIVE,
  COMPASS,
  OLYMPIC,
  PAGE_PLAYOFF,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_QF,
  PLAYOFF,
  FIRST_ROUND_LOSER_CONSOLATION,
  FIRST_MATCH_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  CURTIS_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const loss = { matchUpStatus: WALKOVER, winningSide: 2, sideStatusCodes: { 1: 'W1' } } as const;
const second = { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } } as const;
const walk = { matchUpStatus: WALKOVER, winningSide: 1, sideStatusCodes: { 2: 'W1' } } as const;
const double = { matchUpStatus: DOUBLE_WALKOVER, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } } as const;
const bothDefault = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } } as const;
const retire = { matchUpStatus: RETIRED, winningSide: 2 } as const;
const firstDefault = { matchUpStatus: DEFAULTED, winningSide: 2, sideStatusCodes: { 1: 'DM' } } as const;
const noBye = { policyDefinitions: { progression: { doubleExitPropagateBye: false } } };
const exchange = { allowChangePropagation: true };

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const threeLines = {
  winCriteria: { valueGoal: 2 },
  collectionDefinitions: [
    {
      collectionName: 'Singles',
      collectionId: 'singles',
      matchUpType: SINGLES,
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 3,
      matchUpValue: 1,
    },
  ],
};

function open(
  drawType: string,
  eventType: typeof SINGLES | typeof DOUBLES | typeof TEAM = DOUBLES,
  drawSize = 8,
  participantsCount = drawSize,
  tieFormat?: typeof threeLines,
) {
  setClock('2026-10-25T00:01:00.000Z');
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType, eventType, participantsCount, drawSize, ...(tieFormat ? { tieFormat } : {}) }],
      setState: true,
      nonRandom: 1,
    }).success,
  ).toBe(true);
  if (eventType === TEAM) attachTeamLineUps(drawId);
  return structuredClone(storedRecord());
}

const structure = (name: string) => defined(draw().structures?.find((s) => s.structureName === name));
const id = (name: string, roundPosition: number, roundNumber = 1) =>
  defined(matchUpsOf(structure(name))?.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition))
    .matchUpId;
const places = (name: string) => defined(positionAssignmentsOf(structure(name)));
function submit(
  matchUpId: string,
  outcome: MatchUpOutcome,
  propagateExitStatus?: boolean,
  extra: Record<string, unknown> = {},
) {
  const calls = fixtureCalls({ drawId, matchUpId, outcome, propagateExitStatus, ...extra });
  for (const params of calls) {
    const prepared = structuredClone(storedRecord());
    const writer = vi.spyOn(stateWriter, 'setMatchUpState').mockClear();
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const actual = playCall({ prepared, params });

    assertResultNotices({ ...actual, recordBefore: JSON.stringify(prepared) });
    expect(writer.mock.calls.length).toBe(0);
    expect(recorder.mock.calls.length).toBe(0);
    if (actual.result.error || params === calls.at(-1)) return actual;
  }
  throw new Error('Missing fixture call');
}

function enter(...args: Parameters<typeof submit>) {
  const actual = submit(...args);
  expect(actual.result.success, JSON.stringify(actual.result)).toBe(true);
}

function refuses(error: { code: string }, ...args: Parameters<typeof submit>) {
  const before = snapshot();
  const actual = submit(...args);
  expect(actual.result.error).toStrictEqual(error);
  expect(actual.result.success).toBeUndefined();
  expect(actual.notices).toStrictEqual([]);
  expect(snapshot()).toStrictEqual(before);
  return actual.result.context;
}

function snapshot() {
  const keys = [
    'drawPositions',
    'winningSide',
    'matchUpStatus',
    'matchUpStatusCode',
    'sideStatusCodes',
    'score',
    'sideExitProvenance',
    'sides',
    'tieMatchUps',
    'finishingRound',
  ];
  const result = structuredClone(
    draw().structures?.map((s) => ({
      seats: positionAssignmentsOf(s),
      matches: matchUpsOf(s)?.map((m) => Object.fromEntries(Object.entries(m).filter(([key]) => keys.includes(key)))),
    })),
  );
  // Line timestamps advance even on a clear with no change to the tally.
  for (const structure of result ?? []) {
    for (const match of structure.matches ?? []) {
      if (Array.isArray(match.tieMatchUps)) for (const line of match.tieMatchUps) delete line.updatedAt;
    }
  }
  return result;
}

it.each([OLYMPIC, COMPASS])(
  '%s releases the old exit when a new winner replaces it before the next player arrives',
  (kind) => {
    const start = open(kind);
    const one = id('East', 1),
      two = id('East', 2),
      receiver = id('West', 1);
    enter(one, loss, true);
    expect(stored(receiver).sideStatusCodes).toStrictEqual({ 1: 'W1' });
    enter(one, second, undefined, exchange);
    expect(stored(receiver).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(Object.hasOwn(stored(receiver), 'sideExitProvenance')).toBe(false);
    expect(Object.hasOwn(stored(receiver), 'sideStatusCodes')).toBe(false);
    enter(two, second, true);
    expect(stored(receiver).winningSide).toBe(1);
    expect(stored(receiver).sideStatusCodes).toStrictEqual({ 2: 'DM' });
    const corrected = snapshot();
    for (const early of [true, false]) {
      engine.setState(structuredClone(start), false);
      if (early) enter(one, second);
      enter(two, second, true);
      if (!early) enter(one, second);
      expect(snapshot()).toStrictEqual(corrected);
    }
  },
);

it('an exchange to a played score reopens a double exit and leaves the other default in force', () => {
  const start = open(COMPASS);
  const one = id('East', 4),
    two = id('East', 3),
    receiver = id('West', 2);
  enter(one, loss, true);
  enter(two, second, true);
  enter(one, won(1), undefined, exchange);
  expect(stored(receiver).matchUpStatus).toBe(DEFAULTED);
  expect(stored(receiver).winningSide).toBe(2);
  const after = snapshot();
  enter(one, won(1), true);
  expect(snapshot()).toStrictEqual(after);
  engine.setState(structuredClone(start), false);
  enter(two, second, true);
  enter(one, won(1));
  expect(snapshot()).toStrictEqual(after);
});

function handBye(name: string, drawPosition: number) {
  expect(engine.assignDrawPositionBye({ drawId, structureId: structure(name).structureId, drawPosition }).success).toBe(
    true,
  );
}
const place = (name: string, position: number) => defined(places(name).find((a) => a.drawPosition === position));
const marks = (matchUpId: string) => Object.values(stored(matchUpId).sideExitProvenance ?? {});
const main = (pos: number, round = 1) => id('Main', pos, round);
const consolation = (pos: number, round = 1) => id('Consolation', pos, round);

it('a score replaces a double default in a backdraw with two earlier exits', () => {
  open(DOUBLE_ELIMINATION, SINGLES);
  enter(main(2), loss, false, giveBye);
  enter(main(1), retire, true, { ...exchange, ...giveBye });
  enter(main(3), won(2), false, giveBye);
  enter(main(4), double, undefined, giveBye);
  enter(main(1, 2), walk, true, { ...exchange, ...giveBye });
  enter(main(1, 3), loss, false, giveBye);
  enter(back(2, 1), { winningSide: 2 }, undefined, { ...exchange, ...giveBye });
  const before = snapshot();
  const source = back(1, 3);
  enter(source, won(2), true, giveBye);
  enter(source, bothDefault, false, giveBye);
  expect(stored(source)).toMatchObject(bothDefault);
  enter(source, won(1), true, { ...exchange, ...giveBye });
  expect(stored(source)).toMatchObject({ winningSide: 1, matchUpStatus: COMPLETED, score: won(1).score });
  expect(Object.hasOwn(stored(source), 'sideStatusCodes')).toBe(false);
  enter(source, { ...clear, matchUpStatus: TO_BE_PLAYED }, undefined, giveBye);
  expect(snapshot()).toStrictEqual(before);
});

it('a line stands under a double walkover when both positions in the final are closed', () => {
  open(PAGE_PLAYOFF, TEAM, 4, 4, threeLines);
  enter(qualifier(), { matchUpStatus: DOUBLE_WALKOVER }, undefined, giveBye);
  handBye('Final', 2);
  enter(line(qualifier(), 2), walked, true, giveBye);
  enter(eliminated(), double, undefined, { ...giveBye, ...exchange });
  handBye('Final', 1);
  enter(line(qualifier(), 3), won(1), true, { ...giveBye, ...exchange });
  expect(stored(qualifier()).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(stored(line(qualifier(), 3)).winningSide).toBe(1);
  expect(places('Final').map((p) => p.bye)).toStrictEqual([true, true]);
});

const line = (matchUpId: string, position: number) =>
  defined(stored(matchUpId).tieMatchUps?.find((m) => m.collectionPosition === position)).matchUpId;
const qualifier = () => id('Qualifier 1', 1);
const eliminated = () => id('Eliminator', 1);
const walked = { matchUpStatus: WALKOVER, winningSide: 1 } as const;
const byRetirement = { winningSide: 1, matchUpStatus: RETIRED, sideStatusCodes: { 2: 'RJ' } } as const;

it('a scored line beside a carried exit keeps the hand bye in the next structure', () => {
  open(ADAPTIVE, TEAM, 16, 16, threeLines);
  enter(east(8), loss, true, { ...noBye, ...exchange });
  enter(east(7), second, true, { ...noBye, ...exchange });
  handBye('South', 4);
  const played = line(id('West', 4), 2);
  enter(played, won(2), false, { ...noBye, ...exchange });
  expect(stored(played)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(place('South', 4).bye).toBe(true);
});

it('a team default replaces a double default alongside an entered line', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION, TEAM, 8, 8, threeLines);
  const played = line(main(1), 2);
  const defaulted = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
  enter(played, won(2), true, noBye);
  enter(main(2), { winningSide: 1 }, true, { ...noBye, ...exchange });
  enter(main(1), bothDefault, undefined, { ...noBye, ...exchange });
  enter(main(1), defaulted, true, noBye);
  expect(stored(played)).toMatchObject({ winningSide: 2, matchUpStatus: COMPLETED });
  expect(stored(main(1))).toMatchObject(defaulted);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(played, won(2), true, noBye);
  enter(main(2), { winningSide: 1 }, true, noBye);
  enter(main(1), firstDefault, true, noBye);
  expect(snapshot()).toStrictEqual(after);
});

it('clearing the unused line leaves a team double walkover over two scored wins', () => {
  open(PAGE_PLAYOFF, TEAM, 4, 4, threeLines);
  const source = qualifier();
  enter(line(source, 2), won(2), undefined, giveBye);
  enter(line(source, 1), won(2), true, giveBye);
  expect(stored(source)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  enter(source, double, true, giveBye);
  expect(stored(source)).toMatchObject(double);
  const before = snapshot();
  enter(line(source, 3), { ...clear, matchUpStatus: TO_BE_PLAYED }, undefined, giveBye);
  expect(stored(source)).toMatchObject(double);
  expect(Object.hasOwn(stored(source), 'winningSide')).toBe(false);
  expect(snapshot()).toStrictEqual(before);
});

it('a team can still win when hand byes already fill both places in the final', () => {
  open(PAGE_PLAYOFF, TEAM, 4, 4, threeLines);
  enter(qualifier(), { matchUpStatus: DOUBLE_WALKOVER }, undefined, giveBye);
  handBye('Final', 2);
  handBye('Final', 1);
  enter(qualifier(), { winningSide: 2 }, undefined, { ...giveBye, ...exchange });
  expect(stored(qualifier()).winningSide).toBe(2);
  expect(places('Final').map((p) => p.bye)).toStrictEqual([true, true]);
});

it('a hand bye holds the decider against a new loser', () => {
  open(DOUBLE_ELIMINATION, DOUBLES, 8, 5);
  enter(main(2, 2), firstDefault, true, giveBye);
  enter(main(2), walked, undefined, giveBye);
  enter(main(1, 2), loss, undefined, giveBye);
  enter(main(1, 3), walk, undefined, giveBye);
  enter(main(2, 2), firstDefault, false, giveBye);
  enter(back(2, 2), double, false, giveBye);
  enter(back(1, 4), walk, false, { ...giveBye, ...exchange });
  enter(main(1, 4), double, false, giveBye);
  handBye('Decider', 2);
  expect(refuses(DRAW_POSITION_OCCUPIED, main(1, 4), second, false, giveBye)).toMatchObject({
    loserTargetLink: { target: { structureId: structure('Decider').structureId } },
  });
});

it.each([CANCELLED, INCOMPLETE, ABANDONED] as const)(
  'an entered final changed to %s still holds the former award',
  (matchUpStatus) => {
    open(PAGE_PLAYOFF, DOUBLES, 4);
    enter(eliminated(), won(1), undefined, giveBye);
    enter(qualifier(), loss, true, { ...giveBye, ...exchange });
    enter(id('Final', 1), won(2), undefined, { ...giveBye, ...exchange });
    enter(id('Final', 1), { matchUpStatus }, undefined, giveBye);
    expect(refuses(CANNOT_CHANGE_OUTCOME, qualifier(), retired, true, giveBye)).toStrictEqual({
      blockingMatchUpId: id('Qualifier 2', 1),
      currentMatchUpStatus: WALKOVER,
      matchUpStatus: RETIRED,
    });
  },
);

it('a played later round holds a walkover against a reversal by retirement', () => {
  open(DOUBLE_ELIMINATION, DOUBLES, 8, 6);
  enter(main(2, 2), walked, undefined, noBye);
  enter(main(2), walked, false, { ...noBye, ...exchange });
  enter(main(3), { winningSide: 2 }, true, noBye);
  enter(main(1, 2), firstDefault, true, { ...noBye, ...exchange });
  enter(main(1, 3), loss, true, noBye);
  enter(back(1, 3), won(1), false, noBye);
  enter(main(1, 4), won(2), undefined, { ...noBye, ...exchange });
  expect(refuses(CANNOT_CHANGE_OUTCOME, main(1, 3), byRetirement, undefined, { ...noBye, ...exchange })).toStrictEqual({
    blockingMatchUpId: main(1, 4),
    currentMatchUpStatus: WALKOVER,
    matchUpStatus: RETIRED,
  });
});

it('a line played in the consolation holds the team exit that sent its opponent', () => {
  open(FEED_IN_CHAMPIONSHIP, TEAM, 8, 6, threeLines);
  enter(main(2), second, undefined, noBye);
  enter(main(3), bothDefault, true, { ...exchange, ...noBye });
  enter(main(1, 2), { matchUpStatus: WALKOVER, winningSide: 2 }, true, noBye);
  enter(main(1, 3), walked, true, noBye);
  enter(line(consolation(1, 4), 1), won(2), false, noBye);
  expect(refuses(CANNOT_CHANGE_WINNING_SIDE, main(2), walk, true, noBye)).toMatchObject({
    winningSide: 1,
    blockingMatchUpId: consolation(1, 4),
  });
});

it('a played consolation line holds the earlier exit while its lines can change', () => {
  open(FIRST_MATCH_LOSER_CONSOLATION, TEAM, 8, 6, threeLines);
  enter(main(3), { winningSide: 2 }, undefined, { ...giveBye, ...exchange });
  enter(main(2), { winningSide: 1 }, false, { ...giveBye, ...exchange });
  enter(main(2, 2), firstDefault, false, giveBye);
  enter(main(1, 2), double, false, giveBye);
  enter(line(consolation(1, 3), 1), won(2), false, { ...giveBye, ...exchange });
  enter(line(main(1, 2), 3), double, true, giveBye);
  expect(stored(main(1, 2)).matchUpStatus).toBe(double.matchUpStatus);
  expect(
    refuses(RESULTS_DOWNSTREAM, main(1, 2), { ...clear, matchUpStatus: TO_BE_PLAYED }, true, giveBye),
  ).toStrictEqual({
    blockingMatchUpId: consolation(1, 3),
  });
});

it('a repeated double walkover cannot claim the receiving position taken by a hand bye', () => {
  open(PAGE_PLAYOFF, SINGLES, 4);
  enter(eliminated(), double, undefined, giveBye);
  handBye('Qualifier 2', 1);
  refuses(INVALID_VALUES, eliminated(), { matchUpStatus: DOUBLE_WALKOVER }, true, giveBye);
});

it('changing a team walkover to a carried retirement cannot displace a hand bye', () => {
  open(PLAYOFF, TEAM, 16, 12, threeLines);
  const source = id('1-16', 2);
  enter(source, walk, true, { ...exchange, ...noBye });
  enter(id('1-16', 4), walk, true, { ...exchange, ...noBye });
  handBye('11-12', 1);
  expect(refuses(INVALID_VALUES, source, byRetirement, true, { ...exchange, ...noBye })).toStrictEqual({
    progressExitStatus: true,
  });
});

const giveBye = { policyDefinitions: { progression: { doubleExitPropagateBye: true } } };
const retired = { ...retire, sideStatusCodes: { 1: 'RJ' } } as const;
const east = (position: number) => id('East', position);
const back = (position: number, round: number) => id('Backdraw', position, round);

it('a walkover replacing a double default discards all traces of the original score', () => {
  const start = open(ADAPTIVE);
  const source = east(3);
  enter(source, won(1), false, giveBye);
  enter(source, { matchUpStatus: DOUBLE_DEFAULT }, true, { ...giveBye, ...exchange });
  enter(east(4), walk, true, giveBye);
  enter(source, loss, false, giveBye);
  expect(Object.hasOwn(stored(source), 'score')).toBe(false);
  const corrected = snapshot();
  for (const early of [true, false]) {
    engine.setState(structuredClone(start), false);
    if (early) enter(source, loss, false, giveBye);
    enter(east(4), walk, true, giveBye);
    if (!early) enter(source, loss, false, giveBye);
    expect(snapshot()).toStrictEqual(corrected);
  }
});

it('keeps the hand bye beside two double defaults', () => {
  const start = open(ADAPTIVE);
  enter(east(4), bothDefault, true, giveBye);
  handBye('West', 3);
  enter(east(3), bothDefault, false, giveBye);
  expect(place('West', 3).bye).toBe(true);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(east(3), bothDefault, false, giveBye);
  enter(east(4), bothDefault, true, giveBye);
  handBye('West', 3);
  expect(snapshot()).toStrictEqual(after);
});

it('relabels a double exit with a hand bye over its linked place', () => {
  open(ADAPTIVE);
  enter(east(4), bothDefault, true, giveBye);
  handBye('West', 3);
  enter(east(3), loss, undefined, giveBye);
  enter(east(4), { matchUpStatus: DOUBLE_WALKOVER }, true, giveBye);
  expect(stored(east(4)).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(place('West', 3).bye).toBe(true);
});

it('clears a double default without taking back a manual bye a round further on', () => {
  open(PLAYOFF);
  const source = id('1-8', 3);
  enter(source, bothDefault, undefined, { ...noBye, ...exchange });
  enter(id('1-8', 4), { matchUpStatus: WALKOVER, winningSide: 1 }, true, noBye);
  handBye('7-8', 2);
  enter(source, { ...clear, matchUpStatus: TO_BE_PLAYED }, undefined, noBye);
  expect(place('7-8', 2).bye).toBe(true);
  expect(stored(source).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.hasOwn(stored(source), 'sideStatusCodes')).toBe(false);
});

it('reserves a first loss beside a bye after two carried exits', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION);
  const source = main(2, 2);
  enter(main(4), walk, true, noBye);
  enter(main(3), firstDefault, true, noBye);
  handBye('Consolation', 2);
  enter(source, { winningSide: 2 }, undefined, { ...noBye, ...exchange });
  expect(place('Consolation', 2).participantId).toBe(place('Main', 6).participantId);
  expect(Object.hasOwn(place('Consolation', 2), 'bye')).toBe(false);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(main(3), firstDefault, true, noBye);
  enter(main(4), walk, true, noBye);
  enter(source, { winningSide: 2 }, undefined, noBye);
  expect(snapshot()).toStrictEqual(after);
});

it('a played score for the same winner leaves the entered consolation in place', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION, SINGLES);
  const source = main(3);
  enter(source, loss, false, noBye);
  enter(main(4), won(1), false, noBye);
  enter(consolation(2), double, undefined, noBye);
  const before = structuredClone(stored(consolation(2)));
  enter(source, won(2), undefined, { ...exchange, ...noBye });
  expect(stored(consolation(2))).toStrictEqual(before);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(main(4), won(1), false, noBye);
  enter(source, won(2), undefined, noBye);
  enter(consolation(2), double, undefined, noBye);
  expect(snapshot()).toStrictEqual(after);
});

it('a played reversal under a walkover replaces the old default', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION, SINGLES);
  const source = main(3);
  enter(main(4), retired, false, giveBye);
  enter(source, second, false, giveBye);
  enter(main(2, 2), loss, true, giveBye);
  enter(source, won(2), true, { ...giveBye, ...exchange });
  expect(stored(source)).toMatchObject({ winningSide: 2, matchUpStatus: COMPLETED, score: won(2).score });
  expect(Object.hasOwn(stored(source), 'sideStatusCodes')).toBe(false);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(main(4), retired, false, giveBye);
  enter(source, won(2), true, giveBye);
  enter(main(2, 2), loss, true, giveBye);
  expect(snapshot()).toStrictEqual(after);
});

it('a retired winner changes across an occupied link while the later walkover stands', () => {
  open(DOUBLE_ELIMINATION, SINGLES, 8, 5);
  enter(main(3), won(1), undefined, noBye);
  enter(main(1, 2), won(1), true, noBye);
  enter(main(2, 2), { winningSide: 1 }, undefined, noBye);
  enter(back(1, 2), { winningSide: 1, matchUpStatus: RETIRED }, true, { ...exchange, ...noBye });
  enter(back(1, 3), { winningSide: 1, matchUpStatus: WALKOVER }, false, noBye);
  enter(back(1, 2), retired, true, { ...exchange, ...noBye });
  expect(stored(back(1, 2))).toMatchObject(retired);
  expect(stored(back(1, 3))).toMatchObject({ drawPositions: [3, 4], winningSide: 2, matchUpStatus: WALKOVER });
  expect(stored(back(1, 4)).drawPositions).toStrictEqual([1, 4]);
});

it.each([ABANDONED, CANCELLED] as const)(
  'an open position leaves %s in force after two carried exits',
  (matchUpStatus) => {
    const stopped = { matchUpStatus, matchUpStatusCode: 'OA' };
    const start = open(DOUBLE_ELIMINATION, DOUBLES, 8, 7);
    const receiver = back(1, 3);
    const source = main(2, 2);
    const defaults = { matchUpStatus: DOUBLE_DEFAULT } as const;
    enter(main(3), walk, true, noBye);
    enter(main(4), firstDefault, true, noBye);
    enter(receiver, stopped, true, noBye);
    expect(stored(receiver)).toMatchObject({ drawPositions: [2], ...stopped });
    enter(source, defaults, true, noBye);
    expect(stored(source).matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(stored(receiver)).toMatchObject({ drawPositions: [2, 7], ...stopped });
    const corrected = snapshot();
    enter(receiver, { ...clear, matchUpStatus: TO_BE_PLAYED }, true, noBye);
    const reopened = snapshot();
    engine.setState(structuredClone(start), false);
    enter(main(4), firstDefault, true, noBye);
    enter(main(3), walk, true, noBye);
    enter(source, defaults, true, noBye);
    expect(snapshot()).toStrictEqual(reopened);
    enter(receiver, stopped, true, noBye);
    expect(snapshot()).toStrictEqual(corrected);
  },
);

it.each([ABANDONED, CANCELLED] as const)('a changed carry leaves %s on an already seated pair', (matchUpStatus) => {
  const start = open(OLYMPIC, SINGLES, 8, 7);
  const target = id('West', 2);
  const stopped = { matchUpStatus, matchUpStatusCode: 'OA' };
  enter(east(3), loss, undefined, noBye);
  enter(target, stopped, undefined, { ...exchange, ...noBye });
  const seats = structuredClone(stored(target).drawPositions);
  enter(east(3), loss, true, noBye);
  expect(stored(target)).toMatchObject({ ...stopped, drawPositions: seats });
  expect(stored(target)).not.toHaveProperty('winningSide');
  expect(marks(target)).toMatchObject([{ sourceMatchUpId: east(3), matchUpStatus: WALKOVER }]);
  enter(target, { ...clear, matchUpStatus: TO_BE_PLAYED }, true, noBye);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(east(3), loss, true, noBye);
  expect(snapshot()).toStrictEqual(after);
});

it.each([ABANDONED, CANCELLED] as const)('two exits wait on a match left %s', (matchUpStatus) => {
  const start = open(OLYMPIC, SINGLES, 8, 7);
  const target = id('West', 2);
  const stopped = { matchUpStatus, matchUpStatusCode: 'OA' };
  enter(east(3), loss, undefined, noBye);
  enter(target, stopped, undefined, { ...exchange, ...noBye });
  enter(east(3), loss, true, noBye);
  enter(east(4), loss, true, { ...exchange, ...noBye });
  expect(stored(target)).toMatchObject(stopped);
  expect(stored(target)).not.toHaveProperty('winningSide');
  expect(marks(target)).toHaveLength(2);
  enter(target, { ...clear, matchUpStatus: TO_BE_PLAYED }, true, noBye);
  expect(stored(target).matchUpStatus).toBe(DOUBLE_WALKOVER);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(east(3), loss, true, noBye);
  enter(east(4), loss, true, { ...exchange, ...noBye });
  expect(snapshot()).toStrictEqual(after);
});

it.each([ABANDONED, CANCELLED] as const)(
  'a withdrawn receipt leaves the earlier %s decision in place',
  (matchUpStatus) => {
    open(MODIFIED_FEED_IN_CHAMPIONSHIP, DOUBLES, 16, 11);
    const target = consolation(1, 2);
    const source = main(4, 2);
    enter(main(7), won(2), true, giveBye);
    enter(target, { matchUpStatus, matchUpStatusCode: 'OA' }, true, { ...exchange, ...giveBye });
    const before = snapshot();
    enter(source, walk, true, giveBye);
    expect(stored(target)).toMatchObject({ matchUpStatus, matchUpStatusCode: 'OA' });
    expect(marks(target)).toMatchObject([{ sourceMatchUpId: source }]);
    enter(source, { ...clear, matchUpStatus: TO_BE_PLAYED }, true, { ...exchange, ...giveBye });
    expect(snapshot()).toStrictEqual(before);
  },
);

it('an arriving loser leaves a hand bye with no participant or exit', () => {
  open(PLAYOFF, SINGLES);
  const first = id('1-8', 1),
    other = id('1-8', 2);
  const target = id('7-8', 1);
  enter(first, { matchUpStatus: WALKOVER, winningSide: 2 }, true, { ...exchange, ...noBye });
  enter(other, double, false, noBye);
  handBye('7-8', 1);
  enter(other, walk, true, noBye);
  expect(marks(target)).toMatchObject([{ previousMatchUpStatus: DOUBLE_WALKOVER }]);
  enter(first, { winningSide: 2 }, true, { ...exchange, ...noBye });
  expect(place('7-8', 1).bye).toBe(true);
  expect(place('7-8', 1)).not.toHaveProperty('participantId');
  expect(stored(target).matchUpStatus).toBe(BYE);
  expect(stored(target)).not.toHaveProperty('sideExitProvenance');
  enter(other, loss, true, noBye);
  expect(place('7-8', 1).bye).toBe(true);
  expect(stored(target).matchUpStatus).toBe(BYE);
  expect(stored(target)).not.toHaveProperty('sideExitProvenance');
});

it('replacing a double exit withdraws only its receipt under a hand bye', () => {
  open(CURTIS_CONSOLATION, DOUBLES, 8, 7);
  enter(main(3), { matchUpStatus: DOUBLE_DEFAULT }, false, noBye);
  enter(main(2), walk, undefined, noBye);
  enter(main(4), double, true, { ...exchange, ...noBye });
  handBye('Play Off', 2);
  enter(main(4), { matchUpStatus: DOUBLE_DEFAULT }, true, noBye);
  enter(main(1, 2), loss, true, noBye);
  const receiver = id('Play Off', 1);
  expect(marks(receiver)).toHaveLength(2);
  enter(main(4), won(2), false, { ...exchange, ...noBye });
  expect(place('Play Off', 2).bye).toBe(true);
  expect(stored(receiver).matchUpStatus).toBe(BYE);
  expect(marks(receiver)).toMatchObject([{ matchUpStatus: WALKOVER, sourceMatchUpId: main(1, 2) }]);
});

it('a manual bye keeps the receipt of two meeting exits in either order', () => {
  const start = open(CURTIS_CONSOLATION, DOUBLES, 8, 7);
  const defaults = { matchUpStatus: DOUBLE_DEFAULT } as const;
  const receiver = id('Play Off', 1);
  const source = main(4);
  enter(main(3), defaults, false, noBye);
  enter(source, double, true, { ...exchange, ...noBye });
  handBye('Play Off', 2);
  expect(marks(receiver)).toMatchObject([{ matchUpStatus: WALKOVER, sourceMatchUpId: main(2, 2) }]);
  enter(source, bothDefault, true, noBye);
  expect(stored(receiver).matchUpStatus).toBe(BYE);
  expect(place('Play Off', 2).bye).toBe(true);
  expect(marks(receiver)).toStrictEqual([
    { matchUpStatus: DEFAULTED, previousMatchUpStatus: DOUBLE_DEFAULT, sourceMatchUpId: main(2, 2) },
  ]);
  const after = snapshot();
  for (const early of [true, false]) {
    engine.setState(structuredClone(start), false);
    if (early) enter(main(3), defaults, false, noBye);
    enter(source, bothDefault, true, noBye);
    if (!early) enter(main(3), defaults, false, noBye);
    handBye('Play Off', 2);
    expect(snapshot()).toStrictEqual(after);
  }
});

it('a walkover arrives between two double defaults', () => {
  open(OLYMPIC, SINGLES, 16, 15);
  enter(east(6), bothDefault, false, noBye);
  enter(east(4), bothDefault, true, noBye);
  enter(east(5), { winningSide: 2, matchUpStatus: WALKOVER }, true, { ...exchange, ...noBye });
  expect(stored(east(5))).toMatchObject({ winningSide: 2, matchUpStatus: WALKOVER });
  expect(stored(east(4))).toMatchObject(bothDefault);
  expect(stored(east(6))).toMatchObject(bothDefault);
});

it('clearing a retirement restores the first loss beside a double walkover', () => {
  open(FIRST_MATCH_LOSER_CONSOLATION, DOUBLES, 16, 14);
  enter(main(2), double, undefined, giveBye);
  enter(main(4), { winningSide: 1 }, true, giveBye);
  const before = snapshot();
  enter(main(3), { winningSide: 1, matchUpStatus: RETIRED, sideStatusCodes: { 2: 'RJ' } }, undefined, giveBye);
  enter(main(3), { ...clear, matchUpStatus: TO_BE_PLAYED }, undefined, { ...exchange, ...giveBye });
  expect(snapshot()).toStrictEqual(before);
});

it('a losing player cannot displace the other loser beside a manual bye', () => {
  open(ADAPTIVE);
  const first = id('East', 1);
  enter(first, { matchUpStatus: CANCELLED }, false, noBye);
  handBye('West', 2);
  enter(id('East', 2), { winningSide: 2 }, true, noBye);
  const context = refuses(DRAW_POSITION_OCCUPIED, first, { matchUpStatus: RETIRED, winningSide: 1 }, true, {
    ...exchange,
    ...noBye,
  });
  expect(context).toMatchObject({
    loserDrawPosition: 2,
    targetDrawPositionIsUnfilled: false,
    loserTargetLink: { target: { structureId: structure('West').structureId } },
  });
});

it('clearing the first occupant leaves the other loser beside the hand bye', () => {
  const start = open(ADAPTIVE);
  const first = id('East', 1),
    other = id('East', 2);
  const remaining = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
  enter(other, won(2), undefined, noBye);
  enter(first, { matchUpStatus: CANCELLED }, true, { ...exchange, ...noBye });
  handBye('West', 1);
  enter(first, remaining, false, noBye);
  expect(place('West', 2).participantId).toBe(place('East', 3).participantId);
  enter(other, { ...clear, matchUpStatus: TO_BE_PLAYED }, true, { ...exchange, ...noBye });
  expect(place('West', 1).bye).toBe(true);
  expect(place('West', 2).participantId).toBe(place('East', 1).participantId);
  expect(stored(id('West', 1, 2)).drawPositions).toStrictEqual([2]);
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(first, { matchUpStatus: CANCELLED }, true, { ...exchange, ...noBye });
  handBye('West', 1);
  enter(first, remaining, false, noBye);
  expect(snapshot()).toStrictEqual(after);
});

it('a team returning to incomplete gives up its place and its walkover code', () => {
  open(ADAPTIVE, TEAM);
  const one = id('East', 3),
    two = id('East', 4);
  enter(one, walk, true);
  enter(two, { matchUpStatus: ABANDONED }, true);
  handBye('West', 4);
  enter(two, { winningSide: 2 }, undefined, exchange);
  enter(one, { matchUpStatus: INCOMPLETE }, true);
  expect(Object.hasOwn(stored(one), 'sideStatusCodes')).toBe(false);
  expect(place('West', 4).bye).toBe(true);
  expect(place('West', 3).participantId).toBe(place('East', 7).participantId);
});

it('a played replacement exchanges the opponents under an award and keeps the later entered result', () => {
  open(FIRST_ROUND_LOSER_CONSOLATION, DOUBLES, 8, 7);
  const source = main(4),
    held = consolation(2),
    later = consolation(1, 2);
  enter(main(3), won(1), true, exchange);
  enter(main(2), { winningSide: 1 }, true);
  enter(source, walk, true);
  expect(marks(held)[0]?.sourceMatchUpId).toBe(source);
  enter(later, retire, true, exchange);
  const laterBefore = structuredClone(stored(later));
  const incoming = place('Main', 7).participantId;
  expect(place('Consolation', 4).participantId).toBe(place('Main', 8).participantId);
  enter(source, won(2), true, exchange);
  expect(stored(source)).toMatchObject({
    winningSide: 2,
    matchUpStatus: COMPLETED,
    score: { scoreStringSide2: '6-1 6-1' },
  });
  expect(stored(main(2, 2)).drawPositions).toContain(8);
  expect(place('Consolation', 4).participantId).toBe(incoming);
  expect(stored(held)).toMatchObject({ winningSide: 1, matchUpStatus: WALKOVER });
  for (const k of ['sideStatusCodes', 'sideExitProvenance']) expect(Object.hasOwn(stored(held), k)).toBe(false);
  expect(stored(later)).toStrictEqual(laterBefore);
});

function startRelay(reverse = false) {
  const first = main(2),
    other = main(3);
  if (reverse) enter(other, loss, undefined, { ...exchange, ...noBye });
  enter(first, double, true, noBye);
  handBye('Consolation', 5);
  if (!reverse) enter(other, loss, undefined, { ...exchange, ...noBye });
}

it('an unpropagated loser still meets the existing position assignment', () => {
  open(FEED_IN_CHAMPIONSHIP, SINGLES, 8, 6);
  startRelay();
  const context = refuses(DRAW_POSITION_ASSIGNED, main(2, 2), loss, undefined, noBye);
  expect(context).toStrictEqual({ drawPosition: 2 });
});

it('a default and an earlier walkover on one side do not make two losing players', () => {
  const start = open(FEED_IN_CHAMPIONSHIP, SINGLES, 8, 6);
  const source = main(2, 2),
    held = consolation(1, 3),
    next = consolation(1, 4);
  const incoming = { matchUpStatus: DEFAULTED, winningSide: 2 } as const;
  startRelay();
  const prior = structuredClone(stored(held).sideExitProvenance);
  expect(marks(held)[0]?.sourceMatchUpId).toBe(main(2));
  enter(source, incoming, true, { ...exchange, ...noBye });
  expect(stored(held)).toMatchObject({ winningSide: 2, matchUpStatus: DEFAULTED });
  expect(marks(held)).toStrictEqual([
    { sourceMatchUpId: source, matchUpStatus: DEFAULTED, previousMatchUpStatus: DEFAULTED },
  ]);
  expect(stored(next).drawPositions).toContain(6);
  const standing = snapshot();
  enter(source, { winningSide: 2 }, true, noBye);
  expect(stored(source).matchUpStatus).toBe(COMPLETED);
  expect(stored(held)).toMatchObject({ winningSide: 2, matchUpStatus: WALKOVER });
  expect(stored(held).sideExitProvenance).toStrictEqual(prior);
  expect(stored(next).drawPositions).toContain(6);
  engine.setState(structuredClone(start), false);
  startRelay(true);
  enter(source, incoming, true, { ...exchange, ...noBye });
  expect(snapshot()).toStrictEqual(standing);
});

it('a score surviving a double default follows the replacement winner', () => {
  open(ADAPTIVE);
  const source = id('East', 4);
  enter(source, won(1), true, { ...exchange, ...noBye });
  enter(source, { matchUpStatus: DOUBLE_DEFAULT }, true, noBye);
  enter(id('East', 3), won(1), false, { ...exchange, ...noBye });
  enter(id('East', 2), firstDefault, true, noBye);
  enter(id('East', 1), won(2), undefined, noBye);
  enter(source, second, true, { ...exchange, ...noBye });
  expect(stored(source)).toMatchObject({
    winningSide: 1,
    matchUpStatus: DEFAULTED,
    score: { scoreStringSide1: '6-1 6-1' },
  });
  expect(stored(id('South', 1)).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(marks(id('South', 1))).toHaveLength(2);
});

it('two arms arriving together use the newly awarded player to identify both feeders', () => {
  open(CURTIS_CONSOLATION, DOUBLES, 16);
  enter(main(5), walk, true);
  enter(main(2), loss, true, exchange);
  enter(main(3), firstDefault, false);
  enter(main(4), { matchUpStatus: DOUBLE_WALKOVER }, false);
  enter(main(7), { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } }, false, exchange);
  enter(main(1), walk, true);
  enter(main(1, 2), loss);
  enter(main(8), { matchUpStatus: DOUBLE_WALKOVER }, true, exchange);
  enter(id('Consolation 1', 4, 2), double, undefined, exchange);
  enter(main(6), double, true);
  const target = id('Consolation 1', 1, 4);
  expect(stored(target)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [7] });
  expect(
    marks(target)
      .map((m) => m.sourceMatchUpId)
      .sort(),
  ).toStrictEqual([id('Consolation 1', 1, 3), id('Consolation 1', 2, 3)].sort());
});

it('an exchanged winner returns in their own position and inherits a scored final and the rematch seat', () => {
  open(DOUBLE_ELIMINATION, DOUBLES, 8, 5);
  const final = main(1, 4),
    source = id('Backdraw', 1, 4);
  enter(main(2), won(2), undefined, noBye);
  enter(main(1, 2), { matchUpStatus: RETIRED, winningSide: 1 }, true, noBye);
  enter(main(2, 2), walk, false, { ...exchange, ...noBye });
  enter(main(1, 3), won(2), true, noBye);
  enter(id('Backdraw', 2, 2), won(2), true, { ...exchange, ...noBye });
  enter(id('Backdraw', 1, 3), retire, undefined, noBye);
  enter(source, won(2), true, noBye);
  enter(final, won(1), true, { ...exchange, ...noBye });
  const score = structuredClone(stored(final).score);
  expect(stored(final).drawPositions).toStrictEqual([3, 6]);
  enter(source, { matchUpStatus: RETIRED, winningSide: 1 }, undefined, { ...exchange, ...noBye });
  expect(stored(final)).toMatchObject({ drawPositions: [1, 6], winningSide: 1 });
  expect(stored(final).score).toStrictEqual(score);
  expect(place('Decider', 1).participantId).toBe(place('Main', 1).participantId);
});

it('releasing a bye across a winner link leaves the same numbered position in the other draw', () => {
  const start = open(DOUBLE_ELIMINATION, SINGLES, 8, 5);
  const lead = main(1, 2),
    other = main(2, 2);
  enter(main(3), { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
  enter(lead, firstDefault, true);
  enter(other, { matchUpStatus: DOUBLE_DEFAULT }, true, exchange);
  expect(stored(main(1, 4))).toMatchObject({ drawPositions: [3], matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(stored(id('Backdraw', 1, 4)).drawPositions).toStrictEqual([1]);
  const standing = snapshot();
  engine.setState(structuredClone(start), false);
  enter(lead, firstDefault, true);
  enter(main(3), { matchUpStatus: DEFAULTED, winningSide: 1 }, true);
  enter(other, { matchUpStatus: DOUBLE_DEFAULT }, true, exchange);
  expect(snapshot()).toStrictEqual(standing);
});

it('an exchanged default advances the other loser through a reserved bye', () => {
  open(FIRST_MATCH_LOSER_CONSOLATION, DOUBLES, 16);
  enter(main(1), { winningSide: 2 }, false);
  enter(main(2), won(2), undefined, exchange);
  enter(main(2), second, true);
  expect(stored(consolation(1))).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(stored(consolation(1, 2))).toMatchObject({ matchUpStatus: BYE, drawPositions: [1, 5] });
  expect(stored(consolation(1, 3)).drawPositions).toStrictEqual([5]);
});

it('a retirement closes a reservation and takes the player through consecutive byes', () => {
  open(FIRST_MATCH_LOSER_CONSOLATION, DOUBLES, 16, 14);
  enter(main(4), won(1), true, exchange);
  enter(main(3), loss);
  enter(consolation(2), { winningSide: 1 }, false);
  enter(main(2), { matchUpStatus: DOUBLE_WALKOVER }, true);
  enter(main(3), { ...retire, sideStatusCodes: { 1: 'RJ' } }, undefined, exchange);
  expect(stored(consolation(2, 2)).matchUpStatus).toBe(BYE);
  expect(stored(consolation(1, 3))).toMatchObject({ matchUpStatus: BYE, drawPositions: [1, 7] });
  expect(stored(consolation(1, 4)).drawPositions).toStrictEqual([7]);
});

it('opening a reservation removes only the award that crossed it', () => {
  open(FIRST_MATCH_LOSER_CONSOLATION, SINGLES, 8, 7);
  const held = consolation(1, 3);
  enter(main(4), won(1));
  enter(main(3), won(2), true, exchange);
  enter(main(2), { ...retire, sideStatusCodes: { 1: 'RJ' } }, false);
  enter(main(1, 2), loss, true);
  enter(consolation(2), bothDefault, true, exchange);
  expect(stored(held).winningSide).toBe(1);
  enter(main(3), { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(stored(consolation(2, 2)).matchUpStatus).toBe(DEFAULTED);
  expect(stored(held)).toMatchObject({ drawPositions: [2, 4], matchUpStatus: TO_BE_PLAYED });
  for (const key of ['winningSide', 'sideExitProvenance']) expect(Object.hasOwn(stored(held), key)).toBe(false);
});

it('a double exit leaves a hand bye alone beside an independent advancement', () => {
  open(MODIFIED_FEED_IN_CHAMPIONSHIP);
  enter(main(2), { matchUpStatus: CANCELLED }, true, noBye);
  handBye('Consolation', 3);
  enter(main(4), walk, true, noBye);
  enter(main(3), won(1), true, noBye);
  enter(main(2, 2), double, false, { ...exchange, ...noBye });
  enter(main(1), bothDefault, undefined, noBye);
  expect(place('Consolation', 3).bye).toBe(true);
  expect(stored(consolation(1, 3)).drawPositions).toStrictEqual([4, 5]);
  expect(stored(main(1, 2)).matchUpStatus).toBe(DEFAULTED);
});

it('the first match reservation follows the two standing walkovers after the exchange', () => {
  const start = open(FIRST_MATCH_LOSER_CONSOLATION, SINGLES, 16, 12);
  const first = main(4),
    secondRound = main(2, 2),
    receiver = consolation(2, 2);
  enter(main(2), double, true);
  enter(first, walk, true);
  enter(secondRound, walk);
  expect(stored(receiver)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  const after = snapshot();
  engine.setState(structuredClone(start), false);
  enter(main(2), double, true);
  enter(first, won(2), true);
  enter(secondRound, walk);
  expect(stored(receiver).matchUpStatus).toBe(BYE);
  enter(first, walk, true, exchange);
  expect(snapshot()).toStrictEqual(after);
});

it('the new default replaces the walkover on the far side of a manual bye', () => {
  const start = open(FEED_IN_CHAMPIONSHIP, SINGLES);
  const source = main(3),
    other = main(4),
    through = consolation(2),
    held = consolation(2, 2);
  enter(source, { matchUpStatus: WALKOVER, winningSide: 2 }, true, noBye);
  enter(other, double, true, noBye);
  handBye('Consolation', 7);
  enter(source, firstDefault, undefined, { ...exchange, ...noBye });
  expect(marks(through)).toContainEqual(expect.objectContaining({ sourceMatchUpId: source, matchUpStatus: DEFAULTED }));
  expect(stored(held).matchUpStatus).toBe(DEFAULTED);
  expect(marks(held)).toStrictEqual([
    { sourceMatchUpId: source, matchUpStatus: DEFAULTED, previousMatchUpStatus: DEFAULTED },
  ]);
  expect(stored(held).sideStatusCodes).toStrictEqual({ 2: 'DM' });
  expect(Object.hasOwn(stored(held), 'winningSide')).toBe(false);
  const receiver = () => Object.fromEntries(Object.entries(stored(held)).filter(([key]) => key !== 'updatedAt'));
  const corrected = structuredClone(receiver());
  engine.setState(structuredClone(start), false);
  enter(other, double, true, noBye);
  handBye('Consolation', 7);
  enter(source, firstDefault, true, noBye);
  expect(receiver()).toStrictEqual(corrected);
});

it('changing a double exit beside a manual bye leaves the seat and the advance alone', () => {
  open(ADAPTIVE, SINGLES);
  const source = id('East', 3);
  enter(source, bothDefault, true);
  handBye('West', 3);
  const before = structuredClone(stored(id('West', 1, 2)));
  enter(source, double, true);
  expect(stored(source).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(stored(source).sideStatusCodes).toStrictEqual({ 1: 'WOWO', 2: 'WOWO' });
  expect(place('West', 3).bye).toBe(true);
  expect(stored(id('West', 2)).matchUpStatus).toBe(BYE);
  expect(stored(id('West', 1, 2))).toStrictEqual(before);
});

it('an exchange through a bye leaves the walkover entered on the backdraw', () => {
  open(DOUBLE_ELIMINATION, DOUBLES, 8, 5);
  const source = main(2),
    held = id('Backdraw', 2, 2);
  enter(source, firstDefault, false);
  enter(main(2, 2), won(2), true);
  enter(held, loss, true, exchange);
  const before = structuredClone(stored(held));
  enter(source, walk, true, exchange);
  expect(stored(source)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(stored(held)).toStrictEqual(before);
  expect(stored(id('Backdraw', 1, 3)).drawPositions).toContain(7);
});

it('an exchanged backdraw winner returns to the main draw in their original position', () => {
  open(DOUBLE_ELIMINATION, SINGLES, 8, 5);
  const last = id('Backdraw', 1, 4);
  const retired = { matchUpStatus: RETIRED, winningSide: 1, sideStatusCodes: { 2: 'RJ' } } as const;
  enter(main(3), won(1), true);
  enter(main(2, 2), won(1));
  enter(main(1, 2), walk, true);
  enter(main(1, 3), retired, true);
  enter(id('Backdraw', 1, 3), retired, true, exchange);
  enter(last, firstDefault, false);
  enter(last, { matchUpStatus: WALKOVER, winningSide: 1 }, true, exchange);
  expect(stored(last)).toMatchObject({ winningSide: 1, matchUpStatus: WALKOVER });
  expect(stored(main(1, 4)).drawPositions).toStrictEqual([1, 5]);
  expect(stored(main(1, 4)).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(places('Decider').some((seat) => seat.participantId)).toBe(false);
});

it('a pending exit beside a bye takes its opponent without disturbing an entered consolation score', () => {
  open(FEED_IN_CHAMPIONSHIP_TO_QF, SINGLES, 16, 14);
  enter(main(2), { matchUpStatus: DOUBLE_WALKOVER }, true);
  enter(main(5), loss, undefined, exchange);
  enter(main(6), second, true, exchange);
  enter(main(3, 2), walk, true);
  enter(main(7), { matchUpStatus: WALKOVER, winningSide: 2 }, false, exchange);
  enter(main(3), double, false, exchange);
  const held = consolation(2, 3);
  enter(held, won(2), true);
  const prior = structuredClone(stored(held));
  enter(main(4), loss, true);
  expect(stored(main(2, 2))).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2 });
  expect(stored(main(1, 3)).drawPositions).toStrictEqual([1, 8]);
  expect(stored(consolation(2, 2))).toMatchObject({
    matchUpStatus: DOUBLE_WALKOVER,
    sideStatusCodes: { 1: 'W1', 2: 'W1' },
  });
  expect(stored(held)).toStrictEqual(prior);
});

it('a played line in a retirement leaves the reason carried by the other team alone', () => {
  open(PLAYOFF, TEAM, 16, 12);
  const one = id('1-16', 5);
  enter(one, retire, true, noBye);
  enter(id('1-16', 2), walk, true, { ...exchange, ...noBye });
  const held = id('9-16', 1, 2);
  const line = defined(stored(one).tieMatchUps?.find((m) => m.collectionPosition === 2));
  enter(line.matchUpId, won(2), false, noBye);
  expect(stored(line.matchUpId).winningSide).toBe(2);
  expect(stored(held).matchUpStatus).toBe(WALKOVER);
  expect(stored(held).sideStatusCodes).toStrictEqual({ 1: 'W1' });
});

it('a backdraw winner already in the main final does not get a second place in the decider', () => {
  open(DOUBLE_ELIMINATION, DOUBLES, 8, 5);
  const last = id('Backdraw', 1, 4);
  const retired = { matchUpStatus: RETIRED, winningSide: 1 } as const;
  enter(main(2), won(2), undefined, noBye);
  enter(main(1, 2), retired, true, noBye);
  enter(main(2, 2), walk, false, { ...noBye, ...exchange });
  enter(main(1, 3), won(2), true, noBye);
  enter(id('Backdraw', 2, 2), won(2), true, { ...noBye, ...exchange });
  enter(id('Backdraw', 1, 3), retire, undefined, noBye);
  enter(last, won(2), true, { ...noBye, ...exchange });
  enter(main(1, 4), won(1), true, { ...noBye, ...exchange });
  enter(last, retired, undefined, { ...noBye, ...exchange });
  expect(stored(last)).toMatchObject({ matchUpStatus: RETIRED, winningSide: 1 });
  const players = places('Decider').map((seat) => seat.participantId);
  expect(players.every(Boolean)).toBe(true);
  expect(new Set(players).size).toBe(2);
  expect(stored(id('Decider', 1)).matchUpStatus).toBe(TO_BE_PLAYED);
});
