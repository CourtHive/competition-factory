import { attachTeamLineUps, fixtureCalls } from '@Tests/testHarness/outcome/fixtureResult';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { defined } from '@Tests/helpers/defined';
import { won } from '@Tests/testHarness/outcome/directionFixtures';
import { assertResultNotices } from '@Tests/testHarness/outcome/assertResultNotices';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { playCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { setSubscriptions } from '@Global/state/globalState';
import { draw, drawId, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  CANNOT_CHANGE_OUTCOME,
  INVALID_VALUES,
  RESULTS_DOWNSTREAM,
  INVALID_MATCHUP_STATUS,
  MISSING_ASSIGNMENTS,
} from '@Constants/errorConditionConstants';
import {
  BYE,
  CANCELLED,
  DOUBLE_WALKOVER,
  RETIRED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { DOUBLES, SINGLES, TEAM } from '@Constants/eventConstants';
import { PAGE_PLAYOFF } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true } satisfies MatchUpOutcome & {
  clearStatusCodes: boolean;
};
const first = 'Qualifier 1';
const other = 'Eliminator';
const award = 'Qualifier 2';
const final = 'Final';
const walkover = { winningSide: 2, matchUpStatus: WALKOVER, sideStatusCodes: { 1: 'W1' } } as const;
const win = { winningSide: 1 } as const;

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function open(eventType: typeof SINGLES | typeof DOUBLES | typeof TEAM) {
  setClock('2026-10-25T00:01:00.000Z');
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4, drawType: PAGE_PLAYOFF, eventType }],
      setState: true,
      nonRandom: 1,
    }).success,
  ).toBe(true);
  if (eventType === TEAM) attachTeamLineUps(drawId);
  return structuredClone(storedRecord());
}

const round = (name: string) => defined(draw().structures?.find((s) => s.structureName === name));
const match = (name: string) => stored(defined(matchUpsOf(round(name)))[0].matchUpId);
const assignments = (name: string) => defined(positionAssignmentsOf(round(name)));
const seats = (name: string) => assignments(name).map((s) => s.participantId);
function enter(name: string, outcome: MatchUpOutcome, propagateExitStatus = true, extra: Record<string, unknown> = {}) {
  for (const params of fixtureCalls({
    drawId,
    matchUpId: match(name).matchUpId,
    outcome,
    propagateExitStatus,
    ...extra,
  })) {
    const prepared = structuredClone(storedRecord());
    const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
    const writer = vi.spyOn(stateWriter, 'setMatchUpState').mockClear();
    const actual = playCall({
      prepared,
      params,
    });
    expect(actual.result.success, JSON.stringify(actual.result)).toBe(true);
    assertResultNotices({ ...actual, recordBefore: JSON.stringify(prepared) });
    expect(recorder.mock.calls.length).toBe(0);
    expect(writer.mock.calls.length).toBe(0);
  }
}

it.each([SINGLES, DOUBLES, TEAM] as const)('%s carries the reason with the losing player in both orders', (kind) => {
  const start = open(kind);
  const [loser, direct] = seats(first);
  const [opponent] = seats(other);
  for (const early of [true, false]) {
    engine.setState(structuredClone(start), false);
    if (early) enter(first, walkover);
    enter(other, win);
    if (!early) enter(first, walkover);
    expect(seats(award)).toStrictEqual(early ? [loser, opponent] : [opponent, loser]);
    expect(match(award).winningSide).toBe(early ? 2 : 1);
    expect(match(award).sideStatusCodes).toStrictEqual({ [early ? 1 : 2]: 'W1' });
    expect(Object.values(match(award).sideExitProvenance!)).toStrictEqual([
      { sourceMatchUpId: match(first).matchUpId, previousMatchUpStatus: WALKOVER, matchUpStatus: WALKOVER },
    ]);
    expect(Object.hasOwn(match(award), 'score')).toBe(false);
    expect(seats(final)).toStrictEqual([direct, opponent]);
    expect(match(final).matchUpStatus).toBe(TO_BE_PLAYED);
  }
});

