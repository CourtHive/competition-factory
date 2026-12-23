import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { clear, draw, drawId, stored } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { INCOMPATIBLE_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  BYE,
  COMPLETED,
  DEFAULTED,
  DOUBLE_WALKOVER,
  IN_PROGRESS,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const at = (index: number, round: number, position: number) =>
  defined(matchUpsOf(draw().structures?.[index])?.find((m) => m.roundNumber === round && m.roundPosition === position));
const main = (round: number, position: number) => at(0, round, position).matchUpId;
const back = (round: number, position: number) => at(1, round, position);
const firstSet = { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 };
const won: MatchUpOutcome = {
  matchUpStatus: COMPLETED,
  winningSide: 1,
  score: { sets: [firstSet, { ...firstSet, setNumber: 2 }] },
};
const retired: MatchUpOutcome = { matchUpStatus: RETIRED, winningSide: 1, score: { sets: [firstSet] } };
const live: MatchUpOutcome = {
  matchUpStatus: IN_PROGRESS,
  score: { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] },
};
const exits: MatchUpOutcome[] = [
  { matchUpStatus: WALKOVER, winningSide: 2 },
  { matchUpStatus: DEFAULTED, winningSide: 1 },
];
const instant = '2026-05-01T12:00:00.000Z';

function generate(participantsCount = 8) {
  setClock(instant);
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 8, participantsCount }],
      setState: true,
      nonRandom: 2,
    }).success,
  ).toBe(true);
}

beforeEach(() => generate());

afterEach(() => {
  engine.reset();
  setClock();
  vi.restoreAllMocks();
});

function write(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus = true) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), propagateExitStatus });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(stored(matchUpId).matchUpStatus).toBe(outcome.matchUpStatus);
}

function remove(matchUpId: string, allowed: boolean, propagateExitStatus = true) {
  const action = engine.matchUpActions({ drawId, matchUpId }).validActions?.find((a) => a.type === CLEAR_SCORE);
  expect(!!action, matchUpId).toBe(allowed);
  const before = structuredClone(storedRecord());
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(clear), propagateExitStatus });
  expect(!!result.success, JSON.stringify(result.error)).toBe(!!action);
  if (!allowed) {
    expect(result.error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
    expect(storedRecord()).toStrictEqual(before);
  }
}

