import { prepareUnreachedWinner } from '@Tests/testHarness/outcome/directionFixtures';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { DEFAULTED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

it.each([WALKOVER, DEFAULTED])('plans a pending %s on the dual without scoring any of its lines', (matchUpStatus) => {
  prepareUnreachedWinner([true, SINGLE_ELIMINATION, 8, 8, 'Main', 1, 2, 'Main', 1, 2, true, true]);
  const main = () => storedRecord().events![0].drawDefinitions![0].structures![0];
  const match = (round: number) => matchUpsOf(main())!.find((m) => m.roundNumber === round && m.roundPosition === 1)!;
  const source = match(1);
  const key = feederReceiptKey('winner', main().structureId, source.matchUpId);
  const id = match(2).matchUpId;
  const lines = structuredClone(match(2).tieMatchUps);
  expect(lines?.length).toBeGreaterThan(0);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const state = vi.spyOn(stateWriter, 'setMatchUpState');
  const result = engine.setMatchUpStatus({
    drawId: 'd',
    matchUpId: id,
    outcome: { matchUpStatus, winningSide: 2, score: { sets: [] } },
    propagateExitStatus: true,
  });
  expect(result.success).toBe(true);
  expect(whole).not.toHaveBeenCalled();
  expect(state).not.toHaveBeenCalled();
  const pending = match(2);
  expect(pending.matchUpStatus).toBe(matchUpStatus);
  expect(pending).not.toHaveProperty('winningSide');
  expect(pending).not.toHaveProperty('score');
  expect(pending.sideExitProvenance).toStrictEqual({
    [key]: { matchUpStatus, previousMatchUpStatus: matchUpStatus, sourceMatchUpId: id },
  });
  expect(pending.sides?.[0]).toMatchObject({ sideNumber: 1, displaySideNumber: 1, drawPosition: 1 });
  expect(pending.sides?.[0].lineUp?.length).toBeGreaterThan(0);
  expect(pending.sides?.[1]?.lineUp).toBeUndefined();
  expect(pending.tieMatchUps).toStrictEqual(lines);
});
