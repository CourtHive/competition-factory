import { getProvider, getTournamentRecords, setSubscriptions } from '@Global/state/globalState';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';

import { PRODUCED_EXIT_POLICY } from '@Tests/testHarness/exitPropagation/producedExitPolicy';
import { playForward as prepareForward } from '@Tests/testHarness/exitPropagation/driver';
import { prepareHeldCarryCorrection } from '@Tests/testHarness/outcome/directionFixtures';
import { resolveTieFormat, tieFormatConstants } from '@courthive/competition-catalogue';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { HELD_BYE_REMOVALS } from '@Tests/testHarness/outcome/directionFixtures';
import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { toBePlayed } from '@Fixtures/scoring/outcomes/toBePlayed';
import { unwindWalk } from '@Mutate/matchUps/outcome/unwindWalk';
import { getMatchUpsMap } from '@Query/matchUps/getMatchUpsMap';
import { applyOutcomeOps } from '@Mutate/matchUps/outcome/ops';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { afterEach, expect, it, vi } from 'vitest';
import {
  assignmentViewFixture,
  STANDING_BYE_CAPTURES,
  NOTICE_RELAY_CARRIES,
  AWARDED_PRODUCED_RELAY,
  PRODUCED_RELAY,
  CARRIER_SENT_ON,
  STANDALONE_INDIRECT_CLEARS,
  CONVERGED_PRODUCED_RELAYS,
  STANDALONE_CARRIED_CONVERGENCES,
  TERMINAL_RELAY_CAPTURES,
  OCCUPIED_FINAL_RELAY_CAPTURES,
  INDIRECT_COMPOUND_CLEARS,
  play as prepareDirection,
  findTarget,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { TEAM, SINGLES, DOUBLES } from '@Constants/eventConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { setClock } from '@Tools/clock';
import {
  COMPASS,
  CURTIS_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
} from '@Constants/drawDefinitionConstants';
import {
  ROUND_ROBIN,
  FIRST_MATCH_LOSER_CONSOLATION,
  MAIN,
  CONSOLATION,
  QUALIFYING,
} from '@Constants/drawDefinitionConstants';

import {
  MODIFY_MATCHUP,
  UPDATE_INCONTEXT_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  MODIFY_DRAW_DEFINITION,
} from '@Constants/topicConstants';
import {
  DOUBLE_WALKOVER,
  DOUBLE_DEFAULT,
  RETIRED,
  DEFAULTED,
  WALKOVER,
  TO_BE_PLAYED,
  BYE,
} from '@Constants/matchUpStatusConstants';

const { DOMINANT_DUO, USTA_COLLEGE } = tieFormatConstants;

const counter = vi.hoisted(() => ({
  active: false,
  calls: 0,
  prepare: undefined as ((params: any) => void) | undefined,
}));
vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (load) => {
  const actual: any = await load();
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      counter.prepare?.(args[0]);
      if (counter.active) counter.calls++;
      return actual.setMatchUpState(...args);
    },
  };
});

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.graph.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  counter.active = false;
  counter.prepare = undefined;
  setSubscriptions({ subscriptions: {} });

  setClock();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// a notice for a matchUp, a draw or a structure's assignments is buffered under its tournament and the entity's id
const heldKey = (tournamentId: string, entityId: string) => `${tournamentId}|${entityId}`;

function fresh(drawProfile = {}, policyDefinitions = {}, nonRandom = 1, hasLineUps = true) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-08T12:00:00.000Z'));

  const generated = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, ...drawProfile }],
    policyDefinitions,
    nonRandom,
    setState: true,
  });
  expect(generated.success).toBe(true);
  if (hasLineUps && 'eventType' in drawProfile && drawProfile.eventType === TEAM)
    expect(
      generateAndAttachLineUps(tournamentEngine, { drawId: generated.drawIds![0], useDefaultEventRanking: true })
        .success,
    ).toBe(true);
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const draw = record.events![0].drawDefinitions![0];
  return {
    drawId: generated.drawIds![0],
    record,
    matchUps: getMatchUpsMap({ drawDefinition: draw }).drawMatchUps,
  };
}

function write(drawId: string, matchUpId: string, outcome: object, params = {}) {
  counter.calls = 0;
  counter.active = true;
  try {
    const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome, ...params });
    expect(result).toMatchObject({ success: true });
    const { stack: _stack, ...returned } = result;
    return returned;
  } finally {
    counter.active = false;
  }
}

function writeNative(...args: Parameters<typeof write>) {
  const result = write(...args);
  expect(counter.calls).toBe(0);
  return result;
}

const won = () => generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;

/**
 * Class 4: a line on a dual decided by its own exit or call that keeps its winner (its lines projecting none). v1
 * writes the line and leaves the dual as it stands; v2 records v1's whole write, run on a copy (so v1's writer is
 * called once there, never on the stored record). The dual's own keys and values are compared before and after.
 */
function writeKeepingDual(drawId: string, dual: any, lineId: string, outcome: object) {
  const own = (matchUp: any) => {
    const { tieMatchUps: _lines, updatedAt: _stamp, ...rest } = matchUp;
    return JSON.stringify(rest, Object.keys(rest));
  };
  const before = own(dual);

  counter.calls = 0;
  counter.active = true;
  try {
    let result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: lineId, outcome });
    expect(result).toMatchObject({ success: true });
    expect(counter.calls).toBe(1);
  } finally {
    counter.active = false;
  }
  expect(own(dual)).toEqual(before);
}

function observeNoticeTopics(includeDraw = false) {
  const relevant = [MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS, ...(includeDraw ? [MODIFY_DRAW_DEFINITION] : [])];
  const topics: string[] = [];
  const provider = getProvider();
  const add = provider.addNotice;
  vi.spyOn(provider, 'addNotice').mockImplementation((notice, ...args) => {
    const topic = (notice as { topic: string }).topic;
    if (counter.active && relevant.includes(topic)) topics.push(topic);
    return add(notice, ...args);
  });
  setSubscriptions({ subscriptions: Object.fromEntries(relevant.map((topic) => [topic, () => undefined])) });
  return topics;
}

it('clears result and direction with exact own properties and reset sharing', () => {
  const { drawId, matchUps } = fresh();
  const source = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const target = matchUps.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  write(drawId, source.matchUpId, won());
  const result = writeNative(drawId, source.matchUpId, { matchUpStatus: TO_BE_PLAYED });
  expect(Object.keys(result)).toEqual(['success', 'connectedStructures']);
  expect(Object.hasOwn(source, 'winningSide')).toBe(true);
  expect(Object.hasOwn(source, 'matchUpFormat')).toBe(true);
  expect(Object.hasOwn(source, 'sideExitProvenance')).toBe(false);
  expect(source.score).toBe(toBePlayed.score);
  expect(Object.hasOwn(source, 'matchUpStatusCodes')).toBe(false);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(Object.hasOwn(target, 'score')).toBe(true);
  expect(target.winningSide).toBeUndefined();
  expect(target.score).toBeUndefined();
});

it('records an unplayed double exit with the reset fixture keys', () => {
  const { drawId, matchUps } = fresh();
  const source = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(source.score).toBe(toBePlayed.score);
  expect(Object.hasOwn(source, 'matchUpStatusCodes')).toBe(false);
  expect(Object.hasOwn(source, 'winningSide')).toBe(true);
  expect(Object.hasOwn(source, 'sideExitProvenance')).toBe(true);
  expect(Object.hasOwn(source, 'matchUpFormat')).toBe(true);
  expect(Object.keys(source.score!)).toEqual(['scoreStringSide1', 'scoreStringSide2', 'sets']);
});

it('attributes both the group tally and the result to their tournament', () => {
  const { drawId, matchUps, record } = fresh({ drawSize: 4, drawType: ROUND_ROBIN });
  const observed: string[][] = [];
  const provider = getProvider();
  const original = provider.cycleModifiedTournamentIds!;
  vi.spyOn(provider, 'cycleModifiedTournamentIds').mockImplementation(() => {
    const ids = original();
    if (counter.active && ids?.size) observed.push([...ids]);
    return ids;
  });
  writeNative(drawId, matchUps[0].matchUpId, won());
  expect(observed.at(-1)).toEqual([record.tournamentId]);
});

