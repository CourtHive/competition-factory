import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import { POLICY_OFF } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import * as awards from '@Mutate/matchUps/outcome/plan/awardedWinner';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS } from '@Constants/drawDefinitionConstants';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'double-exit-winner';

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function match(name: string, round: number, position: number) {
  const draw = storedRecord().events![0].drawDefinitions![0];
  const structure = draw.structures!.find((s) => s.structureName === name)!;
  return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function enter(matchUpId: string, outcome: object, propagateExitStatus = true) {
  const before = structuredClone(storedRecord());
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus }).success).toBe(true);
  expect(drawInvariants(storedRecord(), before)).toEqual([]);
}

it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER])('replaces both feeds of %s and preserves the other exit', (status) => {
  const config = { drawType: COMPASS, drawSize: 32, participantsCount: 30, seed: 20694910, propagateExitStatus: true };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  enter(match('East', 1, 14).matchUpId, { winningSide: 1, matchUpStatus: WALKOVER });
  const held = structuredClone(match('West', 1, 7));
  const source = match('East', 1, 8).matchUpId;
  enter(source, { matchUpStatus: status });
  const pending = status === DOUBLE_DEFAULT ? DEFAULTED : WALKOVER;
  expect(match('East', 2, 4).matchUpStatus).toBe(pending);
  expect(match('West', 1, 4).matchUpStatus).toBe(pending);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  enter(source, { winningSide: 2 });
  expect(match('East', 1, 8)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
  expect(match('East', 2, 4)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [16] });
  expect(match('West', 1, 4).matchUpStatus).toBe(TO_BE_PLAYED);
  for (const target of [match('East', 2, 4), match('West', 1, 4)]) {
    expect(target).not.toHaveProperty('sideExitProvenance');
    expect(target).not.toHaveProperty('score');
    expect(target).not.toHaveProperty('winningSide');
  }
  expect(match('West', 1, 7)).toStrictEqual(held);
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
});

it('keeps the opposite walkover as a real loser arrives through a bye', () => {
  const config = { drawType: COMPASS, drawSize: 16, participantsCount: 13, seed: 20964176, propagateExitStatus: false };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const source = match('East', 1, 5).matchUpId;
  const other = match('East', 1, 7).matchUpId;
  enter(source, { matchUpStatus: DOUBLE_WALKOVER }, false);
  enter(other, { matchUpStatus: DOUBLE_WALKOVER }, false);
  expect(match('West', 2, 2).matchUpStatus).toBe(DOUBLE_WALKOVER);
  const held = structuredClone(match('East', 2, 4));
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  enter(source, { winningSide: 1 }, false);
  expect(match('East', 2, 3)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [9, 12] });
  expect(match('East', 3, 2).drawPositions).toEqual([16]);
  expect(match('East', 2, 4)).toStrictEqual(held);
  const award = match('West', 2, 2);
  expect(award).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [5, 7], winningSide: 1 });
  const sources = Object.values(award.sideExitProvenance ?? {}).map((entry) => entry.sourceMatchUpId);
  expect(sources).toContain(other);
  expect(sources).not.toContain(source);
  expect(match('West', 3, 1)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [5] });
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();
});

