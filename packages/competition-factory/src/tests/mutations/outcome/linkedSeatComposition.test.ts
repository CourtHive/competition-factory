import { withoutDoubleExitArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as byeChain from '@Mutate/matchUps/outcome/plan/byeChain';

import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { generateOutcomeFromScoreString } from '@Scoring/parse/outcomeFromScoreString';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { canonicalJson } from '@Tools/canonicalJson';
import { afterEach, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types

import type { DrawDefinition, SideExitProvenanceEntry, Tournament } from '@Types/tournamentTypes';
import { DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { PlanArgs } from '@Mutate/matchUps/outcome/types';
import type { OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import {
  MODIFY_DRAW_DEFINITION,
  MODIFY_MATCHUP,
  MODIFY_POSITION_ASSIGNMENTS,
  UPDATE_INCONTEXT_MATCHUP,
} from '@Constants/topicConstants';
import {
  DOUBLE_ELIMINATION,
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';

const observed = vi.hoisted(() => ({
  active: false,
  failure: '' as '' | 'missing' | 'own-fold' | 'second-fold' | 'child-fold',
  writes: 0,
  projections: 0,
  batches: [] as OutcomeOp[][],
  pure: [] as boolean[],
  sourceId: '',
  v1Entry: [] as string[],
  projectedEntry: [] as string[],
}));

// Capture placement state at v1's actual cascade entry, after correction removal and before either linked seat.
const positions = (draw: any) =>
  JSON.stringify(
    draw.structures.map((structure: any) => ({
      structureId: structure.structureId,
      assignments: positionAssignmentsOf(structure),
      matchUps: matchUpsOf(structure)?.map((m: any) => ({
        matchUpId: m.matchUpId,
        hasPositions: Object.hasOwn(m, 'drawPositions'),
        drawPositions: m.drawPositions,
      })),
    })),
  );

vi.mock('@Mutate/drawDefinitions/positionGovernor/doubleExitAdvancement', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    doubleExitAdvancement: (args: any) => {
      if (observed.active && args.targetData?.matchUp?.matchUpId === observed.sourceId)
        observed.v1Entry.push(positions(args.drawDefinition));
      return actual.doubleExitAdvancement(args);
    },
  };
});

vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { inDraftWrites } = await import('@Global/state/withDraftWrites');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      // Only count direct writes to live storage.
      if (!inDraftWrites()) observed.writes++;
      return actual.setMatchUpState(...args);
    },
  };
});

// Exercise failed projection after real writes to the working copy, and prove that planning never changes storage.
vi.mock('@Mutate/matchUps/outcome/plan', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    planOutcome: (args: PlanArgs) => {
      if (!observed.active) return actual.planOutcome(args);
      const before = JSON.stringify(args.tournamentRecord);
      const project = args.project;
      const result = actual.planOutcome({
        ...args,
        project: (prefix: OutcomeOp[]) => {
          observed.projections++;
          observed.batches.push(structuredClone(prefix));
          if (observed.failure === 'missing') return undefined;
          const working = project?.(prefix);
          if (!working) return undefined;
          observed.projectedEntry.push(positions(working.drawDefinition));
          const apply = working.apply;
          let folds = 0;
          working.apply = (ops: OutcomeOp[]) => {
            observed.batches.push(structuredClone(ops));
            folds++;
            const folded = apply(ops);
            const failAt = { 'own-fold': 1, 'second-fold': 2, 'child-fold': 0, missing: 0, '': 0 }[observed.failure];
            const childFailure =
              observed.failure === 'child-fold' &&
              ops.some((op) => op.op === 'assignBye' && op.announcesEvent === false);
            return folds === failAt || childFailure ? { error: 'injected projection failure' } : folded;
          };
          return working;
        },
      });
      observed.pure.push(JSON.stringify(args.tournamentRecord) === before);
      return result;
    },
  };
});

afterEach(() => {
  observed.active = false;
  observed.failure = '';

  setSubscriptions({ subscriptions: {} });
  setClock();
});