it('returns the undecided dual tally with explicit undefined fields', () => {
  const { drawId, matchUps } = fresh({ drawSize: 4, eventType: TEAM, tieFormat: resolveTieFormat(USTA_COLLEGE) });
  const dual = matchUps.find((m) => m.tieMatchUps?.length && m.roundNumber === 1 && m.roundPosition === 1)!;
  const result = writeNative(drawId, dual.tieMatchUps![0].matchUpId, { winningSide: 1 });
  expect(Object.keys(result)).toEqual(['success', 'tieMatchUpResult', 'context']);
  expect(Object.keys(result.tieMatchUpResult)).toEqual([
    'success',
    'score',
    'removeWinningSide',
    'tieFormatRemoved',
    'winningSide',
  ]);
  expect(result.tieMatchUpResult.tieFormatRemoved).toBeUndefined();
  expect(result.tieMatchUpResult.winningSide).toBeUndefined();
});

it('convergence shares the reset score while keeping its freshly derived codes distinct', () => {
  const { drawId, matchUps } = fresh();
  const first = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const second = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const target = matchUps.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  write(drawId, first.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  writeNative(drawId, second.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(target.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(target.score).toBe(toBePlayed.score);
  expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
});

it('clearing a double exit shares the reset score with its unwound product', () => {
  const { drawId, matchUps } = fresh();
  const source = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const target = matchUps.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  write(drawId, source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(target.matchUpStatus).toBe('WALKOVER');
  writeNative(drawId, source.matchUpId, { matchUpStatus: TO_BE_PLAYED });
  expect(source.score).toBe(toBePlayed.score);
  expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(target.score).toBe(toBePlayed.score);
  expect(target.score).toBe(source.score);
});

it('writes a TEAM line finishing order before its scored-time schedule and interleaves its notices', () => {
  const { drawId, matchUps, record } = fresh({
    drawSize: 4,
    eventType: TEAM,
    tieFormat: resolveTieFormat(USTA_COLLEGE),
  });
  const dual = matchUps.find((m) => m.tieMatchUps?.length && m.roundNumber === 1 && m.roundPosition === 1)!;
  const line = dual.tieMatchUps![0];
  const buffers: { topic: string; key?: string }[][] = [];
  const provider = getProvider();
  const clear = provider.deleteNotices;
  vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    if (counter.active) buffers.push(provider.getNoticeBuffer!().map(({ topic, key }) => ({ topic, key })));
    return clear();
  });
  setSubscriptions({
    subscriptions: {
      [MODIFY_MATCHUP]: () => undefined,
      [UPDATE_INCONTEXT_MATCHUP]: () => undefined,
    },
  });
  writeNative(drawId, line.matchUpId, { winningSide: 1 });
  const keys = Object.keys(line);
  expect(keys.indexOf('orderOfFinish')).toBeGreaterThan(-1);
  expect(keys.indexOf('schedule')).toBeGreaterThan(keys.indexOf('orderOfFinish'));
  expect(buffers.at(-1)).toEqual([
    { topic: UPDATE_INCONTEXT_MATCHUP, key: heldKey(record.tournamentId, line.matchUpId) },
    { topic: MODIFY_MATCHUP, key: heldKey(record.tournamentId, line.matchUpId) },
    { topic: UPDATE_INCONTEXT_MATCHUP, key: heldKey(record.tournamentId, dual.matchUpId) },
    { topic: MODIFY_MATCHUP, key: heldKey(record.tournamentId, dual.matchUpId) },
  ]);
});

it('stores a new ad hoc matchUp stamp before its scored-time schedule', () => {
  const { drawId, matchUps } = fresh({ drawSize: 4, drawType: 'AD_HOC', automated: true, roundsCount: 1 });
  const source = matchUps[0];
  delete source.updatedAt;
  delete source.schedule;
  writeNative(drawId, source.matchUpId, won());
  expect(Object.keys(source).indexOf('schedule')).toBeGreaterThan(Object.keys(source).indexOf('updatedAt'));
  expect(matchUps.find((matchUp) => matchUp === source)?.schedule?.scoredTime).toBe('2026-11-08T12:00:00.000Z');
});

it('releasing an onward seat leaves winner-key insertion to the later reset writer', () => {
  const { drawId, record } = fresh(
    {
      drawType: FIRST_MATCH_LOSER_CONSOLATION,
      outcomes: [
        { roundNumber: 1, roundPosition: 1, winningSide: 1 },
        { roundNumber: 1, roundPosition: 2, matchUpStatus: DOUBLE_WALKOVER },
      ],
    },
    PRODUCED_EXIT_POLICY,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((structure) => structure.stage === MAIN)!)!.find(
    (matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 2,
  )!;
  const released = matchUpsOf(structures.find((structure) => structure.stage === CONSOLATION)!)!.find(
    (matchUp) => matchUp.roundNumber === 3 && matchUp.roundPosition === 1,
  )!;
  writeNative(drawId, source.matchUpId, toBePlayed);
  expect(released.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.keys(released).slice(-3)).toEqual(['score', 'matchUpFormat', 'winningSide']);
  expect(Object.hasOwn(released, 'winningSide')).toBe(true);
  expect(released.winningSide).toBeUndefined();
  expect(released.score).toBe(toBePlayed.score);
});

it('a plain loser advanced through a BYE preserves an absent winner key', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 16, participantsCount: 13 });
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((s) => s.structureName === 'East')!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 2,
  )!;
  const landing = matchUpsOf(structures.find((s) => s.structureName === 'West')!)!.find(
    (m) => m.roundNumber === 2 && m.roundPosition === 1,
  )!;
  expect(Object.hasOwn(landing, 'winningSide')).toBe(false);
  writeNative(drawId, source.matchUpId, { winningSide: 1 });
  expect(landing.drawPositions?.length).toBeGreaterThan(0);
  expect(Object.hasOwn(landing, 'winningSide')).toBe(false);
});

it('the dual line-up and group tally mark their tournament', () => {
  const { drawId, matchUps, record } = fresh({
    drawSize: 4,
    drawType: ROUND_ROBIN,
    eventType: TEAM,
    tieFormat: resolveTieFormat(DOMINANT_DUO),
  });
  const dual = matchUps.find((m) => m.tieMatchUps?.length)!;
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTournamentIds!;
  vi.spyOn(provider, 'cycleModifiedTournamentIds').mockImplementation(() => {
    const ids = cycle();
    if (counter.active && ids?.size) observed.push([...ids]);
    return ids;
  });
  writeNative(drawId, dual.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(observed.at(-1)).toEqual([record.tournamentId]);
});

it('a carry correction preserves raw notice interleaving and the landing reset key order', () => {
  const { scenario } = prepareHeldCarryCorrection(
    { drawType: CURTIS_CONSOLATION, drawSize: 16, participantsCount: 11, eventType: 'SINGLES' },
    { name: 'default becomes walkover', previous: DEFAULTED, entered: WALKOVER },
    true,
  );
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const draw = record.events![0].drawDefinitions![0];
  const target = scenario.steps[0].target;
  const source = matchUpsOf(draw.structures!.find((s) => s.structureName === target.structureName)!)!.find(
    (m) => m.roundNumber === target.roundNumber && m.roundPosition === target.roundPosition,
  )!;
  const matches = getMatchUpsMap({ drawDefinition: draw }).drawMatchUps;
  const carried = matches.filter((m) =>
    Object.values(m.sideExitProvenance ?? {}).some((p) => p?.sourceMatchUpId === source.matchUpId),
  );
  const landing = carried.find((m) => m.matchUpStatus === DEFAULTED)!;
  const relay = carried.find((m) => m.matchUpStatus === 'BYE')!;
  expect(landing).toBeDefined();
  expect(relay).toBeDefined();
  const buffers: { topic: string; key?: string }[][] = [];
  const provider = getProvider();
  const clear = provider.deleteNotices;
  vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    if (counter.active) buffers.push(provider.getNoticeBuffer!().map(({ topic, key }) => ({ topic, key })));
    return clear();
  });
  setSubscriptions({
    subscriptions: { [MODIFY_MATCHUP]: () => undefined, [UPDATE_INCONTEXT_MATCHUP]: () => undefined },
  });
  writeNative('d', source.matchUpId, scenario.steps[0].outcome as object, scenario.steps[0].params);
  expect(buffers.at(-1)).toEqual([
    { topic: UPDATE_INCONTEXT_MATCHUP, key: heldKey(record.tournamentId, source.matchUpId) },
    { topic: MODIFY_MATCHUP, key: heldKey(record.tournamentId, source.matchUpId) },
    { topic: MODIFY_MATCHUP, key: heldKey(record.tournamentId, relay.matchUpId) },
    { topic: UPDATE_INCONTEXT_MATCHUP, key: heldKey(record.tournamentId, landing.matchUpId) },
    { topic: MODIFY_MATCHUP, key: heldKey(record.tournamentId, landing.matchUpId) },
  ]);
  expect(Object.keys(landing).indexOf('winningSide')).toBeGreaterThan(Object.keys(landing).indexOf('matchUpFormat'));
  expect(landing.score).toBe(toBePlayed.score);
});