it('keeps the loser bye owed by an independent pending exit', () => {
  const config = { drawType: COMPASS, drawSize: 16, participantsCount: 14, seed: 20586104, propagateExitStatus: true };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const source = match('East', 1, 6).matchUpId;
  enter(match('East', 1, 5).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(source, { matchUpStatus: DOUBLE_WALKOVER });
  enter(match('East', 1, 7).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(match('East', 2, 4).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  const byes = () =>
    positionAssignmentsOf(
      storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === 'Northwest'),
    );
  const saved = structuredClone(byes());
  expect(saved).toContainEqual(expect.objectContaining({ drawPosition: 2, bye: true, byeFromPropagation: true }));
  const whole = vi.spyOn(recording, 'recordWholeCall');
  enter(source, { matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(match('North', 1, 2).matchUpStatus).toBe(WALKOVER);
  expect(match('North', 1, 2)).not.toHaveProperty('winningSide');
  expect(byes()).toStrictEqual(saved);
  expect(whole).not.toHaveBeenCalled();
});

it('does not cancel the opposing carry when the new winner declines propagation', () => {
  const config = { drawType: COMPASS, drawSize: 32, participantsCount: 32, seed: 17342, propagateExitStatus: true };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  const source = match('East', 1, 10).matchUpId;
  enter(match('East', 1, 9).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
  enter(source, { matchUpStatus: DOUBLE_DEFAULT });
  expect(match('West', 1, 5).matchUpStatus).toBe(DOUBLE_DEFAULT);
  const whole = vi.spyOn(recording, 'recordWholeCall');
  enter(source, { winningSide: 1 }, false);
  expect(match('West', 1, 5)).toMatchObject({ winningSide: 2, matchUpStatus: DEFAULTED });
  const pending = match('South', 1, 3);
  expect(pending.matchUpStatus).toBe(DEFAULTED);
  expect(pending).not.toHaveProperty('winningSide');
  expect(Object.values(pending.sideExitProvenance ?? {})).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: match('West', 1, 5).matchUpId, matchUpStatus: DEFAULTED }),
  );
  expect(whole).not.toHaveBeenCalled();
});

it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT])('leaves a fresh %s and its winner correction unscored', (status) => {
  const config = {
    drawType: FIRST_MATCH_LOSER_CONSOLATION,
    propagateExitStatus: true,
    participantsCount: 15,
    drawSize: 16,
    seed: 20806518,
  };
  expect(prepareDraw(config, drawId, POLICY_OFF)).toBe(true);
  enter(match('Main', 1, 7).matchUpId, { winningSide: 1 });
  enter(match('Main', 1, 2).matchUpId, { winningSide: 1 });
  enter(match('Main', 2, 1).matchUpId, { winningSide: 2 });
  const source = () => match('Main', 1, 3);
  expect(source().matchUpStatus).toBe(TO_BE_PLAYED);
  expect(source()).not.toHaveProperty('score');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  enter(source().matchUpId, { matchUpStatus: status });
  expect(source()).toMatchObject({ matchUpStatus: status, drawPositions: [5, 6] });
  expect(source()).not.toHaveProperty('winningSide');
  expect(source()).not.toHaveProperty('score');
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();

  enter(match('Consolation', 2, 1).matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  enter(match('Main', 1, 8).matchUpId, { winningSide: 2 });
  enter(match('Main', 1, 7).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 });
  whole.mockClear();
  writer.mockClear();
  enter(source().matchUpId, { winningSide: 2 });
  expect(source()).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2, drawPositions: [5, 6] });
  expect(source()).not.toHaveProperty('score');
  expect(whole).not.toHaveBeenCalled();
  expect(writer).not.toHaveBeenCalled();

  const onward = match('Main', 2, 2);
  const consolation = match('Consolation', 1, 2);
  expect(onward.drawPositions).toStrictEqual([6]);
  expect(consolation.drawPositions).toStrictEqual([7, 8]);
  for (const receiver of [onward, consolation]) {
    expect(receiver.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(receiver).not.toHaveProperty('score');
    expect(receiver).not.toHaveProperty('winningSide');
    expect(receiver).not.toHaveProperty('sideExitProvenance');
  }
  const seats = (name: string) =>
    positionAssignmentsOf(
      storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name)!,
    )!;
  const loser = seats('Main').find((a) => a.drawPosition === 5)!.participantId;
  expect(loser).toBeDefined();
  const fed = seats('Consolation').find((a) => a.drawPosition === 7)!;
  expect(fed.participantId).toBe(loser);
  expect(fed.bye || fed.byeFromPropagation).toBeFalsy();
});

it.each([
  { drawType: COMPASS, home: 'East', linked: 'West', position: 1, propagateBye: true },
  { drawType: FEED_IN_CHAMPIONSHIP, home: 'Main', linked: 'Consolation', position: 8, propagateBye: false },
])(
  'replaces both $drawType claims and preserves the other walkover',
  ({ drawType, home, linked, position, propagateBye }) => {
    const config = { drawType, drawSize: 16, participantsCount: 16, seed: 17, propagateExitStatus: true };
    expect(prepareDraw(config, drawId, propagateBye ? undefined : POLICY_OFF)).toBe(true);
    function seat(name: string, drawPosition: number) {
      const structure = storedRecord().events![0].drawDefinitions![0].structures!.find(
        (s) => s.structureName === name,
      )!;
      return positionAssignmentsOf(structure)!.find((a) => a.drawPosition === drawPosition)!;
    }
    const source = match(home, 1, 1).matchUpId;
    const other = match(home, 1, 2).matchUpId;
    enter(other, { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(source, { matchUpStatus: DOUBLE_WALKOVER });
    const target = () => match(linked, 1, 1);
    const receipts = () => Object.values(target().sideExitProvenance ?? {});
    const held = structuredClone(receipts().find((r) => r.sourceMatchUpId === other));
    expect(held).toBeDefined();
    expect(target().matchUpStatus).toBe(propagateBye ? BYE : DOUBLE_WALKOVER);
    expect(receipts().some((r) => r.sourceMatchUpId === source)).toBe(!propagateBye);
    if (propagateBye) expect(seat(linked, position)).toMatchObject({ bye: true, byeFromPropagation: true });
    expect(match(home, 2, 1)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [3] });
    expect(match(home, 3, 1).drawPositions).toEqual([3]);

    const proof = vi.spyOn(awards, 'liveWinnerAward');
    const whole = vi.spyOn(recording, 'recordWholeCall');
    const writer = vi.spyOn(stateWriter, 'setMatchUpState');
    enter(source, { winningSide: 2 });
    if (propagateBye) expect(proof.mock.results.some((r) => r.type === 'return' && r.value)).toBe(true);
    expect(whole).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
    expect(match(home, 1, 1)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 2 });
    expect(match(home, 1, 1)).not.toHaveProperty('score');
    expect(match(home, 2, 1)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [2, 3] });
    expect(match(home, 2, 1)).not.toHaveProperty('winningSide');
    expect(match(home, 2, 1)).not.toHaveProperty('sideExitProvenance');
    expect(match(home, 3, 1).drawPositions).toEqual([]);
    expect(target()).toMatchObject({
      matchUpStatus: WALKOVER,
      winningSide: 1,
      drawPositions: [position, position + 1],
    });
    expect(seat(home, 1).participantId).toBeDefined();
    expect(seat(linked, position).participantId).toBe(seat(home, 1).participantId);
    expect(seat(linked, position).bye || seat(linked, position).byeFromPropagation).toBeFalsy();
    expect(receipts()).toStrictEqual([held]);
  },
);