it('a double exit meets a carried default in either order', () => {
  const start = open(DOUBLES);
  const loss = { winningSide: 1, matchUpStatus: DEFAULTED, sideStatusCodes: { 2: 'DM' } } as const;
  for (const early of [false, true]) {
    engine.setState(structuredClone(start), false);
    if (early) enter(first, loss);
    enter(other, { matchUpStatus: DOUBLE_DEFAULT }, false);
    if (!early) enter(first, loss);
    expect(match(award).matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(Object.hasOwn(match(award), 'winningSide')).toBe(false);
    expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'DM' });
    expect(match(final).matchUpStatus).toBe(DEFAULTED);
    expect(match(final).winningSide).toBe(1);
    enter(other, clear);
    expect(match(award).matchUpStatus).toBe(DEFAULTED);
    expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'DM' });
    expect(match(final).matchUpStatus).toBe(TO_BE_PLAYED);
  }
});

const defaulted = { winningSide: 1, matchUpStatus: DEFAULTED, sideStatusCodes: { 2: 'DM' } } as const;
const walkoverOne = { winningSide: 1, matchUpStatus: WALKOVER, sideStatusCodes: { 2: 'W1' } } as const;

function refused(name: string, outcome: MatchUpOutcome, error: unknown, propagateExitStatus = true) {
  const prepared = structuredClone(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall').mockClear();
  const writer = vi.spyOn(stateWriter, 'setMatchUpState').mockClear();
  const actual = playCall({
    prepared,
    params: { drawId, matchUpId: match(name).matchUpId, outcome, propagateExitStatus },
  });
  expect(actual.result.error).toStrictEqual(error);
  expect(storedRecord()).toStrictEqual(prepared);
  expect(recorder.mock.calls.length).toBe(0);
  expect(writer.mock.calls.length).toBe(0);
  return actual.result.context;
}

it('keeps an entered result when the same winner changes a walkover into a carried default', () => {
  open(SINGLES);
  enter(first, walkoverOne, false);
  enter(other, win);
  enter(award, { winningSide: 2, matchUpStatus: RETIRED }, false);
  expect(refused(first, defaulted, CANNOT_CHANGE_OUTCOME)).toMatchObject({ blockingMatchUpId: match(award).matchUpId });
});

const doubleWalkover = { matchUpStatus: DOUBLE_WALKOVER } as const;
const codedDouble = { ...doubleWalkover, sideStatusCodes: { 1: 'WOWO', 2: 'WOWO' } } as const;
const doubleDefault = { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } } as const;
const defaultTwo = { winningSide: 2, matchUpStatus: DEFAULTED, sideStatusCodes: { 1: 'DM' } } as const;
const retiredOne = { winningSide: 1, matchUpStatus: RETIRED, sideStatusCodes: { 2: 'RJ' } } as const;
const retiredTwo = { winningSide: 2, matchUpStatus: RETIRED } as const;

function decisions() {
  return [first, other, award, final].map((name) => {
    const value = match(name);
    const keys = [
      'matchUpStatus',
      'winningSide',
      'score',
      'sideStatusCodes',
      'matchUpStatusCode',
      'sideExitProvenance',
      'drawPositions',
    ];
    return structuredClone({
      seats: assignments(name),
      result: Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key))),
    });
  });
}

it.each([
  [DOUBLES, walkoverOne, doubleWalkover, walkoverOne, true, false, true, undefined],
  [DOUBLES, walkoverOne, doubleWalkover, walkover, true, false, false, undefined],
  [DOUBLES, walkoverOne, doubleWalkover, won(1), false, false, false, undefined],
  [SINGLES, defaultTwo, codedDouble, retiredOne, true, true, true, undefined],
  [SINGLES, walkover, doubleDefault, { winningSide: 1, matchUpStatus: WALKOVER }, true, true, true, { 2: 'DM' }],
  [SINGLES, walkover, codedDouble, { winningSide: 2, matchUpStatus: DEFAULTED }, false, true, true, { 1: 'WOWO' }],
  [DOUBLES, walkoverOne, codedDouble, retiredTwo, true, false, false, { 1: 'WOWO' }],
  [SINGLES, walkoverOne, codedDouble, { winningSide: 1, matchUpStatus: WALKOVER }, false, true, false, { 2: 'WOWO' }],
] as const)(
  'replacing a double exit leaves just the two standing results, case %#',
  (kind, loss, both, replacement, carry, doubleExitPropagateBye, allowChangePropagation, kept) => {
    const start = open(kind);
    const policyDefinitions = { progression: { doubleExitPropagateBye } };
    enter(first, loss, true, { policyDefinitions });
    // With no replacement code, the standing result includes the reason
    // on the side that still exited. The winning side loses its reason.
    enter(other, kept ? { ...replacement, sideStatusCodes: kept } : replacement, carry, { policyDefinitions });
    const fresh = decisions();
    for (const early of [false, true]) {
      engine.setState(structuredClone(start), false);
      if (early) enter(first, loss, true, { policyDefinitions });
      enter(other, both, false, { policyDefinitions });
      if (!early) enter(first, loss, true, { policyDefinitions });
      expect([DOUBLE_DEFAULT, DOUBLE_WALKOVER]).toContain(match(award).matchUpStatus);
      expect(match(final).winningSide).toBe(1);
      enter(other, replacement, carry, { policyDefinitions, allowChangePropagation });
      expect(decisions()).toStrictEqual(fresh);
    }
  },
);