type Recipe = {
  drawType: string;
  size: number;
  count: number;
  target: number;
  round?: number;
  setup?: number;
  policyOff?: boolean;
  correction?: boolean;
  walked?: boolean;
  seed?: number;
  structureName?: string;
  carried?: boolean;
  team?: boolean;
  stripTimes?: boolean;
  childEvidence?: 'paired-bye' | 'arrival' | 'unrelated';
  setupSteps?: [number, string, number?][];
  outcomeStatus?: string;
  reverseHolders?: boolean;
};

const holderRecipe: Recipe = {
  drawType: COMPASS,
  size: 32,
  count: 30,
  seed: 21063079,
  structureName: 'East',
  target: 9,
  carried: true,
  setupSteps: [
    [13, 'WALKOVER', 1],
    [14, 'WALKOVER', 1],
    [10, 'DEFAULTED', 1],
    [11, 'DEFAULTED', 1],
    [12, 'DOUBLE_WALKOVER'],
  ],
  outcomeStatus: 'DOUBLE_WALKOVER',
};
const recipes: [string, Recipe][] = [
  [
    'a lone advanced BYE passes its event to the child seat',
    {
      drawType: COMPASS,
      size: 16,
      count: 15,
      seed: 21036395,
      structureName: 'East',
      target: 2,
      correction: true,
    },
  ],
  [
    'a carried home serves its occupied loser seat before replaying the carry',
    { drawType: OLYMPIC, size: 8, count: 8, setup: 1, target: 2, seed: 20053188, structureName: 'East', carried: true },
  ],
  [
    'a pending TEAM carrier meets the BYE its linked seat becomes',
    {
      drawType: OLYMPIC,
      size: 8,
      count: 8,
      setup: 1,
      target: 2,
      seed: 20053188,
      structureName: 'East',
      carried: true,
      team: true,
    },
  ],
  [
    'the child BYE notice supersedes withdrawal without scored-time cleanup',
    {
      drawType: OLYMPIC,
      size: 8,
      count: 8,
      setup: 1,
      target: 2,
      seed: 20053188,
      structureName: 'East',
      carried: true,
      stripTimes: true,
    },
  ],
  [
    'a carried home in the larger Olympic draw retires the historical fallback',
    { drawType: OLYMPIC, size: 16, count: 16, setup: 2, target: 1, seed: 1, structureName: 'East', carried: true },
  ],
  [
    'a child BYE drops a paired BYE origin and both reason representations',
    {
      drawType: OLYMPIC,
      size: 8,
      count: 8,
      setup: 1,
      target: 2,
      seed: 20053188,
      structureName: 'East',
      carried: true,
      childEvidence: 'paired-bye',
    },
  ],
  [
    'a child BYE withdraws arrival-by-result provenance',
    {
      drawType: OLYMPIC,
      size: 8,
      count: 8,
      setup: 1,
      target: 2,
      seed: 20053188,
      structureName: 'East',
      carried: true,
      childEvidence: 'arrival',
    },
  ],
  [
    'a child BYE preserves unrelated opposite provenance',
    {
      drawType: OLYMPIC,
      size: 8,
      count: 8,
      setup: 1,
      target: 2,
      seed: 20053188,
      structureName: 'East',
      carried: true,
      childEvidence: 'unrelated',
    },
  ],
  ['two BYE chains join', { drawType: FEED_IN_CHAMPIONSHIP, size: 8, count: 8, setup: 1, target: 3 }],
  [
    'the own chain makes the second seat a BYE',
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, size: 8, count: 7, target: 2 },
  ],
  ['a standing BYE makes a double BYE', { drawType: FEED_IN_CHAMPIONSHIP, size: 8, count: 7, setup: 2, target: 3 }],
  [
    'double BYE passes a fed BYE',
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, size: 16, count: 13, setup: 5, target: 6, walked: true },
  ],
  [
    'produced exit precedes the unfillable BYE',
    { drawType: FIRST_MATCH_LOSER_CONSOLATION, size: 8, count: 7, target: 3, policyOff: true, seed: 9000230 },
  ],
  [
    'played result is removed before composition',
    { drawType: FEED_IN_CHAMPIONSHIP, size: 8, count: 8, target: 1, correction: true },
  ],
  [
    'a removed loser passed a structural BYE',
    { drawType: FEED_IN_CHAMPIONSHIP, size: 8, count: 7, target: 2, correction: true },
  ],
  [
    'an own double BYE changes the second seat',
    { drawType: DOUBLE_ELIMINATION, size: 8, count: 4, round: 2, target: 1, seed: 21117689 },
  ],
];