function convergence(pair: number) {
  const ids = [main(1, 2 * pair - 1), main(1, 2 * pair)];
  ids.forEach((id, i) => write(id, exits[i]));
  const producer = back(1, pair);
  expect(producer.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(
    Object.values(producer.sideExitProvenance ?? {})
      .map((x) => x.sourceMatchUpId)
      .sort(),
  ).toEqual([...ids].sort());
  const pending = back(2, pair);
  expect(pending.matchUpStatus).toBe(WALKOVER);
  expect(Object.hasOwn(pending, 'winningSide')).toBe(false);
  expect(Object.values(pending.sideExitProvenance ?? {})).toMatchObject([
    { sourceMatchUpId: producer.matchUpId, matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
  ]);
  return ids;
}

/** Compare every stored field except the ordering stamps. Keep even the scores that
 * were already on the consolation matches before the fed player arrived. */
function content() {
  const record = structuredClone(storedRecord());
  const d = defined(record.events?.[0].drawDefinitions?.[0]);
  expect(d.factory).toStrictEqual({ version: engine.version(), timeStamp: Date.parse(instant) });
  delete d.updatedAt;
  for (const structure of d.structures ?? []) {
    delete structure.updatedAt;
    for (const match of matchUpsOf(structure) ?? []) delete match.updatedAt;
  }
  return record;
}

// A propagated single exit also puts a temporary walkover on the next round.
// Its withdrawal leaves two empty strings there. The score removal change adds
// strict score-key comparison for these two inputs as well.
function positionsAndResults(record: ReturnType<typeof content>) {
  return record.events?.[0].drawDefinitions?.[0].structures?.map((structure) => ({
    positions: positionAssignmentsOf(structure),
    matches: matchUpsOf(structure)?.map(
      ({ matchUpId, drawPositions, matchUpStatus, winningSide, sideExitProvenance }) => ({
        matchUpId,
        drawPositions,
        matchUpStatus,
        winningSide,
        sideExitProvenance,
      }),
    ),
  }));
}

function expectRestored(before: ReturnType<typeof content>, id: string) {
  const after = content();
  const source = defined(
    matchUpsOf(after.events?.[0].drawDefinitions?.[0].structures?.[0])?.find((m) => m.matchUpId === id),
  );
  // The source still resets to two empty strings until source score removal lands.
  if (Object.hasOwn(source, 'score')) {
    expect(source.score).toStrictEqual({ scoreStringSide1: '', scoreStringSide2: '' });
    delete source.score;
  }
  expect(after).toStrictEqual(before);
}

describe.each(['planner', 'previous'] as const)('withdraw a fed award with the %s writer', (writer) => {
  beforeEach(() => {
    if (writer === 'previous') vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
  });

  describe.each([false, true])('propagate the fed result %s', (propagate) => {
    it.each([retired, won, ...exits])('restores the original receipts after $matchUpStatus', (outcome) => {
      const sources = convergence(1);
      const id = main(2, 1);
      expect(Object.hasOwn(stored(id), 'score')).toBe(false);
      const before = content();
      write(id, outcome, propagate);
      if (outcome.matchUpStatus === RETIRED) {
        expect(back(2, 1).winningSide).toBe(1);
        for (const source of sources) remove(source, false);
      }
      remove(id, true, propagate);
      if (propagate && (outcome.matchUpStatus === WALKOVER || outcome.matchUpStatus === DEFAULTED)) {
        expect(positionsAndResults(content())).toStrictEqual(positionsAndResults(before));
      } else expectRestored(before, id);
      if (propagate) sources.reverse();
      for (const source of sources) remove(source, true);
      expect(back(1, 1).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(back(2, 1).matchUpStatus).toBe(TO_BE_PLAYED);
    });
  });

  it.each([retired, won, ...exits])('clears $matchUpStatus with propagation off throughout', (outcome) => {
    const sources = [main(1, 1), main(1, 2)];
    sources.forEach((source, i) => write(source, exits[i], false));
    const id = main(2, 1);
    const before = content();
    write(id, outcome, false);
    remove(id, true, false);
    expectRestored(before, id);
    for (const source of sources) remove(source, true, false);
  });

  it.each([1, 2])('keeps a default carried through a BYE when side %s won the retirement', (winningSide) => {
    generate(7);
    const source = main(1, 2);
    const id = main(2, 1);
    expect(stored(main(1, 1)).matchUpStatus).toBe(BYE);
    write(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
    const bye = back(1, 1);
    const pending = back(2, 1);
    expect(bye.matchUpStatus).toBe(BYE);
    expect(pending.matchUpStatus).toBe(DEFAULTED);
    expect(Object.hasOwn(pending, 'winningSide')).toBe(false);
    for (const match of [bye, pending]) {
      expect(Object.values(match.sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: source, matchUpStatus: DEFAULTED },
      ]);
    }
    const before = content();
    const set = {
      setNumber: 1,
      winningSide,
      side1Score: winningSide === 1 ? 6 : 3,
      side2Score: winningSide === 1 ? 3 : 6,
    };
    write(id, { matchUpStatus: RETIRED, winningSide, score: { sets: [set] } });
    expect(back(2, 1).winningSide).toBe(1);
    remove(source, false);
    remove(id, true);
    expectRestored(before, id);
    remove(source, true);
    expect(back(1, 1).matchUpStatus).toBe(BYE);
    expect(back(2, 1).matchUpStatus).toBe(TO_BE_PLAYED);
  });

  describe.each([1, 2])('the awardee reaches side %s of the final', (side) => {
    describe.each(['double exit', 'BYE'])('via a %s', (route) => {
      it.each([won, live])('protects the $matchUpStatus result and permits a clear after its removal', (outcome) => {
        if (route === 'BYE') generate(6);
        for (const pair of [1, 2]) {
          if (route === 'BYE') {
            const source = main(1, pair === 1 ? 2 : 3);
            write(source, { matchUpStatus: DEFAULTED, winningSide: 2 });
            expect(back(1, pair).matchUpStatus).toBe(BYE);
            expect(back(2, pair).matchUpStatus).toBe(DEFAULTED);
            expect(Object.hasOwn(back(2, pair), 'winningSide')).toBe(false);
          } else convergence(pair);
          write(main(2, pair), retired);
        }
        const final = back(3, 1);
        const id = main(2, side);
        const loser = stored(id).drawPositions?.[1];
        const assigned = (index: number, dp?: number) =>
          positionAssignmentsOf(draw().structures?.[index])?.find((a) => a.drawPosition === dp)?.participantId;
        expect(assigned(0, loser)).toBeDefined();
        const seats = structuredClone(defined(final.drawPositions));
        const other = assigned(1, seats[2 - side]);
        expect(other).toBeDefined();
        expect(assigned(1, seats[side - 1])).toBe(assigned(0, loser));
        write(final.matchUpId, outcome);
        remove(id, false);
        remove(final.matchUpId, true);
        remove(id, true);
        expect(back(2, side).matchUpStatus).toBe(route === 'BYE' ? DEFAULTED : WALKOVER);
        expect(Object.hasOwn(back(2, side), 'winningSide')).toBe(false);
        // Emptying the seat takes the awardee back, leaving the other player where they were.
        expect(assigned(1, seats[side - 1])).toBeUndefined();
        expect(assigned(1, seats[2 - side])).toBe(other);
        expect(back(3, 1).drawPositions).toContain(seats[2 - side]);
        if (route === 'double exit') expect(back(3, 1).drawPositions).toStrictEqual(seats);
      });
    });
  });
});
