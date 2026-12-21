import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { BYE, COMPLETED, DEFAULTED, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import { COMPASS } from '@Constants/drawDefinitionConstants';

const drawId = 'linked-relabel';
afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function structure(name: string) {
  return storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!;
}

function match(name: string, round: number, position = 1) {
  return matchUpsOf(structure(name))!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function enter(
  round: number,
  position: number,
  winningSide?: 1 | 2,
  matchUpStatus?: MatchUpStatusUnion,
  propagateExitStatus = true,
  name = 'East',
) {
  const matchUpId = match(name, round, position).matchUpId;
  const outcome = { ...(winningSide && { winningSide }), ...(matchUpStatus && { matchUpStatus }) };
  expect(
    engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus, allowChangePropagation: true }).success,
  ).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

it.each([1, 2] as const)(
  'keeps the winning path and combines the new loser with an independent exit (side %i)',
  (side) => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: 16 }],
      policyDefinitions: POLICY_OFF,
      nonRandom: 20512801,
      setState: true,
    });
    enter(1, 2, undefined, DOUBLE_WALKOVER, false);
    enter(1, 1, 1, undefined, false);
    enter(1, 3, 1, undefined, false);
    enter(1, 4, 1, undefined, false);
    enter(2, 2, 1, undefined, false);
    enter(3, 1, 1, undefined, false);
    expect(match('West', 1).matchUpStatus).toBe(WALKOVER);
    const source = match('East', 1);
    const id = source.matchUpId;
    const positions = source.drawPositions!;
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(1, 1, side, DEFAULTED);
    expect(recorded).not.toHaveBeenCalled();
    expect(match('East', 3)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
    expect(match('East', 3).drawPositions).toContain(positions[side - 1]);
    const west = match('West', 1);
    expect(west.matchUpStatus).toBe(DOUBLE_WALKOVER);
    expect(Object.hasOwn(west, 'winningSide')).toBe(false);
    expect(Object.hasOwn(west, 'score')).toBe(false);
    expect(Object.values(west.sideExitProvenance!)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sourceMatchUpId: id, matchUpStatus: DEFAULTED }),
        expect.objectContaining({ sourceMatchUpId: match('East', 1, 2).matchUpId, matchUpStatus: WALKOVER }),
      ]),
    );
  },
);

it.each([false, true])('reopens the linked loser seat of a dissolved award (played result %s)', (played) => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: 14 }],
    nonRandom: 6141627,
    setState: true,
  });
  enter(1, 7, 2);
  enter(1, 5, 1, WALKOVER);
  enter(1, 6, 1, WALKOVER);
  enter(2, 3, 1);
  const seat = () => positionAssignmentsOf(structure('Southwest'))!.find((a) => a.drawPosition === 2)!;
  expect(match('West', 2, 2).matchUpStatus).toBe(WALKOVER);
  expect(seat().byeFromPropagation).toBe(true);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 5, 1, played ? undefined : WALKOVER, played);
  expect(recorded).not.toHaveBeenCalled();
  expect(match('East', 2, 3)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(match('West', 2, 2).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(match('Southwest', 1).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(seat()).toEqual({ drawPosition: 2 });
});

it('passes a pair of BYEs through South without a phantom winner receipt in Southwest', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 32, participantsCount: 25 }],
    nonRandom: 105740,
    setState: true,
  });
  enter(1, 11, 1);
  enter(1, 9, 2);
  enter(1, 14, 2);
  enter(1, 13, 1, WALKOVER);
  enter(1, 15, 2, WALKOVER);
  enter(2, 3, 1, undefined, true, 'West');
  enter(1, 8, 1);
  enter(1, 6, 2, WALKOVER);
  enter(1, 4, 1, DEFAULTED);
  enter(1, 2, 1);
  const feeder = match('Southwest', 1, 2).matchUpId;
  const receipts = () =>
    Object.values(match('Southwest', 2).sideExitProvenance ?? {}).filter((r) => r.sourceMatchUpId === feeder);
  expect(receipts()).toHaveLength(1);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 14, 2, WALKOVER);
  expect(recorded).not.toHaveBeenCalled();
  expect(match('South', 1, 4).matchUpStatus).toBe(BYE);
  expect(match('South', 2, 2).drawPositions).toContain(7);
  expect(match('South', 3).drawPositions).toContain(7);
  expect(match('Southwest', 1, 2).matchUpStatus).toBe(BYE);
  expect(receipts()).toEqual([]);
});

it('withdrawing a carry past a second loser link keeps the structural position facing a BYE', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: 14 }],
    nonRandom: 6141627,
    setState: true,
  });
  enter(1, 7, 2);
  enter(1, 5, 1);
  enter(1, 6, 1, WALKOVER);
  enter(2, 3, 2);
  expect(match('West', 1, 3).matchUpStatus).toBe(WALKOVER);
  expect(match('South', 2).matchUpStatus).toBe(WALKOVER);
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 6, 1, WALKOVER, false);
  expect(recorded).not.toHaveBeenCalled();
  expect(match('West', 1, 3).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(match('South', 1, 2).matchUpStatus).toBe(BYE);
  expect(match('South', 2).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(match('South', 2).drawPositions).toContain(3);
  expect(positionAssignmentsOf(structure('South'))!.find((a) => a.drawPosition === 3)).toEqual({ drawPosition: 3 });
  expect(match('East', 2, 3)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
});

it('exchanges the loser on a standing double exit without re-awarding the receiver', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: 16 }],
    nonRandom: 20512801,
    setState: true,
  });
  enter(1, 2, 1, DEFAULTED);
  enter(1, 1, 2, WALKOVER);
  const receiver = structuredClone(match('West', 1));
  expect(receiver.matchUpStatus).toBe(DOUBLE_WALKOVER);
  const participant = positionAssignmentsOf(structure('East'))!.find((a) => a.drawPosition === 2)!.participantId;
  expect(participant).toBeTruthy();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 1, 1);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('East', 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1 });
  expect(match('West', 1)).toStrictEqual(receiver);
  expect(positionAssignmentsOf(structure('West'))!.find((a) => a.drawPosition === 1)!.participantId).toBe(participant);
});

it('keeps both loser BYEs owed by a standing double default when the opposing carry leaves', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 32, participantsCount: 31 }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 20551581,
    setState: true,
  });
  enter(1, 9, 1, DEFAULTED);
  enter(1, 10, 1, DEFAULTED);
  enter(1, 11, 1, WALKOVER);
  enter(1, 12, 1);
  expect(match('South', 1, 3).matchUpStatus).toBe(DOUBLE_WALKOVER);
  const held = structuredClone(positionAssignmentsOf(structure('Southwest'))!.find((a) => a.drawPosition === 3));
  const recorded = vi.spyOn(recording, 'recordWholeCall');
  enter(1, 11, 1, COMPLETED);
  expect(recorded).not.toHaveBeenCalled();
  expect(match('South', 1, 3).matchUpStatus).toBe(DEFAULTED);
  expect(Object.hasOwn(match('South', 1, 3), 'winningSide')).toBe(false);
  for (const name of ['Southwest', 'Southeast']) {
    expect(match(name, 1, 2).matchUpStatus).toBe(BYE);
    expect(match(name, 2).drawPositions).toContain(4);
    const seat = positionAssignmentsOf(structure(name))!.find((a) => a.drawPosition === 3)!;
    expect(seat).toMatchObject({ bye: true, byeFromPropagation: true });
    if (name === 'Southwest') expect(seat).toStrictEqual(held);
    else expect(Object.hasOwn(seat, 'participantId')).toBe(false);
  }
});
