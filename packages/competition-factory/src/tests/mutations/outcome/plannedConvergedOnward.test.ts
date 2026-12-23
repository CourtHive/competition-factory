import { withoutDoubleExitArrivals, withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { BYE, DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { topicConstants } from '@Constants/topicConstants';
import {
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FEED_IN_CHAMPIONSHIP,
  DOUBLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * Two exits meet and make a double exit of the matchUp they meet in: a loser's carried exit beside a pending one, or the
 * exit a double exit produces beside one produced there before. That double exit sends an exit on: into the next matchUp,
 * past a BYE there, to a participant waiting there, or into another pending exit (the arrival resolver).
 *
 * Each call is played planned from a prepared record and compared with a saved expectation
 * (`saved/plannedConvergedOnward.json`): the same stored record, the same return and the same notices on each topic.
 * The expectation was taken from the same call with that plan withheld, so read off the old writer's run on a copy of
 * the record, once the resets and stamps that are the old writer's alone were checked and set aside
 * (`checkConvergence`); the matchUps they were found on are saved beside it, and the planned call is checked on each.
 * That reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`). The planned call
 * makes no recording.
 */
const planner = vi.hoisted(() => ({ recordings: 0 }));

// counts the calls read off the old writer's run on a copy
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    const recording = actual.recordWholeCall(...args);
    if (recording) planner.recordings += 1;
    return recording;
  };
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'converged-onward';
// beside the digests: the matchUps whose blank score only the reference run wrote, and the standing BYEs only it stamped
const saved = savedExpectations<{ blanks?: string[]; restamped?: string[] }>('plannedConvergedOnward');
afterAll(() => saved.close());

function play(prepared: any, params: any) {
  setSubscriptions({ subscriptions: {} });
  expect(tournamentEngine.setState(structuredClone(prepared)).success).toEqual(true);
  deleteNotices();
  const notices: [string, string][] = [];
  setSubscriptions({
    subscriptions: Object.fromEntries(
      Object.values(topicConstants).map((topic) => [
        topic,
        (payloads: any[]) => notices.push([topic, JSON.stringify(payloads)]),
      ]),
    ),
  });
  setClock('2026-10-25T00:01:00.000Z');
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  return {
    record: structuredClone(tournamentEngine.getTournament().tournamentRecord),
    arrayStack: Array.isArray(stack),
    recordings: planner.recordings,
    notices,
    result,
  };
}

const matchUpAt = (structureName: string, roundNumber: number, roundPosition: number): any =>
  tournamentEngine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps?.find(
      (matchUp: any) =>
        matchUp.structureName === structureName &&
        matchUp.roundNumber === roundNumber &&
        matchUp.roundPosition === roundPosition,
    );

// notices are compared by value within each topic. Not compared: the order the two writers deliver them in,
// the write that announces them (`context`), and which changed structure a draw's notice names first
const byTopicAndValue = (notices: [string, string][]) =>
  notices
    .flatMap(([topic, json]) =>
      (JSON.parse(json) as any[]).map(({ context, structureId, ...item }) => {
        const named = topic === topicConstants.MODIFY_DRAW_DEFINITION ? {} : { structureId };
        return `${topic} ${sortedJson({ ...item, ...named })}`;
      }),
    )
    .sort();

type Draw = { drawType: string; drawSize: number; participantsCount: number; propagatesBye?: boolean };

function generate({ propagatesBye = true, ...drawProfile }: Draw) {
  setClock('2026-10-25T00:00:00.000Z');
  mocksEngine.generateTournamentRecord({
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: propagatesBye } },
    drawProfiles: [{ ...drawProfile, drawId }],
    nonRandom: 400101,
    setState: true,
  });
}

// Only the reference writes resets as two empty strings. Check their exact shape
// and the missing native key before comparing every other field and notice.
function checkConvergence(
  read: ReturnType<typeof play>,
  own: ReturnType<typeof play>,
  expected: number,
  prepared: typeof own.record,
) {
  const missing = new Set<string>();
  const matches = (record: typeof own.record) =>
    record!.events![0].drawDefinitions![0].structures!.flatMap((s) => s.matchUps ?? []);
  const original = new Map(matches(prepared).map((m) => [m.matchUpId, m.updatedAt] as const));
  const native = new Map<string, { updatedAt?: string }>(matches(own.record).map((m) => [m.matchUpId, m] as const));
  const unchanged = new Map<string, string>();
  for (const m of matches(read.record)) {
    const after = native.get(m.matchUpId);
    // A standing BYE reached on both paths is already resolved. The old
    // writer stamps it again. Its position and all other fields must agree.
    if (after && m.matchUpStatus === BYE && m.updatedAt !== after.updatedAt) {
      expect(m.updatedAt).toBe('2026-10-25T00:01:00.000Z');
      expect(after.updatedAt).toBe(original.get(m.matchUpId));
      expect(after.updatedAt).toBeDefined();
      unchanged.set(m.matchUpId, after.updatedAt!);
      m.updatedAt = after.updatedAt;
    }
    if (!m.score || !after || Object.hasOwn(after, 'score')) continue;
    expect(m.score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    missing.add(m.matchUpId);
    delete m.score;
  }
  expect(missing.size).toBe(expected);
  for (const notice of read.notices) {
    const payloads = JSON.parse(notice[1], (_, value) => {
      if (value?.updatedAt && unchanged.has(value.matchUpId)) value.updatedAt = unchanged.get(value.matchUpId);
      if (value?.score && missing.has(value.matchUpId)) {
        // Context notices present the same reset as an empty score object.
        const context = notice[0] === topicConstants.UPDATE_INCONTEXT_MATCHUP;
        expect(value.score).toStrictEqual(context ? {} : { scoreStringSide1: '', scoreStringSide2: '' });
        delete value.score;
      }
      return value;
    });
    // Only the reference announces that unchanged BYE.
    const kept =
      notice[0] === topicConstants.MODIFY_MATCHUP
        ? payloads.filter((item: { matchUp: { matchUpId: string } }) => !unchanged.has(item.matchUp.matchUpId))
        : payloads;
    notice[1] = JSON.stringify(kept);
  }
  return {
    ...(missing.size ? { blanks: [...missing].sort((a, b) => a.localeCompare(b, 'en')) } : {}),
    ...(unchanged.size ? { restamped: [...unchanged.keys()].sort((a, b) => a.localeCompare(b, 'en')) } : {}),
  };
}

/** a compared notice without the versions a factory stamp carries, which move with a release and not with a write */
function unversioned(notice: string) {
  const at = notice.indexOf(' ');
  const payload = JSON.parse(notice.slice(at + 1), (key, value) => {
    if (key !== 'factory' || !value || typeof value !== 'object') return value;
    const { version: _version, createdVersion: _createdVersion, defaultsHash: _defaultsHash, ...stamp } = value;
    return stamp;
  });
  return `${notice.slice(0, at)} ${JSON.stringify(payload)}`;
}

/** a run as it is compared: the return with its stack shape, the stored record, the notices by topic and value */
const observed = (run: ReturnType<typeof play>) => ({
  results: { result: run.result, arrayStack: run.arrayStack },
  record: sortedJson(run.record),
  notices: byTopicAndValue(run.notices).map(unversioned),
});

/** the call planned, compared with the saved expectation `scenario`: the same record, return and notices */
function compare(params: any, label: string, blanks: number, scenario: string) {
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  // the reference run, played only when the expectations are saved: the plan withheld, so the call is read off the old
  // writer's run on a copy of the record. What is the old writer's alone is told from a planned run beside it
  const expected = saved.expectation(scenario, () => {
    const read = withoutDoubleExitArrivals(() => withoutWinnerArrivals(() => play(prepared, params)));
    expect(read.recordings, label).toEqual(1);
    const facts = checkConvergence(read, play(prepared, params), blanks, prepared);
    return { observed: observed(read), facts };
  });
  expect(expected, label).toBeDefined();
  const facts = expected!.facts;
  const own = play(prepared, params);
  expect(own.result.success, label).toEqual(true);
  // the planned call holds no score where only the reference wrote a blank one, and its standing BYEs keep their stamp
  const matches = (record: typeof own.record) =>
    record!.events![0].drawDefinitions![0].structures!.flatMap((s) => s.matchUps ?? []);
  const original = new Map(matches(prepared).map((m) => [m.matchUpId, m.updatedAt] as const));
  const native = new Map<string, { updatedAt?: string }>(matches(own.record).map((m) => [m.matchUpId, m] as const));
  // A fresh walkover or double exit has no source score on either writer.
  // Count only the remaining differences and check the source independently.
  if ([WALKOVER, DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(params.outcome.matchUpStatus)) {
    expect(native.get(params.matchUpId), label).toBeDefined();
    expect(native.get(params.matchUpId), label).not.toHaveProperty('score');
    expect(facts.blanks ?? [], label).not.toContain(params.matchUpId);
  }
  expect(facts.blanks?.length ?? 0, label).toBe(blanks);
  for (const id of facts.blanks ?? [])
    expect(Object.hasOwn(native.get(id) ?? { score: 0 }, 'score'), label).toBe(false);
  for (const id of facts.restamped ?? []) {
    expect(native.get(id)?.updatedAt, label).toBe(original.get(id));
    expect(native.get(id)?.updatedAt, label).toBeDefined();
  }
  expect(saved.differing(expected!, observed(own)), label).toEqual([]);
  expect(own.recordings, label).toEqual(0);
}

const MAIN = 'Main';
type Step = [
  structureName: string,
  roundNumber: number,
  roundPosition: number,
  matchUpStatus?: string,
  winningSide?: number,
];

const allMatchUps = (): any[] => tournamentEngine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];

const call = ([structureName, roundNumber, roundPosition, matchUpStatus, winningSide]: Step) => {
  const { matchUpId } = matchUpAt(structureName, roundNumber, roundPosition);
  const outcome = { ...(matchUpStatus && { matchUpStatus }), ...(winningSide && { winningSide }) };
  return { propagateExitStatus: true, matchUpId, outcome, drawId };
};

/** the steps entered, then the last one compared with each status: its target holds a pending exit, and becomes a double exit */
function compareMeeting(
  label: string,
  draw: Draw,
  steps: Step[],
  statuses: string[],
  target: string,
  blanks: [number, number],
) {
  for (const status of statuses) {
    generate(draw);
    for (const step of steps.slice(0, -1)) expect(tournamentEngine.setMatchUpStatus(call(step)).success).toEqual(true);
    const params = call(steps[steps.length - 1]);
    params.outcome.matchUpStatus = status;
    const at = (id: string) => allMatchUps().find(({ matchUpId }) => matchUpId === id);
    const landingId = at(params.matchUpId)[target];
    expect([WALKOVER, DEFAULTED], label).toContain(at(landingId).matchUpStatus);
    expect(at(landingId).winningSide, label).toBeUndefined();

    const drawn = `${draw.drawType} ${draw.participantsCount}/${draw.drawSize}${draw.propagatesBye === false ? ' no BYE' : ''}`;
    const scenario = `${label}, ${drawn}, ${target === 'loserMatchUpId' ? 'carried' : 'produced'} ${status}`;
    compare(params, `${label}: ${status}`, blanks[status === statuses[0] ? 0 : 1], scenario);

    expect([DOUBLE_WALKOVER, DOUBLE_DEFAULT], label).toContain(at(landingId).matchUpStatus);
    const sentOn = allMatchUps().filter(({ sideExitProvenance }) =>
      Object.values(sideExitProvenance ?? {}).some((entry: any) => entry.sourceMatchUpId === landingId),
    );
    expect(sentOn.length, label).toBeGreaterThan(0);
  }
}

// each step entered in turn; the last one's loser carries the exit that meets the pending one
it.each<[string, Draw, Step[], [number, number]]>([
  [
    'past a BYE in a feed round',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 1, 1, WALKOVER, 1],
    ],
    [1, 1],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 4, WALKOVER, 2],
      [MAIN, 1, 3, WALKOVER, 1],
    ],
    [1, 1],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 7 },
    [
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 3, WALKOVER, 1],
    ],
    [1, 1],
  ],
  [
    'past a BYE in a feed round',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 13 },
    [
      [MAIN, 1, 4, DEFAULTED, 1],
      [MAIN, 1, 5, DOUBLE_WALKOVER],
      [MAIN, 1, 3, DEFAULTED, 1],
    ],
    [2, 2],
  ],
  [
    'past a BYE',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 5 },
    [
      [MAIN, 1, 3, DEFAULTED, 1],
      [MAIN, 2, 2, DOUBLE_DEFAULT],
      [MAIN, 2, 1, WALKOVER, 1],
    ],
    [1, 1],
  ],
  [
    'past a BYE',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 13 },
    [
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 4, WALKOVER, 2],
      [MAIN, 1, 7, WALKOVER, 2],
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 2, 4, DOUBLE_DEFAULT],
      [MAIN, 3, 1, undefined, 1],
      [MAIN, 1, 5, DEFAULTED, 1],
      [MAIN, 2, 3, WALKOVER, 1],
    ],
    [2, 2],
  ],
  [
    'to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6 },
    [
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 2, 1, DEFAULTED, 2],
      [MAIN, 1, 3, undefined, 1],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 5 },
    [
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 2, 2, undefined, 2],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 6 },
    [
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 2, 1, undefined, 1],
      [MAIN, 1, 3, DEFAULTED, 1],
      [MAIN, 2, 2, DEFAULTED, 2],
    ],
    [1, 1],
  ],
  [
    'to a participant waiting',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 6 },
    [
      [MAIN, 1, 2, DEFAULTED, 2],
      [MAIN, 2, 1, WALKOVER, 1],
      [MAIN, 1, 3, undefined, 2],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
    [2, 1],
  ],
  [
    'the position sent ahead taken back, to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 2, WALKOVER, 1],
      [MAIN, 1, 1, WALKOVER, 2],
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 2, 1, DEFAULTED, 1],
      [MAIN, 1, 3, undefined, 2],
      [MAIN, 2, 2, DEFAULTED, 2],
    ],
    [1, 1],
  ],
  [
    'the position sent ahead taken back, to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 1, 1, WALKOVER, 2],
      [MAIN, 2, 1, undefined, 2],
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 2, 2, WALKOVER, 1],
    ],
    [1, 1],
  ],
  [
    'the position sent ahead taken back, to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 1, DEFAULTED, 2],
      [MAIN, 1, 4, WALKOVER, 2],
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 1, 2, undefined, 1],
      [MAIN, 2, 2, DOUBLE_WALKOVER],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'meeting another pending exit',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 6 },
    [
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 2, 2, WALKOVER, 1],
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'meeting another pending exit',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 7 },
    [
      [MAIN, 1, 2, WALKOVER, 1],
      [MAIN, 2, 1, DOUBLE_WALKOVER],
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 2, 2, WALKOVER, 1],
    ],
    [1, 1],
  ],
])('a carried exit meets a pending one, and the double exit sends on: %s, %j', (label, draw, steps, blanks) =>
  compareMeeting(label, draw, steps, [WALKOVER, DEFAULTED], 'loserMatchUpId', blanks),
);

const DOUBLE: [string] = [DOUBLE_WALKOVER];

// the first round of the main structure, each matchUp's result in the order entered; the last is the call compared
it.each<[string, Draw, [roundPosition: number, matchUpStatus?: string, winningSide?: number][], [number, number]]>([
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8 },
    [
      [2, ...DOUBLE],
      [4, ...DOUBLE],
      [3, undefined, 2],
      [1, ...DOUBLE],
    ],
    [1, 1],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 14 },
    [
      [3, ...DOUBLE],
      [5, ...DOUBLE],
      [2, ...DOUBLE],
      [4, ...DOUBLE],
    ],
    [1, 1],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 14 },
    [
      [4, ...DOUBLE],
      [2, DOUBLE_DEFAULT],
      [3, ...DOUBLE],
    ],
    [1, 1],
  ],
  [
    'into another pending exit',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8 },
    [
      [1, ...DOUBLE],
      [2, ...DOUBLE],
      [4, ...DOUBLE],
      [3, ...DOUBLE],
    ],
    [0, 0],
  ],
  [
    'into another pending exit',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8 },
    [
      [1, DOUBLE_DEFAULT],
      [3, ...DOUBLE],
      [2, DOUBLE_DEFAULT],
      [4, ...DOUBLE],
    ],
    [1, 1],
  ],
  [
    'into another pending exit',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8 },
    [
      [3, ...DOUBLE],
      [2, ...DOUBLE],
      [1, ...DOUBLE],
      [4, ...DOUBLE],
    ],
    [1, 1],
  ],
  [
    'into another pending exit',
    { drawType: DOUBLE_ELIMINATION, drawSize: 16, participantsCount: 16 },
    [
      [4, WALKOVER, 2],
      [2, WALKOVER, 1],
      [6, ...DOUBLE],
      [7, DOUBLE_DEFAULT],
      [5, ...DOUBLE],
      [8, ...DOUBLE],
    ],
    [3, 2],
  ],
])('a produced exit meets a pending one, and the double exit sends on: %s, %j', (label, draw, results, blanks) => {
  const steps = results.map(([roundPosition, ...result]): Step => [MAIN, 1, roundPosition, ...result]);
  compareMeeting(label, draw, steps, [DOUBLE_WALKOVER, DOUBLE_DEFAULT], 'winnerMatchUpId', blanks);
});

// with `doubleExitPropagateBye: false` a seat the double exit leaves unfillable holds a pending exit, not a BYE
it.each<[string, Draw, Step[], [number, number]]>([
  [
    'past a BYE in a feed round',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 1, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 4, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 1, WALKOVER, 1],
    ],
    [2, 2],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 7, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, WALKOVER, 2],
      [MAIN, 1, 4, DEFAULTED, 2],
    ],
    [1, 1],
  ],
  [
    'past a BYE in a feed round',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 1, DOUBLE_WALKOVER],
      [MAIN, 1, 3, WALKOVER, 2],
    ],
    [1, 1],
  ],
  [
    'past a BYE',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 5, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 2, 1, DEFAULTED, 1],
    ],
    [0, 0],
  ],
  [
    'past a BYE',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 5, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
    [0, 0],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 3, undefined, 1],
      [MAIN, 1, 1, DOUBLE_DEFAULT],
      [MAIN, 1, 4, DEFAULTED, 2],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
    [2, 2],
  ],
  [
    'to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, undefined, 1],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
    [1, 0],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 7, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 4, undefined, 2],
      [MAIN, 1, 3, undefined, 2],
      ['Consolation', 1, 2, undefined, 1],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
    [1, 0],
  ],
])('with no BYE propagated, a carried exit meets a pending one: %s, %j', (label, draw, steps, blanks) =>
  compareMeeting(label, draw, steps, [WALKOVER, DEFAULTED], 'loserMatchUpId', blanks),
);

// in all of these the source's own loser also meets a pending exit, and both convergences are written
// The last pair counts omitted blank scores for DOUBLE_WALKOVER and DOUBLE_DEFAULT.
it.each<[string, Draw, Step[], [number, number]]>([
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 4, WALKOVER, 2],
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 1, DOUBLE_DEFAULT],
    ],
    [4, 2],
  ],
  [
    'to a participant waiting',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_DEFAULT],
      [MAIN, 1, 4, DEFAULTED, 1],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 1, DOUBLE_DEFAULT],
    ],
    [4, 4],
  ],
  [
    'to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 16, participantsCount: 14, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_DEFAULT],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 4, DOUBLE_WALKOVER],
    ],
    [4, 1],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 3, undefined, 1],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 4, DOUBLE_DEFAULT],
      [MAIN, 1, 1, DOUBLE_WALKOVER],
    ],
    [2, 2],
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 14, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 5, DOUBLE_DEFAULT],
      [MAIN, 1, 4, DOUBLE_WALKOVER],
    ],
    [2, 2],
  ],
  [
    'to a participant waiting',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 13, propagatesBye: false },
    [
      [MAIN, 1, 4, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, DOUBLE_WALKOVER],
    ],
    [2, 2],
  ],
])('with no BYE propagated, a produced exit meets a pending one: %s, %j', (label, draw, steps, blanks) =>
  compareMeeting(label, draw, steps, [DOUBLE_WALKOVER, DOUBLE_DEFAULT], 'winnerMatchUpId', blanks),
);
