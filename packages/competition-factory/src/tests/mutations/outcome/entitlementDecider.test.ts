import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpStatusUnion } from '@Types/tournamentTypes';
import {
  BYE,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'conditional-final';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function match(name: string, roundNumber: number, roundPosition = 1) {
  const draw = storedRecord().events![0].drawDefinitions![0];
  const structure = draw.structures!.find((s) => s.structureName === name)!;
  return matchUpsOf(structure)!.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition)!;
}

function play(
  matchUpId: string,
  outcome: { winningSide?: 1 | 2; matchUpStatus?: MatchUpStatusUnion },
  propagateExitStatus = true,
) {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function prepare() {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  for (const [name, round, count] of [
    ['Main', 1, 4],
    ['Main', 2, 2],
    ['Backdraw', 1, 2],
    ['Backdraw', 2, 2],
    ['Backdraw', 3, 1],
  ] as const) {
    for (let position = 1; position <= count; position++)
      play(match(name, round, position).matchUpId, { winningSide: 1 });
  }
}

function deciderStatus(status: MatchUpStatusUnion) {
  const decider = match('Decider', 1);
  expect(decider.matchUpStatus).toBe(status);
  expect(Object.hasOwn(decider, 'score')).toBe(false);
  expect(Object.hasOwn(decider, 'winningSide')).toBe(false);
  return engine.allDrawMatchUps({ drawId, inContext: true }).matchUps!.find((m) => m.matchUpId === decider.matchUpId)!
    .sides!;
}

it.each([1, 2] as const)(
  'a walkover for finalist %i applies the loss count even with propagation enabled',
  (winningSide) => {
    prepare();
    play(match('Main', 3).matchUpId, { winningSide: 1 });
    play(match('Backdraw', 4).matchUpId, { winningSide: 1 });
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    play(match('Main', 4).matchUpId, { winningSide, matchUpStatus: WALKOVER });
    expect(recorder).not.toHaveBeenCalled();
    const sides = deciderStatus(winningSide === 1 ? DEAD_RUBBER : TO_BE_PLAYED);
    expect(sides.filter((s) => s.participantId)).toHaveLength(2);
    expect(match('Decider', 1).sideExitProvenance).toBeUndefined();
  },
);

it('when Main sends nobody, its double exit and the returning champion meet in the same call', () => {
  prepare();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const donor = match('Main', 3);
  play(donor.matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(recorder).not.toHaveBeenCalled();
  const final = match('Main', 4);
  expect(final.winningSide).toBeDefined();
  expect(final.drawPositions?.filter(Boolean)).toHaveLength(1);
  expect(Object.values(final.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: donor.matchUpId, previousMatchUpStatus: DOUBLE_DEFAULT }),
  );
  const sides = deciderStatus(DEAD_RUBBER);
  expect(sides.filter((s) => s.participantId)).toHaveLength(1);
  expect(sides.filter((s) => s.bye)).toHaveLength(0);
});

it('a Backdraw double exit awards the Main finalist a walkover across the winner link', () => {
  prepare();
  play(match('Main', 3).matchUpId, { winningSide: 1 });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const donor = match('Backdraw', 4);
  play(donor.matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, false);
  expect(recorder).not.toHaveBeenCalled();
  const final = match('Main', 4);
  expect(final.matchUpStatus).toBe(WALKOVER);
  expect(final.winningSide).toBeDefined();
  expect(Object.hasOwn(final, 'score')).toBe(false);
  expect(Object.values(final.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: donor.matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER }),
  );
  expect(deciderStatus(DEAD_RUBBER).filter((s) => s.participantId)).toHaveLength(1);
});

