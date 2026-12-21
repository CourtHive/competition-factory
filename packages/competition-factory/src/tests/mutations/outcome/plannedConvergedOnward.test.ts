import { withoutWinnerArrivals } from '@Tests/testHarness/outcome/withoutWinnerArrivals';
import { deleteNotices, setSubscriptions } from '@Global/state/globalState';
import { sortedJson } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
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
 * past a BYE there, to a participant waiting there, or into another pending exit (`convergedOnward`).
 *
 * Each call is played twice from one prepared record: planned, and with that plan withheld, so the call is read off the
 * old writer's run on a copy of the record. Both leave the same stored record, the same return and the same notices on
 * each topic. The planned call makes no recording.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/convergedOnward', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    convergedOnward: (...args: any[]) => (planner.withheld ? undefined : actual.convergedOnward(...args)),
  };
});

// Withhold both routes to the same result so the reference arm still records.
vi.mock('@Mutate/matchUps/outcome/plan/directionOps', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/directionOps')>();
  const planDoubleExitArrivals: typeof actual.planDoubleExitArrivals = (args) =>
    planner.withheld ? undefined : actual.planDoubleExitArrivals(args);
  return { ...actual, planDoubleExitArrivals };
});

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
  planner.withheld = false;
  setSubscriptions({ subscriptions: {} });
  setClock();
});

const drawId = 'converged-onward';

function play(prepared: any, params: any, withheld: boolean) {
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
  planner.withheld = withheld;
  planner.recordings = 0;
  const { stack, ...result } = tournamentEngine.setMatchUpStatus(structuredClone(params)) as any;
  planner.withheld = false;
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
function omitRecordedBlanks(read: ReturnType<typeof play>, own: ReturnType<typeof play>, expected: number) {
  const missing = new Set<string>();
  const matches = (record: typeof own.record) =>
    record!.events![0].drawDefinitions![0].structures!.flatMap((s) => s.matchUps ?? []);
  const native = new Map(matches(own.record).map((m) => [m.matchUpId, m]));
  for (const m of matches(read.record)) {
    const after = native.get(m.matchUpId);
    if (!m.score || !after || Object.hasOwn(after, 'score')) continue;
    expect(m.score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    missing.add(m.matchUpId);
    delete m.score;
  }
  expect(missing.size).toBe(expected);
  for (const notice of read.notices) {
    const payloads = JSON.parse(notice[1], (_, value) => {
      if (value?.score && missing.has(value.matchUpId)) {
        // Context notices present the same reset as an empty score object.
        const context = notice[0] === topicConstants.UPDATE_INCONTEXT_MATCHUP;
        expect(value.score).toStrictEqual(context ? {} : { scoreStringSide1: '', scoreStringSide2: '' });
        delete value.score;
      }
      return value;
    });
    notice[1] = JSON.stringify(payloads);
  }
}

/** the call planned and read off the old writer's run: the same record, return and notices */
function compare(params: any, label: string, blanks = 0) {
  const prepared = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  const read = withoutWinnerArrivals(() => play(prepared, params, true));
  const own = play(prepared, params, false);
  expect(own.result, label).toEqual(read.result);
  expect(own.result.success, label).toEqual(true);
  expect(own.arrayStack, label).toEqual(read.arrayStack);
  if (blanks) omitRecordedBlanks(read, own, blanks);
  expect(sortedJson(own.record) === sortedJson(read.record), label).toEqual(true);
  expect(byTopicAndValue(own.notices), label).toEqual(byTopicAndValue(read.notices));
  expect(read.recordings, label).toEqual(1);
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
  blanks?: [number, number],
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

    compare(params, `${label}: ${status}`, blanks?.[status === DOUBLE_WALKOVER ? 0 : 1]);

    expect([DOUBLE_WALKOVER, DOUBLE_DEFAULT], label).toContain(at(landingId).matchUpStatus);
    const sentOn = allMatchUps().filter(({ sideExitProvenance }) =>
      Object.values(sideExitProvenance ?? {}).some((entry: any) => entry.sourceMatchUpId === landingId),
    );
    expect(sentOn.length, label).toBeGreaterThan(0);
  }
}

// each step entered in turn; the last one's loser carries the exit that meets the pending one
it.each<[string, Draw, Step[]]>([
  [
    'past a BYE in a feed round',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 2, WALKOVER, 2],
      [MAIN, 1, 1, WALKOVER, 1],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8 },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 4, WALKOVER, 2],
      [MAIN, 1, 3, WALKOVER, 1],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 7 },
    [
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 3, WALKOVER, 1],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 13 },
    [
      [MAIN, 1, 4, DEFAULTED, 1],
      [MAIN, 1, 5, DOUBLE_WALKOVER],
      [MAIN, 1, 3, DEFAULTED, 1],
    ],
  ],
  [
    'past a BYE',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 5 },
    [
      [MAIN, 1, 3, DEFAULTED, 1],
      [MAIN, 2, 2, DOUBLE_DEFAULT],
      [MAIN, 2, 1, WALKOVER, 1],
    ],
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
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 5 },
    [
      [MAIN, 1, 3, WALKOVER, 1],
      [MAIN, 2, 2, undefined, 2],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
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
  ],
])('a carried exit meets a pending one, and the double exit sends on: %s, %j', (label, draw, steps) =>
  compareMeeting(label, draw, steps, [WALKOVER, DEFAULTED], 'loserMatchUpId'),
);

