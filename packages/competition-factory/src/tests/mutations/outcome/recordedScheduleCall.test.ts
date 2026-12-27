import { findTarget, R1, won } from '@Tests/testHarness/outcome/directionFixtures';
import { setSubscriptions } from '@Global/state/globalState';

import { expectPlayedParity, playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import { afterEach, describe, expect, it, vi } from 'vitest';
import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { setClock } from '@Tools/clock';

// constants
import { DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';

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

const recorder = vi.hoisted(() => vi.fn());
vi.mock('@Mutate/matchUps/outcome/plan/recordedCall', async (original) => ({
  ...(await original<typeof import('@Mutate/matchUps/outcome/plan/recordedCall')>()),
  recordWholeCall: recorder,
}));

afterEach(() => {
  recorder.mockClear();

  setSubscriptions({ subscriptions: {} });
  setClock();
});

const draw = () =>
  mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, drawId: 'd' }], nonRandom: 1, setState: true });
const startDate = () => tournamentEngine.getTournament().tournamentRecord.startDate;

const ROWS: [string, () => Record<string, unknown>][] = [
  [
    'a result with a start and an end time',
    () => {
      draw();
      return {
        schedule: { startTime: '10:00', endTime: '11:30' },
        matchUpId: findTarget(R1(1)),
        outcome: won(1),
        drawId: 'd',
      };
    },
  ],
  [
    'a double exit asked for again, with a scheduled date',
    () => {
      draw();
      const matchUpId = findTarget(R1(1));
      const outcome = { matchUpStatus: DOUBLE_WALKOVER };
      expect(tournamentEngine.setMatchUpStatus({ drawId: 'd', matchUpId, outcome }).success).toEqual(true);
      return { drawId: 'd', matchUpId, outcome, schedule: { scheduledDate: startDate() } };
    },
  ],
];

const timeItems = (record: string, matchUpId: unknown) =>
  JSON.parse(record)
    .events[0].drawDefinitions[0].structures[0].matchUps.find((matchUp: any) => matchUp.matchUpId === matchUpId)
    .timeItems?.map((item: any) => item.itemType) ?? [];

describe('the schedule is planned with the result', () => {
  it.each(ROWS)('%s', (_label, build) => {
    const call = prepareCall(build);
    const played = playCall(call);
    expect(played.result.success).toBe(true);
    expect(played.v1Writes).toBe(0);
    expectPlayedParity(playCall(call), played);
    expect(recorder).not.toHaveBeenCalled();
    if ('startTime' in Object(call.params.schedule)) {
      const before = timeItems(JSON.stringify(call.prepared), call.params.matchUpId);
      const written = timeItems(played.record, call.params.matchUpId);
      expect(written.length - before.length).toEqual(2);
    }
  });
});