it('closes the rematch when the second path exits and seats the lone champion on correction', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 8, drawId }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 7000529,
    setState: true,
  });
  const win = { winningSide: 1 } as const;
  const exit = { matchUpStatus: DOUBLE_WALKOVER } as const;
  for (let position = 1; position <= 4; position++)
    play(match('Main', 1, position).matchUpId, position === 3 ? exit : win);
  play(match('Main', 2).matchUpId, win);
  const untouched = structuredClone(match('Decider', 1));
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(match('Main', 3).matchUpId, exit);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Backdraw', 4).matchUpStatus).toBe(BYE);
  expect(match('Main', 4).matchUpStatus).toBe(WALKOVER);
  expect(match('Main', 4)).not.toHaveProperty('winningSide');
  expect(deciderStatus(TO_BE_PLAYED).some((side) => side.bye || side.participantId)).toBe(false);
  expect(match('Decider', 1)).toStrictEqual(untouched);
  play(match('Backdraw', 1, 2).matchUpId, win);
  play(match('Backdraw', 2).matchUpId, win);
  expect(match('Decider', 1)).toStrictEqual(untouched);
  const donor = match('Backdraw', 3).matchUpId;
  const pending = structuredClone(storedRecord());
  play(donor, exit);
  expect(recorder).not.toHaveBeenCalled();
  const final = match('Main', 4);
  expect(final.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(final.drawPositions?.filter(Boolean) ?? []).toEqual([]);
  const empty = deciderStatus(DEAD_RUBBER);
  expect(empty.some((s) => s.bye || s.participantId)).toBe(false);
  expect(empty).toHaveLength(2);
  play(donor, { ...win, matchUpStatus: WALKOVER });
  expect(recorder).not.toHaveBeenCalled();
  const champion = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((m) => m.matchUpId === donor)!
    .sides!.find((s) => s.sideNumber === 1)!.participantId;
  expect(champion).toBeDefined();
  const seated = deciderStatus(DEAD_RUBBER);
  expect(seated.map((s) => s.participantId)).toEqual([champion, undefined]);
  expect(seated.some((s) => s.bye)).toBe(false);
  expect(match('Decider', 1)).not.toHaveProperty('sideExitProvenance');

  // Enter the same walkover directly while the other path is open.
  // The champion must take the same seat without a provisional BYE.
  expect(engine.setState(pending, false).success).toBe(true);
  play(donor, { ...win, matchUpStatus: WALKOVER });
  expect(recorder).not.toHaveBeenCalled();
  const direct = deciderStatus(DEAD_RUBBER);
  expect(direct.map((s) => s.participantId)).toEqual([champion, undefined]);
  expect(direct.some((s) => s.bye)).toBe(false);
  expect(match('Decider', 1)).not.toHaveProperty('sideExitProvenance');
});

it('when both branches exit in the same call, the provisional Decider BYE never takes a seat', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 2, drawId }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 1,
    setState: true,
  });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(match('Main', 3).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, false);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Main', 4).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(deciderStatus(DEAD_RUBBER).some((side) => side.bye)).toBe(false);
  const draw = storedRecord().events![0].drawDefinitions![0];
  const decider = draw.structures!.find((s) => s.structureName === 'Decider')!;
  expect('positionAssignments' in decider && decider.positionAssignments).toStrictEqual([
    { drawPosition: 1 },
    { drawPosition: 2 },
  ]);
});

it('reopening the final leaves its unplayed Decider without a score', () => {
  prepare();
  play(match('Main', 3).matchUpId, { winningSide: 1 });
  const donor = match('Backdraw', 4).matchUpId;
  play(donor, { matchUpStatus: DOUBLE_WALKOVER }, false);
  deciderStatus(DEAD_RUBBER);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(donor, { winningSide: 1 }, false);
  expect(recorder).not.toHaveBeenCalled();
  const final = match('Main', 4);
  expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(final.drawPositions).toHaveLength(2);
  expect(final.sideExitProvenance).toBeUndefined();
  deciderStatus(TO_BE_PLAYED);
});

it('reconciling a semifinal correction never resets a score on the unplayed Decider', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5, drawId }],
    policyDefinitions: POLICY_OFF,
    nonRandom: 20622028,
    setState: true,
  });
  const semifinal = match('Main', 2).matchUpId;
  play(semifinal, { matchUpStatus: DEFAULTED, winningSide: 1 });
  play(match('Main', 1, 3).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  play(match('Main', 3).matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 });
  deciderStatus(DEAD_RUBBER);
  play(semifinal, { winningSide: 1 });
  deciderStatus(TO_BE_PLAYED);
});

it('takes back the opponent’s two automatic advances but keeps the unrelated default', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  const donor = match('Main', 1, 3).matchUpId;
  play(match('Main', 1, 1).matchUpId, { winningSide: 1 });
  play(match('Main', 1, 2).matchUpId, { winningSide: 2 });
  play(match('Main', 1, 4).matchUpId, { winningSide: 2 });
  const other = match('Main', 2).matchUpId;
  play(other, { winningSide: 1, matchUpStatus: DEFAULTED });
  play(donor, { winningSide: 2, matchUpStatus: WALKOVER });
  expect(match('Backdraw', 3).drawPositions).toEqual([5]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(donor, { winningSide: 1 }, false);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Backdraw', 1).matchUpStatus).toBe(TO_BE_PLAYED);
  const waiting = match('Backdraw', 2);
  expect(waiting.matchUpStatus).toBe(DEFAULTED);
  expect(waiting.drawPositions).toEqual([2]);
  expect(Object.hasOwn(waiting, 'winningSide')).toBe(false);
  expect(Object.values(waiting.sideExitProvenance!)).toEqual([expect.objectContaining({ sourceMatchUpId: other })]);
  expect(match('Backdraw', 3).drawPositions).toEqual([]);
});

