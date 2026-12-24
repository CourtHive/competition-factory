import { draw, drawId, expectBlockedClear, frozenInstant, snapshot, stored } from './clearRecord';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { feederReceiptKey } from '@Helpers/drawTopology/feederReceipts';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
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

it.each([
  [WALKOVER, 1],
  [DEFAULTED, 2],
] as const)(
  'a late double exit returns the %s loser through the Backdraw after side %i advances',
  (matchUpStatus, winningSide) => {
    prepare(16);
    const openings = round(1);
    const last = openings[4];
    const source = openings[7];
    for (const id of openings) {
      if (id !== last) enter(id, id === source ? { matchUpStatus, winningSide } : double);
    }
    const before = snapshot().record;
    const [first, second] = round(3);
    const [award] = round(4);
    const [final] = round(5);
    const mainId = defined(draw().structures?.[0]?.structureId);
    const rematch = () => draw().structures?.find((s) => s.structureName === 'Decider');
    const decider = defined(matchUpsOf(rematch())?.[0]).matchUpId;
    const players = defined(positionAssignmentsOf(draw().structures?.[0]));
    const participantAt = (position: number) =>
      defined(players.find((a) => a.drawPosition === position)?.participantId);
    expect(stored(award).matchUpStatus).toBe(WALKOVER);
    expect(stored(award).winningSide).toBeUndefined();
    expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);

    const record = vi.spyOn(recording, 'recordWholeCall');
    enter(last, double);
    expect(record).not.toHaveBeenCalled();
    // The winner reaches a pending walkover through a second automatic award.
    // Each decided third-round feeder identifies its own side in the fourth.
    expect(stored(award).winningSide).toBe(2);
    expect(stored(award).sideExitProvenance).toStrictEqual({
      [feederReceiptKey('winner', mainId, first)]: {
        matchUpStatus: WALKOVER,
        previousMatchUpStatus: DOUBLE_WALKOVER,
        sourceMatchUpId: first,
      },
      [feederReceiptKey('winner', mainId, second)]: { previousMatchUpStatus: WALKOVER, sourceMatchUpId: second },
    });
    expect(stored(final).drawPositions).toStrictEqual([15, 16]);
    expect(stored(final).matchUpStatus).toBe(matchUpStatus);
    expect(stored(final).winningSide).toBe(winningSide);
    expect(Object.values(stored(final).sideExitProvenance ?? {})).toStrictEqual([
      { matchUpStatus, previousMatchUpStatus: matchUpStatus, sourceMatchUpId: source },
    ]);
    expect(stored(decider).matchUpStatus).toBe(DEAD_RUBBER);
    const seats = defined(positionAssignmentsOf(rematch()));
    expect(seats.find((a) => a.drawPosition === 1)?.participantId).toBe(participantAt(winningSide === 1 ? 15 : 16));
    expect(seats.find((a) => a.drawPosition === 2)?.participantId).toBe(participantAt(winningSide === 1 ? 16 : 15));
    const full = snapshot().record;
    record.mockClear();
    enter(last, clear);
    expect(record).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(before);
    record.mockClear();
    enter(last, double);
    expect(record).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(full);
  },
);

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
        const record = vi.spyOn(recording, 'recordWholeCall').mockClear();
        enter(id, double);
        expect(record).not.toHaveBeenCalled();
        // When the last double exit is next to the single one, the returning
        // player was waiting in the first Backdraw round. The automatic Main
        // winner then reaches the standing walkover in round three.
        if (id === openings.at(-2)) {
          const main = defined(draw().structures?.[0]?.structureId);
          const sender = defined(round(2).at(-1));
          const award = stored(defined(round(3).at(-1)));
          expect(award.winningSide).toBe(2);
          expect(award.sideExitProvenance?.[feederReceiptKey('winner', main, sender)]).toStrictEqual({
            previousMatchUpStatus: WALKOVER,
            sourceMatchUpId: sender,
          });
        }
        const enteredLast = snapshot().record;
        for (const form of size === 8 ? forms : [clear]) {
          expect(engine.setState(structuredClone(full), false).success).toBe(true);
          expect(offered(id)).toBe(true);
          record.mockClear();
          const result = undo(id, form);
          expect(result.error, id).toBeUndefined();
          expect(record).not.toHaveBeenCalled();
          expect(result.success).toBe(true);
          expect(offered(id)).toBe(false);
          expect(stored(source)).not.toHaveProperty('sideExitProvenance');
          expect(stored(final.matchUpId).drawPositions).toStrictEqual([]);
          expect(stored(decider.matchUpId).matchUpStatus).toBe(TO_BE_PLAYED);
          expect(snapshot().record).toStrictEqual(omitted);
        }
        record.mockClear();
        enter(id, double);
        expect(record).not.toHaveBeenCalled();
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