it('refuses an unverified change of feeder without altering either award', () => {
  open(DOUBLES);
  enter(other, walkoverOne);
  enter(first, walkoverOne);
  refused(first, walkover, INVALID_VALUES);
});

it.each([true, false])('the exit waits one round short of the called-off final, cancelled first %s', (early) => {
  open(DOUBLES);
  if (early) enter(final, { matchUpStatus: CANCELLED });
  enter(other, { matchUpStatus: DOUBLE_DEFAULT, sideStatusCodes: { 1: 'DM', 2: 'DM' } });
  if (!early) enter(final, { matchUpStatus: CANCELLED });
  expect(match(award).matchUpStatus).toBe(DEFAULTED);
  expect(Object.hasOwn(match(award), 'winningSide')).toBe(false);
  expect(Object.values(match(award).sideExitProvenance!)).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: match(other).matchUpId, matchUpStatus: DEFAULTED }),
  );
  expect(match(final).matchUpStatus).toBe(CANCELLED);
  expect(Object.hasOwn(match(final), 'sideExitProvenance')).toBe(false);
});

it.each([SINGLES, DOUBLES, TEAM] as const)('%s leaves a hand bye and its first opponent in the final', (kind) => {
  open(kind);
  enter(first, { matchUpStatus: DOUBLE_WALKOVER });
  const structureId = round(final).structureId;
  expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 1 }).success).toBe(true);
  enter(first, win, false);
  const direct = seats(first)[0];
  expect(seats(final)).toStrictEqual([undefined, direct]);
  enter(other, win, false);
  enter(award, win);
  expect(match(award).winningSide).toBe(1);
  expect(assignments(final)[0].bye).toBe(true);
  expect(seats(final)).toStrictEqual([undefined, direct]);
  expect(match(final).matchUpStatus).toBe(BYE);
  expect(Object.hasOwn(match(final), 'winningSide')).toBe(false);
});

it('an allowed winner change keeps the entered retirement on the same side', () => {
  open(DOUBLES);
  enter(other, { winningSide: 1, matchUpStatus: RETIRED, sideStatusCodes: { 2: 'RJ' } });
  enter(first, walkoverOne, false);
  enter(award, { winningSide: 2, matchUpStatus: RETIRED, sideStatusCodes: { 1: 'RJ' } });
  const [oldWinner, newWinner] = seats(first);
  enter(first, won(2), true, { allowChangePropagation: true });
  expect(seats(award)).toStrictEqual([seats(other)[0], oldWinner]);
  expect(match(award)).toMatchObject({ matchUpStatus: RETIRED, winningSide: 2, sideStatusCodes: { 1: 'RJ' } });
  expect(seats(final)).toStrictEqual([newWinner, oldWinner]);
});

it.each([true, false])(
  'a carried reason follows the retirement setting %s and disappears on clear',
  (carryRetirement) => {
    const start = open(SINGLES);
    enter(first, walkover);
    enter(other, win);
    const retired = { winningSide: 2, matchUpStatus: RETIRED, sideStatusCodes: { 1: 'RJ' } } as const;
    const options = { propagateRetirementAsExit: carryRetirement };
    enter(first, retired, true, options);
    const status = match(award).matchUpStatus;
    const receipt = structuredClone(match(award).sideExitProvenance);
    const code = structuredClone(match(award).sideStatusCodes);
    expect(status).toBe(carryRetirement ? WALKOVER : TO_BE_PLAYED);
    enter(first, clear);
    expect(Object.hasOwn(match(first), 'score')).toBe(false);
    expect(Object.hasOwn(match(award), 'sideStatusCodes')).toBe(false);
    expect(Object.hasOwn(match(award), 'sideExitProvenance')).toBe(false);
    expect(seats(final)).toStrictEqual([undefined, undefined]);
    const remaining = seats(award).filter(Boolean);
    engine.setState(structuredClone(start), false);
    enter(other, win);
    expect(seats(award).filter(Boolean)).toStrictEqual(remaining);
    expect(match(award).matchUpStatus).toBe(TO_BE_PLAYED);
    engine.setState(structuredClone(start), false);
    enter(first, retired, true, options);
    enter(other, win);
    expect(match(award).matchUpStatus).toBe(status);
    expect(match(award).sideExitProvenance).toStrictEqual(receipt);
    expect(match(award).sideStatusCodes).toStrictEqual(code);
  },
);