it('repeating an awarded result preserves its incoming receipt even with propagation off', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 1, 1).matchUpId, { winningSide: 1 });
  play(match('Main', 1, 2).matchUpId, { winningSide: 1, matchUpStatus: WALKOVER });
  const award = match('Backdraw', 1, 2);
  const receipt = structuredClone(award.sideExitProvenance);
  expect(receipt).toBeDefined();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(award.matchUpId, { winningSide: 1, matchUpStatus: WALKOVER }, false);
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Backdraw', 1, 2).sideExitProvenance).toStrictEqual(receipt);
});

it('withdraws both final arrivals before a correction leaves a lone champion', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 4, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 2).matchUpId, { winningSide: 2, matchUpStatus: DEFAULTED });
  play(match('Main', 2, 2).matchUpId, { winningSide: 1, matchUpStatus: WALKOVER });
  const donor = match('Main', 3).matchUpId;
  play(donor, { winningSide: 1 });
  expect(match('Main', 4).drawPositions).toHaveLength(2);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(donor, { winningSide: 1, matchUpStatus: DEFAULTED });
  expect(recorder).not.toHaveBeenCalled();
  expect(match('Backdraw', 4).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(match('Main', 4).drawPositions).toHaveLength(1);
  const seated = deciderStatus(DEAD_RUBBER);
  expect(seated.filter((s) => s.participantId)).toHaveLength(1);
  expect(seated.some((s) => s.bye)).toBe(false);
});

function waitingForBackdraw() {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 4, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 2).matchUpId, { winningSide: 2 });
  play(match('Main', 2, 2).matchUpId, { winningSide: 1 });
  const before = structuredClone(match('Decider', 1));
  play(match('Main', 3).matchUpId, { matchUpStatus: DOUBLE_DEFAULT });
  expect(match('Decider', 1)).toStrictEqual(before);
  expect(deciderStatus(TO_BE_PLAYED).some((s) => s.participantId || s.bye)).toBe(false);
  expect(match('Backdraw', 4).matchUpStatus).toBe(BYE);
  return match('Backdraw', 3).matchUpId;
}

it('seats just the returning champion on first arrival and after a Backdraw correction', () => {
  const donor = waitingForBackdraw();
  const sides = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((m) => m.matchUpId === donor)!.sides!;
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  for (const winningSide of [2, 1] as const) {
    const champion = sides.find((s) => s.sideNumber === winningSide)!.participantId;
    expect(champion).toBeDefined();
    play(donor, { winningSide });
    expect(recorder).not.toHaveBeenCalled();
    const seats = deciderStatus(DEAD_RUBBER);
    expect(seats.map((s) => s.participantId)).toStrictEqual([champion, undefined]);
    expect(seats.some((s) => s.bye)).toBe(false);
    expect(match('Decider', 1)).not.toHaveProperty('sideExitProvenance');
  }
});

it('keeps the standing Decider BYE when a Backdraw correction changes the champion', () => {
  const donor = waitingForBackdraw();
  // A record saved before the first arrival can already hold the propagated BYE.
  const structure = storedRecord().events![0].drawDefinitions![0].structures!.find(
    (s) => s.structureName === 'Decider',
  )!;
  match('Decider', 1).matchUpStatus = BYE;
  Object.assign(positionAssignmentsOf(structure)![0], { bye: true, byeFromPropagation: true });
  expect(engine.setState(structuredClone(storedRecord()), false).success).toBe(true);
  play(donor, { winningSide: 2 });
  const before = deciderStatus(BYE);
  const held = before.find((s) => s.bye)?.drawPosition;
  expect(held).toBeDefined();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(donor, { winningSide: 1 });
  expect(recorder).not.toHaveBeenCalled();
  const after = deciderStatus(BYE);
  expect(after.find((s) => s.bye)?.drawPosition).toEqual(held);
  expect(after.find((s) => s.participantId)?.participantId).not.toBe(
    before.find((s) => s.participantId)?.participantId,
  );
});

