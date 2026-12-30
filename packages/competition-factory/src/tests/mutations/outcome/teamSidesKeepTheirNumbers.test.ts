import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { ensuredDualSides } from '@Mutate/matchUps/lineUps/ensureSideLineUps';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { afterEach, expect, it, vi } from 'vitest';

// constants and types
import { ABANDONED, CANCELLED, WALKOVER, DEFAULTED, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import {
  SINGLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  MAIN,
  CONSOLATION,
} from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { MODIFY_MATCHUP } from '@Constants/topicConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'team-sides';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: SINGLES, matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const notice = vi.fn();

function start(drawSize = 4, drawType: string = SINGLE_ELIMINATION) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-18T11:00:00Z'));
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize, drawType, eventType: TEAM, tieFormat }],
      nonRandom: 9,
      setState: true,
    }).success,
  ).toBe(true);
  expect(
    engine.attachPolicies({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
    }).success,
  ).toBe(true);
  expect(generateAndAttachLineUps(engine, { drawId, useDefaultEventRanking: true }).success).toBe(true);
  deleteNotices();
  setSubscriptions({ subscriptions: { [MODIFY_MATCHUP]: notice } });
  return structuredClone(storedRecord());
}
afterEach(() => {
  vi.useRealTimers();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

function at(round: number, position: number, stage: string = MAIN) {
  const matches = engine.allDrawMatchUps({ drawId, inContext: true }).matchUps;
  const match = defined(
    matches?.find(
      (m) => m.tieMatchUps?.length && m.stage === stage && m.roundNumber === round && m.roundPosition === position,
    ),
  );
  const structures = storedRecord().events?.[0].drawDefinitions?.[0].structures;
  return defined(structures?.flatMap((s) => matchUpsOf(s) ?? []).find((m) => m.matchUpId === match.matchUpId));
}

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus = false) {
  notice.mockClear();
  const result = engine.setMatchUpStatus({ matchUpId, drawId, outcome, propagateExitStatus });
  expect(result.error).toBeUndefined();
  expect(result.success).toBe(true);
  expect(notice).toHaveBeenCalled();
  const state = structuredClone({ result, changes: notice.mock.calls, record: storedRecord() });
  compareUpdateTimesByPresence(state);
  return state;
}

// An extra correction advances the update stamps by one tick. Keep the keys and all scoring times.
function compareUpdateTimesByPresence(value: unknown) {
  if (!value || typeof value !== 'object') return;
  if ('updatedAt' in value && typeof value.updatedAt === 'string') value.updatedAt = 'present';
  for (const child of Object.values(value)) compareUpdateTimesByPresence(child);
}

function expectConsistentDraw() {
  expect(drawInvariants(storedRecord())).toEqual([]);
}

for (const onLine of [false, true]) {
  it.each([ABANDONED, CANCELLED] as const)(
    `numbers both empty seats after %s on the ${onLine ? 'line' : 'dual'}`,
    (matchUpStatus) => {
      start();
      const final = at(2, 1);
      const target = onLine ? defined(final.tieMatchUps?.[0]) : final;
      enter(target.matchUpId, { matchUpStatus });
      expect(at(2, 1).sides).toStrictEqual([{ sideNumber: 1 }, { sideNumber: 2 }]);
      expectConsistentDraw();
    },
  );
}

it.each([WALKOVER, DEFAULTED] as const)(
  'numbers the missing opponent after a line %s with one team present',
  (matchUpStatus) => {
    const empty = start();
    const arrive = () => enter(at(1, 1).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
    const line = () => defined(at(2, 1).tieMatchUps?.[0]).matchUpId;
    const finalExit = () => enter(line(), { matchUpStatus, winningSide: 1 });
    const first = arrive();
    const previous = matchUpStatus === WALKOVER ? DEFAULTED : WALKOVER;
    enter(line(), { matchUpStatus: previous, winningSide: 1 });
    const before = structuredClone(at(2, 1).sides?.[0].lineUp);
    expect(before).toHaveLength(3);
    expect(at(2, 1).sides?.[1]).toStrictEqual({ sideNumber: 2 });
    expectConsistentDraw();
    const last = finalExit();
    expect(at(2, 1).sides?.[0].lineUp).toStrictEqual(before);
    expect(at(2, 1).sides?.[1]).toStrictEqual({ sideNumber: 2 });
    expectConsistentDraw();

    expect(engine.setState(empty).success).toBe(true);
    expect(arrive()).toStrictEqual(first);
    expect(finalExit()).toStrictEqual(last);
  },
);

it('numbers the open seat opposite a walkover carried past a bye', () => {
  const empty = start(16, FIRST_ROUND_LOSER_CONSOLATION);
  const carry = () => enter(at(1, 7).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, true);
  const bye = () => enter(at(1, 8).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, true);
  const landing = () => at(2, 2, CONSOLATION);
  carry();
  expectConsistentDraw();
  bye();
  const target = structuredClone(landing());
  expect(target.sides?.map((s) => s.sideNumber)).toStrictEqual([1, 2]);
  expect(target.sides?.[0]).toStrictEqual({ sideNumber: 1 });
  expect(target.sides?.[1].lineUp).toHaveLength(3);
  expect(target.drawPositions).toStrictEqual([7]);
  expect(target.matchUpStatus).toBe(WALKOVER);
  expect(target.winningSide).toBeUndefined();
  expect(Object.values(target.sideExitProvenance ?? {})).toHaveLength(1);
  expectConsistentDraw();

  expect(engine.setState(empty).success).toBe(true);
  bye();
  expectConsistentDraw();
  carry();
  // The occupied side can also store display and position details when the exit arrives first.
  // Compare the seat itself, both line-ups, the exit receipt and the results in both orders.
  const fresh = landing();
  expect(fresh.sides?.[0]).toStrictEqual({ sideNumber: 1 });
  expect(fresh.sides?.[1].sideNumber).toBe(2);
  expect(fresh.sides?.[1].lineUp).toStrictEqual(target.sides?.[1].lineUp);
  expect(fresh.drawPositions).toStrictEqual(target.drawPositions);
  expect(fresh.sideExitProvenance).toStrictEqual(target.sideExitProvenance);
  expect(fresh.matchUpStatus).toBe(target.matchUpStatus);
  expect(fresh.winningSide).toBe(target.winningSide);
  expect(fresh.score).toStrictEqual(target.score);
  expect(fresh.tieMatchUps).toStrictEqual(target.tieMatchUps);
  expectConsistentDraw();
});

it('keeps explicit numbers and retained details when the context omits an empty seat number', () => {
  const rawSides = [{ sideNumber: 2, notes: 'retained' }];
  expect(ensuredDualSides({ contextSides: [{ sideNumber: 1 }, {}], rawSides })).toStrictEqual([
    { sideNumber: 1 },
    { sideNumber: 2, notes: 'retained' },
  ]);
  const reversed = [{ sideNumber: 2 }, { sideNumber: 1 }];
  expect(ensuredDualSides({ contextSides: reversed })).toStrictEqual(reversed);
});
