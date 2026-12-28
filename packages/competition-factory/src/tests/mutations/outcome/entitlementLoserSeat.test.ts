import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import {
  COMPASS,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_ROUND_LOSER_CONSOLATION,
  MODIFIED_FEED_IN_CHAMPIONSHIP,
  OLYMPIC,
} from '@Constants/drawDefinitionConstants';
import {
  BYE,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'loser-seat';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function match(name: string, roundNumber: number, roundPosition = 1) {
  const draw = storedRecord().events![0].drawDefinitions![0];
  const structure = draw.structures!.find((s) => s.structureName === name)!;
  return matchUpsOf(structure)!.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition)!;
}

function enter(name: string, round: number, position: number, winningSide?: 1 | 2, matchUpStatus?: MatchUpStatusUnion) {
  const outcome = {
    ...(winningSide && { winningSide }),
    ...(matchUpStatus && { matchUpStatus }),
    ...(matchUpStatus === TO_BE_PLAYED && { score: { scoreStringSide1: '', scoreStringSide2: '' } }),
  };
  const matchUpId = match(name, round, position).matchUpId;
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

it('clears the two advances while the direct doubles still own their opposite exits', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FEED_IN_CHAMPIONSHIP_TO_SF, drawSize: 16, participantsCount: 11 }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 20473821,
    setState: true,
  });
  enter('Main', 1, 5, 2);
  enter('Main', 2, 3, undefined, DOUBLE_WALKOVER);
  enter('Main', 1, 7, 1);
  enter('Main', 1, 2, undefined, DOUBLE_DEFAULT);
  enter('Main', 2, 4, 1);
  expect(match('Main', 3, 2).winningSide).toBeDefined();
  expect(match('Consolation', 2).winningSide).toBeDefined();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter('Main', 2, 4, undefined, TO_BE_PLAYED);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Main', 3, 2).matchUpStatus).toBe(WALKOVER);
  expect(match('Consolation', 2).matchUpStatus).toBe(DEFAULTED);
  for (const receiver of [match('Main', 3, 2), match('Consolation', 2), match('Consolation', 3)]) {
    expect(Object.hasOwn(receiver, 'winningSide')).toBe(false);
  }
  expect(match('Main', 4).drawPositions).not.toContain(13);
  expect(match('Consolation', 4).drawPositions).not.toContain(3);
  expect(match('Consolation', 4, 2).matchUpStatus).toBe(BYE);
  expect(Object.hasOwn(match('Main', 2, 4), 'score')).toBe(false);
});

it('the loser position already advanced past a BYE holds the new pair of BYEs', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: OLYMPIC, drawSize: 8, participantsCount: 8 }],
    nonRandom: 20030617,
    setState: true,
  });
  enter('East', 1, 4, 1);
  enter('East', 1, 3, 2);
  enter('East', 2, 2, 2);
  enter('East', 1, 2, undefined, DOUBLE_WALKOVER);
  enter('East', 1, 1, 1, DEFAULTED);
  enter('West', 1, 2, undefined, DOUBLE_DEFAULT);
  expect(match('West', 2).matchUpStatus).toBe(DOUBLE_DEFAULT);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter('East', 1, 1, undefined, DOUBLE_DEFAULT);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('West', 2).drawPositions).toEqual([1]);
  expect(match('West', 2).matchUpStatus).toBe(BYE);
  expect(Object.values(match('West', 2).sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({
      sourceMatchUpId: match('West', 1, 2).matchUpId,
      matchUpStatus: DEFAULTED,
    }),
  );
});

it('a replacement loser takes the award without cancelling the other feeder’s carry', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8 }],
    nonRandom: 4242,
    setState: true,
  });
  enter('Main', 1, 1, 1, WALKOVER);
  enter('Main', 1, 2, 1);
  const old = match('Consolation', 1);
  expect(old.matchUpStatus).toBe(WALKOVER);
  const winningSide = old.winningSide;
  expect(winningSide).toBeDefined();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter('Main', 1, 2, 2);
  expect(recorder).not.toHaveBeenCalled();
  const award = match('Consolation', 1);
  expect(award.matchUpStatus).toBe(WALKOVER);
  expect(award.winningSide).toBe(winningSide);
  expect(Object.values(award.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({
      sourceMatchUpId: match('Main', 1).matchUpId,
      matchUpStatus: WALKOVER,
    }),
  );
});

it.each([TO_BE_PLAYED, DOUBLE_DEFAULT])(
  'keeps the other donor when %s ends a convergence with propagation off',
  (matchUpStatus) => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8 }],
      nonRandom: 4242,
      setState: true,
    });
    enter('Main', 1, 1, 1, DEFAULTED);
    enter('Main', 1, 2, 1, DEFAULTED);
    expect(match('Consolation', 1).matchUpStatus).toBe(DOUBLE_DEFAULT);
    const matchUpId = match('Main', 1).matchUpId;
    const other = match('Main', 1, 2).matchUpId;
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const result = engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome: { matchUpStatus },
      propagateExitStatus: false,
    });
    expect(result.success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
    expect(recorder).not.toHaveBeenCalled();
    const receiver = match('Consolation', 1);
    expect(Object.values(receiver.sideExitProvenance ?? {})).toContainEqual(
      expect.objectContaining({ sourceMatchUpId: other, matchUpStatus: DEFAULTED }),
    );
    expect(Object.values(receiver.sideExitProvenance ?? {}).some((e) => e.sourceMatchUpId === matchUpId)).toBe(false);
    const draw = storedRecord().events![0].drawDefinitions![0];
    const destination = draw.structures!.find((s) => s.structureName === 'Consolation')!;
    const vacated = positionAssignmentsOf(destination)!.find((s) => s.drawPosition === 1)!;
    if (matchUpStatus === DOUBLE_DEFAULT) {
      expect(vacated.bye).toBe(true);
      expect(vacated.participantId).toBeUndefined();
    } else expect(Object.hasOwn(vacated, 'participantId')).toBe(false);
  },
);