it('resets played points when a retirement becomes an uncarried walkover', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 1, 3).matchUpId, { winningSide: 1, matchUpStatus: WALKOVER });
  const matchUpId = match('Main', 1, 4).matchUpId;
  const score = { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' };
  expect(
    engine.setMatchUpStatus({
      drawId,
      matchUpId,
      outcome: { winningSide: 1, matchUpStatus: RETIRED, score },
      propagateExitStatus: false,
    }).success,
  ).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Main', 1, 4).score?.scoreStringSide1).toBe('6-3');
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(matchUpId, { winningSide: 1, matchUpStatus: WALKOVER }, false);
  expect(recorder).not.toHaveBeenCalled();
  expect(Object.hasOwn(match('Main', 1, 4), 'score')).toBe(false);
  expect(match('Backdraw', 1).matchUpStatus).toBe(WALKOVER);
});

it.each([1, 2] as const)('omits inherited empty keys on the final and its Decider when side %i wins', (winningSide) => {
  prepare();
  play(match('Main', 3).matchUpId, { winningSide: 1 });
  play(match('Backdraw', 4).matchUpId, { winningSide: 1 });
  const final = match('Main', 4);
  const decider = match('Decider', 1);
  const shared = { scoreStringSide1: '', scoreStringSide2: '', sets: undefined };
  for (const target of [final, decider]) {
    // a record written before 8.0.0: a call refuses `matchUpStatusCodes`, send `sideStatusCodes` or `matchUpStatusCode`
    Object.assign(target, { matchUpFormat: undefined, winningSide: undefined, matchUpStatusCodes: [], score: shared });
  }
  if (winningSide === 2) Object.assign(decider, { score: undefined });
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(final.matchUpId, { winningSide, matchUpStatus: WALKOVER });
  expect(recorder).not.toHaveBeenCalled();
  for (const target of [match('Main', 4), match('Decider', 1)]) {
    expect(Object.hasOwn(target, 'matchUpFormat')).toBe(false);
    expect(Object.hasOwn(target, 'matchUpStatusCodes')).toBe(false);
    expect(Object.hasOwn(target, 'score')).toBe(false);
  }
  expect(Object.hasOwn(match('Decider', 1), 'winningSide')).toBe(false);
  expect(match('Main', 4).winningSide).toBe(winningSide);
  expect(Object.hasOwn(shared, 'sets')).toBe(true);
});

const walkover = { winningSide: 1, matchUpStatus: WALKOVER } as const;

function enterProducer(carry: boolean) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 1, 1).matchUpId, { winningSide: 1 });
  const matchUpId = match('Main', 1, 2).matchUpId;
  play(matchUpId, walkover, carry);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(carry ? WALKOVER : TO_BE_PLAYED);
  return matchUpId;
}

it.each([true, false])('a resave without a flag preserves the producer’s choice of %s', (carry) => {
  const matchUpId = enterProducer(carry);
  const receipt = structuredClone(match('Backdraw', 1, 2).sideExitProvenance);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: walkover }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(carry ? WALKOVER : TO_BE_PLAYED);
  expect(match('Backdraw', 1, 2).sideExitProvenance).toStrictEqual(receipt);
  expect(recorder).not.toHaveBeenCalled();
});

it('explicit false withdraws the carried walkover when its award has not been played on', () => {
  const id = enterProducer(true);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(id, walkover, false);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(match('Backdraw', 1, 2).sideExitProvenance).toBeUndefined();
  expect(match('Backdraw', 2, 2).drawPositions?.filter(Boolean)).toEqual([3]);
  expect(recorder).not.toHaveBeenCalled();
});

it('explicit true carries an earlier uncarried walkover and advances the opponent', () => {
  const id = enterProducer(false);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(id, walkover, true);
  const award = match('Backdraw', 1, 2);
  expect(award.matchUpStatus).toBe(WALKOVER);
  expect(award.winningSide).toBeDefined();
  expect(Object.values(award.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: id, matchUpStatus: WALKOVER }),
  );
  expect(match('Backdraw', 2, 2).drawPositions?.filter(Boolean)).toEqual([3, 6]);
  expect(recorder).not.toHaveBeenCalled();
});