it('writes a manual dual override before ensuring its sides', () => {
  const { drawId, matchUps } = fresh({ eventType: TEAM, tieFormat: resolveTieFormat(USTA_COLLEGE) });
  const dual = matchUps.find((m) => m.tieMatchUps?.length && m.roundNumber === 1 && m.roundPosition === 1)!;
  delete dual.sides;
  writeNative(drawId, dual.matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
  const keys = Object.keys(dual);
  expect(keys.indexOf('disableAutoCalc')).toBeGreaterThan(-1);
  expect(keys.indexOf('sides')).toBeGreaterThan(keys.indexOf('disableAutoCalc'));
});

it('removes the winning side explicitly when two produced defaults converge', () => {
  const { drawId, matchUps } = fresh({ drawSize: 16 });
  const first = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const second = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const target = matchUps.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  write(drawId, first.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  writeNative(drawId, second.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(target.matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
});

it('dissolves a default convergence with a separate unplayed score and retained format shape', () => {
  const { drawId, matchUps } = fresh({ drawSize: 16 });
  const first = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const second = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  const target = matchUps.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
  write(drawId, first.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  write(drawId, second.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(Object.hasOwn(target, 'matchUpFormat')).toBe(false);
  writeNative(drawId, first.matchUpId, { matchUpStatus: TO_BE_PLAYED });
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(target.score).not.toBe(toBePlayed.score);
  expect(Object.keys(target.score!)).toEqual(['scoreStringSide1', 'scoreStringSide2', 'sets']);
  expect(Object.hasOwn(target, 'matchUpFormat')).toBe(false);
});

it('adds a carried schedule after its outcome keys and keeps its scored time', () => {
  const { drawId, matchUps } = fresh();
  const source = matchUps.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  expect(Object.hasOwn(source, 'schedule')).toBe(false);
  writeNative(drawId, source.matchUpId, won(), { schedule: { scheduledDate: '2026-11-08' } });
  const keys = Object.keys(source);
  expect(keys.indexOf('schedule')).toBeGreaterThan(keys.indexOf('winningSide'));
  expect(source.schedule?.scheduledDate).toBe('2026-11-08');
  expect(source.schedule?.scoredTime).toBe('2026-11-08T12:00:00.000Z');
});

it('clears quiet BYE recursion winner properties', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 16, participantsCount: 16 });
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((s) => s.structureName === 'East')!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 1,
  )!;
  write(drawId, source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  const absent = structures.flatMap((s) =>
    (matchUpsOf(s) ?? [])
      .filter((m) => !Object.hasOwn(m, 'winningSide'))
      .map((m) => [m, `${s.structureName}|${m.roundNumber}|${m.roundPosition}`] as const),
  );
  writeNative(drawId, source.matchUpId, { matchUpStatus: TO_BE_PLAYED });
  expect(absent.filter(([m]) => Object.hasOwn(m, 'winningSide')).map(([, key]) => key)).toEqual([
    'East|2|1',
    'East|3|1',
    'East|4|1',
    'Northeast|1|1',
  ]);
});

it('retains the side-number keys created before a carried dual ensures its sides', () => {
  const { drawId, record } = fresh({
    drawType: FIRST_MATCH_LOSER_CONSOLATION,
    eventType: TEAM,
    tieFormat: resolveTieFormat(USTA_COLLEGE),
  });
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((s) => s.stage === MAIN)!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 1,
  )!;
  const target = matchUpsOf(structures.find((s) => s.stage === CONSOLATION)!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 1,
  )!;
  delete target.sides;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true });
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(target.sides).toHaveLength(2);
  for (const side of target.sides!) expect(Object.keys(side)[0]).toBe('sideNumber');
});

it('a quiet withdrawal writes its own undefined winning side without an announced matchUp', () => {
  const matchUp = {
    matchUpId: 'quiet',
    matchUpStatus: BYE as typeof BYE,
    drawPositions: [1, 2],
    roundNumber: 1,
    roundPosition: 1,
  };
  const draw: any = {
    drawId: 'quiet-draw',
    structures: [
      {
        structureId: 'quiet-structure',
        structureType: 'ITEM',
        stage: MAIN,
        matchUps: [matchUp],
        positionAssignments: [
          { drawPosition: 1, bye: true },
          { drawPosition: 2, bye: true },
        ],
      },
    ],
  };
  const ops = unwindWalk({
    drawDefinition: draw,
    propagatesBye: true,
    inContextDrawMatchUps: [
      {
        ...matchUp,
        structureId: 'quiet-structure',
        drawId: 'quiet-draw',
        eventId: 'quiet-event',
        tournamentId: 'quiet-tournament',
      },
    ],
    seats: [{ structureId: 'quiet-structure', drawPosition: 1 }],
  });
  expect(ops).toBeDefined();
  expect(ops!.flat().filter((op) => op.op === 'stampUpdatedAt')).toEqual([]);
  expect(applyOutcomeOps(draw, ops!.flat())).toEqual({});
  expect(Object.hasOwn(matchUp, 'winningSide')).toBe(true);
  expect(Object.keys(matchUp).at(-1)).toBe('winningSide');
});

it('repeats the named line-up notice when a manual dual keeps value-equal sides', () => {
  const { drawId, matchUps, record } = fresh({
    drawSize: 4,
    drawType: ROUND_ROBIN,
    eventType: TEAM,
    tieFormat: resolveTieFormat(DOMINANT_DUO),
  });
  const dual = matchUps.find((m) => m.tieMatchUps?.length)!;
  write(drawId, dual.tieMatchUps![0].matchUpId, { winningSide: 1 });
  const before = structuredClone(dual.sides);
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTournamentIds!;
  vi.spyOn(provider, 'cycleModifiedTournamentIds').mockImplementation(() => {
    const ids = cycle();
    if (counter.active && ids?.size) observed.push([...ids]);
    return ids;
  });
  writeNative(drawId, dual.matchUpId, { winningSide: 1 }, { disableAutoCalc: true });
  expect(dual.sides).toEqual(before);
  expect(observed.at(-1)).toEqual([record.tournamentId]);
});

it('announces its result before withdrawing directed positions', () => {
  const { drawId, record } = fresh({ drawType: FIRST_MATCH_LOSER_CONSOLATION });
  const source = matchUpsOf(record.events![0].drawDefinitions![0].structures!.find((s) => s.stage === MAIN)!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 1,
  )!;
  write(drawId, source.matchUpId, { winningSide: 1 });
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTopics!;
  vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
    const topics = cycle();
    if (counter.active && topics?.size) observed.push([...topics]);
    return topics;
  });
  setSubscriptions({ subscriptions: { [UPDATE_INCONTEXT_MATCHUP]: () => undefined } });
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(observed.at(-1)?.slice(0, 3)).toEqual([UPDATE_INCONTEXT_MATCHUP, 'modifyDrawDefinition', MODIFY_MATCHUP]);
});

