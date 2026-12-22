import { MAIN, cleared, play, walkover, won } from '@Tests/testHarness/outcome/directionFixtures';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setSubscriptions } from '@Global/state/globalState';
import { setClock } from '@Tools/clock';

// constants and types
import { MODIFY_DRAW_DEFINITION, MODIFY_MATCHUP, MODIFY_POSITION_ASSIGNMENTS } from '@Constants/topicConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { Scenario } from '@Tests/testHarness/outcome/directionFixtures';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

/**
 * A planned call can leave one thing owed: the consolation seat a first matchUp reserves, which holds a BYE it should
 * not or lacks the one it should. The plan settles it itself: its own write of the seat is left out where it wrote the
 * seat the other way (`withoutOwnSeatWrite`), or the BYE is placed or withdrawn after its writes
 * (`reservationSettleOps`).
 *
 * Each scenario is played settled by the plan and compared with a saved expectation
 * (`saved/plannedReservationSettle.json`): the same stored record and the same return. The expectation was taken from
 * the same scenario played with that settlement withheld, so the call was read off the old writer's run on a copy of
 * the record; that reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`), and
 * only a scenario it reaches such a seat in has an expectation. The notices the reference run raised are saved beside
 * it, each as its topic and the entity it names: the plan raises no notice the old writer does not. The old writer may
 * write and restore the seat's next matchUp, which it stamps and announces; the plan leaves that matchUp alone, so
 * modification stamps are set aside and a matchUp notice of the old writer's alone is allowed.
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, settled: 0 }));

vi.mock('@Mutate/matchUps/outcome/plan/reservationSettle', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/reservationSettle')>();
  const reservationSettleOps: typeof actual.reservationSettleOps = (...args) => {
    const ops = actual.reservationSettleOps(...args);
    if (!ops) return ops;
    planner.settled += 1;
    return planner.withheld ? undefined : ops;
  };
  const withoutOwnSeatWrite: typeof actual.withoutOwnSeatWrite = (...args) => {
    const plan = actual.withoutOwnSeatWrite(...args);
    if (!plan) return plan;
    planner.settled += 1;
    return planner.withheld ? undefined : plan;
  };
  return { ...actual, reservationSettleOps, withoutOwnSeatWrite };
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

/** a notice as it is compared: its topic and the entity it names */
function keyed(notice: string) {
  const at = notice.indexOf(' ');
  const topic = notice.slice(0, at);
  const payload = JSON.parse(notice.slice(at + 1));
  if (topic === MODIFY_DRAW_DEFINITION) return `${topic} ${payload.drawId ?? payload.drawDefinition?.drawId}`;
  if (topic === MODIFY_POSITION_ASSIGNMENTS) return `${topic} ${payload.structureId}`;
  return `${topic} ${payload.matchUp?.matchUpId ?? payload.matchUpId ?? ''}`;
}

function played(scenario: Scenario, withheld: boolean) {
  planner.withheld = withheld;
  planner.recordings = 0;
  planner.settled = 0;
  const { results, record, notices } = play(scenario);
  planner.withheld = false;
  return {
    notices: new Set<string>(notices.map(keyed)),
    recordings: planner.recordings,
    settled: planner.settled,
    results,
    record: unstamped(record),
  };
}

/** the stored record without its modification stamps: the old writer stamps a next matchUp it writes and restores */
function unstamped(record: string) {
  return JSON.stringify(JSON.parse(record), (key, value) => (key === 'updatedAt' ? undefined : value));
}

// what a first matchUp may hold, and what it is corrected to
const HELD: [string, Record<string, unknown>][] = [
  ['double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ['walkover', walkover(1)],
  ['won', won(1)],
];
const CORRECTED: [string, Record<string, unknown>][] = [
  ['cleared', cleared],
  ['won by the other side', won(2)],
  ['double walkover', { matchUpStatus: DOUBLE_WALKOVER }],
  ['won', won(1)],
];

/**
 * Two first matchUps whose losers meet in the consolation are given results, then the first is corrected: the
 * consolation seats their exits reserved are left owing a BYE or holding one too many.
 */
const CASES: [string, Scenario][] = [8, 16, 32].flatMap((drawSize) =>
  [1, 3].flatMap((roundPosition) =>
    HELD.flatMap(([first, firstOutcome]) =>
      HELD.flatMap(([second, secondOutcome]) =>
        CORRECTED.flatMap(([corrected, correction]) =>
          [false, true].map((propagateExitStatus): [string, Scenario] => [
            `${drawSize}: ${first} at ${roundPosition} beside ${second}, ${corrected}${propagateExitStatus ? ', carried' : ''}`,
            {
              drawProfile: { drawSize, drawType: FIRST_MATCH_LOSER_CONSOLATION },
              steps: [
                { target: MAIN(1, roundPosition), outcome: firstOutcome },
                { target: MAIN(1, roundPosition + 1), outcome: secondOutcome },
                { target: MAIN(1, roundPosition), outcome: correction },
              ].map((step) => ({ ...step, params: { propagateExitStatus } })),
            },
          ]),
        ),
      ),
    ),
  ),
);

const counts = { settled: 0, recorded: 0, elsewhere: 0 };
// beside the digests: the reference run's recordings, and the notices it raised as they are compared (`keyed`)
const saved = savedExpectations<{ recordings: number; notices: string[] }>('plannedReservationSettle');

/** a run as it is compared by equality: the returns and the stored record without its stamps; the notices are not */
const observed = (run: ReturnType<typeof played>) => ({ results: run.results, record: run.record, notices: [] });

describe('a reserved consolation seat left owed by a plan is settled as the old writer settles it', () => {
  it.each(CASES)('%s', (label, scenario) => {
    // the reference run is played only when the expectations are saved: the settlement withheld, so the call is read
    // off the old writer. Only a call with such a seat has an expectation: the withheld run is the one that reaches it
    const expected = saved.expectation(label, () => {
      const read = played(scenario, true);
      if (!read.settled) return undefined;
      expect(read.recordings).toBeGreaterThan(0);
      return {
        observed: observed(read),
        facts: { recordings: read.recordings, notices: [...read.notices].sort((a, b) => a.localeCompare(b, 'en')) },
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
    const added = [...own.notices].filter((notice) => !read.notices.has(notice));
    const dropped = [...read.notices].filter((notice) => !own.notices.has(notice));
    expect(added).toEqual([]);
    // the old writer alone announces only a matchUp: the next one, written and restored
    expect(dropped.filter((notice) => !notice.startsWith(`${MODIFY_MATCHUP} `))).toEqual([]);
    if (own.recordings < read.recordings) counts.settled += 1;
    else counts.recorded += 1;
  });

  afterAll(() => {
    saved.close();
    // CONTROL: the scenarios hold such seats, and the plan settles them
    expect(counts.settled).toBeGreaterThanOrEqual(15);
    expect(counts.recorded).toEqual(0);
  });
});
