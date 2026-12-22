import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { drawInvariants } from '@Tests/testHarness/outcome/drawInvariants';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import {
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'standing-corrections';
const clear = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } };
const walkover = { matchUpStatus: DOUBLE_WALKOVER };
const doubleDefault = { matchUpStatus: DOUBLE_DEFAULT };

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
});

function setup(
  drawType: string,
  seed: number,
  drawSize: number,
  participantsCount: number,
  doubleExitPropagateBye = false,
) {
  setClock('2026-10-24T00:00:00.000Z');
  const policy = { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye } };
  expect(prepareDraw({ drawType, drawSize, participantsCount, seed, propagateExitStatus: true }, drawId, policy)).toBe(
    true,
  );
  expect(drawInvariants(storedRecord())).toEqual([]);
}

function at(name: string, round: number, position: number, saved = storedRecord()) {
  const structure = saved.events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  return matchUpsOf(structure)!.find((m) => m.roundNumber === round && m.roundPosition === position)!;
}

function enter(round: number, position: number, outcome: object, propagateExitStatus = true, name = 'Main') {
  const before = structuredClone(storedRecord());
  const matchUpId = at(name, round, position).matchUpId;
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus }).success).toBe(true);
  expect(drawInvariants(storedRecord(), before)).toEqual([]);
}

function nativeCorrection() {
  setClock('2026-10-27T12:00:00.000Z');
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');
  const whole = vi.spyOn(recording, 'recordWholeCall');
  return () => {
    expect(writer).not.toHaveBeenCalled();
    expect(whole).not.toHaveBeenCalled();
  };
}

// The pending exit in Backdraw 3/1 belongs to the other half of the bracket.
it('retracts the backdraw advance up to an independent exit', () => {
  setup(DOUBLE_ELIMINATION, 20123790, 16, 15);
  enter(1, 6, walkover);
  enter(1, 7, doubleDefault);
  enter(1, 3, { matchUpStatus: DEFAULTED, winningSide: 1 });
  enter(1, 2, { winningSide: 1 });
  enter(1, 4, doubleDefault);
  enter(1, 5, walkover);
  enter(1, 8, { winningSide: 2 });
  const saved = structuredClone(storedRecord());
  const feeder = at('Backdraw', 1, 1, saved);
  expect(feeder.winnerMatchUpId).toBe(at('Backdraw', 2, 1).matchUpId);
  expect(engine.setState(saved, false).success).toBe(true);
  expect(drawInvariants(storedRecord())).toEqual([]);
  expect(at('Backdraw', 2, 1).drawPositions).toEqual([4, 9]);
  const pending = structuredClone(at('Backdraw', 3, 1));
  expect(pending.matchUpStatus).toBe(WALKOVER);
  const native = nativeCorrection();
  enter(1, 7, clear);
  expect(at('Backdraw', 1, 1).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(at('Backdraw', 2, 1).drawPositions).toEqual([4]);
  expect(at('Backdraw', 3, 1)).toStrictEqual(pending);
  expect(at('Main', 3, 2)).not.toHaveProperty('winningSide');
  expect(at('Main', 4, 1).drawPositions).toEqual([]);
  native();
});

it.each([1, 2])('takes both finalists back when the winner on side %i is cleared', (winningSide) => {
  setup(DOUBLE_ELIMINATION, 1, 8, 2);
  enter(3, 1, { winningSide }, false);
  expect(at('Main', 4, 1).drawPositions).toHaveLength(2);
  const native = nativeCorrection();
  enter(3, 1, clear, false);
  const final = at('Main', 4, 1);
  expect(final.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(final.drawPositions).toEqual([]);
  expect(final).not.toHaveProperty('winningSide');
  const decider = at('Decider', 1, 1);
  expect(final.winnerMatchUpId).toBe(decider.matchUpId);
  expect(final.loserMatchUpId).toBe(decider.matchUpId);
  expect(decider.matchUpStatus).toBe(TO_BE_PLAYED);
  expect(decider).not.toHaveProperty('winningSide');
  expect(decider).not.toHaveProperty('score');
  native();
});

it('places a lone champion in a fresh Decider after the old loser leaves the Backdraw', () => {
  setup(DOUBLE_ELIMINATION, 9100184, 8, 8, true);
  enter(1, 1, walkover);
  enter(1, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(1, 3, { matchUpStatus: WALKOVER, winningSide: 2 });
  enter(1, 4, { winningSide: 1 });
  enter(2, 2, doubleDefault);
  expect(at('Main', 4, 1).drawPositions).toEqual([4, 8]);
  const native = nativeCorrection();
  enter(1, 2, walkover);
  const structures = storedRecord().events![0].drawDefinitions![0].structures!;
  const seats = (name: string) => positionAssignmentsOf(structures.find((s) => s.structureName === name)!)!;
  const champion = seats('Main').find((a) => a.drawPosition === 8)?.participantId;
  expect(champion).toBeDefined();
  expect(at('Main', 4, 1).drawPositions).toEqual([8]);
  expect(at('Decider', 1, 1).matchUpStatus).toBe(DEAD_RUBBER);
  expect(seats('Decider').map((a) => a.participantId)).toEqual([champion, undefined]);
  expect(seats('Decider').some((a) => a.bye)).toBe(false);
  native();
});