it('records an indirect winner withdrawal before the unwind score callback', () => {
  const scenario = STANDALONE_INDIRECT_CLEARS.find(
    ([label]) => label === 'C10 standalone indirect clear: DOUBLE_DEFAULT/DOUBLE_DEFAULT/DEFAULTED/DEFAULTED',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const id = findTarget(step.target);
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTopics!;
  vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
    const topics = cycle();
    if (counter.active && topics?.size) observed.push([...topics]);
    return topics;
  });
  writeNative('d', id, step.outcome, step.params);
  expect(observed.at(-1)?.slice(0, 3)).toEqual(['modifyDrawDefinition', MODIFY_MATCHUP, UPDATE_INCONTEXT_MATCHUP]);
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const consolation = record.events![0].drawDefinitions![0].structures!.find(
    (structure) => structure.structureName === 'Consolation',
  )!;
  const retained = matchUpsOf(consolation)!.find((m) => m.roundNumber === 2 && m.roundPosition === 4)!;
  const released = matchUpsOf(consolation)!.find((m) => m.roundNumber === 3 && m.roundPosition === 2)!;
  expect(Object.keys(retained).indexOf('sideExitProvenance')).toBeGreaterThan(
    Object.keys(retained).indexOf('winningSide'),
  );
  expect(Object.keys(released).indexOf('winningSide')).toBeLessThan(Object.keys(released).indexOf('score'));
});

it(
  // Class 4: the line's double default no longer un-decides the dual, so nothing clears the line's winner explicitly
  // (before this rule v1's removal wrote it an own undefined `winningSide`)
  'leaves a dual decided by its own call as it stands when a line takes a double default',
  () => {
    const { drawId, matchUps } = fresh({
      drawSize: 4,
      drawType: ROUND_ROBIN,
      eventType: TEAM,
      tieFormat: resolveTieFormat(DOMINANT_DUO),
    });
    const dual = matchUps.find((m) => m.tieMatchUps?.length)!;
    write(drawId, dual.matchUpId, { winningSide: 1 });
    const line = dual.tieMatchUps![0];
    expect(Object.hasOwn(line, 'winningSide')).toBe(false);
    writeKeepingDual(drawId, dual, line.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
    expect(line.matchUpStatus).toBe(DOUBLE_DEFAULT);
    expect(Object.hasOwn(line, 'winningSide')).toBe(false);
    expect(dual.winningSide).toBe(1);
  },
);

it('announces a BYE assignment on return before the later carried score callbacks', () => {
  const scenario = HELD_BYE_REMOVALS.find(
    ([label]) => label === 'C21 FIRST_MATCH_LOSER_CONSOLATION 7/8 R1/2 side 1: DOUBLE_DEFAULT, policy off',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const id = findTarget(step.target);
  const buffers: string[][] = [];
  const provider = getProvider();
  const clear = provider.deleteNotices;
  vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    if (counter.active) buffers.push(provider.getNoticeBuffer!().map(({ topic }) => topic));
    return clear();
  });
  writeNative('d', id, step.outcome, step.params);
  expect(buffers.at(-1)).toEqual([
    UPDATE_INCONTEXT_MATCHUP,
    MODIFY_MATCHUP,
    UPDATE_INCONTEXT_MATCHUP,
    MODIFY_MATCHUP,
    UPDATE_INCONTEXT_MATCHUP,
    MODIFY_MATCHUP,
    MODIFY_POSITION_ASSIGNMENTS,
    UPDATE_INCONTEXT_MATCHUP,
    MODIFY_MATCHUP,
    MODIFY_MATCHUP,
    UPDATE_INCONTEXT_MATCHUP,
    MODIFY_DRAW_DEFINITION,
    MODIFY_MATCHUP,
  ]);
});

it(
  // Class 4: the fresh line no longer un-decides the dual, so there is no withdrawal to announce: only the line and its
  // dual are named (before this rule the line's callback followed the withdrawal's modifications)
  'announces a fresh line on a dual decided by its own call with no withdrawal',
  () => {
    const { drawId, record } = fresh({
      drawSize: 8,
      participantsCount: 3,
      drawType: COMPASS,
      eventType: TEAM,
      tieFormat: resolveTieFormat(USTA_COLLEGE),
    });
    const dual = matchUpsOf(
      record.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'East')!,
    )!.find((m) => m.roundNumber === 2 && m.roundPosition === 1)!;
    write(drawId, dual.matchUpId, { winningSide: 1 });
    const line = dual.tieMatchUps!.find((m) => m.matchUpType === SINGLES)!;
    const observed: string[][] = [];
    const provider = getProvider();
    const buffers: { topic: string; key?: string }[][] = [];
    const clear = provider.deleteNotices;
    vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
      if (counter.active) buffers.push(provider.getNoticeBuffer!().map(({ topic, key }) => ({ topic, key })));
      return clear();
    });
    const cycle = provider.cycleModifiedTopics!;
    vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
      const topics = cycle();
      if (counter.active && topics?.size) observed.push([...topics]);
      return topics;
    });
    setSubscriptions({
      subscriptions: { [UPDATE_INCONTEXT_MATCHUP]: () => undefined, [MODIFY_MATCHUP]: () => undefined },
    });
    writeKeepingDual(drawId, dual, line.matchUpId, won());
    expect(Object.hasOwn(dual, 'tieFormatId')).toBe(false);
    expect(observed.at(-1)?.[0]).toBe(UPDATE_INCONTEXT_MATCHUP);
    const buffer = buffers.at(-1)!;
    const lineCallback = buffer.findIndex(
      (n) => n.topic === UPDATE_INCONTEXT_MATCHUP && n.key === heldKey(record.tournamentId, line.matchUpId),
    );
    const otherModifications = buffer.flatMap((n, index) =>
      n.topic === MODIFY_MATCHUP &&
      n.key !== heldKey(record.tournamentId, line.matchUpId) &&
      n.key !== heldKey(record.tournamentId, dual.matchUpId)
        ? [index]
        : [],
    );
    expect(lineCallback).toBeGreaterThanOrEqual(0);
    expect(otherModifications).toEqual([]);
  },
);

it('clears the old loser assignment before placing the propagated BYE', () => {
  const { drawId, record } = fresh({ drawType: FIRST_MATCH_LOSER_CONSOLATION });
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((s) => s.stage === MAIN)!)!.find(
    (m) => m.roundNumber === 1 && m.roundPosition === 1,
  )!;
  write(drawId, source.matchUpId, { winningSide: 1 });
  const assignment = positionAssignmentsOf(structures.find((s) => s.stage === CONSOLATION)!)!.find(
    (a) => a.participantId,
  )!;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(assignment.bye).toBe(true);
  expect(assignment.participantId).toBeUndefined();
  expect(Object.keys(assignment)).toEqual(['drawPosition', 'bye', 'participantId', 'byeFromPropagation']);
});

it('a BYE placement preserves existing assignment and winner property positions', () => {
  const matchUp = {
    matchUpId: 'placement',
    matchUpStatus: DEFAULTED as typeof DEFAULTED,
    winningSide: 1 as const,
    schedule: {},
    drawPositions: [1, 2],
  };
  const assignment = { drawPosition: 1, participantId: 'displaced' };
  const draw: any = {
    drawId: 'placement-draw',
    structures: [{ structureId: 'placement-structure', matchUps: [matchUp], positionAssignments: [assignment] }],
  };
  const result = applyOutcomeOps(draw, [
    {
      op: 'assignBye',
      structureId: 'placement-structure',
      matchUpId: 'placement',
      drawPosition: 1,
      byeFromPropagation: true,
    },
    { op: 'setMatchUpBye', matchUpId: 'placement' },
  ]);
  expect(result).toEqual({});
  expect(Object.keys(assignment)).toEqual(['drawPosition', 'participantId', 'bye', 'byeFromPropagation']);
  expect(Object.keys(matchUp).indexOf('winningSide')).toBeLessThan(Object.keys(matchUp).indexOf('schedule'));
  expect(matchUp.winningSide).toBeUndefined();
});

it('clears the prior carrier before seating the BYEs a carried convergence produces', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 16 }, {}, 4242);
  const structures = record.events![0].drawDefinitions![0].structures!;
  const east = structures.find((s) => s.structureName === 'East')!;
  const first = matchUpsOf(east)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
  const second = matchUpsOf(east)!.find((m) => m.roundNumber === 1 && m.roundPosition === 2)!;
  write(drawId, first.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true });
  writeNative(drawId, second.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true });
  for (const name of ['South', 'Southeast']) {
    const structure = structures.find((s) => s.structureName === name)!;
    const matchUp = matchUpsOf(structure)!.find((m) => m.roundNumber === 1 && m.roundPosition === 1)!;
    const assignment = positionAssignmentsOf(structure)!.find((a) => a.drawPosition === 1)!;
    expect(Object.keys(assignment)).toEqual(['drawPosition', 'bye', 'participantId', 'byeFromPropagation']);
    expect(Object.keys(matchUp).indexOf('winningSide')).toBeGreaterThan(Object.keys(matchUp).indexOf('schedule'));
    expect(Object.keys(matchUp).indexOf('winningSide')).toBeGreaterThan(Object.keys(matchUp).indexOf('score'));
  }
});