it('refuses to withdraw a carried exit once the awardee has played on', () => {
  const matchUpId = enterProducer(true);
  play(match('Main', 1, 3).matchUpId, { winningSide: 1 });
  play(match('Main', 1, 4).matchUpId, { winningSide: 1 });
  play(match('Main', 2, 2).matchUpId, { winningSide: 1 });
  play(match('Backdraw', 2, 2).matchUpId, { winningSide: 1 });
  const before = structuredClone(storedRecord());
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: walkover, propagateExitStatus: false });
  expect(result.error?.code).toBe('ERR_UNCHANGED_CANNOT_CHANGE_OUTCOME');
  expect(storedRecord()).toStrictEqual(before);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(recorder).not.toHaveBeenCalled();
});

it('with two carried exits a re-save retains both unless the producer explicitly withdraws its own', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  const other = match('Main', 1, 1).matchUpId;
  const matchUpId = match('Main', 1, 2).matchUpId;
  play(other, walkover);
  play(matchUpId, walkover);
  const receipt = structuredClone(match('Backdraw', 1, 2).sideExitProvenance);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome: walkover }).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(match('Backdraw', 1, 2).sideExitProvenance).toStrictEqual(receipt);
  play(matchUpId, walkover, false);
  const kept = match('Backdraw', 1, 2);
  expect(kept.matchUpStatus).toBe(WALKOVER);
  expect(kept.winningSide).toBeDefined();
  expect(Object.values(kept.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: other, matchUpStatus: WALKOVER }),
  );
  expect(Object.values(kept.sideExitProvenance ?? {})).not.toContainEqual(
    expect.objectContaining({ sourceMatchUpId: matchUpId, matchUpStatus: WALKOVER }),
  );
});

it.each([1, 2] as const)(
  'changing the carry through a BYE for winner %i reopens the final and releases both Decider seats',
  (winningSide) => {
    const result = { winningSide, matchUpStatus: WALKOVER } as const;
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 2, drawId }],
      nonRandom: 7001,
      setState: true,
    });
    const id = match('Main', 3).matchUpId;
    play(id, result);
    expect(match('Main', 4).matchUpStatus).toBe(WALKOVER);
    expect(match('Decider', 1).matchUpStatus).toBe(DEAD_RUBBER);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    play(id, result, false);
    expect(match('Backdraw', 4).matchUpStatus).toBe(BYE);
    expect(match('Backdraw', 4).sideExitProvenance).toBeUndefined();
    expect(match('Main', 4).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(match('Main', 4).sideExitProvenance).toBeUndefined();
    expect(deciderStatus(TO_BE_PLAYED).filter((s) => s.participantId)).toHaveLength(0);
    expect(recorder).not.toHaveBeenCalled();
    play(id, result, true);
    expect(match('Main', 4).matchUpStatus).toBe(WALKOVER);
    deciderStatus(DEAD_RUBBER);
    expect(recorder).not.toHaveBeenCalled();
  },
);

it('the producer’s winner can play on without locking the other path', () => {
  const id = enterProducer(true);
  play(match('Main', 2).matchUpId, { winningSide: 1 });
  const result = structuredClone(match('Main', 2));
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(id, walkover, false);
  expect(match('Main', 2)).toStrictEqual(result);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(recorder).not.toHaveBeenCalled();
});

it('retains the retirement score while changing only its carried walkover', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: DOUBLE_ELIMINATION, drawSize: 8, drawId }],
    nonRandom: 7001,
    setState: true,
  });
  play(match('Main', 1, 1).matchUpId, { winningSide: 1 });
  const matchUpId = match('Main', 1, 2).matchUpId;
  const score = { sets: [{ side1Score: 6, side2Score: 3 }], scoreStringSide1: '6-3', scoreStringSide2: '3-6' };
  const outcome = { matchUpStatus: RETIRED, winningSide: 1, score } as const;
  function save(options: { propagateExitStatus?: boolean; propagateRetirementAsExit?: boolean }) {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, ...options }).success).toBe(true);
    expect(drawInvariants(storedRecord())).toEqual([]);
    expect(match('Main', 1, 2).score?.scoreStringSide1).toBe('6-3');
  }
  const carry = { propagateExitStatus: true, propagateRetirementAsExit: true };
  save(carry);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(WALKOVER);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  save({});
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(WALKOVER);
  save({ propagateExitStatus: false });
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(TO_BE_PLAYED);
  save(carry);
  expect(match('Backdraw', 1, 2).matchUpStatus).toBe(WALKOVER);
  expect(recorder).not.toHaveBeenCalled();
});