function prepare(recipe: Recipe) {
  observed.active = false;

  setSubscriptions({ subscriptions: {} });
  setClock('2026-11-08T10:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawType: recipe.drawType,
        drawSize: recipe.size,
        participantsCount: recipe.count,
        drawId: 'd',
        ...(recipe.team ? { eventType: 'TEAM', tieFormat: resolveTieFormat('USTA_COLLEGE') } : {}),
      },
    ],
    nonRandom: recipe.seed ?? 1,
    setState: true,
  });
  if (recipe.team)
    expect(generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' }).success).toBe(
      true,
    );
  if (recipe.policyOff)
    tournamentEngine.attachPolicies({
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    });
  const target = (position: number) =>
    tournamentEngine
      .allDrawMatchUps({ drawId: 'd', inContext: true })
      .matchUps.find(
        (m: any) =>
          m.structureName === (recipe.structureName ?? 'Main') &&
          m.roundNumber === (recipe.round ?? 1) &&
          m.roundPosition === position,
      ).matchUpId;
  if (recipe.setup) {
    let result: any = tournamentEngine.setMatchUpStatus({
      drawId: 'd',
      matchUpId: target(recipe.setup),
      outcome: recipe.carried ? { matchUpStatus: WALKOVER, winningSide: 1 } : { matchUpStatus: DOUBLE_DEFAULT },
      propagateExitStatus: recipe.carried,
    });
    expect(result.success).toBe(true);
  }
  for (const [position, matchUpStatus, winningSide] of recipe.setupSteps ?? []) {
    const result = tournamentEngine.setMatchUpStatus({
      drawId: 'd',
      matchUpId: target(position),
      outcome: { matchUpStatus, winningSide },
      propagateExitStatus: true,
      allowChangePropagation: true,
    });
    expect(result.success).toBe(true);
  }
  const matchUpId = target(recipe.target);
  if (recipe.correction) {
    const outcome = generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 }).outcome;
    let result: any = tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome });
    expect(result.success).toBe(true);
  }
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  // A carried exit waits, pending, opposite the seat still to be reached: the TEAM carrier holds its West seat, line-up
  // and all, and the double exit's call composes the BYE it meets there and the BYE its linked South seat becomes
  if (recipe.team) {
    const west = record.events![0].drawDefinitions![0].structures!.find(
      (structure) => structure.structureName === 'West',
    )!;
    const pending = matchUpsOf(west)!.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 1)!;
    expect([pending.matchUpStatus, pending.winningSide]).toEqual([WALKOVER, undefined]);
    expect(pending.sides?.some((side) => side.lineUp?.length)).toBe(true);
  }
  if (recipe.reverseHolders) {
    const south = record.events![0].drawDefinitions![0].structures!.find(
      (structure) => structure.structureName === 'South',
    )!;
    south.matchUps = matchUpsOf(south)!.toReversed();
  }
  if (recipe.childEvidence) addChildEvidence(record.events![0].drawDefinitions![0], matchUpId, recipe.childEvidence);
  if (recipe.stripTimes) clearScoredTimes(record);
  return {
    record,
    matchUpId,
    carried: recipe.carried,
    outcomeStatus: recipe.outcomeStatus,
  };
}

function clearScoredTimes(record: Tournament) {
  for (const event of record.events ?? [])
    for (const draw of event.drawDefinitions ?? [])
      for (const structure of draw.structures ?? [])
        for (const matchUp of matchUpsOf(structure) ?? []) if (matchUp.schedule) delete matchUp.schedule.scoredTime;
}

