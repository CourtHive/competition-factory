import { cleared, exited, play, walkover, won } from '@Tests/testHarness/outcome/directionFixtures';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { resolveTieFormat } from '@courthive/competition-catalogue';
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
 * of the dual clears its lines with it (`clearedLineOps`).
 *
 * Each scenario is played twice: planned, and with that plan withheld, so the call is read off the old writer's run on a
 * copy of the record. Both leave the same stored record and the same return. The old writer may stamp an entity it
 * writes and restores, so modification stamps are set aside, and notices are compared by the matchUps they name.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, planned: 0 }));

const REWRITES = new Set(['remove-directed', 'clear-score', 'apply-values']);

vi.mock('@Mutate/matchUps/outcome/plan/teamPlan', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/teamPlan')>();
  const teamReason: typeof actual.teamReason = (args) => {
    const reason = actual.teamReason(args);
    const ownRewrite = args.view.isTeam && !args.view.line && !args.asDual && REWRITES.has(args.route as string);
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
  const drawType = drawProfile.drawType as string;
  const held = prepared.get(drawType);
  if (held) return held;
  setSubscriptions({ subscriptions: {} });
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
  const attached = generateAndAttachLineUps(tournamentEngine, { useDefaultEventRanking: true, drawId: 'd' });
  expect(attached.success).toEqual(true);
  const record = structuredClone(tournamentEngine.getTournament().tournamentRecord);
  prepared.set(drawType, record);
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

const CASES: [string, Scenario][] = DRAWS.flatMap(([drawType, drawSize]) => {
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
          steps: [...setup, { target: DUAL, outcome, params }].map((step) => ({
            ...step,
            params: { ...step.params, propagateExitStatus },
          })),
        },
      ]),
    ),
  );
});

const counts = { planned: 0, recorded: 0, elsewhere: 0 };

describe("a dual's own result rewritten is planned as the old writer writes it", () => {
  it.each(CASES)('%s', (_label, scenario) => {
    const read = played(scenario, true);
    // the calls before the rewrite were all accepted: the dual holds what the scenario says it holds
    expect(read.results.slice(0, -1).filter((result: any) => !result.success)).toEqual([]);
    // only a call the plan takes is compared: the withheld run is the one that reaches it
    if (!read.planned) {
      counts.elsewhere += 1;
      return;
    }
    const own = played(scenario, false);
    expect(read.recordings).toBeGreaterThan(0);
    expect(own.results).toEqual(read.results);
    expect(own.record).toEqual(read.record);
    // the plan announces nothing the old writer does not
    expect([...own.notices].filter((notice) => !read.notices.has(notice))).toEqual([]);
    if (own.recordings < read.recordings) counts.planned += 1;
    else {
      expect([ROUND_ROBIN, AD_HOC]).toContain(scenario.drawProfile.drawType);
      counts.recorded += 1;
    }
  });

  afterAll(() => {
    // CONTROL: the scenarios reach the plan, and only a decided dual in a group is still read off the old writer
    expect(counts.planned).toBeGreaterThanOrEqual(100);
    expect(counts.recorded).toBeLessThanOrEqual(32);
  });
});
