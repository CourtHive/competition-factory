import { cleared, exited, play, walkover, won } from '@Tests/testHarness/outcome/directionFixtures';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTieFormat } from '@courthive/competition-catalogue';
import { canonicalHash } from '@Tests/testHarness/corpus/hash';
import { setSubscriptions } from '@Global/state/globalState';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import type { Scenario, Step, Target } from '@Tests/testHarness/outcome/directionFixtures';
import { DEFAULTED, DOUBLE_WALKOVER, RETIRED } from '@Constants/matchUpStatusConstants';
import type { Tournament } from '@Types/tournamentTypes';
import { TEAM } from '@Constants/eventConstants';
import {
  AD_HOC,
  COMPASS,
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

/**
 * A TEAM dual's own result removed, cleared or relabelled by its own call is planned (`dualRewriteReason`), and a clear
 * of the dual clears its lines with it (`clearedLineOps`). A team taken back, by the dual's own call or by a line that
 * un-decides it, takes the line-ups stored for it in the duals it had reached (`departedLineUpOps`).
 *
 * Each scenario is played planned and compared with a saved expectation (`saved/plannedDualRewrite.json`): the same
 * stored record and the same return. When saving, withholding the plan measures the recordings it saves.
 * For wins built from available lines, save the planned results and notices on a fresh draw. The other cases
 * retain their original reference runs. Compare notices by topic and matchUp and set modification stamps aside.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, planned: 0 }));

const REWRITES = new Set(['remove-directed', 'clear-score', 'apply-values']);

vi.mock('@Mutate/matchUps/outcome/plan/teamPlan', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/teamPlan')>();
  const teamReason: typeof actual.teamReason = (args) => {
    const reason = actual.teamReason(args);
    // the dual's own call, or the removal a line makes of the dual it un-decides
    const ownRewrite = args.outerDual
      ? args.route === 'remove-directed'
      : args.view.isTeam && !args.view.line && REWRITES.has(args.route as string);
    if (reason || !ownRewrite) return reason;
    planner.planned += 1;
    return planner.withheld ? 'team' : undefined;
  };
  return { ...actual, teamReason };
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

/** the stored record without its modification stamps */
const unstamped = (record: string) => JSON.parse(record, (key, value) => (key === 'updatedAt' ? undefined : value));

/** the scenario's draw with every team's line-up attached, so that its lines can be given results */
const prepared = new Map<string, Tournament>();
function teamDraw({ drawProfile }: Scenario): Tournament {
  const drawn = `${drawProfile.drawType} ${drawProfile.participantsCount ?? drawProfile.drawSize}`;
  const held = prepared.get(drawn);
  if (held) return held;
  // the clock is fixed while the draw is made, so the record is the same on every run and can be compared when saved
  setClock('2026-10-25T00:00:00.000Z');
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const attached = generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
  expect(attached.success).toEqual(true);
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  prepared.set(drawn, record);
  return record;
}

function played(scenario: Scenario, withheld: boolean) {
  Object.assign(planner, { withheld, recordings: 0, planned: 0 });
  const { results, record, notices } = play(scenario, { prepared: teamDraw(scenario) });
  planner.withheld = false;
  return {
    notices: new Set<string>(notices.map(keyed)),
    recordings: planner.recordings,
    planned: planner.planned,
    record: unstamped(record),
    results,
  };
}

/** a notice as it is compared: its topic and the matchUp it names */
function keyed(notice: string) {
  const at = notice.indexOf(' ');
  const payload = JSON.parse(notice.slice(at + 1));
  return `${notice.slice(0, at)} ${payload.matchUp?.matchUpId ?? payload.matchUpId ?? ''}`;
}

/** a compared notice as it is saved: its topic, and eight hex digits of a digest of the matchUp's id */
function brief(notice: string) {
  const at = notice.indexOf(' ');
  const id = notice.slice(at + 1);
  return `${notice.slice(0, at)} ${id && canonicalHash(id).slice('sha256:'.length, 'sha256:'.length + 8)}`;
}

// how the dual came to hold what it holds
const held = (DUAL: Target, LINE: (singlesLine: number) => Target, OTHER: Target): [string, Step[]][] => [
  ['one line won', [{ target: LINE(0), outcome: won(1) }]],
  ['two lines won', [0, 1].map((line) => ({ target: LINE(line), outcome: won(2) }))],
  [
    'one line won beside a dual decided by its lines',
    [
      { target: { ...OTHER, singlesLine: 0 }, outcome: won(1) },
      { target: { ...OTHER, singlesLine: 1 }, outcome: won(1) },
      { target: LINE(0), outcome: won(1) },
    ],
  ],
  ['a line walked over', [{ target: LINE(0), outcome: walkover(2) }]],
  ['won by its own call', [{ target: DUAL, outcome: { winningSide: 1 } }]],
  [
    'won by its own call beside a line',
    [
      { target: LINE(0), outcome: won(2) },
      { target: DUAL, outcome: { winningSide: 1 } },
    ],
  ],
  ['walked over', [{ target: DUAL, outcome: walkover(1) }]],
  ['a double walkover', [{ target: DUAL, outcome: { matchUpStatus: DOUBLE_WALKOVER } }]],
];

const REWRITTEN: [string, Record<string, unknown>, Record<string, unknown>?][] = [
  ['cleared', cleared],
  ['cleared, scored by hand', cleared, { disableAutoCalc: true }],
  ['a walkover', walkover(1)],
  ['a default', exited(DEFAULTED, 1)],
  ['a retirement', exited(RETIRED, 1)],
  ['a bare winner', { winningSide: 1 }],
];

const DRAWS: [string, number][] = [
  [SINGLE_ELIMINATION, 8],
  [COMPASS, 8],
  [FEED_IN_CHAMPIONSHIP, 8],
  [FIRST_MATCH_LOSER_CONSOLATION, 8],
  [ROUND_ROBIN, 4],
  [AD_HOC, 8],
];

const REWRITES_OF_A_DUAL: [string, Scenario][] = DRAWS.flatMap(([drawType, drawSize]) => {
  // a round robin's matchUps, and an ad hoc round's, have no roundPosition
  // and an ad hoc draw lists its duals' lines ahead of its duals: four duals of three lines
  const before: Record<string, number> = { [ROUND_ROBIN]: 0, [AD_HOC]: 12 };
  const target = (n: number): Target => ({
    roundNumber: 1,
    ...(drawType in before ? { nth: before[drawType] + n - 1 } : { roundPosition: n }),
  });
  const DUAL = target(1);
  return held(DUAL, (singlesLine) => ({ ...DUAL, singlesLine }), target(2)).flatMap(([holds, setup]) =>
    REWRITTEN.flatMap(([rewritten, outcome, params]) =>
      [false, true].map((propagateExitStatus): [string, Scenario] => [
        `${drawType} ${drawSize}: ${holds}, then ${rewritten}${propagateExitStatus ? ', carried' : ''}`,
        {
          drawProfile: {
            tieFormat: resolveTieFormat('DOMINANT_DUO'),
            eventType: TEAM,
            drawSize,
            drawType,
            ...(drawType === AD_HOC ? { automated: true, roundsCount: 1 } : {}),
          },
          // The saved clear cases keep their original keys. Build the win from
          // available lines, including when the other side has won one already.
          steps: [...setup, { target: DUAL, outcome, params }].map((step) => ({
            ...step,
            ...(outcome === cleared &&
            step.target === DUAL &&
            step.outcome.winningSide === 1 &&
            !step.outcome.matchUpStatus
              ? { winByLines: 1 as const, outcome: {} }
              : {}),
            params: { ...step.params, propagateExitStatus },
          })),
        },
      ]),
    ),
  );
});

// a dual decided by its lines (two of three win it), then un-decided by one of them
const UNDECIDED: [string, Record<string, unknown>][] = [
  ['its line cleared', cleared],
  ['its line won by the other side', won(2)],
  ['its line walked over to the other side', walkover(2)],
];

// 7 and 5 teams: a loser reaches a dual past a BYE (of 5 teams, only the third dual of the first round is played)
const UNDECIDING: [string, number, number][] = [
  [SINGLE_ELIMINATION, 8, 8],
  [COMPASS, 8, 8],
  [COMPASS, 8, 7],
  [FEED_IN_CHAMPIONSHIP, 8, 8],
  [FEED_IN_CHAMPIONSHIP, 8, 7],
  [FIRST_MATCH_LOSER_CONSOLATION, 8, 8],
  [FIRST_MATCH_LOSER_CONSOLATION, 8, 7],
  [FIRST_MATCH_LOSER_CONSOLATION, 8, 5],
];

const UNDECIDED_BY_A_LINE: [string, Scenario][] = UNDECIDING.flatMap(([drawType, drawSize, participantsCount]) =>
  (participantsCount === 5 ? [3] : [2, 3, 4]).flatMap((roundPosition) =>
    [...UNDECIDED, ['cleared by its own call', cleared] as const].flatMap(([undecided, outcome], index) =>
      [false, true].map((propagateExitStatus): [string, Scenario] => {
        const DUAL: Target = { roundNumber: 1, roundPosition };
        const line = (singlesLine: number): Target => ({ ...DUAL, singlesLine });
        const steps: Step[] = [
          { target: line(0), outcome: won(1) },
          { target: line(1), outcome: won(1) },
          { target: index < UNDECIDED.length ? line(1) : DUAL, outcome },
        ];
        return [
          `${drawType} ${participantsCount}/${drawSize} R1P${roundPosition}: ${undecided}${propagateExitStatus ? ', carried' : ''}`,
          {
            drawProfile: {
              tieFormat: resolveTieFormat('DOMINANT_DUO'),
              eventType: TEAM,
              participantsCount,
              drawSize,
              drawType,
            },
            steps: steps.map((step) => ({ ...step, params: { propagateExitStatus } })),
          },
        ];
      }),
    ),
  ),
);

const CASES = [...REWRITES_OF_A_DUAL, ...UNDECIDED_BY_A_LINE];

const counts = { planned: 0, recorded: 0, elsewhere: 0 };
// To refresh just these clear cases, run this file with both
// OUTCOME_SAVE_EXPECTATIONS=1 and OUTCOME_SAVE_TEAM_WINS=1.
const teamWins = new Set(
  CASES.filter(([, scenario]) => scenario.steps.some((step) => step.winByLines)).map(([label]) => label),
);
const saved = savedExpectations<{ recordings: number; notices: string[] }>(
  'plannedDualRewrite',
  process.env.OUTCOME_SAVE_TEAM_WINS === '1' ? teamWins : undefined,
);

/** a run as it is compared by equality: the returns and the stored record without its stamps; the notices are not */
const observed = (run: ReturnType<typeof played>) => ({
  results: run.results,
  record: JSON.stringify(run.record),
  notices: [],
});

describe("a dual's rewrite agrees with its saved result", () => {
  it.each(CASES)('%s', (label, scenario) => {
    const expected = saved.expectation(label, (previous) => {
      // Keep the historical recording count. Withholding the plan no longer
      // guarantees that the old writer runs.
      const historical = teamWins.has(label) ? previous : undefined;
      const read = played(scenario, !historical);
      expect(read.results.slice(0, -1).filter((result: any) => !result.success)).toEqual([]);
      if (!historical && !read.planned) return undefined;
      const recordings = historical?.facts.recordings ?? read.recordings;
      expect(recordings).toBeGreaterThan(0);
      return {
        observed: observed(read),
        facts: {
          recordings,
          notices: [...read.notices].map(brief).sort((a, b) => a.localeCompare(b, 'en')),
        },
      };
    });
    if (!expected) {
      counts.elsewhere += 1;
      return;
    }
    const read = { recordings: expected.facts.recordings, notices: new Set<string>(expected.facts.notices) };
    const own = played(scenario, false);
    expect(read.recordings).toBeGreaterThan(0);
    expect(saved.differing(expected, observed(own))).toEqual([]);
    const announced = [...own.notices].map(brief);
    if (teamWins.has(label)) {
      expect(read.recordings).toBe(1);
      expect(own.planned).toBeGreaterThan(0);
      expect(own.recordings).toBe(0);
      expect(own.results.every((result) => result.success)).toBe(true);
      expect(announced.sort()).toEqual([...read.notices].sort());
    } else {
      expect(announced.filter((notice) => !read.notices.has(notice))).toEqual([]);
    }
    if (own.recordings < read.recordings) counts.planned += 1;
    else {
      expect([ROUND_ROBIN, AD_HOC]).toContain(scenario.drawProfile.drawType);
      counts.recorded += 1;
    }
  });

  afterAll(() => {
    expect(teamWins.size).toBe(48);
    saved.close();
    // CONTROL: the scenarios reach the plan, and only a decided dual in a group is still read off the old writer
    expect(counts.planned).toBeGreaterThanOrEqual(190);
    expect(counts.recorded).toBeLessThanOrEqual(32);
  });
});
