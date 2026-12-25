import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as writer from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { isClearOutcome } from '@Query/matchUp/isClearOutcome';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { expectBlockedClear } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { INCOMPATIBLE_MATCHUP_STATUS, INVALID_VALUES, NO_VALID_ACTIONS } from '@Constants/errorConditionConstants';
import { COMPLETED, DEFAULTED, IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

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

const clearInputs: [string, Pick<MatchUpOutcome, 'score' | 'winningSide'>][] = [
  ['no score', {}],
  ['undefined score', { score: undefined }],
  ['undefined winner', { winningSide: undefined }],
  ['undefined score and winner', { score: undefined, winningSide: undefined }],
  ['an empty set list', { score: { sets: [] } }],
  ['two empty strings', { score: { scoreStringSide1: '', scoreStringSide2: '' } }],
];

it('distinguishes a clear from a score, a winner, an unnamed status and a line of the dual', () => {
  const matchUpStatus = TO_BE_PLAYED;
  expect(isClearOutcome({ matchUpStatus, score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] } })).toBe(
    false,
  );
  expect(isClearOutcome({ matchUpStatus, score: { side1PointScore: 0 } })).toBe(false);
  expect(isClearOutcome({ matchUpStatus, winningSide: 1 })).toBe(false);
  expect(isClearOutcome({ score: { sets: [] } })).toBe(false);
  for (const [, fields] of clearInputs) {
    expect(isClearOutcome({ matchUpStatus, ...fields })).toBe(true);
    expect(isClearOutcome({ matchUpStatus, ...fields }, 'the-dual')).toBe(false);
  }
});

describe.each([false, true])('clear a carried exit, force the previous writer %s', (legacy) => {
  it('keeps the carried result when a request names games or a winner or omits the status', () => {
    prepare(WALKOVER);
    const origin = east(1);
    if (legacy) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const before = structuredClone(storedRecord());
    const score = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
    expect(enter(origin, { matchUpStatus: TO_BE_PLAYED, score }).error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
    expect(enter(origin, { matchUpStatus: TO_BE_PLAYED, winningSide: 2 }).error).toEqual(INVALID_VALUES);
    expect(enter(origin, { score: { sets: [] } }).error).toEqual(NO_VALID_ACTIONS);
    expect(storedRecord()).toStrictEqual(before);
  });

  it.each(clearInputs)('agrees with the action for %s', (_, fields) => {
    prepare(WALKOVER);
    const origin = east(1);
    const arrival = east(2);
    if (legacy) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    const outcome = { matchUpStatus: TO_BE_PLAYED, ...fields };
    expect(clearAction(arrival)).toBeDefined();
    expect(enter(arrival, structuredClone(outcome)).success).toBe(true);
    expect(match('West', 1, 1).matchUpStatus).toBe(WALKOVER);
    expect(match('West', 1, 1).winningSide).toBeUndefined();
    expect(match('South', 1, 1).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(match('South', 1, 1).sideExitProvenance).toBeUndefined();
    expect(enter(arrival, played).success).toBe(true);
    const action = defined(clearAction(origin));
    expect(action.payload).toMatchObject({ outcome: { matchUpStatus: TO_BE_PLAYED } });
    expect(enter(origin, structuredClone(outcome)).success).toBe(true);
    for (const target of [match('East', 1, 1), match('West', 1, 1), match('South', 1, 1)]) {
      expect(target.matchUpStatus).toBe(TO_BE_PLAYED);
      expect(target.winningSide).toBeUndefined();
      expect(target.sideExitProvenance).toBeUndefined();
    }
    expect(clearAction(arrival)).toBeDefined();
    expect(enter(arrival, structuredClone(outcome)).success).toBe(true);
  });
  it.each([WALKOVER, DEFAULTED] as const)('withdraws %s through West and South in source order', (status) => {
    prepare(status);
    const origin = east(1);
    const independent = east(2);
    const [, loser] = occupants('East', 1, 2);
    expect(loser).toBeDefined();
    expect(occupants('West', 1, 1)).toContain(loser);
    expect(clearAction(independent)).toBeDefined();
    expect(enter(independent, clear).success).toBe(true);
    expect(occupants('West', 1, 1)).not.toContain(loser);
    expect(occupants('West', 2, 1)).toEqual([]);
    expect(occupants('South', 1, 1)).toEqual([]);
    expect(match('West', 1, 1).matchUpStatus).toBe(status);
    expect(match('South', 1, 1).sideExitProvenance).toBeUndefined();
    expect(enter(independent, played).success).toBe(true);
    const arrival = structuredClone(match('East', 1, 2));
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
    expect(clearAction(east(2))).toBeUndefined();
    expectBlockedClear(enter(east(2), clear), downstream);
    expect(storedRecord()).toStrictEqual(before);
    expect(clearAction(origin)).toBeUndefined();
    const check = watch(legacy);
    expectBlockedClear(enter(origin, clear), downstream);
    check(true);
    expect(storedRecord()).toStrictEqual(before);
    // Naming games makes the same target status a score correction.
    expect(enter(origin, { matchUpStatus: TO_BE_PLAYED, score: live.score }).error).toEqual(
      INCOMPATIBLE_MATCHUP_STATUS,
    );
    expect(storedRecord()).toStrictEqual(before);
    expect(clearAction(downstream)).toBeDefined();
    expect(enter(downstream, clear).success).toBe(true);
    expect(clearAction(east(2))).toBeDefined();
    expect(clearAction(origin)).toBeDefined();
    expect(enter(origin, clear).success).toBe(true);
  });
});
