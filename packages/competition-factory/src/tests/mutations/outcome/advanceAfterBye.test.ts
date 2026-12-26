import { clearOutcome } from '@Tests/testHarness/exitPropagation/transitions';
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

it.each([
  [DOUBLE_DEFAULT, 16, 5, [9, 14], 4],
  [DOUBLE_WALKOVER, 16, 5, [9, 14], 4],
  [DOUBLE_DEFAULT, 8, 3, [5, 6], 2],
  [DOUBLE_WALKOVER, 8, 3, [5, 6], 2],
] as const)(
  'releases the former BYE when both opening matches are cleared after %s in a draw of %i',
  (matchUpStatus, drawSize, round, pair, reserved) => {
    setClock(frozenInstant);
    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize, participantsCount: drawSize, drawType: DOUBLE_ELIMINATION }],
      nonRandom: 10,
      setState: true,
    });
    const enter = (roundPosition: number, clear = false) => {
      const matchUpId = findTarget({ structureName: 'Main', roundNumber: 1, roundPosition });
      const outcome = clear ? clearOutcome : { matchUpStatus };
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
    };
    const back = (roundNumber: number) =>
      stored(findTarget({ structureName: 'Backdraw', roundNumber, roundPosition: 1 }));
    const initial = structuredClone(storedRecord());
    for (let position = 3; position <= drawSize / 2; position++) enter(position);
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    for (let position = 1; position <= drawSize / 2; position++) enter(position);
    enter(1, true);
    expect(back(round)).toMatchObject({ matchUpStatus: BYE, drawPositions: pair });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(2, true);
    expect(recorder).not.toHaveBeenCalled();
    expect(back(round)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [reserved] });
    expect(back(round + 1)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1] });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
