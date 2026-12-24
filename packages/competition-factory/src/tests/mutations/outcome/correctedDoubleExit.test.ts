import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, drawId } from './clearRecord';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

function enter(round: number, position: number, outcome: MatchUpOutcome, propagateExitStatus: boolean) {
  const match = defined(
    matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === round && m.roundPosition === position),
  );
  const result = engine.setMatchUpStatus({ drawId, matchUpId: match.matchUpId, propagateExitStatus, outcome });
  expect(result.error).toBeUndefined();
  expect(result.success).toBe(true);
}

function generate(drawSize: number, participantsCount: number, seed: number) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize, participantsCount }],
      nonRandom: seed,
      setState: true,
    }).success,
  ).toBe(true);
}

function prepare(drawSize: number, participantsCount: number, propagateExitStatus: boolean) {
  generate(drawSize, participantsCount, 1);
  const semi = Math.log2(drawSize) - 1;
  for (let round = 1; round < semi; round++) {
    const ready = defined(matchUpsOf(draw().structures?.[0])).filter(
      (match) => match.roundNumber === round && match.matchUpStatus !== BYE,
    );
    for (const m of ready) enter(round, defined(m.roundPosition), { winningSide: 1 }, propagateExitStatus);
  }
  return semi;
}

// The new result controls both downstream paths. A double default can
// retain games at the source, which is why only its recipients are compared.
function downstream(semi: number) {
  return defined(draw().structures).map((structure, index) => ({
    assignments: positionAssignmentsOf(structure)?.map(({ drawPosition, participantId, bye }) => [
      drawPosition,
      participantId,
      bye,
    ]),
    matches: matchUpsOf(structure)
      ?.filter((m) => index !== 0 || defined(m.roundNumber) > semi)
      .map(({ matchUpStatus, winningSide, drawPositions, sideExitProvenance, sideStatusCodes, score }) => ({
        matchUpStatus,
        winningSide,
        drawPositions,
        sideExitProvenance,
        sideStatusCodes,
        score,
      })),
  }));
}

type Original = typeof COMPLETED | typeof RETIRED | typeof WALKOVER | typeof DEFAULTED;
function original(matchUpStatus: Original, winningSide: number): MatchUpOutcome {
  const played = matchUpStatus === COMPLETED || matchUpStatus === RETIRED;
  return {
    matchUpStatus,
    winningSide,
    ...(played && {
      score: {
        sets: (matchUpStatus === COMPLETED ? [1, 2] : [1]).map((setNumber) => ({
          setNumber,
          side1Score: winningSide === 1 ? 6 : 2,
          side2Score: winningSide === 2 ? 6 : 2,
          winningSide,
        })),
      },
    }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

type Double = typeof DOUBLE_DEFAULT | typeof DOUBLE_WALKOVER;
function compareCorrection(
  size: number,
  count: number,
  propagate: boolean,
  first: number,
  status: Double,
  prior: MatchUpOutcome,
) {
  const last = 3 - first;
  const play = (correction: boolean) => {
    const round = prepare(size, count, propagate);
    enter(round, first, { matchUpStatus: status }, propagate);
    if (correction) enter(round, last, prior, propagate);
    const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
    enter(round, last, { matchUpStatus: status }, propagate);
    const source = defined(
      matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === round && m.roundPosition === last),
    );
    expect(source.matchUpStatus).toBe(status);
    expect(source.winningSide).toBeUndefined();
    if (correction && prior.score && size === 8 && count <= 5) {
      if (status === DOUBLE_DEFAULT) expect(source.score?.sets).toMatchObject(prior.score.sets!);
      else expect(source.score).toBeUndefined();
    }
    if (size === 8 && count <= 5) expect(record).not.toHaveBeenCalled();
    if (size === 8 && count === 4) {
      const [main, , decider] = downstream(round);
      const final = defined(main.matches?.at(-1));
      expect(final.drawPositions).toEqual([]);
      expect(final.winningSide).toBeUndefined();
      expect(decider.assignments?.some(([, participant]) => participant)).toBe(false);
    }
    return downstream(round);
  };
  expect(play(true)).toStrictEqual(play(false));
}

describe('correcting a winner to a double exit withdraws both advances', () => {
  for (const propagate of [false, true]) {
    for (const status of [DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const) {
      for (const first of [1, 2]) {
        it.each([1, 2])(`propagate ${propagate}, ${status}, first semifinal ${first}, former winner %i`, (side) => {
          compareCorrection(8, 4, propagate, first, status, original(COMPLETED, side));
        });
      }
    }
    it.each([RETIRED, WALKOVER, DEFAULTED] as const)(`propagate ${propagate}, withdrawing %s`, (prior) => {
      compareCorrection(8, 4, propagate, 1, DOUBLE_WALKOVER, original(prior, 2));
    });
  }

  it.each([
    [8, 5],
    [8, 6],
    [8, 7],
    [8, 8],
    [4, 4],
    [16, 8],
    [16, 12],
    [16, 16],
  ])('draw of %i with %i participants', (size, count) => {
    for (const first of [1, 2]) compareCorrection(size, count, false, first, DOUBLE_DEFAULT, original(COMPLETED, 1));
  });
});

it('a carried walkover and the opposite double walkover close the same final in either order', () => {
  const previous = process.env.ALLOW_CHANGE_PROPAGATION;
  process.env.ALLOW_CHANGE_PROPAGATION = '1';
  try {
    const play = (carryLast: boolean) => {
      // The semifinal must have a winner before the next round can be
      // entered. Keep that winner when adding the walkover last.
      generate(8, 5, 20649692);
      const carry = { matchUpStatus: WALKOVER, winningSide: 2 } as const;
      enter(2, 1, carryLast ? { winningSide: 2 } : carry, true);
      enter(1, 3, { matchUpStatus: DOUBLE_WALKOVER }, true);
      const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
      enter(3, 1, { matchUpStatus: DOUBLE_WALKOVER }, true);
      if (carryLast) enter(2, 1, carry, true);
      expect(record).not.toHaveBeenCalled();
      const [main, , decider] = downstream(3);
      const final = defined(main.matches?.[0]);
      expect(final.matchUpStatus).toBe(DOUBLE_WALKOVER);
      expect(final.winningSide).toBeUndefined();
      expect(decider.assignments?.some(([, participant]) => participant)).toBe(false);
      return { final, decider };
    };
    expect(play(true)).toStrictEqual(play(false));
  } finally {
    if (previous === undefined) delete process.env.ALLOW_CHANGE_PROPAGATION;
    else process.env.ALLOW_CHANGE_PROPAGATION = previous;
  }
});