it('announces a recursive BYE chain from the deepest child back to its parent', () => {
  const { sources } = assignmentViewFixture(COMPASS, SINGLES, true);
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => undefined } });
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const structures = record.events![0].drawDefinitions![0].structures!;
  const names = new Map(
    structures.map((structure) => [heldKey(record.tournamentId, structure.structureId), structure.structureName]),
  );
  const buffers: string[][] = [];
  const provider = getProvider();
  const clear = provider.deleteNotices;
  vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    if (counter.active)
      buffers.push(
        provider.getNoticeBuffer!().flatMap(({ topic, key }) =>
          topic === MODIFY_POSITION_ASSIGNMENTS ? [names.get(key!)!] : [],
        ),
      );
    return clear();
  });
  writeNative('d', sources[0].matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, { allowChangePropagation: true });
  expect(buffers.at(-1)).toEqual(['Northwest', 'North']);
});

it('stamps a structure announced by a recursive withdrawal at the current call time', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 16, participantsCount: 15 }, {}, 9000230);
  const structures = record.events![0].drawDefinitions![0].structures!;
  const east = structures.find((structure) => structure.structureName === 'East')!;
  const second = matchUpsOf(east)!.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 2)!;
  write(drawId, second.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  const current = '2026-11-08T12:01:00.000Z';
  setClock(current);

  const result = tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId: second.matchUpId,
    outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
  });
  expect(result).toMatchObject({ success: true });
  expect(structures.find((structure) => structure.structureName === 'Northwest')!.updatedAt).toBe(current);
});

it('returns the own undefined qualifierRemoved field for an unlinked qualifying final', () => {
  const generated = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 40 },
    drawProfiles: [{ drawSize: 32 }],
    setState: true,
    nonRandom: 42,
  });
  const drawId = generated.drawIds![0];
  const { event, drawDefinition } = tournamentEngine.getEvent({ drawId });
  const main = drawDefinition.structures.find((structure) => structure.stage === MAIN)!;
  const entered = new Set(event.entries.map((entry) => entry.participantId));
  const qualifyingIds = tournamentEngine
    .getParticipants()
    .participants.filter((participant) => !entered.has(participant.participantId))
    .slice(0, 4)
    .map((participant) => participant.participantId);
  expect(
    tournamentEngine.addEventEntries({
      eventId: event.eventId,
      drawId,
      entryStage: QUALIFYING,
      participantIds: qualifyingIds,
    }).success,
  ).toBe(true);
  const { structure, link } = tournamentEngine.generateQualifyingStructure({
    targetStructureId: main.structureId,
    qualifyingPositions: 2,
    drawSize: 4,
    drawId,
  });
  expect(
    tournamentEngine.attachQualifyingStructure({
      link: { ...link, source: { ...link.source, roundNumber: 2 } },
      structure,
      drawId,
    }).success,
  ).toBe(true);
  expect(tournamentEngine.automatedPositioning({ structureId: structure.structureId, drawId }).success).toBe(true);
  const source = tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps.find((matchUp) => matchUp.structureId === structure.structureId && matchUp.finishingRound === 1)!;
  write(drawId, source.matchUpId, won());
  const result = writeNative(drawId, source.matchUpId, toBePlayed, {
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { autoRemoveQualifiers: true } },
  });
  expect(Object.keys(result)).toEqual(['success', 'connectedStructures', 'qualifierRemoved']);
  expect(Object.hasOwn(result, 'qualifierRemoved')).toBe(true);
  expect(result.qualifierRemoved).toBeUndefined();
});

it('announces an own BYE seat placed by the recursion after its deeper child', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 16 });
  const structures = record.events![0].drawDefinitions![0].structures!;
  const east = structures.find((structure) => structure.structureName === 'East')!;
  const first = matchUpsOf(east)!.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1)!;
  const second = matchUpsOf(east)!.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 2)!;
  write(drawId, first.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  const names = new Map(
    structures.map((structure) => [heldKey(record.tournamentId, structure.structureId), structure.structureName]),
  );
  const buffers: string[][] = [];
  const provider = getProvider();
  const clear = provider.deleteNotices;
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => undefined } });
  vi.spyOn(provider, 'deleteNotices').mockImplementation(() => {
    if (counter.active)
      buffers.push(
        provider.getNoticeBuffer!().flatMap(({ topic, key }) =>
          topic === MODIFY_POSITION_ASSIGNMENTS ? [names.get(key!)!] : [],
        ),
      );
    return clear();
  });
  writeNative(drawId, second.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(buffers.at(-1)).toEqual(['Southwest', 'West', 'Northeast']);
});

it(
  // Class 4: the line no longer un-decides the dual, so there is no empty tally to write it an own undefined
  // `tieFormatId`: the dual keeps its keys as they stood
  'leaves the keys of a dual decided by its own call as they stood when its first line is won',
  () => {
    const { drawId, matchUps } = fresh({
      drawType: ROUND_ROBIN,
      eventType: TEAM,
      drawSize: 8,
      tieFormat: resolveTieFormat(DOMINANT_DUO),
    });
    const dual = matchUps.find((matchUp) => matchUp.tieMatchUps?.length && matchUp.matchUpStatus === TO_BE_PLAYED)!;
    write(drawId, dual.matchUpId, { winningSide: 1 });
    const line = dual.tieMatchUps![0];
    writeKeepingDual(drawId, dual, line.matchUpId, { winningSide: 1 });
    expect(dual.winningSide).toBe(1);
  },
);

it('gives a carried loser onward placement an own undefined winner', () => {
  const { drawId, record } = fresh(
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 14 },
    {},
    20833621,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const main = structures.find((structure) => structure.structureName === 'Main')!;
  const at = (roundNumber: number, roundPosition: number) =>
    matchUpsOf(main)!.find(
      (matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
    )!;
  const setup = [
    [1, 7, { matchUpStatus: DOUBLE_DEFAULT }],
    [1, 3, { winningSide: 1 }],
    [1, 2, { matchUpStatus: WALKOVER, winningSide: 2 }],
    [1, 6, { winningSide: 1 }],
    [1, 5, { winningSide: 1 }],
    [2, 3, { winningSide: 2 }],
    [2, 1, { matchUpStatus: DEFAULTED, winningSide: 1 }],
    [3, 2, { matchUpStatus: DEFAULTED, winningSide: 1 }],
  ] as const;
  for (const [round, position, outcome] of setup)
    write(drawId, at(round, position).matchUpId, outcome, { propagateExitStatus: true });
  writeNative(drawId, at(1, 4).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
  const target = matchUpsOf(structures.find((structure) => structure.structureName === 'Consolation')!)!.find(
    (matchUp) => matchUp.roundNumber === 2 && matchUp.roundPosition === 2,
  )!;
  expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
});

it('places a carrier beyond a BYE before the exit writer inserts its winner key', () => {
  const { drawId, record } = fresh({ drawType: COMPASS, drawSize: 32, participantsCount: 30 }, {}, 20715025);
  const structures = record.events![0].drawDefinitions![0].structures!;
  const at = (structureName: string, roundNumber: number, roundPosition: number) =>
    matchUpsOf(structures.find((structure) => structure.structureName === structureName)!)!.find(
      (matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
    )!;
  // A carried exit goes on only once decided, so every seat it meets on the way holds somebody: East 1/12's carry is
  // decided in West 1/6 (East 1/11's loser) and South 1/3 (West 1/5's loser), passes Southeast 1/2's BYE, and lands in
  // Southeast 2/1, whose other seat is still to be reached
  for (const [structureName, position] of [
    ['East', 11],
    ['East', 9],
    ['East', 10],
    ['West', 5],
  ] as const)
    write(drawId, at(structureName, 1, position).matchUpId, won());
  writeNative(
    drawId,
    at('East', 1, 12).matchUpId,
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    { propagateExitStatus: true },
  );
  const target = at('Southeast', 2, 1);
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(target.winningSide).toBeUndefined();
  expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
  // the arrival on side 1 (South 1/2's loser, past Southeast 1/1's BYE) decides it
  for (const [structureName, position] of [
    ['East', 5],
    ['East', 6],
    ['East', 7],
    ['East', 8],
    ['West', 3],
    ['West', 4],
    ['South', 2],
  ] as const)
    write(drawId, at(structureName, 1, position).matchUpId, won());
  const decided = at('Southeast', 2, 1);
  expect([decided.matchUpStatus, decided.winningSide]).toEqual([DEFAULTED, 1]);
});

it('keeps the format identifier absent when the initial line tally already holds an exit status', () => {
  const { drawId, matchUps } = fresh({
    drawType: ROUND_ROBIN,
    eventType: TEAM,
    drawSize: 8,
    tieFormat: resolveTieFormat(DOMINANT_DUO),
  });
  const dual = matchUps.find((matchUp) => matchUp.tieMatchUps?.length && matchUp.matchUpStatus === TO_BE_PLAYED)!;
  write(drawId, dual.matchUpId, { winningSide: 1 });
  // Class 4: the dual decided by its own call keeps its winner, and v2 records v1's write
  writeKeepingDual(drawId, dual, dual.tieMatchUps![0].matchUpId, { winningSide: 1, matchUpStatus: DEFAULTED });
  expect(Object.hasOwn(dual, 'tieFormatId')).toBe(false);
});

it('the placement and its superseding BYE both identify the affected tournament', () => {
  const { drawId, record, matchUps } = fresh(
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 32 },
    PRODUCED_EXIT_POLICY,
  );
  const source = matchUps.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1)!;
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTournamentIds!;
  vi.spyOn(provider, 'cycleModifiedTournamentIds').mockImplementation(() => {
    const ids = cycle();
    if (counter.active && ids?.size) observed.push([...ids]);
    return ids;
  });
  // the produced exit is decided at once for the winner already standing opposite it, who is placed a round on (the
  // unnamed placement) before the BYE the double default's loser seat becomes. Opposite an empty seat the produced exit
  // waits, pending, and places nobody
  const paired = matchUps.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 2)!;
  write(drawId, paired.matchUpId, won());
  observed.length = 0;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(observed.at(-1)).toEqual([record.tournamentId]);
  const produced = matchUps.find((matchUp) => matchUp.matchUpId === source.winnerMatchUpId)!;
  expect([produced.matchUpStatus, produced.winningSide]).toEqual([DEFAULTED, 2]);
});

