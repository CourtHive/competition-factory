import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { COMPLETED, DEFAULTED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { INCOMPATIBLE_MATCHUP_STATUS, PROPAGATED_EXITS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

const drawId = 'clear-carried-exit';
const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const played = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: { sets: [1, 2].map((setNumber) => ({ setNumber, side1Score: 6, side2Score: 3, winningSide: 1 })) },
};

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

const draw = () => storedRecord().events![0].drawDefinitions![0];
const match = (name: string, roundNumber: number, roundPosition: number) => {
  const structure = draw().structures!.find((s) => s.structureName === name);
  return defined(
    matchUpsOf(structure)?.find((m) => m.roundNumber === roundNumber && m.roundPosition === roundPosition),
    `${name} ${roundNumber}/${roundPosition}`,
  );
};
function occupants(name: string, round: number, position: number) {
  const structure = draw().structures!.find((s) => s.structureName === name);
  const seats = match(name, round, position).drawPositions;
  return (positionAssignmentsOf(structure) ?? [])
    .filter((a) => seats?.includes(a.drawPosition) && a.participantId)
    .map((a) => a.participantId);
}

const east = (position: number) => match('East', 1, position).matchUpId;
const enter = (matchUpId: string, outcome: object) =>
  engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
const clearAction = (matchUpId: string) =>
  engine.matchUpActions({ drawId, matchUpId }).validActions?.find((action) => action.type === CLEAR_SCORE);

function prepare(status: typeof WALKOVER | typeof DEFAULTED) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: COMPASS, drawSize: 8 }],
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
  expect(enter(east(1), { matchUpStatus: status, winningSide: 1 }).success).toBe(true);
  expect(enter(east(2), played).success).toBe(true);
  expect(match('West', 1, 1).winningSide).toBeDefined();
  expect(match('South', 1, 1).winningSide).toBeUndefined();
  expect(match('South', 1, 1).sideExitProvenance).toBeDefined();
}

function watch(legacy: boolean) {
  const live = draw();
  const state = vi.spyOn(writer, 'setMatchUpState');
  if (legacy) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  return (refused = false) => {
    // A refusal in the previous writer's rehearsal never reaches the live draw.
    if (legacy) expect(state).toHaveBeenCalled();
    expect(state.mock.calls.some(([args]) => args.drawDefinition === live)).toBe(legacy && !refused);
  };
}

describe.each([false, true])('clear a carried exit, force the previous writer %s', (legacy) => {
  it.each([WALKOVER, DEFAULTED] as const)('withdraws %s through West and South in source order', (status) => {
    prepare(status);
    const origin = east(1);
    const independent = east(2);
    const arrival = structuredClone(match('East', 1, 2));
    const [, loser] = occupants('East', 1, 2);
    expect(loser).toBeDefined();
    expect(occupants('West', 1, 1)).toContain(loser);
    const before = structuredClone(draw());
    expect(clearAction(independent)).toBeUndefined();
    expect(enter(independent, clear).error).toEqual(PROPAGATED_EXITS_DOWNSTREAM);
    expect(draw()).toStrictEqual(before);
    expect(clearAction(match('West', 1, 1).matchUpId)).toBeUndefined();
    expect(clearAction(origin)).toBeDefined();
    const check = watch(legacy);
    expect(enter(origin, clear).success).toBe(true);
    check();
    expect(match('East', 1, 2)).toStrictEqual(arrival);
    for (const target of [match('East', 1, 1), match('West', 1, 1), match('South', 1, 1)]) {
      expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(target.winningSide).toBeUndefined();
      expect(target.sideExitProvenance).toBeUndefined();
    }
    expect(occupants('West', 1, 1)).toEqual([loser]);
    expect(occupants('West', 2, 1)).toEqual([]);
    expect(occupants('South', 1, 1)).toEqual([]);
    expect(clearAction(independent)).toBeDefined();
    expect(enter(independent, clear).success).toBe(true);
    expect(occupants('West', 1, 1)).toEqual([]);
  });

  it.each([COMPLETED, IN_PROGRESS] as const)('protects a %s match below the West award', (status) => {
    prepare(WALKOVER);
    for (const id of [east(3), east(4), match('West', 1, 2).matchUpId]) expect(enter(id, played).success).toBe(true);
    const downstream = match('West', 2, 1).matchUpId;
    const live = { matchUpStatus: IN_PROGRESS, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] } };
    expect(enter(downstream, status === COMPLETED ? played : live).success).toBe(true);
    expect(match('West', 2, 1).matchUpStatus).toBe(status);
    const origin = east(1);
    const before = structuredClone(storedRecord());
    expect(clearAction(origin)).toBeUndefined();
    const check = watch(legacy);
    expect(enter(origin, clear).error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
    check(true);
    expect(storedRecord()).toStrictEqual(before);
    expect(clearAction(downstream)).toBeDefined();
    expect(enter(downstream, clear).success).toBe(true);
    expect(clearAction(origin)).toBeDefined();
    expect(enter(origin, clear).success).toBe(true);
  });
});