it('only the entered final holds the loser of a carried exit', () => {
  open(DOUBLES);
  enter(first, walkover);
  enter(other, win);
  enter(final, won(1));
  expect(refused(first, clear, RESULTS_DOWNSTREAM)).toStrictEqual({ blockingMatchUpId: match(final).matchUpId });
  enter(final, clear);
  enter(first, clear);
  expect(match(award).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(seats(final)).toStrictEqual([undefined, undefined]);
});

it.each([DOUBLES, TEAM] as const)('%s cannot score a final once the award that supplied a finalist is gone', (kind) => {
  open(kind);
  if (kind === TEAM)
    engine.attachPolicies({ policyDefinitions: { scoring: { requireParticipantsForScoring: false } } });
  const start = structuredClone(storedRecord());
  const change = kind === TEAM ? defaultTwo : retiredTwo;
  const checkFinal = () => {
    expect(match(award).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(seats(final).filter(Boolean)).toStrictEqual([seats(first)[1]]);
    return refused(final, doubleWalkover, kind === TEAM ? MISSING_ASSIGNMENTS : INVALID_MATCHUP_STATUS);
  };
  enter(other, win);
  enter(first, defaultTwo);
  expect(seats(final).filter(Boolean)).toHaveLength(2);
  enter(first, change, false);
  const corrected = checkFinal();
  for (const early of [true, false]) {
    engine.setState(structuredClone(start), false);
    if (early) enter(first, change, false);
    enter(other, win);
    if (!early) enter(first, change, false);
    expect(checkFinal()).toStrictEqual(corrected);
  }
});

it('a relabel underneath an entered final leaves a carried default, which can only be changed at its source', () => {
  const start = open(SINGLES);
  const fromDefault = () => {
    const result = refused(award, { matchUpStatus: WALKOVER, winningSide: 2 }, CANNOT_CHANGE_OUTCOME);
    expect(result).toStrictEqual({ matchUpStatus: DEFAULTED });
    expect(match(award).matchUpStatus).toBe(DEFAULTED);
    expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'DM' });
    return decisions();
  };
  enter(first, walkover);
  enter(other, retiredOne);
  enter(final, walkover);
  enter(first, defaultTwo, true, { allowChangePropagation: true, propagateExitStatus: undefined });
  const changed = fromDefault();
  engine.setState(structuredClone(start), false);
  enter(first, defaultTwo);
  enter(other, retiredOne);
  enter(final, walkover);
  expect(fromDefault()).toStrictEqual(changed);
});

it('a loser already beside a hand bye keeps that place when the other winner arrives', () => {
  open(DOUBLES);
  const policyDefinitions = { progression: { doubleExitPropagateBye: false } };
  const options = { policyDefinitions };
  enter(first, codedDouble, false, options);
  const structureId = round(award).structureId;
  expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition: 2 }).success).toBe(true);
  enter(first, won(1), false, options);
  const [direct, loser] = seats(first);
  expect(seats(award)).toStrictEqual([loser, undefined]);
  expect(seats(final)).toStrictEqual([direct, loser]);
  enter(other, retiredOne, true, options);
  expect(match(award).matchUpStatus).toBe(BYE);
  expect(seats(award)).toStrictEqual([loser, undefined]);
  expect(assignments(award)[1].bye).toBe(true);
  expect(seats(final)).toStrictEqual([direct, loser]);
  expect(match(final).matchUpStatus).toBe(TO_BE_PLAYED);
});

function placeBye(name: string, drawPosition: number) {
  const structureId = round(name).structureId;
  expect(engine.assignDrawPositionBye({ drawId, structureId, drawPosition }).success).toBe(true);
  expect(match(name).matchUpStatus).toBe(BYE);
}