it('resaving a linked loser through a convergence keeps both choices until an explicit change', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8 }],
    nonRandom: 4242,
    setState: true,
  });
  enter('Main', 1, 1, 1, WALKOVER);
  enter('Main', 1, 2, 1, WALKOVER);
  const matchUpId = match('Main', 1).matchUpId;
  const outcome = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  const receipt = structuredClone(match('Consolation', 1).sideExitProvenance);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Consolation', 1).sideExitProvenance).toStrictEqual(receipt);
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: false }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Consolation', 1).matchUpStatus).toBe(WALKOVER);
  expect(match('Consolation', 1).winningSide).toBe(1);
  enter('Main', 1, 1, 1, WALKOVER);
  expect(match('Consolation', 1).sideExitProvenance).toStrictEqual(receipt);
  expect(recorder).not.toHaveBeenCalled();
});

it('withdrawing a Compass carry releases the linked BYEs before seating the new loser', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 16, participantsCount: 16 }],
    nonRandom: 4242,
    setState: true,
  });
  enter('East', 1, 1, 1, WALKOVER);
  enter('East', 1, 2, 1, WALKOVER);
  expect(match('West', 1).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match('South', 1).matchUpStatus).toBe(BYE);
  expect(match('Southeast', 1).matchUpStatus).toBe(BYE);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const first = match('East', 1).matchUpId;
  const second = match('East', 1, 2).matchUpId;
  const outcome = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  const result = engine.setMatchUpStatus({ drawId, matchUpId: first, outcome, propagateExitStatus: false });
  expect(result.success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(recorder).not.toHaveBeenCalled();
  const west = match('West', 1);
  expect(west.winningSide).toBe(1);
  expect(Object.values(west.sideExitProvenance ?? {})).toEqual([expect.objectContaining({ sourceMatchUpId: second })]);
  expect(match('South', 1).matchUpStatus).toBe(WALKOVER);
  expect(match('Southeast', 1).matchUpStatus).toBe(TO_BE_PLAYED);
});

it('the newly open position replaces the other BYE that previously advanced', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 32, participantsCount: 30 }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 20694910,
    setState: true,
  });
  enter('East', 1, 13, 1, DEFAULTED);
  enter('East', 1, 14, 1, WALKOVER);
  enter('East', 1, 12, undefined, DOUBLE_DEFAULT);
  enter('East', 1, 11, 1, WALKOVER);
  expect(match('Southwest', 2).drawPositions).toEqual([3]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const matchUpId = match('East', 1, 14).matchUpId;
  const outcome = { winningSide: 1, matchUpStatus: WALKOVER } as const;
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: false }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Southwest', 2).drawPositions).toEqual([4]);
  expect(match('Southwest', 2).matchUpStatus).toBe(TO_BE_PLAYED);
});

it('a pair of BYEs sends its reserved position through a second pair', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: MODIFIED_FEED_IN_CHAMPIONSHIP, drawSize: 8 }],
    nonRandom: 20476774,
    setState: true,
  });
  enter('Main', 1, 1, 1);
  enter('Main', 1, 2, 1);
  enter('Main', 1, 3, undefined, DOUBLE_DEFAULT);
  enter('Main', 1, 4, 1);
  enter('Main', 2, 1, undefined, DOUBLE_WALKOVER);
  enter('Consolation', 1, 1, undefined, DOUBLE_WALKOVER);
  expect(match('Consolation', 3).winningSide).toBeDefined();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter('Main', 1, 4, undefined, DOUBLE_DEFAULT);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Consolation', 3).drawPositions).toContain(6);
  expect(match('Consolation', 3).matchUpStatus).toBe(BYE);
  expect(Object.hasOwn(match('Consolation', 3), 'winningSide')).toBe(false);
});

it('re-entering a walkover omits every undefined result key from a legacy source', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_ROUND_LOSER_CONSOLATION, drawSize: 8 }],
    nonRandom: 4242,
    setState: true,
  });
  enter('Main', 1, 1, 1, WALKOVER);
  const source = match('Main', 1);
  const receipt = structuredClone(match('Consolation', 1).sideExitProvenance);
  expect(receipt).toBeDefined();
  Object.assign(source, {
    matchUpFormat: undefined,
    score: { scoreStringSide1: '', scoreStringSide2: '', sets: undefined },
    sideExitProvenance: undefined,
  });
  expect(Object.hasOwn(source, 'sideExitProvenance')).toBe(true);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter('Main', 1, 1, 1, WALKOVER);
  expect(recorder).not.toHaveBeenCalled();
  const updated = match('Main', 1);
  expect(Object.hasOwn(updated, 'sideExitProvenance')).toBe(false);
  expect(Object.entries(updated).filter(([, v]) => v === undefined)).toEqual([]);
  expect(match('Consolation', 1).sideExitProvenance).toStrictEqual(receipt);
});
