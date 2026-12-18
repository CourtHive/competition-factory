import { STANDALONE_CARRIED_CONVERGENCES, R1, cleared, play, won } from '@Tests/testHarness/outcome/directionFixtures';
import { storedGraph, storedRecord } from '@Tests/testHarness/outcome/objectGraph';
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

// CONTROL: with `refuse` set no recording is made, and the call's answer is the one its planners returned
const recorder = vi.hoisted(() => ({ refuse: false, asked: 0 }));
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => {
  const actual = await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>();
  const recordWholeCall: typeof actual.recordWholeCall = (args) => {
    recorder.asked += 1;
    return recorder.refuse ? undefined : actual.recordWholeCall(args);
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
  recorder.refuse = false;
});

// a carried exit converges in a full draw of thirteen: the held-exit pass has work on the draw the planners' ops leave
// (`predictSettleWork`)
const [, SETTLED] = STANDALONE_CARRIED_CONVERGENCES.find(([label]) => label.includes('full thirteen'))!;

describe('a call whose planned ops leave settle work', () => {
  it("is read off v1's whole write, and is v2s", () => {
    const v1 = play(SETTLED);
    expect(v1.results.every((result: any) => result.success)).toEqual(true);

    // CONTROL: with no recording the planners' ops are the plan, and a settle pass has work on what they leave
    recorder.refuse = true;
    recorder.asked = 0;
    play(SETTLED);
    recorder.refuse = false;
    expect(recorder.asked).toBeGreaterThan(0);

    const compared = play(SETTLED);

    expect(compared.v1Writes).toEqual(0);

    expect(compared.results).toEqual(v1.results);
    expect(compared.record).toEqual(v1.record);
    expect(compared.notices).toEqual(v1.notices);
  });

  it('stays the call it was where the recording is not made: no fold more, and v1 writes it', () => {
    const v1 = play(SETTLED);
    recorder.refuse = true;
    folds.count = 0;
    const v2 = play(SETTLED);
    expect(v2.results).toEqual(v1.results);
    expect(v2.record).toEqual(v1.record);
    expect(v2.notices).toEqual(v1.notices);
  });
});

const consolation = (roundPosition: number) =>
  matchUpsOf(
    storedRecord().events![0].drawDefinitions![0].structures!.find(
      (structure) => structure.structureName === 'Consolation',
    )!,
  )!.find((matchUp) => matchUp.roundNumber === 1 && matchUp.roundPosition === roundPosition) as MatchUp;

describe("a call recorded whole leaves the objects v1's write leaves", () => {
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
    play({ ...SHARED_CODES, steps: [] });
    const before = JSON.stringify(consolation(2));

    const v1 = play(SHARED_CODES);
    expect(v1.results.every((result: any) => result.success)).toEqual(true);
    const graph = storedGraph();
    expect(JSON.stringify(consolation(2))).toEqual(before);

    // CONTROL: the call is one the planners plan and a settle pass has work on, so it is recorded
    recorder.refuse = true;
    recorder.asked = 0;
    play(SHARED_CODES);
    recorder.refuse = false;
    expect(recorder.asked).toBeGreaterThan(0);

    // CONTROL: v1 writes the stored record of the call itself, and leaves what the recording is compared with
    recorder.refuse = true;
    const written = play(SHARED_CODES);
    recorder.refuse = false;
    expect(written.v1Writes).toBeGreaterThan(0);
    expect(written.results).toEqual(v1.results);
    expect(written.record).toEqual(v1.record);

    {
      recorder.asked = 0;
      play({ ...SHARED_CODES, steps: [] });
      const askedBySetup = recorder.asked;
      recorder.asked = 0;
      const actual = play(SHARED_CODES);
      // one more than the setup's own calls ask for: the call itself
      expect(recorder.asked - askedBySetup).toEqual(1);
      expect(actual.v1Writes).toEqual(0);
      expect(actual.results).toEqual(v1.results);
      expect(actual.record).toEqual(v1.record);
      expect(actual.notices).toEqual(v1.notices);
      expect(storedGraph()).toEqual(graph);
    }
  });
});

describe('a call whose planned ops settle clean', () => {
  const FIRST_WINNER: Scenario = { drawProfile: { drawSize: 8 }, steps: [{ target: R1(1), outcome: won(1) }] };

  it('is asked for no recording, and is folded once', () => {
    const v1 = play(FIRST_WINNER);
    recorder.asked = 0;
    folds.count = 0;
    const v2 = play(FIRST_WINNER);
    expect(recorder.asked).toEqual(0);
    // `settles` is asked of the plan, and `finalizePlan` takes the fold that answered it
    expect(folds.count).toEqual(1);
    expect(v2.v1Writes).toEqual(0);
    expect(v2.results).toEqual(v1.results);
    expect(v2.record).toEqual(v1.record);
    expect(v2.notices).toEqual(v1.notices);
  });
});