it('a carried loss cannot enter a qualifier closed by a manual bye', () => {
  open(SINGLES);
  enter(first, { matchUpStatus: CANCELLED });
  placeBye(award, 1);
  refused(first, walkoverOne, INVALID_VALUES);
  expect(match(first).matchUpStatus).toBe(CANCELLED);
  expect(assignments(award)[0].bye).toBe(true);
  expect(seats(final)).toStrictEqual([undefined, undefined]);
});

it('a different double exit cannot replace the two defaults behind a manual final bye', () => {
  open(SINGLES);
  enter(other, doubleDefault, false, { allowChangePropagation: true });
  enter(first, doubleDefault, false);
  placeBye(final, 1);
  refused(first, doubleWalkover, INVALID_VALUES, false);
  expect(match(first).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(match(award).matchUpStatus).toBe(BYE);
  expect(assignments(final)[0].bye).toBe(true);
});

it('a default replacing two defaults occupies only the available place in the final', () => {
  open(DOUBLES);
  enter(first, doubleDefault, false);
  placeBye(final, 1);
  enter(first, { matchUpStatus: DEFAULTED, winningSide: 2 });
  expect(seats(final)).toStrictEqual([undefined, seats(first)[1]]);
  expect(match(final).matchUpStatus).toBe(BYE);
  expect(match(award).matchUpStatus).toBe(DEFAULTED);
  expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'DM' });
  expect(Object.hasOwn(match(award), 'winningSide')).toBe(false);
});

it('two empty advances leave the final bye without a player or winner', () => {
  open(SINGLES);
  const options = { policyDefinitions: { progression: { doubleExitPropagateBye: false } } };
  enter(first, codedDouble, false, options);
  placeBye(final, 1);
  enter(other, codedDouble, true, { ...options, allowChangePropagation: true });
  expect(match(award).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match(final).matchUpStatus).toBe(BYE);
  expect(seats(final)).toStrictEqual([undefined, undefined]);
  expect(Object.hasOwn(match(final), 'winningSide')).toBe(false);
});

it('the direct winner takes the remaining place when both feeders have scores', () => {
  open(SINGLES);
  const options = { policyDefinitions: { progression: { doubleExitPropagateBye: false } } };
  enter(first, codedDouble, false, options);
  placeBye(final, 1);
  enter(other, won(1), true, options);
  enter(first, won(2), true, { ...options, allowChangePropagation: true });
  expect(seats(final)).toStrictEqual([undefined, seats(first)[1]]);
  expect(assignments(final)[0].bye).toBe(true);
  expect(seats(award)).toContain(seats(other)[0]);
  expect(seats(award)).toContain(seats(first)[0]);
  expect(match(award).matchUpStatus).toBe(TO_BE_PLAYED);
});

it('an exchange preserves a double default entered in the next qualifier', () => {
  open(SINGLES);
  enter(first, walkover, false, { allowChangePropagation: true });
  enter(other, walkoverOne, false);
  enter(award, doubleDefault);
  enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, true, { allowChangePropagation: true });
  expect(match(award).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'DM', 2: 'DM' });
  expect(match(final)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(seats(final)[0]).toBe(seats(first)[0]);
});

it('a team reaching a double walkover keeps only the reason carried by an actual team', () => {
  open(TEAM);
  enter(other, codedDouble, true, { allowChangePropagation: true });
  enter(first, walkover);
  expect(match(award).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match(award).sideStatusCodes).toStrictEqual({ 1: 'W1' });
  expect(match(final)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(Object.hasOwn(match(final), 'sideStatusCodes')).toBe(false);
});

it('clearing status codes on an empty bye leaves the double exit in the feeder', () => {
  open(SINGLES);
  enter(first, doubleWalkover, false);
  expect(match(award).matchUpStatus).toBe(BYE);
  const before = decisions();
  enter(award, clear, false, { allowChangePropagation: true });
  expect(decisions()).toStrictEqual(before);
});

it('a carried default cannot take the place beside a final bye when the other qualifier is occupied', () => {
  open(SINGLES);
  enter(first, doubleDefault, false);
  placeBye(final, 1);
  enter(first, clear, false, { allowChangePropagation: true });
  enter(other, retiredOne, true, { allowChangePropagation: true });
  expect(seats(award)).toContain(seats(other)[0]);
  refused(first, { matchUpStatus: DEFAULTED, winningSide: 2 }, INVALID_VALUES);
  expect(assignments(final)[0].bye).toBe(true);
  expect(match(first).matchUpStatus).toBe(TO_BE_PLAYED);
});
