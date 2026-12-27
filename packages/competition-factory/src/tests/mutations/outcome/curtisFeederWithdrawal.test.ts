import { usePreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import * as stateWriter from '@Mutate/matchUps/matchUpStatus/setMatchUpState';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants
import { CURTIS_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import {
  BYE,
  COMPLETED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'curtis';
const main = 'Main';
const consolation = 'Consolation 2';
const clear = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true };
const defaultBoth = { matchUpStatus: DOUBLE_DEFAULT };
const walkoverBoth = { matchUpStatus: DOUBLE_WALKOVER };
const walkover = (winningSide: number) => ({ matchUpStatus: WALKOVER, winningSide });
const played = (winningSide: number) => ({
  matchUpStatus: COMPLETED,
  winningSide,
  score: {
    sets: [1, 2].map((setNumber) => ({
      setNumber,
      winningSide,
      side1Score: winningSide === 1 ? 6 : 3,
      side2Score: winningSide === 1 ? 3 : 6,
    })),
  },
});

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

function setup() {
  engine.reset();
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: CURTIS_CONSOLATION, drawSize: 32, participantsCount: 32 }],
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
      nonRandom: 12,
      setState: true,
    }).success,
  ).toBe(true);
}

function match(name: string, round: number, position: number) {
  const structure = storedRecord().events![0].drawDefinitions![0].structures!.find((s) => s.structureName === name);
  return defined(
    matchUpsOf(structure)?.find((m) => m.roundNumber === round && m.roundPosition === position),
    `${name} ${round}/${position}`,
  );
}

const positions = (round: number, position: number) => match(consolation, round, position).drawPositions ?? [];
const finalists = () => positions(3, 1);
const enter = (name: string, round: number, position: number, outcome: object, propagateExitStatus = true) => {
  const { matchUpId } = match(name, round, position);
  const result = engine.setMatchUpStatus({ drawId, matchUpId, propagateExitStatus, outcome });
  expect(result.error, `${name} ${round}/${position}`).toBeUndefined();
  expect(result.success).toBe(true);
  const semis = [...positions(2, 1), ...positions(2, 2)];
  for (const seat of finalists()) expect(semis, `after ${name} ${round}/${position}`).toContain(seat);
};

const exits: [number, number, object][] = [
  [1, 3, defaultBoth],
  [1, 5, played(2)],
  [1, 15, walkoverBoth],
  [1, 11, played(1)],
  [1, 12, walkover(2)],
  [1, 6, walkoverBoth],
  [1, 13, walkoverBoth],
  [1, 1, played(1)],
  [1, 7, played(1)],
  [1, 4, walkover(2)],
  [1, 2, walkoverBoth],
  [3, 1, walkoverBoth],
  [1, 16, played(2)],
  [1, 14, walkover(1)],
  [3, 4, defaultBoth],
  [1, 8, played(2)],
  [2, 6, defaultBoth],
  [2, 4, played(2)],
  [3, 2, defaultBoth],
];

function closeFinal(propagate: boolean) {
  setup();
  for (const [round, position, outcome] of exits) enter(main, round, position, outcome, propagate);
  expect(positions(2, 2)).toEqual([2, 5]);
  expect(finalists()).toEqual([4, 5]);
  expect(match(consolation, 3, 1).matchUpStatus).toBe(BYE);
}

function expectReplaced(status: string) {
  expect(positions(1, 2)).toStrictEqual([5, 6]);
  expect(positions(2, 1)).toStrictEqual([1, 4]);
  expect(positions(2, 2)).toStrictEqual([2, 6]);
  expect(finalists()).toStrictEqual([1, 6]);
  const final = match(consolation, 3, 1);
  expect(final.matchUpStatus).toBe(status);
  expect(final.winningSide).toBeUndefined();
}

