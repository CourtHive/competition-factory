import { STANDALONE_CARRIED_CONVERGENCES, R1, cleared, play, won } from '@Tests/testHarness/outcome/directionFixtures';
import * as reservations from '@Mutate/matchUps/outcome/plan/reservationSettle';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { Scenario } from '@Tests/testHarness/outcome/directionFixtures';
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUp } from '@Types/tournamentTypes';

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

const recorder = vi.hoisted(() => ({ asked: 0 }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (...args) => {
    recorder.asked++;
    return actual.recordWholeCall(...args);
  };
  return { ...actual, recordWholeCall };
});

// every working view a call folds its ops into (`overlay.ts`)
const folds = vi.hoisted(() => ({ count: 0 }));
vi.mock('@Mutate/matchUps/outcome/overlay', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/overlay')>();
  const createWorkingView: typeof actual.createWorkingView = (args) => {
    folds.count += 1;
    return actual.createWorkingView(args);
  };
  return { ...actual, createWorkingView };
});

/**
 * A CALL WHOSE PLANNED OPS LEAVE SETTLE WORK IS RECORDED WHOLE (`outcome/plan.ts` `recordedWhole`). The planners plan
 * the call, a settle predicate finds work on the working view their ops leave, and the call would abstain `settle`:
 * it is read off v1's whole write on a copy of the record instead, as a call the planners abstain from is.
 *
 * The question is asked of every plan (`settles`), and the fold that answers it is the call's one fold: `finalizePlan`
 * takes the working view and the sites it read (`decide.ts` `settleFolds`).
 */

afterEach(() => {
  vi.restoreAllMocks();
});

// The same-winner correction in the setup now settles the carried exit as part of the plan.
const [, SETTLED] = STANDALONE_CARRIED_CONVERGENCES.find(([label]) => label.includes('full thirteen'))!;

describe('a carried exit whose plan settles the convergence', () => {
  it('plans the setup and the correction without a recording', () => {
    recorder.asked = 0;
    const played = play(SETTLED, { checkSteps: true });
    expect(recorder.asked).toBe(0);
    expect(played.v1Writes).toBe(0);
  });
});

const consolation = (roundPosition: number, roundNumber = 1, record = storedRecord()) =>
  matchUpsOf(
    record.events![0].drawDefinitions![0].structures!.find((structure) => structure.structureName === 'Consolation')!,
  )!.find((matchUp) => matchUp.roundNumber === roundNumber && matchUp.roundPosition === roundPosition) as MatchUp;

describe('a reservation with a position from the other feeder', () => {
  // Main 1/1 is a double exit, so a BYE waits in the consolation. Consolation 1/2 is played and cleared. Main 1/4 is then
  // cleared: its loser leaves Consolation 1/2, and nothing Consolation 1/2 says is changed
  const SHARED_CODES: Scenario = {
    drawProfile: { drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8 },
    nonRandom: 7001,
    setup: [
      { target: R1(1, 'Main'), outcome: { matchUpStatus: DOUBLE_WALKOVER } },
      { target: R1(3, 'Main'), outcome: { winningSide: 1 } },
      { target: R1(4, 'Main'), outcome: { winningSide: 1 } },
      { target: R1(2, 'Consolation'), outcome: { winningSide: 1 } },
      { target: R1(2, 'Consolation'), outcome: cleared },
    ],
    steps: [{ target: R1(4, 'Main'), outcome: cleared }],
  };

  it('a matchUp the call leaves as it was is stored as it was', () => {
    recorder.asked = 0;
    play({ ...SHARED_CODES, steps: [] });
    const askedBySetup = recorder.asked;
    const before = structuredClone(consolation(2));
    const final = structuredClone(consolation(1, 3));
    recorder.asked = 0;
    const planned = play(SHARED_CODES, { checkSteps: true });
    expect(recorder.asked).toBe(askedBySetup);
    expect(planned.v1Writes).toBe(0);
    expect(consolation(2)).toStrictEqual(before);
    expect(consolation(1, 3)).toStrictEqual(final);
  });

  it('asks for a recording if the reservation planner leaves the seat unsettled', () => {
    vi.spyOn(reservations, 'reservationSettleOps').mockReturnValue(undefined);
    recorder.asked = 0;
    play({ ...SHARED_CODES, steps: [] });
    const askedBySetup = recorder.asked;
    recorder.asked = 0;
    play(SHARED_CODES, { checkSteps: true });
    expect(recorder.asked).toBeGreaterThan(askedBySetup);
  });
});

describe('a call whose planned ops settle clean', () => {
  const FIRST_WINNER: Scenario = { drawProfile: { drawSize: 8 }, steps: [{ target: R1(1), outcome: won(1) }] };

  it('is asked for no recording, and is folded once', () => {
    recorder.asked = 0;
    folds.count = 0;
    const played = play(FIRST_WINNER, { checkSteps: true });
    expect(recorder.asked).toEqual(0);
    expect(folds.count).toEqual(1);
    expect(played.v1Writes).toEqual(0);
  });
});