function addChildEvidence(draw: DrawDefinition, matchUpId: string, evidence: Recipe['childEvidence']) {
  const south = draw.structures!.find((structure) => structure.structureName === 'South')!;
  const child = matchUpsOf(south)![0];
  const matches = tournamentEngine.allDrawMatchUps({ drawId: draw.drawId, inContext: true }).matchUps;
  const donors = matches
    .filter((m) => m.structureName === 'West' && m.loserMatchUpId === child.matchUpId)
    .sort((a, b) => a.roundPosition! - b.roundPosition!);
  expect(donors.map((m) => m.roundPosition)).toEqual([1, 2]);
  const secondKey = JSON.stringify(['loser', donors[1].structureId, donors[1].matchUpId]);
  // the carrier waits, pending, in `West|1|1` and has sent nothing on: the child holds only the stale evidence planted
  expect(child.sideExitProvenance).toBeUndefined();
  child.sideExitProvenance = {};
  child.sideExitProvenance[secondKey] =
    evidence === 'arrival'
      ? { previousMatchUpStatus: WALKOVER, sourceMatchUpId: matchUpId }
      : {
          matchUpStatus: 'BYE',
          previousMatchUpStatus: evidence === 'paired-bye' ? 'BYE' : 'DEFAULTED',
          sourceMatchUpId: matchUpId,
        };
  // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
  child.matchUpStatusCodes = ['W1'];
  child.sideStatusCodes = { 1: 'W1' };
}

function replay(prepared: ReturnType<typeof prepare>, failure: typeof observed.failure = '', force = false) {
  observed.active = false;

  setSubscriptions({ subscriptions: {} });
  tournamentEngine.setState(structuredClone(prepared.record));
  deleteNotices();
  const notices: string[] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      [MODIFY_MATCHUP, MODIFY_DRAW_DEFINITION, MODIFY_POSITION_ASSIGNMENTS, UPDATE_INCONTEXT_MATCHUP].map((topic) => [
        topic,
        (payloads: any[]) => payloads.forEach((payload) => notices.push(`${topic} ${canonicalJson(payload)}`)),
      ]),
    ),
  });
  setClock('2026-11-08T10:01:00.000Z');

  Object.assign(observed, {
    active: true,
    failure,
    writes: 0,
    projections: 0,
    batches: [],
    pure: [],
    sourceId: prepared.matchUpId,
    v1Entry: [],
    projectedEntry: [],
  });
  const { stack: _stack, ...result } = tournamentEngine.setMatchUpStatus({
    drawId: 'd',
    matchUpId: prepared.matchUpId,
    outcome: { matchUpStatus: prepared.outcomeStatus ?? DOUBLE_DEFAULT },
    allowChangePropagation: true,
    propagateExitStatus: prepared.carried,
    ...(force ? { force } : {}),
  }) as any;
  return {
    result,
    notices: notices.sort(),
    record: canonicalJson(tournamentEngine.getTournament().tournamentRecord),
    writes: observed.writes,
  };
}

it.each(recipes)('%s preserves records, returns and keyed notice payloads', (_label, recipe) => {
  const prepared = prepare(recipe);
  const reference = replay(prepared);
  expect(reference.result.success).toBe(true);
  expect(reference.notices.length).toBeGreaterThan(0);
  const owned = replay(prepared);
  expect(owned).toEqual({ ...reference, writes: 0 });
  expect(observed.projections).toBe(recipe.walked ? 0 : 1);
  expect(observed.pure).toEqual([true]);
  // The generic BYE walk remains a distinct writer. Only the ordinary linked seats use this cursor.
  if (recipe.walked) expect(observed.batches).toHaveLength(0);
  else expect(observed.batches.length).toBeGreaterThanOrEqual(3);
  if (!recipe.walked) {
    expect(observed.batches[1].length).toBeGreaterThan(0);
    expect(observed.batches.slice(2).some((batch) => batch.length > 0)).toBe(true);
  }
  expect(replay(prepared)).toEqual(reference);
});

it.each(['missing', 'own-fold', 'second-fold'] as const)(
  'a %s projection failure falls back with no partial storage write',
  (failure) => {
    const prepared = prepare(recipes.find(([label]) => label === 'two BYE chains join')![1]);
    const reference = replay(prepared);
    expect(withoutDoubleExitArrivals(() => replay(prepared, failure))).toEqual({ ...reference, writes: 0 });
    expect(observed.projections).toBe(1);
    expect(observed.pure).toEqual([true]);
  },
);