it('announces the winner withdrawal before resetting the produced relay', () => {
  const scenario = CONVERGED_PRODUCED_RELAYS.find(
    ([label]) => label === 'produced relay convergence: DOUBLE_DEFAULT/DEFAULTED/DOUBLE_DEFAULT/cleared',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const source = findTarget(step.target);
  const observed: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTopics!;
  vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
    const topics = cycle();
    if (counter.active && topics?.size) observed.push([...topics]);
    return topics;
  });
  setSubscriptions({
    subscriptions: { [UPDATE_INCONTEXT_MATCHUP]: () => undefined, [MODIFY_MATCHUP]: () => undefined },
  });
  writeNative('d', source, step.outcome, step.params);
  expect(observed.at(-1)?.[0]).toBe(MODIFY_DRAW_DEFINITION);
});

it('normalizes the earlier BYE winner key when withdrawing a later held seat', () => {
  const { drawId, record } = fresh(
    { drawId: 'd', drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 32, participantsCount: 27 },
    {},
    20715466,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const at = (name: string, round: number, position: number) =>
    matchUpsOf(structures.find((entry) => entry.structureName === name)!)!.find(
      (entry) => entry.roundNumber === round && entry.roundPosition === position,
    )!;
  const params = { propagateExitStatus: true, allowChangePropagation: true };
  write(drawId, at('Main', 1, 6).matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, params);
  writeNative(drawId, at('Main', 1, 6).matchUpId, { matchUpStatus: TO_BE_PLAYED }, params);
  const target = at('Consolation', 1, 3);
  expect(target.matchUpStatus).toBe(BYE);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
});

it('announces the loser assignment after the arrival finishes advancing', () => {
  const { drawId, record } = fresh({ drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16 });
  const main = record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Main')!;
  const at = (position: number) =>
    matchUpsOf(main)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === position)!;
  write(drawId, at(1).matchUpId, { matchUpStatus: DOUBLE_DEFAULT }, { propagateExitStatus: true });
  const topics = observeNoticeTopics();
  const outcome = generateOutcomeFromScoreString({
    scoreString: '6-1 6-1',
    winningSide: 1,
    matchUpFormat: 'SET3-S:6/TB7',
  }).outcome;
  writeNative(drawId, at(2).matchUpId, outcome!, { propagateExitStatus: true });
  expect(topics.at(-1)).toBe(MODIFY_POSITION_ASSIGNMENTS);
});

it.each([3, 4] as const)('removes the round %s winner key when a foreign produced relay remains', (round) => {
  const scenario = CONVERGED_PRODUCED_RELAYS.find(
    ([label]) => label === 'produced relay convergence: DOUBLE_DEFAULT/DEFAULTED/DOUBLE_DEFAULT/cleared',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const structure = record.events![0].drawDefinitions![0].structures!.find(
    (entry) => entry.structureName === 'Consolation',
  )!;
  const at = (round: number) =>
    matchUpsOf(structure)!.find((entry) => entry.roundNumber === round && entry.roundPosition === 1)!;
  expect(at(round).matchUpStatus).toBe(round === 3 ? DEFAULTED : TO_BE_PLAYED);
  expect(Object.hasOwn(at(round), 'winningSide')).toBe(false);
});

// the carrier's DEFAULTED stays, pending: its fed side 1 (dp 7) holds nobody, so no winner is set until somebody arrives
it('restores the retained carrier provenance and leaves its exit pending', () => {
  const scenario = CONVERGED_PRODUCED_RELAYS.find(
    ([label]) => label === 'produced relay convergence: DOUBLE_DEFAULT/DEFAULTED/DOUBLE_DEFAULT/cleared',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const target = matchUpsOf(
    record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Consolation')!,
  )!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === 2)!;
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(target.winningSide).toBeUndefined();
  const keys = Object.keys(target);
  expect(keys.indexOf('matchUpFormat')).toBeLessThan(keys.indexOf('sideExitProvenance'));
});

it('ensures the BYE relay team sides before recording the carried exit', () => {
  const { drawId, record } = fresh(
    {
      drawType: COMPASS,
      drawSize: 8,
      participantsCount: 5,
      eventType: TEAM,
      tieFormat: resolveTieFormat(DOMINANT_DUO),
    },
    {},
    200203,
    false,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((entry) => entry.structureName === 'East')!)!.find(
    (entry) => entry.roundNumber === 1 && entry.roundPosition === 2,
  )!;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true });
  const target = matchUpsOf(structures.find((entry) => entry.structureName === 'West')!)!.find(
    (entry) => entry.roundNumber === 1 && entry.roundPosition === 1,
  )!;
  expect(target.matchUpStatus).toBe(BYE);
  expect(target.sides).toHaveLength(2);
  expect(target.sideExitProvenance).toBeDefined();
  const keys = Object.keys(target);
  expect(keys.indexOf('sides')).toBeLessThan(keys.indexOf('sideExitProvenance'));
});

it('announces the BYE removal before its assignment returns', () => {
  const { drawId } = fresh({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 15 }, {}, 59);
  prepareForward({ drawId, propagateExitStatus: true, exitOutcome: { matchUpStatus: DOUBLE_WALKOVER }, maxSteps: 6 });
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const source = matchUpsOf(
    record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Main')!,
  )!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === 4)!;
  expect(source.matchUpStatus).toBe(DOUBLE_WALKOVER);
  const topics: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTopics!;
  vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
    const written = cycle();
    if (counter.active && written?.size) topics.push([...written]);
    return written;
  });
  writeNative(drawId, source.matchUpId, { ...toBePlayed, winningSide: undefined });
  expect(topics.at(-1)?.[0]).toBe(MODIFY_DRAW_DEFINITION);
});