const DOUBLE: [string] = [DOUBLE_WALKOVER];

// the first round of the main structure, each matchUp's result in the order entered; the last is the call compared
it.each<[string, Draw, [roundPosition: number, matchUpStatus?: string, winningSide?: number][]]>([
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 8 },
    [
      [2, ...DOUBLE],
      [4, ...DOUBLE],
      [3, undefined, 2],
      [1, ...DOUBLE],
    ],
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
  ],
  [
    'to a participant waiting',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 14 },
    [
      [4, ...DOUBLE],
      [2, DOUBLE_DEFAULT],
      [3, ...DOUBLE],
    ],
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
  ],
])('a produced exit meets a pending one, and the double exit sends on: %s, %j', (label, draw, results) => {
  const steps = results.map(([roundPosition, ...result]): Step => [MAIN, 1, roundPosition, ...result]);
  compareMeeting(label, draw, steps, [DOUBLE_WALKOVER, DOUBLE_DEFAULT], 'winnerMatchUpId');
});

// with `doubleExitPropagateBye: false` a seat the double exit leaves unfillable holds a pending exit, not a BYE
it.each<[string, Draw, Step[]]>([
  [
    'past a BYE in a feed round',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_WALKOVER],
      [MAIN, 1, 1, WALKOVER, 2],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 4, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 1, WALKOVER, 1],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 7, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, WALKOVER, 2],
      [MAIN, 1, 4, DEFAULTED, 2],
    ],
  ],
  [
    'past a BYE in a feed round',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 8, propagatesBye: false },
    [
      [MAIN, 1, 4, WALKOVER, 1],
      [MAIN, 1, 1, DOUBLE_WALKOVER],
      [MAIN, 1, 3, WALKOVER, 2],
    ],
  ],
  [
    'past a BYE',
    { drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 8, participantsCount: 5, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 2, 1, DEFAULTED, 1],
    ],
  ],
  [
    'past a BYE',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8, participantsCount: 5, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_WALKOVER],
      [MAIN, 2, 1, WALKOVER, 2],
    ],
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
  ],
  [
    'to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6, propagatesBye: false },
    [
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, undefined, 1],
      [MAIN, 2, 2, WALKOVER, 2],
    ],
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
  ],
])('with no BYE propagated, a carried exit meets a pending one: %s, %j', (label, draw, steps) =>
  compareMeeting(label, draw, steps, [WALKOVER, DEFAULTED], 'loserMatchUpId'),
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
    [2, 2],
  ],
  [
    'to a participant waiting',
    { drawType: DOUBLE_ELIMINATION, drawSize: 16, participantsCount: 14, propagatesBye: false },
    [
      [MAIN, 1, 3, DOUBLE_DEFAULT],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 4, DOUBLE_WALKOVER],
    ],
    [2, 1],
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
    [3, 3],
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
    [3, 3],
  ],
  [
    'to a participant waiting',
    { drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 16, participantsCount: 13, propagatesBye: false },
    [
      [MAIN, 1, 4, DOUBLE_WALKOVER],
      [MAIN, 1, 2, DOUBLE_DEFAULT],
      [MAIN, 1, 3, DOUBLE_WALKOVER],
    ],
    [3, 3],
  ],
])('with no BYE propagated, a produced exit meets a pending one: %s, %j', (label, draw, steps, blanks) =>
  compareMeeting(label, draw, steps, [DOUBLE_WALKOVER, DOUBLE_DEFAULT], 'winnerMatchUpId', blanks),
);
