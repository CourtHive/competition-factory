import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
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

it('keeps the Decider BYE reserved when the other path exits and is corrected', () => {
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
  play(match('Main', 3).matchUpId, exit);
  play(match('Backdraw', 1, 2).matchUpId, win);
  play(match('Backdraw', 2).matchUpId, win);
  const donor = match('Backdraw', 3).matchUpId;
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  play(donor, exit);
  expect(recorder).not.toHaveBeenCalled();
  expect(deciderStatus(BYE).filter((s) => s.bye)).toHaveLength(1);
  const reserved = deciderStatus(BYE).findIndex((s) => s.bye);
  play(donor, { ...win, matchUpStatus: WALKOVER });
  const decider = match('Decider', 1);
  expect(decider.matchUpStatus).toBe(BYE);
  const contextual = engine
    .allDrawMatchUps({ drawId, inContext: true })
    .matchUps!.find((m) => m.matchUpId === decider.matchUpId)!;
  expect(contextual.sides![reserved].bye).toBe(true);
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
  expect(deciderStatus(WALKOVER).some((side) => side.bye)).toBe(false);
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
  play(donor, { winningSide: 1 }, false);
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