it('returns the assignment before settling the carried convergence', () => {
  const scenario = STANDALONE_CARRIED_CONVERGENCES.find(
    ([label]) =>
      label === 'C12 standalone carried convergence: DOUBLE_DEFAULT/DOUBLE_DEFAULT/DEFAULTED/DEFAULTED/1/DEFAULTED',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const topics = observeNoticeTopics();
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  expect(topics.at(-1)).toBe(MODIFY_MATCHUP);
});

it('finishes the deciding line assignment before carrying the losing team lineup', () => {
  fresh({
    drawId: 'd',
    drawType: COMPASS,
    drawSize: 8,
    participantsCount: 5,
    eventType: TEAM,
    tieFormat: resolveTieFormat(USTA_COLLEGE),
  });
  const target = { structureName: 'East', roundNumber: 1, roundPosition: 3 };
  const outcome = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome!;
  for (const singlesLine of [0, 1, 2]) write('d', findTarget({ ...target, singlesLine }), outcome);
  const topics = observeNoticeTopics();
  writeNative('d', findTarget({ ...target, singlesLine: 3 }), outcome);
  expect(topics.at(-2)).toBe(MODIFY_POSITION_ASSIGNMENTS);
  expect(topics.at(-1)).toBe(MODIFY_MATCHUP);
});

it.each(['first', 'last'] as const)('keeps the %s terminal relay notice boundary', (boundary) => {
  const scenario = TERMINAL_RELAY_CAPTURES.find(
    ([label]) => label === 'terminal direct relay: DEFAULTED/DOUBLE_DEFAULT/DOUBLE_DEFAULT/winner1',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const topics = observeNoticeTopics(true);
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  const actual = boundary === 'first' ? topics[0] : topics.filter((topic) => topic !== MODIFY_DRAW_DEFINITION).at(-1);
  expect(actual).toBe(boundary === 'first' ? MODIFY_DRAW_DEFINITION : MODIFY_POSITION_ASSIGNMENTS);
});

it('creates the onward BYE score key before resetting the produced result', () => {
  const { drawId, record } = fresh(
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, participantsCount: 13 },
    {},
    180,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const main = structures.find((entry) => entry.structureName === 'Main')!;
  for (const position of [2, 3, 4]) {
    const source = matchUpsOf(main)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === position)!;
    write(drawId, source.matchUpId, position === 2 ? { matchUpStatus: DOUBLE_DEFAULT } : { winningSide: 1 });
  }
  const consolation = structures.find((entry) => entry.structureName === 'Consolation')!;
  const source = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === 2)!;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  const target = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 4 && entry.roundPosition === 1)!;
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(Object.keys(target)).toContain('score');
  expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
});

it.each([false, true] as const)(
  'leaves a dual decided by its own RETIRED as it stands when its first line is won, custom=%s',
  (custom) => {
    // Class 4: the line no longer un-decides the dual, so its score is not deleted and tallied afresh (before this rule
    // it was rewritten 1-0 with its tieFormat keys before its score)
    const { drawId, matchUps, record } = fresh({
      drawType: ROUND_ROBIN,
      eventType: TEAM,
      drawSize: 8,
      tieFormat: resolveTieFormat(DOMINANT_DUO),
    });
    const dual = matchUps.find((entry) => entry.tieMatchUps?.length && entry.matchUpStatus === TO_BE_PLAYED)!;
    write(drawId, dual.matchUpId, {
      matchUpStatus: RETIRED,
      winningSide: 1,
      score: { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' },
    });
    if (custom) dual.tieFormat = { ...record.events![0].tieFormat!, tieFormatName: 'retained custom dual format' };
    writeKeepingDual(drawId, dual, dual.tieMatchUps![0].matchUpId, { winningSide: 1 });
    expect([dual.matchUpStatus, dual.winningSide, dual.score?.scoreStringSide1]).toEqual([RETIRED, 1, '6-3']);
  },
);

it('restamps the occupied-final carrier before replaying its result', () => {
  const scenario = OCCUPIED_FINAL_RELAY_CAPTURES.find(
    ([label]) => label === 'occupied final relay: DEFAULTED/DOUBLE_DEFAULT/DOUBLE_DEFAULT/clear',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const target = matchUpsOf(
    record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Consolation')!,
  )!.find((entry) => entry.roundNumber === 3 && entry.roundPosition === 1)!;
  // the carrier's DEFAULTED meets the produced one in the final, a double default held by its one participant
  expect([target.matchUpStatus, target.winningSide]).toEqual([DOUBLE_DEFAULT, undefined]);
  // Cleared, the source's double default dissolves and the final keeps the carrier's DEFAULTED, pending. v2 plans the
  // clear, and reads the seats the dissolved double default leaves off the double-exit module run on a copy
  // (`recordedCascade`): v1's writer is called there, never on the stored record
  write('d', findTarget(step.target), step.outcome, step.params);
  expect(counter.calls).toBeGreaterThan(0);
  expect(target.winningSide).toBeUndefined();
  expect(target.matchUpStatus).toBe(DEFAULTED);
  const keys = Object.keys(target);
  expect(keys.indexOf('matchUpFormat')).toBeLessThan(keys.indexOf('sideExitProvenance'));
  expect(keys.indexOf('winningSide')).toBeGreaterThan(keys.indexOf('sideExitProvenance'));
});

it('retains the pending award winner key position during removal', () => {
  const scenario = INDIRECT_COMPOUND_CLEARS.find(
    ([label]) => label === 'indirect compound clear: DOUBLE_DEFAULT/DOUBLE_DEFAULT/DOUBLE_DEFAULT',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const target = matchUpsOf(
    record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Main')!,
  )!.find((entry) => entry.roundNumber === 3 && entry.roundPosition === 1)!;
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
  expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
});

it('returns the nested carrier assignment before recording its BYE relay', () => {
  const { drawId } = fresh({ drawType: COMPASS, drawSize: 16, participantsCount: 11, eventType: DOUBLES });
  const matches = tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
  const source = matches.find(
    (entry) => entry.roundNumber === 1 && entry.sides?.filter((side) => side.participantId).length === 2,
  )!;
  const played = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome!;
  for (const matchUp of matches.filter(
    (entry) =>
      entry.structureId === source.structureId &&
      entry.roundNumber === 1 &&
      entry.sides?.filter((side) => side.participantId).length === 2,
  )) {
    write(drawId, matchUp.matchUpId, played, { propagateExitStatus: false });
  }
  write(drawId, source.winnerMatchUpId!, played, { propagateExitStatus: false });
  const topics = observeNoticeTopics();
  writeNative(
    drawId,
    source.matchUpId,
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    { propagateExitStatus: true, allowChangePropagation: true },
  );
  expect(topics.at(-1)).toBe(MODIFY_MATCHUP);
});

it('retains the pending winner key on the BYE that receives a produced exit', () => {
  const { drawId, record } = fresh({
    drawType: FIRST_MATCH_LOSER_CONSOLATION,
    drawSize: 16,
    outcomes: [
      ...[
        [1, 2],
        [3, 4],
        [5, 6],
        [7, 8],
      ].map((drawPositions) => ({
        drawPositions,
        scoreString: '6-1 6-2',
        winningSide: 1,
      })),
      { stage: CONSOLATION, scoreString: '6-1 6-2', winningSide: 1 },
    ],
  });
  const consolation = record.events![0].drawDefinitions![0].structures!.find(
    (entry) => entry.structureName === 'Consolation',
  )!;
  const source = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === 2)!;
  const target = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 2 && entry.roundPosition === 2)!;
  writeNative(drawId, source.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  expect(target.matchUpStatus).toBe(BYE);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
});

it('returns the standing BYE structure assignment only for the seat actually cleared', () => {
  const scenario = STANDING_BYE_CAPTURES.find(
    ([label]) => label === 'CURTIS standing BYE: DOUBLE_DEFAULT/DOUBLE_DEFAULT/clear',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const structure = record.events![0].drawDefinitions![0].structures!.find(
    (entry) => entry.structureName === 'Consolation 2',
  )!;
  const provider = getProvider();
  const add = provider.addNotice;
  let returns = 0;
  vi.spyOn(provider, 'addNotice').mockImplementation((notice, ...args) => {
    const { topic, key } = notice as { topic: string; key?: string };
    if (
      counter.active &&
      topic === MODIFY_POSITION_ASSIGNMENTS &&
      key === heldKey(record.tournamentId, structure.structureId)
    )
      returns++;
    return add(notice, ...args);
  });
  setSubscriptions({ subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => undefined } });
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  expect(returns).toBe(1);
});

it('returns the carrier assignment before announcing its BYE provenance', () => {
  const scenario = NOTICE_RELAY_CARRIES[0][1];
  prepareDirection({ ...scenario, steps: [] });
  const record = Object.values(getTournamentRecords())[0] as Tournament;
  const structure = record.events![0].drawDefinitions![0].structures!.find(
    (entry) => entry.structureName === 'Consolation',
  )!;
  const relay = matchUpsOf(structure)!.find((entry) => entry.roundNumber === 2 && entry.roundPosition === 2)!;
  const provider = getProvider();
  const add = provider.addNotice;
  const topics: string[] = [];
  vi.spyOn(provider, 'addNotice').mockImplementation((notice, ...args) => {
    const { topic, key } = notice as { topic: string; key?: string };
    if (
      counter.active &&
      ((topic === MODIFY_POSITION_ASSIGNMENTS && key === heldKey(record.tournamentId, structure.structureId)) ||
        (topic === MODIFY_MATCHUP && key === heldKey(record.tournamentId, relay.matchUpId)))
    )
      topics.push(topic);
    return add(notice, ...args);
  });
  setSubscriptions({
    subscriptions: { [MODIFY_POSITION_ASSIGNMENTS]: () => undefined, [MODIFY_MATCHUP]: () => undefined },
  });
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  expect(topics.at(-2)).toBe(MODIFY_POSITION_ASSIGNMENTS);
  expect(topics.at(-1)).toBe(MODIFY_MATCHUP);
});

it('retains the released carrier winner key before its existing codes', () => {
  const { drawId, record } = fresh(
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 14 },
    {},
    20660398,
  );
  const structures = record.events![0].drawDefinitions![0].structures!;
  const main = structures.find((entry) => entry.structureName === 'Main')!;
  const at = (position: number) =>
    matchUpsOf(main)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === position)!;
  for (const position of [5, 4, 6, 7])
    write(
      drawId,
      at(position).matchUpId,
      position === 6 ? { matchUpStatus: DEFAULTED, winningSide: 1 } : { matchUpStatus: DOUBLE_WALKOVER },
      { propagateExitStatus: true },
    );
  const consolation = structures.find((entry) => entry.structureName === 'Consolation')!;
  const target = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 3 && entry.roundPosition === 2)!;
  // Main 1/6's carried default waits, pending, in Consolation 3/2 with nobody opposite
  expect([target.matchUpStatus, target.winningSide]).toEqual([DEFAULTED, undefined]);
  // Given a winner, Main 1/5's loser reaches Consolation 1/3 opposite the carrier and decides the carry there, which
  // releases it from Consolation 3/2. The unwind re-derives that pending exit, so the call is v1's, recorded whole
  // (`givenWinnerReason`): v1's writer runs on the copy, and the stored record carries what it wrote
  write(drawId, at(5).matchUpId, { winningSide: 2 }, { propagateExitStatus: true });
  expect(counter.calls).toBeGreaterThan(0);
  const decided = matchUpsOf(consolation)!.find((entry) => entry.roundNumber === 1 && entry.roundPosition === 3)!;
  expect([decided.matchUpStatus, decided.winningSide]).toEqual([DEFAULTED, 1]);
  expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(Object.hasOwn(target, 'winningSide')).toBe(true);
  expect(target.winningSide).toBeUndefined();
  expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
});

