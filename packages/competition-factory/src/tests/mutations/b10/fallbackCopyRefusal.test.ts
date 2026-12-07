import { getTournamentRecords } from '@Global/state/globalState';
import * as decision from '@Mutate/matchUps/outcome/decide';
import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { afterEach, describe, expect, it, vi } from 'vitest';

// constants
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

const planted = vi.hoisted(() => ({ on: false, calls: 0 }));
const plantedError = { error: { code: 'ERR_PLANTED', message: 'planted' } };

// a settle pass that refuses; no settle error has been seen on a real draw, so it is planted
vi.mock('@Mutate/matchUps/matchUpStatus/settleAfterWrite', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    settleAfterWrite: (args: any) => {
      if (!planted.on) return actual.settleAfterWrite(args);
      planted.calls += 1;
      return plantedError;
    },
  };
});

afterEach(() => {
  planted.on = false;
  planted.calls = 0;
  vi.restoreAllMocks();
});

/**
 * A call the outcome pipeline neither refuses, owns nor records is written by the fallback writer, which first runs the
 * call on a copy. A refusal on the copy is the call's refusal: the stored record is never written by a call whose copy
 * run already refused.
 */
describe('the fallback writer refuses what its copy run refused, before writing', () => {
  it.each([{ winningSide: 1 }, { matchUpStatus: DOUBLE_WALKOVER }])('outcome %j', (outcome) => {
    const {
      drawIds: [drawId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8 }], setState: true });
    const first = tournamentEngine.allTournamentMatchUps().matchUps.find(({ roundNumber }) => roundNumber === 1);
    // the pipeline leaves the call to the fallback writer
    vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({} as any);
    const before = structuredClone(getTournamentRecords());
    planted.on = true;
    const result: any = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: first.matchUpId, outcome });
    expect(result.error).toEqual(plantedError.error);
    // asked once, on the copy: the live write never ran
    expect(planted.calls).toEqual(1);
    expect(structuredClone(getTournamentRecords())).toEqual(before);
  });
});