// Exercise the independent resolver as well as the recorded fallback above.
// The failed cursor must not supply any writes to the replacement program.
it.each(['own-fold', 'second-fold'] as const)('replans both seats after a %s error', (failure) => {
  const prepared = prepare(recipes.find(([label]) => label === 'two BYE chains join')![1]);
  const source = () =>
    tournamentEngine
      .getTournament()
      .tournamentRecord!.events![0].drawDefinitions![0].structures!.flatMap((s) => matchUpsOf(s) ?? [])
      .find((m) => m.matchUpId === prepared.matchUpId)!;
  const reference = replay(prepared);
  expect(source().matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(source()).not.toHaveProperty('score');
  const retried = replay(prepared, failure);
  expect(source()).not.toHaveProperty('score');
  expect(retried.writes).toBe(0);
  expect(retried.result).toEqual(reference.result);
  expect(retried.record).toEqual(reference.record);
  expect(drawInvariants(tournamentEngine.getTournament().tournamentRecord!)).toEqual([]);
  expect(observed.projections).toBe(2);
  expect(observed.pure).toEqual([true]);
  expect(observed.v1Entry).toEqual([]);
});

it('discards a seat program that names a different target than the one owed', () => {
  const prepared = prepare(recipes.find(([label]) => label === 'two BYE chains join')![1]);
  const reference = replay(prepared);
  const original = byeChain.doubleExitSeatOps;
  let mismatched = 0;
  const seatPlan = vi.spyOn(byeChain, 'doubleExitSeatOps').mockImplementation((...args) => {
    const result = original(...args);
    if (result?.kind !== 'planned') return result;
    mismatched++;
    return {
      ...result,
      targetMatchUpId: 'different-target',
      get ops(): OutcomeOp[] {
        throw new Error('read the operations for a different seat');
      },
    };
  });
  try {
    expect(withoutDoubleExitArrivals(() => replay(prepared))).toEqual({ ...reference, writes: 0 });
    expect(mismatched).toBeGreaterThan(0);
    expect(observed.pure).toEqual([true]);
  } finally {
    seatPlan.mockRestore();
  }
});

it('a nested child fold failure leaves the live draw unchanged and falls back as one call', () => {
  const prepared = prepare(recipes.find(([label]) => label.startsWith('a carried home serves'))![1]);
  const reference = replay(prepared);
  const fallback = withoutDoubleExitArrivals(() => replay(prepared, 'child-fold'));
  const publicNotices = (notices: string[]) =>
    notices
      .map((notice) => {
        if (!notice.startsWith(`${MODIFY_MATCHUP} `)) return notice;
        // Replayed and native writers can label the same scored-time update differently.
        const { context, ...payload } = JSON.parse(notice.slice(MODIFY_MATCHUP.length + 1));
        expect(context).toEqual(expect.any(String));
        return `${MODIFY_MATCHUP} ${canonicalJson(payload)}`;
      })
      .sort();
  expect({ ...fallback, notices: publicNotices(fallback.notices) }).toEqual({
    ...reference,
    notices: publicNotices(reference.notices),
    writes: 0,
  });
  expect(observed.pure).toEqual([true]);
  expect(observed.batches.some((batch) => batch.some((op) => op.op === 'setMatchUpBye'))).toBe(true);
});

function foreignExitSetup(roundNumber: number, roundPosition: number) {
  const prepared = prepare(recipes.find(([label]) => label.startsWith('a carried home in the larger'))![1]);
  const draw = prepared.record.events![0].drawDefinitions![0];
  const east = draw.structures!.find((structure) => structure.structureName === 'East')!;
  const matches = matchUpsOf(east)!;
  const foreign = matches.find(
    (matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition,
  )!;
  const source = matches.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 4)!;
  foreign.matchUpStatus = WALKOVER;
  foreign.winningSide = 2;
  const receipt: SideExitProvenanceEntry = {
    matchUpStatus: WALKOVER,
    previousMatchUpStatus: DOUBLE_DEFAULT,
    sourceMatchUpId: source.matchUpId,
  };
  return { prepared, foreign, receipt, east, matches };
}

it('a foreign stale winner receipt is settled before the local carry can replay', () => {
  const { prepared, foreign, receipt, east, matches } = foreignExitSetup(2, 2);
  const feeder = matches.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === 3)!;
  expect(feeder.winnerMatchUpId).toBe(foreign.matchUpId);
  foreign.sideExitProvenance = { [JSON.stringify(['winner', east.structureId, feeder.matchUpId])]: receipt };
  const reference = replay(prepared);
  expect(reference.result.success).toBe(true);
  const settled = JSON.parse(reference.record)
    .events[0].drawDefinitions[0].structures.flatMap((structure: any) => structure.matchUps)
    .find((matchUp: any) => matchUp.matchUpId === foreign.matchUpId);
  expect(settled.sideExitProvenance).toBeUndefined();
  expect(reference.notices.length).toBeGreaterThan(0);
  expect(reference.writes).toBe(0);
});