it('announces the earlier BYE withdrawal before a later segment supersedes its position notice', () => {
  const { drawId, record } = fresh({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 6 }, {}, 20576342);
  const main = record.events![0].drawDefinitions![0].structures!.find((entry) => entry.structureName === 'Main')!;
  const at = (round: number, position: number) =>
    matchUpsOf(main)!.find((entry) => entry.roundNumber === round && entry.roundPosition === position)!.matchUpId;
  for (const [id, outcome] of [
    [at(1, 3), { matchUpStatus: WALKOVER, winningSide: 2 }],
    [at(1, 2), { matchUpStatus: DOUBLE_DEFAULT }],
    [at(2, 2), { matchUpStatus: DOUBLE_WALKOVER }],
    [at(1, 3), { winningSide: 2 }],
  ] as const)
    write(drawId, id, outcome, { propagateExitStatus: true });
  const topics: string[][] = [];
  const provider = getProvider();
  const cycle = provider.cycleModifiedTopics!;
  vi.spyOn(provider, 'cycleModifiedTopics').mockImplementation(() => {
    const written = cycle();
    if (counter.active && written?.size) topics.push([...written]);
    return written;
  });
  writeNative(drawId, at(2, 2), { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
  expect(topics.at(-1)?.[0]).toBe(MODIFY_DRAW_DEFINITION);
});

// The carried case: the carrier passed Main 1/1's BYE and waits, pending, one round on with nobody opposite. Given a
// winner, Main 1/1's loser comes home beside the carrier, and the unwind re-derives that pending exit, so the call is
// v1's, recorded whole (`givenWinnerReason`); the notice boundary is the recorded write's
it.each([
  { kind: 'produced', expected: MODIFY_POSITION_ASSIGNMENTS, native: true },
  { kind: 'carried', expected: MODIFY_MATCHUP, native: false },
])('retains the final $kind assignment-return notice boundary', ({ kind, expected, native }) => {
  const scenario =
    kind === 'produced'
      ? AWARDED_PRODUCED_RELAY.find(
          ([label]) =>
            label ===
            'FEED_IN_CHAMPIONSHIP 8 awarded produced relay: DOUBLE_DEFAULT beside the BYE of DOUBLE_DEFAULT, played',
        )![1]
      : CARRIER_SENT_ON.find(
          ([label]) => label.startsWith('FIRST_ROUND_LOSER_CONSOLATION 8:') && label.endsWith('given a winner'),
        )![1];
  prepareDirection({ ...scenario, steps: [] });
  const topics = observeNoticeTopics();
  const step = scenario.steps[0];
  if (native) writeNative('d', findTarget(step.target), step.outcome, step.params);
  else {
    write('d', findTarget(step.target), step.outcome, step.params);
    expect(counter.calls).toBeGreaterThan(0);
  }
  expect(topics.at(-1)).toBe(expected);
});

it('withdraws the existing carried exit before relabeling its result and provenance', () => {
  const { drawId, record } = fresh({ drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16 }, {}, 4242);
  const structures = record.events![0].drawDefinitions![0].structures!;
  const source = matchUpsOf(structures.find((entry) => entry.structureName === 'Main')!)!.find(
    (entry) => entry.roundNumber === 1 && entry.roundPosition === 1,
  )!;
  // the loser seat opposite holds Main 1/2's loser, so the carried walkover is decided there at once; opposite an empty
  // seat it would wait, pending, with no winner to relabel
  const paired = matchUpsOf(structures.find((entry) => entry.structureName === 'Main')!)!.find(
    (entry) => entry.roundNumber === 1 && entry.roundPosition === 2,
  )!;
  write(drawId, paired.matchUpId, won());
  write(drawId, source.matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, { propagateExitStatus: true });
  writeNative(drawId, source.matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }, { propagateExitStatus: true });
  const target = matchUpsOf(structures.find((entry) => entry.structureName === 'Consolation')!)!.find(
    (entry) => entry.roundNumber === 1 && entry.roundPosition === 1,
  )!;
  expect(target.matchUpStatus).toBe(DEFAULTED);
  expect(target.winningSide).toBe(2);
  const keys = Object.keys(target);
  expect(keys.indexOf('winningSide')).toBeGreaterThan(keys.indexOf('schedule'));
  expect(keys.indexOf('sideExitProvenance')).toBeGreaterThan(keys.indexOf('winningSide'));
});

it('returns the backdraw assignment before announcing the linked main-draw placement', () => {
  const scenario = PRODUCED_RELAY.find(
    ([label]) => label === 'DE 8 produced relay: DOUBLE_WALKOVER relayed beside the BYE of DOUBLE_DEFAULT, played',
  )![1];
  prepareDirection({ ...scenario, steps: [] });
  const topics = observeNoticeTopics();
  const step = scenario.steps[0];
  writeNative('d', findTarget(step.target), step.outcome, step.params);
  expect(topics.at(-1)).toBe(MODIFY_MATCHUP);
});
