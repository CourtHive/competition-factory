import { draw, drawId, expectBlockedClear, frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  COMPLETED,
  DEAD_RUBBER,
  DEFAULTED,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const double: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
const forms: MatchUpOutcome[] = [
  { matchUpStatus: TO_BE_PLAYED },
  { matchUpStatus: TO_BE_PLAYED, score: undefined },
  { matchUpStatus: TO_BE_PLAYED, winningSide: undefined },
  { matchUpStatus: TO_BE_PLAYED, score: undefined, winningSide: undefined },
  { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } },
  { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } },
];

function prepare(drawSize: number, participantsCount = drawSize) {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize, participantsCount }],
      setState: true,
      nonRandom: 1,
    }).success,
  ).toBe(true);
}

function round(roundNumber: number) {
  return defined(matchUpsOf(draw().structures?.[0]))
    .filter((m) => m.roundNumber === roundNumber)
    .sort((a, b) => defined(a.roundPosition) - defined(b.roundPosition))
    .map((m) => m.matchUpId);
}

const request = (matchUpId: string, outcome: MatchUpOutcome) =>
  engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), propagateExitStatus: true });
const offered = (matchUpId: string) =>
  !!engine.matchUpActions({ drawId, matchUpId }).validActions?.some((a) => a.type === CLEAR_SCORE);

function enter(id: string, outcome: MatchUpOutcome) {
  const result = request(id, outcome);
  expect(result.error, id).toBeUndefined();
  expect(result.success).toBe(true);
}

beforeEach(() => {
  setClock(frozenInstant);
});
afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

it('does not attach the exit to its source when that match itself has a feeder', () => {
  prepare(8, 4);
  const [first, source] = round(2);
  enter(first, double);
  enter(source, { matchUpStatus: DEFAULTED, winningSide: 1 });
  const original = structuredClone(stored(source));
  expect(original).not.toHaveProperty('sideExitProvenance');
  enter(first, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(stored(source)).toStrictEqual(original);
});

describe.each(['normal', 'previous'])('clearing an opening result through the %s path', (path) => {
  function undo(id: string, outcome: MatchUpOutcome) {
    const previous = path === 'previous' ? vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({}) : undefined;
    try {
      return request(id, outcome);
    } finally {
      previous?.mockRestore();
    }
  }

  describe.each([8, 16])('%i players', (size) => {
    it.each([WALKOVER, DEFAULTED] as const)('takes back a final awarded by the last opening %s', (matchUpStatus) => {
      prepare(size);
      const openings = round(1);
      const initial = structuredClone(storedRecord());
      const source = defined(openings.at(-1));
      function fill(skip?: string) {
        expect(engine.setState(structuredClone(initial), false).success).toBe(true);
        for (const id of openings) {
          if (id !== skip) enter(id, id === source ? { matchUpStatus, winningSide: 1 } : double);
        }
      }

      // The winner advances through Main and the loser through the Backdraw.
      // Only the final receives the carried exit. Its source retains the entered result.
      fill();
      const final = defined(matchUpsOf(draw().structures?.[0])?.find((m) => m.roundNumber === Math.log2(size) + 1));
      expect(final.drawPositions).toStrictEqual([size - 1, size]);
      expect(final.matchUpStatus).toBe(matchUpStatus);
      expect(Object.values(final.sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: source }]);
      const decider = defined(matchUpsOf(draw().structures?.find((s) => s.structureName === 'Decider'))?.[0]);
      expect(decider.matchUpStatus).toBe(DEAD_RUBBER);
      const full = structuredClone(storedRecord());

      for (const id of openings.slice(0, -1)) {
        fill(id);
        const omitted = snapshot().record;
        // Compare re-entry with a fresh draw in the same order, with this double exit entered last.
        enter(id, double);
        const enteredLast = snapshot().record;
        for (const form of size === 8 ? forms : [clear]) {
          expect(engine.setState(structuredClone(full), false).success).toBe(true);
          expect(offered(id)).toBe(true);
          const result = undo(id, form);
          expect(result.error, id).toBeUndefined();
          expect(result.success).toBe(true);
          expect(offered(id)).toBe(false);
          expect(stored(source)).not.toHaveProperty('sideExitProvenance');
          expect(stored(final.matchUpId).drawPositions).toStrictEqual([]);
          expect(stored(decider.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
          expect(snapshot().record).toStrictEqual(omitted);
        }
        enter(id, double);
        expect(snapshot().record).toStrictEqual(enteredLast);
      }
    });
  });

  it('keeps a result entered on the winner route and withholds the clear', () => {
    prepare(8);
    const [first, second] = round(1);
    const played: MatchUpOutcome = {
      matchUpStatus: COMPLETED,
      winningSide: 1,
      score: { sets: [1, 2].map((setNumber) => ({ setNumber, winningSide: 1, side1Score: 6, side2Score: 3 })) },
    };
    enter(first, played);
    enter(second, played);
    const next = defined(stored(first).winnerMatchUpId);
    enter(next, played);
    const before = structuredClone(storedRecord());
    expect(offered(first)).toBe(false);
    expectBlockedClear(undo(first, clear), next);
    expect(storedRecord()).toStrictEqual(before);
  });
});
