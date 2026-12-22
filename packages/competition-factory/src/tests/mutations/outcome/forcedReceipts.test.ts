import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { captureNotices } from '../notifications/noticeConformance/harness';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as units from '@Mutate/matchUps/outcome/plan/recordedUnit';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants
import { COMPLETED, WALKOVER, BYE } from '@Constants/matchUpStatusConstants';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

function prepare(automated: boolean) {
  setClock('2026-12-22T00:00:00.000Z');
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, automated }],
    nonRandom: 5333,
    setState: true,
  });
  const draw = storedRecord().events![0].drawDefinitions![0];
  const structure = draw.structures![0];
  const matches = matchUpsOf(structure)!;
  const at = (round: number, position: number) =>
    matches.find((match) => match.roundNumber === round && match.roundPosition === position)!;
  const unrelated = at(1, 4);
  const receipt = { 1: { previousMatchUpStatus: COMPLETED, sourceMatchUpId: at(1, 3).matchUpId } } as const;
  unrelated.sideExitProvenance = receipt;
  unrelated.notes = 'After the original receipt';
  const before = structuredClone(unrelated);
  const keys = Object.keys(unrelated);
  return {
    drawId: draw.drawId,
    structureId: structure.structureId,
    at,
    receipt,
    unchanged: () => {
      expect(unrelated.sideExitProvenance).toBe(receipt);
      expect(unrelated).toStrictEqual(before);
      expect(Object.keys(unrelated)).toEqual(keys);
    },
  };
}

function nativeCall() {
  const unit = vi.spyOn(units, 'planUnit');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  return () => {
    expect(unit).not.toHaveBeenCalled();
    expect(whole).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  };
}

it('writes only the forced source and its receiver when a third match shares their legacy receipt', () => {
  const { drawId, at, receipt, unchanged } = prepare(true);
  const source = at(1, 1);
  const receiver = at(2, 1);
  source.sideExitProvenance = receipt;
  receiver.sideExitProvenance = receipt;
  const native = nativeCall();
  const notices = captureNotices(() => {
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId: source.matchUpId,
        force: true,
        outcome: { winningSide: 1, matchUpStatus: WALKOVER },
      }).success,
    ).toBe(true);
  });
  expect(notices.length).toBeGreaterThan(0);
  expect(source.matchUpStatus).toBe(WALKOVER);
  expect(receiver.drawPositions).toEqual([source.drawPositions![0]]);
  for (const match of [source, receiver]) expect(Object.keys(match.sideExitProvenance ?? {})).not.toContain('1');
  unchanged();
  native();
});

it('returns a forced correction refusal with all old receipts and the entire record intact', () => {
  const { drawId, at, receipt, unchanged } = prepare(true);
  const source = at(1, 1);
  const receiver = at(2, 1);
  for (const match of [source, at(1, 2), receiver]) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId: match.matchUpId, outcome: { winningSide: 1 } }).success).toBe(
      true,
    );
  }
  source.sideExitProvenance = receipt;
  receiver.sideExitProvenance = receipt;
  const before = structuredClone(storedRecord());
  const native = nativeCall();
  const notices = captureNotices(() => {
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId: source.matchUpId,
      force: true,
      allowChangePropagation: false,
      outcome: { winningSide: 2 },
    });
    expect(result.error).toBeDefined();
  });
  expect(notices).toEqual([]);
  expect(storedRecord()).toStrictEqual(before);
  expect(source.sideExitProvenance).toBe(receipt);
  expect(receiver.sideExitProvenance).toBe(receipt);
  unchanged();
  native();
});

it('uses the public BYE plan and restores unrelated receipts on both refusal and success', () => {
  const { drawId, structureId, at, receipt, unchanged } = prepare(false);
  const source = at(1, 1);
  source.sideExitProvenance = receipt;
  const before = structuredClone(storedRecord());
  const native = nativeCall();
  const params = { drawId, structureId, force: true };
  expect(
    captureNotices(() => {
      expect(engine.assignDrawPositionBye({ ...params, drawPosition: 456 }).error).toBeDefined();
    }),
  ).toEqual([]);
  expect(storedRecord()).toStrictEqual(before);
  expect(source.sideExitProvenance).toBe(receipt);
  unchanged();
  expect(engine.assignDrawPositionBye({ ...params, drawPosition: 1 }).success).toBe(true);
  expect(source.matchUpStatus).toBe(BYE);
  expect(Object.keys(source.sideExitProvenance ?? {})).not.toContain('1');
  unchanged();
  native();
});
