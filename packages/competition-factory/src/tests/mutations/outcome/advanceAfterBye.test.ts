import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { expectPlayedParity, playCall, prepareCall } from '@Tests/testHarness/outcome/recordedCallHarness';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { setSubscriptions } from '@Global/state/globalState';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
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
import {
  DOUBLE_ELIMINATION,
  FEED_IN_CHAMPIONSHIP,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  PLAYOFF,
} from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';

afterEach(() => {
  setClock();
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
});

const openingEntries =
  (drawId: string, matchUpStatus: typeof DOUBLE_DEFAULT | typeof DOUBLE_WALKOVER) =>
  (roundPosition: number, clear = false) => {
    const matchUpId = findTarget({ structureName: 'Main', roundNumber: 1, roundPosition });
    const outcome = clear ? clearOutcome : { matchUpStatus };
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  };

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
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
    const enter = openingEntries(drawId, matchUpStatus);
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

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'withdraws a lone final BYE when one of two %s results is cleared',
  (matchUpStatus) => {
    setClock(frozenInstant);
    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 8, drawType: FEED_IN_CHAMPIONSHIP }],
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
      nonRandom: 8,
      setState: true,
    });
    const enter = openingEntries(drawId, matchUpStatus);
    const final = findTarget({ structureName: 'Consolation', roundNumber: 4, roundPosition: 1 });
    enter(2);
    const fresh = snapshot().record;
    enter(1);
    expect(stored(final)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1] });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(1, true);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(final)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [1] });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'withdraws the same consolation position only once when a winner replaces %s',
  (matchUpStatus) => {
    setClock(frozenInstant);
    const drawId = 'd';
    const config = {
      drawType: FEED_IN_CHAMPIONSHIP,
      drawSize: 8,
      participantsCount: 7,
      propagateExitStatus: true,
      seed: 20178071,
    };
    expect(prepareDraw(config, drawId)).toBe(true);
    const source = findTarget({ structureName: 'Main', roundNumber: 1, roundPosition: 2 });
    const win = () =>
      expect(
        engine.setMatchUpStatus({ drawId, matchUpId: source, propagateExitStatus: true, outcome: { winningSide: 1 } })
          .success,
      ).toBe(true);
    const other = openingEntries(drawId, matchUpStatus === DOUBLE_WALKOVER ? DOUBLE_DEFAULT : DOUBLE_WALKOVER);
    const initial = structuredClone(storedRecord());
    other(3);
    win();
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    openingEntries(drawId, matchUpStatus)(2);
    other(3);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    win();
    expect(recorder).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'stops the position freed by clearing a %s at the open match after the BYE',
  (status) => {
    setClock(frozenInstant);
    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 16, drawType: MODIFIED_FEED_IN_CHAMPIONSHIP }],
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
      nonRandom: 400101,
      setState: true,
    });
    const enter = openingEntries(drawId, status);
    const receiving = (roundNumber: number) =>
      stored(findTarget({ structureName: 'Consolation', roundNumber, roundPosition: 1 }));
    const initial = structuredClone(storedRecord());
    for (const position of [2, 3, 4]) enter(position);
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    for (const position of [1, 2, 3, 4]) enter(position);
    expect(receiving(2)).toMatchObject({ matchUpStatus: BYE, drawPositions: [1, 6] });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(1, true);
    expect(recorder).not.toHaveBeenCalled();
    expect(receiving(1)).toMatchObject({ matchUpStatus: BYE, drawPositions: [5, 6] });
    expect(receiving(2)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [1, 5] });
    expect(receiving(3)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [2] });
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it.each([1, 2] as const)('places side %i and its opponent into separate terminal BYEs', (winningSide) => {
  const drawId = 'd';
  const at = (structureName: string, roundNumber: number, roundPosition = 1) =>
    findTarget({ structureName, roundNumber, roundPosition });
  const call = prepareCall(() => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 8, participantsCount: 7, drawType: PLAYOFF }],
      nonRandom: 100377,
      setState: true,
    });
    const submit = (roundNumber: number, roundPosition: number, exit = false) => {
      const matchUpId = at('1-8', roundNumber, roundPosition);
      const outcome = exit ? ({ matchUpStatus: DOUBLE_WALKOVER } as const) : { winningSide: 1 };
      expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
    };
    submit(1, 2, true);
    submit(1, 3);
    submit(1, 4);
    submit(2, 2, true);
    expect(stored(at('5-8', 2))).toMatchObject({ matchUpStatus: BYE, drawPositions: [2] });
    expect(stored(at('7-8', 1)).matchUpStatus).toBe(BYE);
    return { drawId, matchUpId: at('5-8', 1, 2), outcome: { winningSide }, propagateExitStatus: true };
  });
  const old = vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  const reference = playCall(call);
  old.mockRestore();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const actual = playCall(call);
  expect(actual.result.success).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expectPlayedParity(actual, reference);
  expect(stored(at('5-8', 2))).toMatchObject({ matchUpStatus: BYE, drawPositions: [2, winningSide + 2] });
  const structures = storedRecord().events![0].drawDefinitions![0].structures!;
  const participantAt = (name: string, position: number) =>
    positionAssignmentsOf(structures.find((s) => s.structureName === name)!)!.find((p) => p.drawPosition === position)
      ?.participantId;
  const loser = participantAt('5-8', winningSide === 1 ? 4 : 3);
  expect(loser).toBeTruthy();
  expect(participantAt('7-8', 2)).toBe(loser);
  expect(stored(at('7-8', 1)).matchUpStatus).toBe(BYE);
});