function withdraw(propagate: boolean, previous: boolean) {
  closeFinal(propagate);
  const writer = vi.spyOn(stateWriter, 'setMatchUpState');

  // The last two byes originally advanced 5. Its first round still holds it,
  // but its semifinal now has 6. The final must lose 5 in this same call.
  const lastRoundFirst = [...exits].sort(([r, p], [s, q]) => s - r || q - p);
  for (const [round, position] of lastRoundFirst) {
    enter(main, round, position, clear, propagate);
    if (round === 3 && position === 4) {
      expectReplaced(TO_BE_PLAYED);
      if (previous) expect(writer).toHaveBeenCalled();
      else expect(writer).not.toHaveBeenCalled();
    }
    expect(finalists(), `after clearing Main ${round}/${position}`).not.toContain(5);
  }
  expect(finalists()).toEqual([]);
  expect(match(consolation, 3, 1).matchUpStatus).toBe(TO_BE_PLAYED);
}

function playThroughSix() {
  for (let round = 1; round <= 4; round++) {
    for (let position = 1; position <= 32 / 2 ** round; position++) {
      enter(main, round, position, played(round === 3 && position === 3 ? 2 : 1));
      expect(finalists()).toEqual([]);
    }
  }
  enter(consolation, 1, 1, played(1));
  enter(consolation, 2, 1, played(1));
  expect(finalists()).toEqual([1]);
  enter(consolation, 1, 2, played(2));
  expect(finalists()).toEqual([1]);
  enter(consolation, 2, 2, played(2));
  expect(finalists()).toEqual([1, 6]);
  enter(consolation, 3, 1, played(1));
  expect(match(consolation, 3, 1).winningSide).toBe(1);
}

describe.each([false, true])('Curtis consolation, force previous writer %s', (previous) => {
  beforeEach(() => {
    if (previous) {
      usePreviousExitWriter();
      vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    }
  });

  describe.each([false, true])('propagate exits %s', (propagate) => {
    it('releases the finalist with its semifinal seat and lets the other player win through', () => {
      withdraw(propagate, previous);
      playThroughSix();
    });

    it('replaces both finalists on a played correction', () => {
      closeFinal(propagate);
      const writer = vi.spyOn(stateWriter, 'setMatchUpState');
      enter(main, 3, 4, played(1), propagate);
      if (!previous) expect(writer).not.toHaveBeenCalled();
      expectReplaced(TO_BE_PLAYED);
    });

    it('keeps only the applicable pending exit on a walkover correction', () => {
      closeFinal(propagate);
      const writer = vi.spyOn(stateWriter, 'setMatchUpState');
      enter(main, 3, 4, walkover(2), propagate);
      if (!previous) expect(writer).not.toHaveBeenCalled();
      expectReplaced(propagate ? WALKOVER : TO_BE_PLAYED);
    });

    it('advances the same seats when the other double exit is entered after the clear', () => {
      setup();
      for (const [round, position, outcome] of exits) {
        if (round !== 3 || position !== 2) enter(main, round, position, outcome, propagate);
      }
      enter(main, 3, 4, clear, propagate);
      enter(main, 3, 2, defaultBoth, propagate);
      expectReplaced(TO_BE_PLAYED);
    });

    it('keeps both BYEs on a double exit relabel, then withdraws both paths together', () => {
      closeFinal(propagate);
      const writer = vi.spyOn(stateWriter, 'setMatchUpState');
      enter(main, 3, 4, walkoverBoth, propagate);
      if (!previous) expect(writer).not.toHaveBeenCalled();
      expect(positions(2, 2)).toStrictEqual([2, 5]);
      expect(finalists()).toStrictEqual([4, 5]);
      expect(match(consolation, 3, 1).matchUpStatus).toBe(BYE);
      enter(main, 3, 4, clear, propagate);
      expectReplaced(TO_BE_PLAYED);
    });
  });
});

it('accepts the same path to the final on a fresh draw', () => {
  setup();
  playThroughSix();
});
