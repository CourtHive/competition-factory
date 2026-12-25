import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  setClock();
  vi.restoreAllMocks();
  engine.reset();
});

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER])(
  'restores the opposite empty seat after clearing one %s',
  (matchUpStatus) => {
    setClock(frozenInstant);
    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 8, participantsCount: 7, drawType: DOUBLE_ELIMINATION }],
      nonRandom: 8,
      setState: true,
    });
    const enter = (roundPosition: number, status: typeof matchUpStatus | typeof TO_BE_PLAYED) => {
      const matchUpId = findTarget({ structureName: 'Main', roundNumber: 1, roundPosition });
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: status } }).success).toBe(true);
    };
    const back = (roundNumber: number) =>
      stored(findTarget({ structureName: 'Backdraw', roundNumber, roundPosition: 1 }));
    const initial = structuredClone(storedRecord());
    enter(4, matchUpStatus);
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    enter(3, matchUpStatus);
    enter(4, matchUpStatus);
    expect(back(1)).toMatchObject({ matchUpStatus: BYE, drawPositions: [4, 5] });
    expect(back(2).drawPositions).toStrictEqual([2, 5]);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(3, TO_BE_PLAYED);
    expect(recorder).not.toHaveBeenCalled();
    expect(back(1).matchUpStatus).toBe(BYE);
    expect(back(2)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [2, 4] });
    expect(back(2).winningSide).toBeUndefined();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
