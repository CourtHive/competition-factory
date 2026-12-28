import { usePreviousExitWriter } from '@Tests/testHarness/outcome/previousExitWriter';
import { matchUpsOf, positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';
import {
  attemptClear,
  draw,
  drawId,
  expectBlockedClear,
  expectRestored,
  frozenInstant,
  snapshot,
  stored,
} from './clearRecord';

// constants and types
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  COMPASS,
  DOUBLE_ELIMINATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  FEED_IN_CHAMPIONSHIP_TO_SF,
  FIRST_MATCH_LOSER_CONSOLATION,
} from '@Constants/drawDefinitionConstants';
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

function generate(participantsCount = 8) {
  setClock(frozenInstant);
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

function remove(
  matchUpId: string,
  expectedAction: true | { blockedBy: string },
  propagateExitStatus = true,
  reserved = false,
) {
  const action = engine.matchUpActions({ drawId, matchUpId }).validActions?.find((a) => a.type === CLEAR_SCORE);
  expect(!!action, matchUpId).toBe(expectedAction === true);
  const before = structuredClone(storedRecord());
  const source = stored(matchUpId);
  const moved: string[] = [];
  // The award advances into a position already reserved for it. Releasing it
  // stamps the final even though the empty reservation still stands.
  const expected = reserved ? [`2/${source.roundPosition} ${source.matchUpStatus} to 3/1`] : [];
  const result = attemptClear(matchUpId, propagateExitStatus, undefined, moved);
  expect(moved).toStrictEqual(expected);
  expect(!!result.success, JSON.stringify(result.error)).toBe(!!action);
  if (expectedAction !== true) {
    expectBlockedClear(result, expectedAction.blockedBy);
    expect(storedRecord()).toStrictEqual(before);
  }
}

function convergence(pair: number) {
  const ids = [main(1, 2 * pair - 1), main(1, 2 * pair)];
  ids.forEach((id, i) => write(id, exits[i]));
  const producer = back(1, pair);
  expect(producer.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(Object.hasOwn(producer, 'score')).toBe(false);
  expect(
    Object.values(producer.sideExitProvenance ?? {})
      .map((x) => x.sourceMatchUpId)
      .sort(),
  ).toEqual([...ids].sort());
  const pending = back(2, pair);
  expect(pending.matchUpStatus).toBe(WALKOVER);
  expect(Object.hasOwn(pending, 'score')).toBe(false);
  expect(Object.hasOwn(pending, 'winningSide')).toBe(false);
  expect(Object.values(pending.sideExitProvenance ?? {})).toMatchObject([
    { sourceMatchUpId: producer.matchUpId, matchUpStatus: WALKOVER, previousMatchUpStatus: DOUBLE_WALKOVER },
  ]);
  return ids;
}

describe.each(['planner', 'previous'] as const)('withdraw a fed award with the %s writer', (writer) => {
  beforeEach(() => {
    if (writer === 'previous') {
      usePreviousExitWriter();
      vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    }
  });

  describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, COMPASS])(
    'a pending exit supplied by the other loser link in %s',
    (drawType) => {
      beforeEach(() => {
        engine.reset();
        expect(
          mocks.generateTournamentRecord({
            drawProfiles: [{ drawId, drawType, drawSize: 8 }],
            policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
            setState: true,
            nonRandom: 9000230,
          }).success,
        ).toBe(true);
        write(main(1, 1), { matchUpStatus: DOUBLE_WALKOVER }, false);
      });

      it.each([won, live])('protects $matchUpStatus beyond a direct double exit', (outcome) => {
        const id = main(1, 2);
        write(id, exits[0], false);
        write(main(1, 3), won, false);
        write(main(1, 4), won, false);
        write(back(1, 2).matchUpId, won, false);
        const beyond = drawType === FIRST_MATCH_LOSER_CONSOLATION ? 3 : 2;
        write(back(beyond, 1).matchUpId, outcome, false);
        remove(id, { blockedBy: back(beyond, 1).matchUpId }, false);
      });

      it.each([...exits, retired])('returns to the pending award after clearing $matchUpStatus', (outcome) => {
        const id = main(1, 2);
        const receiver = () => stored(defined(stored(id).loserMatchUpId));
        expect(receiver().matchUpStatus).toBe(WALKOVER);
        expect(Object.values(receiver().sideExitProvenance ?? {})).toMatchObject([
          { sourceMatchUpId: main(1, 1), previousMatchUpStatus: DOUBLE_WALKOVER },
        ]);
        const before = snapshot();
        for (const clear of [{ matchUpStatus: TO_BE_PLAYED }, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } }]) {
          write(id, outcome, false);
          expect(receiver().winningSide).toBe(2);
          expect(engine.matchUpActions({ drawId, matchUpId: id }).validActions?.map((a) => a.type)).toContain(
            CLEAR_SCORE,
          );
          expect(engine.setMatchUpStatus({ drawId, matchUpId: id, outcome: clear }).success).toBe(true);
          expectRestored(before);
        }
      });
    },
  );

  describe.each([
    [FEED_IN_CHAMPIONSHIP, 2],
    [FEED_IN_CHAMPIONSHIP_TO_SF, 2],
    [DOUBLE_ELIMINATION, 1],
  ] as const)('an unconditional loser link in %s', (drawType, pair) => {
    beforeEach(() => {
      engine.reset();
      expect(
        mocks.generateTournamentRecord({
          drawProfiles: [{ drawId, drawType, drawSize: 8 }],
          policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
          setState: true,
          nonRandom: 5,
        }).success,
      ).toBe(true);
      for (let i = 1; i <= 4; i++) write(main(1, i), won, false);
      write(back(1, pair).matchUpId, { matchUpStatus: DOUBLE_WALKOVER }, false);
    });

    it.each(exits)('withdraws a fed loser independently of the double exit for $matchUpStatus', (outcome) => {
      const id = main(2, 1);
      const before = snapshot();
      const receiver = () => back(2, pair);
      expect(receiver().matchUpStatus).toBe(WALKOVER);
      expect(receiver().winningSide).toBeUndefined();
      expect(Object.values(receiver().sideExitProvenance ?? {})).toMatchObject([
        { sourceMatchUpId: back(1, pair).matchUpId, previousMatchUpStatus: DOUBLE_WALKOVER },
      ]);
      write(id, outcome, false);
      expect(receiver().winningSide).toBe(1);
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      remove(id, true, false, true);
      if (writer === 'planner') expect(recorder).not.toHaveBeenCalled();
      recorder.mockRestore();
      expectRestored(before);
    });

    it.each([won, live])('still protects $matchUpStatus beyond the award', (outcome) => {
      const id = main(2, 1);
      write(id, exits[0], false);
      write(main(2, 2), won, false);
      write(back(1, 3 - pair).matchUpId, won, false);
      write(back(2, 3 - pair).matchUpId, won, false);
      write(back(3, 1).matchUpId, outcome, false);
      remove(id, { blockedBy: back(3, 1).matchUpId }, false);
    });
  });

  describe.each([false, true])('propagate the fed result %s', (propagate) => {
    it.each([retired, won, ...exits])('restores the original receipts after $matchUpStatus', (outcome) => {
      const sources = convergence(1);
      const id = main(2, 1);
      expect(Object.hasOwn(stored(id), 'score')).toBe(false);
      const before = snapshot();
      write(id, outcome, propagate);
      for (const match of [back(1, 1), back(2, 1), back(3, 1)]) {
        expect(Object.hasOwn(match, 'score')).toBe(false);
      }
      if (outcome.matchUpStatus === RETIRED) {
        expect(back(2, 1).winningSide).toBe(1);
        for (const source of sources) remove(source, { blockedBy: id });
      }
      const awarded = !propagate || outcome.matchUpStatus === RETIRED || outcome.matchUpStatus === COMPLETED;
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      remove(id, true, propagate, awarded);
      if (!awarded) expect(recorder).not.toHaveBeenCalled();
      expect(Object.hasOwn(stored(id), 'score')).toBe(false);
      expectRestored(before);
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
    const before = snapshot();
    write(id, outcome, false);
    remove(id, true, false);
    expect(Object.hasOwn(stored(id), 'score')).toBe(false);
    expectRestored(before);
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
    const before = snapshot();
    const set = {
      setNumber: 1,
      winningSide,
      side1Score: winningSide === 1 ? 6 : 3,
      side2Score: winningSide === 1 ? 3 : 6,
    };
    write(id, { matchUpStatus: RETIRED, winningSide, score: { sets: [set] } });
    expect(back(2, 1).winningSide).toBe(1);
    remove(source, { blockedBy: id });
    remove(id, true);
    expect(Object.hasOwn(stored(id), 'score')).toBe(false);
    expectRestored(before);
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
        remove(id, { blockedBy: final.matchUpId });
        remove(final.matchUpId, true);
        remove(id, true, true, route === 'double exit');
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