it('a foreign positional receipt refuses a native carry atomically, and a forced carry preserves the untouched matchUp', () => {
  const { prepared, foreign, receipt } = foreignExitSetup(1, 3);
  const clean = structuredClone(prepared);
  foreign.sideExitProvenance = { 1: receipt };
  const refused = replay(prepared);
  expect(observed.v1Entry).toEqual([]);
  expect(refused.result.error).toEqual(INVALID_VALUES);
  expect(refused.result.info).toContain('unmigrated sideExitProvenance');
  expect(refused.record).toBe(canonicalJson(prepared.record));
  expect(refused.notices).toEqual([]);

  const ordinary = replay(clean);
  expect(observed.v1Entry).toEqual([]);
  expect(ordinary.result.success).toBe(true);
  expect(ordinary.notices.length).toBeGreaterThan(0);
  const forced = replay(prepared, '', true);
  expect(observed.v1Entry).toEqual([]);
  expect(forced.result).toEqual(ordinary.result);
  const noticeWithoutForeignReceipt = (notice: string) => {
    const firstSpace = notice.indexOf(' ');
    const payload = JSON.parse(notice.slice(firstSpace + 1), (_key, value) => {
      if (value?.matchUpId === foreign.matchUpId && value.sideExitProvenance) {
        expect(value.sideExitProvenance).toEqual(foreign.sideExitProvenance);
        delete value.sideExitProvenance;
      }
      return value;
    });
    return [notice.slice(0, firstSpace), canonicalJson(payload)];
  };
  expect(forced.notices.map(noticeWithoutForeignReceipt)).toEqual(ordinary.notices.map(noticeWithoutForeignReceipt));
  const record = JSON.parse(forced.record);
  const untouched = record.events[0].drawDefinitions[0].structures
    .flatMap((structure: any) => structure.matchUps)
    .find((entry: any) => entry.matchUpId === foreign.matchUpId);
  expect(untouched).toEqual(foreign);
  delete untouched.sideExitProvenance;
  expect(canonicalJson(record)).toBe(ordinary.record);
});

it.each([false, true])(
  'an immediate carrier arrival into an exit remains a whole-call fallback (reverse stored holders: %s)',
  (reverseHolders) => {
    const prepared = prepare({ ...holderRecipe, reverseHolders });
    const south = prepared.record.events![0].drawDefinitions![0].structures!.find(
      (structure) => structure.structureName === 'South',
    )!;
    expect(matchUpsOf(south)!.filter((entry) => entry.drawPositions?.includes(5))).toHaveLength(3);
    const reference = replay(prepared);
    expect(reference.result.success).toBe(true);
    expect(replay(prepared)).toEqual({ ...reference, writes: 0 });
    expect(observed.pure).toEqual([true]);
  },
);

it('a displaced child keeps orderOfFinish through the BYE service', () => {
  const prepared = prepare(recipes.find(([label]) => label.startsWith('the child BYE notice'))![1]);
  const south = prepared.record.events![0].drawDefinitions![0].structures!.find(
    (structure) => structure.structureName === 'South',
  )!;
  const child = matchUpsOf(south)![0];
  child.orderOfFinish = 7;
  const reference = replay(prepared);
  expect(reference.result.success).toBe(true);
  const settled = JSON.parse(reference.record)
    .events[0].drawDefinitions[0].structures.flatMap((structure: any) => structure.matchUps)
    .find((entry: any) => entry.matchUpId === child.matchUpId);
  expect(settled.orderOfFinish).toBe(7);
  expect(replay(prepared)).toEqual({ ...reference, writes: 0 });
  expect(replay(prepared)).toEqual(reference);
});
