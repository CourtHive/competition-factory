import { findTarget, MAIN, R1, won } from '@Tests/testHarness/outcome/directionFixtures';
import { setSubscriptions } from '@Global/state/globalState';
import * as decision from '@Mutate/matchUps/outcome/decide';
import {
  expectPlayedParity,
  expectRecordedWhole,
  playCall,
  prepareCall,
} from '@Tests/testHarness/outcome/recordedCallHarness';

import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants and types
import { AWAITING_RESULT, COMPLETED, INCOMPLETE, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { ROUND_ROBIN, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { Target } from '@Tests/testHarness/outcome/directionFixtures';

// counts v1's matchUp writes on the stored record (`directionCounter.ts`: a write to a recorded call's copy is not one)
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

// CONTROL: with `refuse` set no recording is made, and the call's answer is the abstention its planners returned
const recorder = vi.hoisted(() => ({ refuse: false }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (args) =>
    recorder.refuse ? undefined : actual.recordWholeCall(args);
  return { ...actual, recordWholeCall };
});

afterEach(() => {
  recorder.refuse = false;

  setSubscriptions({ subscriptions: {} });
  setClock();
});

// A reopened elimination result withdraws its winner. A group tie also needs the group's tally.
const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 2 }] };
const draw = (drawProfile: Record<string, unknown>) =>
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ ...drawProfile, drawId: 'd' }],
    nonRandom: 1,
    setState: true,
  });
const score = (target: Target, outcome: Record<string, unknown>) =>
  expect(
    tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId: findTarget(target), outcome: structuredClone(outcome) })
      .success,
  ).toEqual(true);

/** a decided first-round result of an elimination draw, its winner standing in the next round */
const decided = (outcome: Record<string, unknown>) => () => {
  draw({ drawType: SINGLE_ELIMINATION, drawSize: 8 });
  score(R1(1), won(1));
  return { drawId: 'd', matchUpId: findTarget(R1(1)), outcome };
};

const REOPENED: [string, () => Record<string, unknown>][] = [
  ['re-scored as in progress', decided({ matchUpStatus: IN_PROGRESS, score: partial })],
  ['re-scored as incomplete', decided({ matchUpStatus: INCOMPLETE, score: partial })],
  ['set back to awaiting its result', decided({ matchUpStatus: AWAITING_RESULT })],
  [
    'a final re-scored as incomplete',
    () => {
      draw({ drawType: SINGLE_ELIMINATION, drawSize: 4 });
      for (const target of [R1(1), R1(2), MAIN(2, 1)]) score(target, won(1));
      return { drawId: 'd', matchUpId: findTarget(MAIN(2, 1)), outcome: { matchUpStatus: INCOMPLETE, score: partial } };
    },
  ],
];

const GROUP: typeof REOPENED = [
  [
    'a round robin result corrected to a tie its format permits',
    () => {
      draw({ drawType: ROUND_ROBIN, drawSize: 4, matchUpFormat: 'SET1-S:P32' });
      const target = { roundNumber: 1, nth: 0 };
      score(target, {
        score: { sets: [{ setNumber: 1, side1Score: 17, side2Score: 15, winningSide: 1 }] },
        matchUpStatus: COMPLETED,
        winningSide: 1,
      });
      return {
        outcome: { matchUpStatus: COMPLETED, score: { sets: [{ setNumber: 1, side1Score: 16, side2Score: 16 }] } },
        matchUpId: findTarget(target),
        drawId: 'd',
      };
    },
  ],
];

function expectNoWinner(record: string, matchUpId: unknown) {
  expect(matchUpId).toBeTypeOf('string');
  const stored = JSON.parse(record)
    .events[0].drawDefinitions[0].structures.flatMap((structure: any) => [
      ...(structure.matchUps ?? []),
      ...(structure.structures ?? []).flatMap((group: any) => group.matchUps ?? []),
    ])
    .find((matchUp: any) => matchUp.matchUpId === matchUpId);
  expect(stored.winningSide).toBeUndefined();
}

describe('a decided result reopened without a winner', () => {
  it.each(REOPENED)('plans a result %s', (_label, build) => {
    const call = prepareCall(build);
    const previous = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const original = playCall(call);
    previous.mockRestore();
    expect(original.v1Writes).toBeGreaterThan(0);

    recorder.refuse = true;
    const planned = playCall(call);
    expect(planned.result.success).toBe(true);
    expect(planned.v1Writes).toBe(0);
    expectPlayedParity(planned, original);
    expectNoWinner(planned.record, call.params.matchUpId);
  });

  it.each(GROUP)('still records %s', (_label, build) => {
    const call = prepareCall(build);
    const v1 = expectRecordedWhole(call, 'winner', recorder);
    expectNoWinner(v1.record, call.params.matchUpId);
  });
});
