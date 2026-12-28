import { withPreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { matchUpsOf, structuresOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { applyOutcomeOps, type OutcomeOp } from '@Mutate/matchUps/outcome/ops';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import type { DrawDefinition, Structure } from '@Types/tournamentTypes';
import { setSubscriptions } from '@Global/state/globalState';

import { SETTLE_PASS_LIMITS } from '@Mutate/matchUps/matchUpStatus/settleBounds';
import { registerTestSeedIdentity } from '@Tests/testHarness/seedMathRandom';
import { replayFailure } from '@Tests/testHarness/exitPropagation/sweep';
import { v1Writes } from '@Tests/testHarness/outcome/directionCounter';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '@Tools/canonicalJson';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';
import {
  won,
  cleared,
  NOTED,
  walkover,
  exited,
  CARRIED,
  SWAP_CARRIED,
  POLICY_OFF,
  R1,
  MAIN,
  MAIN_R1_8,
  FINAL_8,
  TO_FINAL_8,
  PAIRED,
  PLAYED_ON,
  AWARDEE_PLAYED_ON,
  FMLC_RESERVATION,
  play,
} from '@Tests/testHarness/outcome/directionFixtures';

// constants and types
import type { Step, Scenario } from '@Tests/testHarness/outcome/directionFixtures';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

import { CANNOT_CHANGE_OUTCOME, RESULTS_DOWNSTREAM, SETTLE_BOUND_REACHED } from '@Constants/errorConditionConstants';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  OLYMPIC,
  ROUND_ROBIN,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';

// Fixtures
import { POLICY_SCORING_DEFAULT } from '@Fixtures/policies/POLICY_SCORING_DEFAULT';

vi.mock('@Mutate/matchUps/matchUpStatus/setMatchUpState', async (importOriginal) => {
  const actual: any = await importOriginal();
  const { v1Writes } = await import('@Tests/testHarness/outcome/directionCounter');
  return {
    ...actual,
    setMatchUpState: (...args: any[]) => {
      v1Writes.count += 1;
      return actual.setMatchUpState(...args);
    },
  };
});

registerTestSeedIdentity('src/tests/mutations/outcome/ownedDirectionWrites.boundaries.test.ts', (title, ordinal) => ({
  name: 'src/tests/mutations/outcome/ownedDirectionWrites.test.ts::' + title,
  ordinal,
}));

afterEach(() => {
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function expectRefusal(scenario: Scenario, code: string) {
  const played = play(scenario);
  expect(played.results[0].error?.code).toBe(code);
  expect(played.record).toBe(played.recordBefore);
  expect(played.notices).toEqual([]);
  expect(played.v1Writes).toBe(0);
}

function expectCorrection(scenario: Scenario) {
  const played = play(scenario, { checkSteps: true });
  expect(played.v1Writes).toBe(0);
  return played;
}

function standing(record: string) {
  const draw = JSON.parse(record).events[0].drawDefinitions[0];
  return draw.structures.flatMap((structure: Structure) =>
    (structuresOf(structure) ?? [structure]).map((group) => ({
      seats: positionAssignmentsOf(group)?.map(({ drawPosition, participantId, bye }) => [
        drawPosition,
        participantId,
        !!bye,
      ]),
      matches: matchUpsOf(group)?.map((match) => [
        match.matchUpId,
        match.matchUpStatus,
        match.winningSide,
        match.drawPositions ?? [],
        match.score?.sets ?? [],
        match.sideExitProvenance,
        match.sideStatusCodes,
      ]),
    })),
  );
}

function expectStanding(scenario: Scenario) {
  const played = expectCorrection(scenario);
  const [step] = scenario.steps;
  const setup = (scenario.setup ?? []).filter(({ target }) => canonicalJson(target) !== canonicalJson(step.target));
  if (step.outcome !== cleared) setup.push(step);
  const fresh = play({ ...scenario, setup, steps: [] });
  expect(standing(played.record)).toStrictEqual(standing(fresh.record));
}

describe('a FIRST_MATCHUP reservation', () => {
  it('FIRST_MATCH_LOSER_CONSOLATION: the second winner into Main round 2 reserves its loser seat with a BYE', () => {
    const played = play(FMLC_RESERVATION, { checkSteps: true });
    const reserved = JSON.parse(played.record)
      .events[0].drawDefinitions[0].structures.find((structure: any) => structure.structureName === 'Consolation')
      .positionAssignments.filter((assignment: any) => assignment.bye && assignment.byeFromPropagation);
    expect(reserved.length).toEqual(1);

    expect(played.v1Writes).toBe(0);
  });
});

describe('exit propagation and its limits', () => {
  it('F9: a carry that would reach v1s bound, which refuses there; v2 never plans the bound', () => {
    // East 1/2's loser already holds the West seat opposite, so the carried walkover is decided there at once and its
    // carrier goes on to South: two levels. A carry onto an empty seat waits, pending, and goes no further
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: COMPASS },
      setup: [{ target: R1(2, 'East'), outcome: won(1) }],
      steps: [{ target: R1(1, 'East'), outcome: walkover(1), params: CARRIED }],
    };
    const saved = SETTLE_PASS_LIMITS.exitLevels;
    SETTLE_PASS_LIMITS.exitLevels = 1;
    try {
      withPreviousExitWriter(() => expectRefusal(scenario, SETTLE_BOUND_REACHED.code));
    } finally {
      SETTLE_PASS_LIMITS.exitLevels = saved;
    }
  });

  it('F9 (S6 tail): a BYE passage costs v1 one iteration per BYE passed, so a carry within the levels can still reach the bound', () => {
    // COMPASS 16/13: East 1/5's carry lands in West (one iteration) opposite East 1/6's loser, who decides it, then
    // passes two BYE-held matchUps in South (two more)
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, participantsCount: 13, drawType: COMPASS },
      setup: [{ target: R1(6, 'East'), outcome: won(1) }],
      steps: [{ target: R1(5, 'East'), outcome: walkover(1), params: CARRIED }],
    };
    const saved = SETTLE_PASS_LIMITS.exitLevels;
    SETTLE_PASS_LIMITS.exitLevels = 2;
    try {
      withPreviousExitWriter(() => expectRefusal(scenario, SETTLE_BOUND_REACHED.code));
    } finally {
      SETTLE_PASS_LIMITS.exitLevels = saved;
    }
  });

  it('S6 tail: a double walkover under policy off cleared while another double exit holds a BYE on its consolation path', () => {
    // FEED_IN_CHAMPIONSHIP 8: Main 1/3's double walkover leaves Main 2/2 nobody for a loser, so Consolation 2/1 (where
    // Main 1/1's carry would send its awardee on) holds a propagated BYE that is not this unwind's: the branch stops there
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
      policyDefinitions: POLICY_OFF,
      setup: [
        { target: R1(1, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
        { target: R1(3, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
      ],
      steps: [{ target: R1(1, 'Main'), outcome: cleared }],
    };
    expectStanding(scenario);
  });

  it('S6 tail: an OLYMPIC census replay under policy off (20779675) compares whole, a cleared double default whose branch meets a result', () => {
    // census (`aCarrierComesHomeWithOnlyTheirOwnCarry`): East 1/9's double default carries into West, where its awardee
    // plays on (West 1/6) before the double default is cleared; the branch's walk meets that result and stops (v1's)
    const at = (key: string, outcome: any) => {
      const [structureName, roundNumber, roundPosition] = key.split('|');
      return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
    };
    const config = {
      drawType: OLYMPIC,
      propagateExitStatus: true,
      participantsCount: 29,
      drawSize: 32,
      seed: 20779675,
    };
    const schedule = [
      at('East|1|10', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|11', { winningSide: 1 }),
      at('East|1|9', { matchUpStatus: DOUBLE_DEFAULT }),
      at('East|1|12', { winningSide: 1 }),
      at('East|1|14', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('West|1|6', { winningSide: 2 }),
      at('East|1|9', cleared),
    ];

    expect(replayFailure(config, schedule, 'olympic-policy-off-differential-2', POLICY_OFF)).toBeNull();
  });

  it('S6 tail: an OLYMPIC census replay under policy off (20609643) compares whole, the branch stopping at a standing BYE', () => {
    // census S8 policy-off, OLYMPIC 32/30 (`aPendingExitAwaitingAnArrivalCanDeliver`): West's carries reach South,
    // where a BYE stands behind the branch's own loser link; the branch walks that link and stops there (v1's). Dropping
    // the stop plans a branch that writes less than v1
    const at = (key: string, outcome: any) => {
      const [structureName, roundNumber, roundPosition] = key.split('|');
      return { structureName, roundNumber: Number(roundNumber), roundPosition: Number(roundPosition), outcome };
    };
    const config = {
      drawType: OLYMPIC,
      propagateExitStatus: true,
      participantsCount: 30,
      drawSize: 32,
      seed: 20609643,
    };
    const schedule = [
      at('East|1|11', { matchUpStatus: WALKOVER, winningSide: 1 }),
      at('East|1|5', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|12', { matchUpStatus: WALKOVER, winningSide: 2 }),
      at('East|1|2', { winningSide: 2 }),
      at('East|1|9', { matchUpStatus: DOUBLE_WALKOVER }),
      at('East|1|7', { matchUpStatus: DEFAULTED, winningSide: 1 }),
    ];
    // under `differential`: the shadow of such a branch diverges from v1's record, which the replay reports as a finding

    expect(replayFailure(config, schedule, 'olympic-policy-off-differential', POLICY_OFF)).toBeNull();
  });

  it('S6 tail: a cleared double walkover under policy off whose carry sent BYEs on through a BYE chain (COMPASS)', () => {
    // the award of the carried walkover had nobody for a loser, so its seat took a BYE, and that BYE went on across the
    // consolation's own loser link: the chain is the main path's unwind to withdraw, which v2 leaves to v1
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, drawType: COMPASS },
      policyDefinitions: POLICY_OFF,
      setup: [{ target: R1(1, 'East'), outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
      steps: [{ target: R1(1, 'East'), outcome: cleared }],
    };
    expectStanding(scenario);
  });

  // C27: the carry still pending on the loser matchUp is withdrawn with the exit (pendingCarryWithdrawal.test.ts)
  it('S6: a cleared walkover that carried its exit across the loser link, the carry pending, (C27)', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [{ target: R1(1, 'Main'), outcome: walkover(1), params: CARRIED }],
      steps: [{ target: R1(1, 'Main'), outcome: cleared }],
    };
    expectStanding(scenario);
  });

  // S6 tail: a carry the awardee has played on from stands as it was (v1's `withdrawable`), whatever the relabel says
  it('S6 tail: a carried walkover relabelled a default once the awardee has played on, the carry kept', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [...PLAYED_ON(walkover(1), CARRIED), ...AWARDEE_PLAYED_ON],
      steps: [{ target: R1(1, 'Main'), outcome: exited(DEFAULTED, 1), params: CARRIED }],
    };
    expectCorrection(scenario);
  });

  // ...and a relabel to a played result once the awardee has played on is a change of kind over a recorded result: refused
  // (§ 2 row 22), by v2 as by v1
  it('S6 tail: a carried walkover relabelled a played result once the awardee has played on is refused, by both', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [...PLAYED_ON(walkover(1), CARRIED), ...AWARDEE_PLAYED_ON],
      steps: [{ target: R1(1, 'Main'), outcome: won(1), params: CARRIED }],
    };
    expectRefusal(scenario, CANNOT_CHANGE_OUTCOME.code);
  });

  it('S6 tail: a carried walkover swapped to a played result for the other side', () => {
    expectStanding({
      drawProfile: { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [
        { target: R1(1, 'Main'), outcome: walkover(1), params: CARRIED },
        { target: R1(2, 'Main'), outcome: won(2) },
      ],
      steps: [{ target: R1(1, 'Main'), outcome: { ...won(2), matchUpStatus: COMPLETED }, params: SWAP_CARRIED }],
    });
  });

  // The pending exit stands on the linked seat when the winner changes.
  it('S6 tail: a swap onto a seat holding a pending walkover, and the direction plans no carry', () => {
    const steps: [string, Record<string, unknown>][] = [
      ['Main|1|2', { winningSide: 2 }],
      ['Main|1|3', { winningSide: 2 }],
      ['Main|2|2', { matchUpStatus: DOUBLE_DEFAULT }],
      ['Main|2|1', { matchUpStatus: DEFAULTED, winningSide: 1 }],
      ['Backdraw|3|1', { winningSide: 2 }],
      ['Main|2|1', { matchUpStatus: WALKOVER, winningSide: 2 }],
      ['Backdraw|3|1', { matchUpStatus: DOUBLE_WALKOVER }],
    ];
    const run = () => {
      setClock('2026-10-25T00:00:00.000Z');
      setSubscriptions({ subscriptions: {} });
      mocksEngine.generateTournamentRecord({
        drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6, drawId: 'd' }],
        nonRandom: 9100555,
        setState: true,
      });
      const find = (key: string): any =>
        tournamentEngine
          .allDrawMatchUps({ drawId: 'd', inContext: true })
          .matchUps.find((m: any) => `${m.structureName}|${m.roundNumber}|${m.roundPosition}` === key);
      const submit = (key: string, outcome: Record<string, unknown>) =>
        tournamentEngine.setMatchUpStatus({ ...SWAP_CARRIED, matchUpId: find(key).matchUpId, outcome, drawId: 'd' });
      // every step under the mode: the sixth flips Main|2|1 from a default to a walkover for the other side, onto a
      // Backdraw seat holding that default's carry beside a pending exit

      v1Writes.count = 0;
      for (const [key, outcome] of steps) expect(submit(key, outcome).success).toEqual(true);
      const flipped = find('Main|1|2');
      const winningSide = 3 - flipped.winningSide;
      const result = submit('Main|1|2', { winningSide });
      expect(result.success).toBe(true);
      expect(find('Main|1|2').winningSide).toBe(winningSide);
      expect(v1Writes.count).toBe(0);
    };
    run();
  });
  // the consolation matchUp holds both feeders' carries: withdrawing one is not the plain withdrawal
  it('S6: a carried walkover relabelled a played result beside a second carry on its loser matchUp', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [
        { target: R1(1, 'Main'), outcome: walkover(1), params: CARRIED },
        { target: R1(2, 'Main'), outcome: walkover(1), params: CARRIED },
      ],
      steps: [{ target: R1(1, 'Main'), outcome: won(1), params: CARRIED }],
    };
    expectStanding(scenario);
  });

  it('S6: a played result relabelled a walkover for the other side, its new loser carrying it,', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [{ target: R1(1, 'Main'), outcome: won(1) }],
      steps: [{ target: R1(1, 'Main'), outcome: walkover(2), params: CARRIED }],
    };
    expectStanding(scenario);
  });

  it.each<[string, Scenario]>([
    [
      // batch 4b: the planners abstain `tallied`, and the call is read off v1's whole write, its group's tally with it
      'S6: a round robin result turned into a double walkover (the group is tallied)',
      {
        drawProfile: { drawSize: 4, drawType: ROUND_ROBIN },
        setup: [{ target: { roundNumber: 1, nth: 0 }, outcome: won(1) }],
        steps: [{ target: { roundNumber: 1, nth: 0 }, outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
      },
    ],
  ])('%s', (_label, scenario) => {
    expectStanding(scenario);
  });

  // C27: the double exit's removal withdraws the carry still pending on the loser matchUp (pendingCarryWithdrawal.test.ts)
  it('S6: a walkover its loser carried across their link, the carry pending, turned into a double walkover, (C27)', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, drawType: FEED_IN_CHAMPIONSHIP },
      setup: [{ target: R1(1, 'Main'), outcome: walkover(1), params: CARRIED }],
      steps: [{ target: R1(1, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
    };
    expectStanding(scenario);
  });

  it('S7: FMLC, a double walkover awarded to the paired winner then given a winner: v1s (the consolation seat)', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION },
      setup: [
        { target: R1(2, 'Main'), outcome: won(1) },
        { target: R1(1, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
      ],
      steps: [{ target: R1(1, 'Main'), outcome: won(1) }],
    };
    expectStanding(scenario);
  });

  it('a default between assigned players leaves incomplete-assignment codes alone', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
      policyDefinitions: POLICY_SCORING_DEFAULT,
      steps: [{ target: R1(1), outcome: exited(DEFAULTED, 1) }],
    };
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const played = play(scenario, { checkSteps: true });
    expect(recorder).not.toHaveBeenCalled();
    recorder.mockRestore();
    expect(played.v1Writes).toEqual(0);
    expect(played.results[0].success).toBe(true);
    const source = JSON.parse(played.record).events[0].drawDefinitions[0].structures[0].matchUps[0];
    expect(source.matchUpStatus).toBe(DEFAULTED);
    expect(source.processCodes).toBeUndefined();
  });

  it('a walkover changed to a default between assigned players needs no process code', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
      policyDefinitions: POLICY_SCORING_DEFAULT,
      setup: [{ target: R1(1), outcome: walkover(1) }],
      steps: [{ target: R1(1), outcome: exited(DEFAULTED, 1) }],
    };
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const played = play(scenario, { checkSteps: true });
    expect(recorder).not.toHaveBeenCalled();
    recorder.mockRestore();
    expect(played.v1Writes).toEqual(0);
    expect(played.results[0].success).toBe(true);
    const source = JSON.parse(played.record).events[0].drawDefinitions[0].structures[0].matchUps[0];
    expect(source.matchUpStatus).toBe(DEFAULTED);
    expect(source.processCodes).toBeUndefined();
  });
});

