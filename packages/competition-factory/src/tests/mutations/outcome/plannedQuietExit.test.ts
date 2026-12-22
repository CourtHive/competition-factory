import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { setSubscriptions } from '@Global/state/globalState';
import { savedExpectations } from '@Tests/testHarness/outcome/savedExpectations';
import { setClock } from '@Tools/clock';
import {
  FMLC_NO_ARRIVAL_WINNERS,
  FMLC_STANDING_OUTSIDE,
  FMLC_STANDING_WINNERS,
  play,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import type { Scenario } from '@Tests/testHarness/outcome/directionFixtures';
import { MODIFY_DRAW_DEFINITION } from '@Constants/topicConstants';

/**
 * An exit propagated across a loser link, outside the plan, puts every settle pass in reach (`predictSettleWork`).
 * Unless it has nowhere to arrive: the seat its loser is directed to stands as a BYE an earlier propagated exit left
 * there. The old writer carries nothing to that seat, so where no pass finds work on the draw the plan leaves, the
 * call is planned.
 *
 * Each scenario is played planned and compared with a saved expectation (`saved/plannedQuietExit.json`). The
 * expectation was taken from the same scenario played with every pass put in reach, so the call was read off the old
 * writer's run on a copy of the record: the same stored record and the same return, and the same notices on every
 * topic but for two things a notice is not compared by: a matchUp notice's `context` (the writer that raised it) and
 * which of the changed structures a draw notice's deprecated `structureId` names. The planned call makes no recording.
 * That reference run is played only when the expectations are saved (`OUTCOME_SAVE_EXPECTATIONS=1`).
 */
const planner = vi.hoisted(() => ({ withheld: false, recordings: 0, quiet: 0 }));

vi.mock('@Mutate/matchUps/outcome/settleWork', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    predictSettleWork: (args: any) => {
      const sites = actual.predictSettleWork(args);
      if (sites.length || !args.loserSeatStandsAsBye || !actual.propagatesUnplannedExit(args)) return sites;
      planner.quiet += 1;
      return planner.withheld ? ['settleHeldExits'] : sites;
    },
  };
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

/** a notice as it is compared: without the writer's name, and without the one structure a draw notice names */
function compared(notice: string) {
  const at = notice.indexOf(' ');
  const topic = notice.slice(0, at);
  const { context, ...payload } = JSON.parse(notice.slice(at + 1));
  if (topic === MODIFY_DRAW_DEFINITION) delete payload.structureId;
  return `${topic} ${JSON.stringify(payload)}`;
}

function played(scenario: Scenario, withheld: boolean) {
  planner.withheld = withheld;
  planner.recordings = 0;
  planner.quiet = 0;
  const { results, record, notices } = play(scenario);
  planner.withheld = false;
  return {
    notices: notices.map(compared).sort((a: string, b: string) => a.localeCompare(b)),
    recordings: planner.recordings,
    quiet: planner.quiet,
    results,
    record,
  };
}

const propagated = (scenarios: [string, Scenario][]): [string, Scenario][] =>
  scenarios
    .filter(([, scenario]) => scenario.steps[0].outcome.matchUpStatus)
    .map(([label, scenario]) => [
      label,
      {
        ...scenario,
        steps: scenario.steps.map((step) => ({ ...step, params: { ...step.params, propagateExitStatus: true } })),
      },
    ]);

const SCENARIOS = [
  ...propagated(FMLC_NO_ARRIVAL_WINNERS),
  ...propagated(FMLC_STANDING_WINNERS),
  ...propagated(FMLC_STANDING_OUTSIDE),
];

const counts = { planned: 0, recorded: 0, elsewhere: 0 };
const saved = savedExpectations<{ recordings: number }>('plannedQuietExit');

describe('an exit propagated to a seat standing as a BYE is planned as the old writer writes it', () => {
  it.each(SCENARIOS)('%s', (label, scenario) => {
    // the reference run is played only when the expectations are saved: every pass put in reach, so the call is read
    // off the old writer. Only an exit on the shape has an expectation: the withheld run is the one that reaches it
    const expected = saved.expectation(label, () => {
      const read = played(scenario, true);
      if (!read.quiet) return undefined;
      expect(read.recordings).toBeGreaterThan(0);
      return { observed: read, facts: { recordings: read.recordings } };
    });
    if (!expected) {
      counts.elsewhere += 1;
      return;
    }
    const own = played(scenario, false);
    expect(saved.differing(expected, own)).toEqual([]);
    // the scenario's other calls may be recorded for their own reasons: the exit on the shape is one recording fewer
    if (own.recordings < expected.facts.recordings) counts.planned += 1;
    else counts.recorded += 1;
  });

  afterAll(() => {
    saved.close();
    // CONTROL: the scenarios hold such exits, and they are planned
    expect(counts.planned).toBeGreaterThanOrEqual(40);
    expect(counts.recorded).toEqual(0);
  });
});