describe('a released result leaves only standing awards', () => {
  const RELEASES: [string, Scenario][] = [
    [
      'SINGLE_ELIMINATION: a double walkover given a winner, its produced exit converged',
      {
        drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
        setup: PAIRED(DOUBLE_WALKOVER, DOUBLE_WALKOVER),
        steps: [{ target: R1(1), outcome: won(1) }],
      },
    ],
    [
      'FIRST_MATCH_LOSER_CONSOLATION: a double walkover cleared, converged: the freed seat advances on through a BYE',
      {
        drawProfile: { drawSize: 8, drawType: FIRST_MATCH_LOSER_CONSOLATION },
        setup: PAIRED(DOUBLE_WALKOVER, DOUBLE_WALKOVER, 'Main'),
        steps: [{ target: R1(1, 'Main'), outcome: cleared }],
      },
    ],
    [
      'SINGLE_ELIMINATION 16: four double walkovers, the final awarded to the other half, the first cleared',
      {
        drawProfile: { drawSize: 16, drawType: SINGLE_ELIMINATION },
        setup: [
          ...PAIRED(DOUBLE_WALKOVER, DOUBLE_WALKOVER),
          { target: R1(3), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
          { target: R1(4), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
          { target: R1(5), outcome: won(1) },
          { target: R1(6), outcome: won(1) },
          { target: R1(7), outcome: won(1) },
          { target: R1(8), outcome: won(1) },
          { target: { roundNumber: 2, roundPosition: 3 }, outcome: won(1) },
          { target: { roundNumber: 2, roundPosition: 4 }, outcome: won(1) },
          { target: { roundNumber: 3, roundPosition: 2 }, outcome: won(1) },
        ],
        steps: [{ target: R1(1), outcome: cleared }],
      },
    ],
    [
      'FIRST_ROUND_LOSER_CONSOLATION 16: paired double walkovers, the seat beyond their double BYE still empty',
      {
        drawProfile: { drawSize: 16, drawType: FIRST_ROUND_LOSER_CONSOLATION },
        setup: PAIRED(DOUBLE_WALKOVER, DOUBLE_WALKOVER, 'Main'),
        steps: [{ target: R1(1, 'Main'), outcome: cleared }],
      },
    ],
    [
      'FEED_IN_CHAMPIONSHIP: a consolation double walkover cleared once the fed loser was awarded its produced exit',
      {
        drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
        setup: [
          ...MAIN_R1_8,
          { target: R1(1, 'Consolation'), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
          { target: { roundNumber: 2, roundPosition: 2, structureName: 'Main' }, outcome: won(1) },
        ],
        steps: [{ target: R1(1, 'Consolation'), outcome: cleared }],
      },
    ],
    [
      'DOUBLE_ELIMINATION: the Main final entered as a double walkover: the Decider is its winner target',
      {
        drawProfile: { drawSize: 8, drawType: DOUBLE_ELIMINATION },
        setup: TO_FINAL_8('Main').slice(0, 6),
        steps: [{ target: FINAL_8('Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } }],
      },
    ],
    [
      'DOUBLE_ELIMINATION: the Main final a double walkover cleared: the Decider, fed by both its links, is visited',
      {
        drawProfile: { drawSize: 8, drawType: DOUBLE_ELIMINATION },
        setup: TO_FINAL_8('Main'),
        steps: [{ target: FINAL_8('Main'), outcome: cleared }],
      },
    ],
    [
      'FEED_IN_CHAMPIONSHIP: a double walkover cleared, converged, under doubleExitPropagateBye false',
      {
        drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
        policyDefinitions: POLICY_OFF,
        setup: PAIRED(DOUBLE_WALKOVER, DOUBLE_WALKOVER, 'Main'),
        steps: [{ target: R1(1, 'Main'), outcome: cleared }],
      },
    ],
  ];
  it.each(RELEASES)('%s', (_label, scenario) => {
    expectStanding(scenario);
  });
});

// A refused clear identifies the result that blocks it. A winner correction
// names the stored match. Both writers return the same fields.
describe('a played dependency holds the result without a write', () => {
  const AWARDEE_WON_ON: Step[] = [
    { target: R1(1), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
    { target: R1(2), outcome: won(1) },
    { target: R1(3), outcome: won(1) },
    { target: R1(4), outcome: won(1) },
    { target: { roundNumber: 2, roundPosition: 2 }, outcome: won(1) },
    { target: { roundNumber: 3, roundPosition: 1 }, outcome: won(1) },
  ];
  const REFUSED: [string, Scenario][] = [
    [
      'SINGLE_ELIMINATION: a double walkover cleared once its awardee has played on (row 10)',
      {
        drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
        setup: AWARDEE_WON_ON,
        steps: [{ target: R1(1), outcome: cleared }],
      },
    ],
    [
      'SINGLE_ELIMINATION: a double walkover given a winner once its awardee has played on (row 13, the matchUp named)',
      {
        drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
        setup: AWARDEE_WON_ON,
        steps: [{ target: R1(1), outcome: won(1) }],
      },
    ],
    [
      'FEED_IN_CHAMPIONSHIP: a double walkover cleared once its awardee has played on, beside a consolation (row 10)',
      {
        drawProfile: { drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP },
        setup: AWARDEE_WON_ON.map(({ target, outcome }) => ({ target: { ...target, structureName: 'Main' }, outcome })),
        steps: [{ target: R1(1, 'Main'), outcome: cleared }],
      },
    ],
  ];
  it.each(REFUSED)('%s', (_label, scenario) => {
    expectRefusal(
      scenario,
      scenario.steps[0].outcome.winningSide ? CANNOT_CHANGE_OUTCOME.code : RESULTS_DOWNSTREAM.code,
    );
  });
});

describe('a note on a double exit follows the result', () => {
  it('a double walkover writes its note to the pending exit too', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 8, drawType: SINGLE_ELIMINATION },
      steps: [{ target: R1(1), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: NOTED }],
    };
    const compared = expectCorrection(scenario);
    const matches = JSON.parse(compared.record).events[0].drawDefinitions[0].structures[0].matchUps;
    expect(matches.filter((match: { notes?: string }) => match.notes === NOTED.notes)).toHaveLength(2);
  });
});

describe('an exit relayed across a feed', () => {
  // Consolation 3/1 converges to a double walkover holding the carrier alone, but feeds Consolation 4/1, which v1 also
  // rewrites (and takes a participant back out of 5/1). Every relay program refuses it; only `occupiedFinalRelaySeatOps`'s
  // `next.winnerMatchUpId` clause tells it from the occupied final. A classifier on the copy's content alone would own it.
  it('FIC_TO_SF 16 of 15 (seed 1): Main 2/3 cleared after Main 2/4 and Consolation 1/2 double walkovers abstains `exit`', () => {
    const scenario: Scenario = {
      drawProfile: { drawSize: 16, participantsCount: 15, drawType: FEED_IN_CHAMPIONSHIP_TO_SF },
      nonRandom: 1,
      setup: [
        { target: MAIN(1, 2), outcome: walkover(1), params: CARRIED },
        ...[3, 4, 5, 6, 7, 8].map((roundPosition) => ({
          target: MAIN(1, roundPosition),
          outcome: won(1),
          params: CARRIED,
        })),
        { target: MAIN(2, 4), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: CARRIED },
        { target: R1(2, 'Consolation'), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: CARRIED },
        { target: MAIN(2, 3), outcome: { matchUpStatus: DOUBLE_WALKOVER }, params: CARRIED },
      ],
      steps: [{ target: MAIN(2, 3), outcome: cleared, params: CARRIED }],
    };
    expectStanding(scenario);
  });
});

// Check the boundary between a planned correction and its individual writes.
// Replacing a stale derived award removes the previous winner before the BYE
// status is written. Withdrawing it cannot bring that winner back.
describe('a propagated BYE replacing an earlier loser', () => {
  const structureId = 'receiving';
  const matchUpId = 'landing';
  const seat = { structureId, drawPosition: 1 };
  const placement = { op: 'assignBye', ...seat, byeFromPropagation: true } as const;

  function landing() {
    const assignment = { drawPosition: 1, participantId: 'prior' };
    const other = { drawPosition: 2, participantId: 'waiting' };
    const match = { matchUpId, matchUpStatus: DEFAULTED, winningSide: 1 } as const;
    const draw: DrawDefinition = {
      drawId: 'd',
      structures: [
        {
          structureId,
          positionAssignments: [assignment, other],
          matchUps: [{ ...match, drawPositions: [1, 2] }],
        },
      ],
    };
    return { draw, assignment, other, landing: matchUpsOf(draw.structures![0])![0] };
  }

  it('withdraws the displaced position, then removes the BYE without restoring the displaced player', () => {
    const { draw, assignment, other, landing: match } = landing();
    expect(
      applyOutcomeOps(draw, [{ ...placement, matchUpId, clearsDisplacedPosition: true, omitsParticipant: true }]),
    ).toEqual({});
    expect(assignment).toStrictEqual({ drawPosition: 1, bye: true, byeFromPropagation: true });
    expect(match).not.toHaveProperty('winningSide');
    expect(applyOutcomeOps(draw, [{ op: 'setMatchUpBye', matchUpId }])).toEqual({});
    expect(match.matchUpStatus).toBe(BYE);
    expect(
      applyOutcomeOps(draw, [
        { op: 'withdrawBye', ...seat },
        { op: 'clearMatchUpBye', matchUpId, drawPosition: 1 },
      ]),
    ).toEqual({});
    expect(assignment).toStrictEqual({ drawPosition: 1 });
    expect(other).toStrictEqual({ drawPosition: 2, participantId: 'waiting' });
    expect(match.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(match).not.toHaveProperty('winningSide');
    expect(match).not.toHaveProperty('score');
  });

  const missing = { matchUpId: 'missing' };
  const stale: [OutcomeOp, string][] = [
    [{ ...placement, structureId: 'missing' }, 'no structure missing'],
    [{ ...placement, drawPosition: 0 }, 'no drawPosition in structure receiving'],
    [{ op: 'setMatchUpBye', ...missing }, 'no matchUp missing'],
    [{ op: 'withdrawBye', structureId, drawPosition: 3 }, 'no drawPosition 3 in receiving'],
    [{ op: 'withdrawBye', ...seat, clearedWinnerIds: ['missing'] }, 'no matchUp missing'],
    [{ op: 'clearMatchUpBye', ...missing, drawPosition: 1 }, 'no matchUp missing'],
    [{ op: 'clearPosition', structureId, drawPosition: 3, participantId: 'prior' }, 'no drawPosition 3 in receiving'],
    [{ op: 'exchangeDrawPositions', structureId, ...missing, positionA: 1, positionB: 2 }, 'no matchUp missing'],
    [{ op: 'setSideExitProvenance', ...missing }, 'no matchUp missing'],
    [{ op: 'mergeSideExitProvenance', ...missing, provenance: {} }, 'no matchUp missing'],
  ];
  it.each(stale)('rejects a stale target before writing (%j)', (operation, reason) => {
    const { draw } = landing();
    const before = structuredClone(draw);
    expect(applyOutcomeOps(draw, [operation])).toEqual({ error: operation.op + ': ' + reason });
    expect(draw).toStrictEqual(before);
  });
});
