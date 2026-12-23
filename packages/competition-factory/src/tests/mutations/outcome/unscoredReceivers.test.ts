import { toEngineOutcome } from '../../../scoreEntryState/engineOutcome';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { matchUpsOf } from '@Helpers/drawTopology/structureMembers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as decision from '@Mutate/matchUps/outcome/decide';
import { draw, drawId, stored, clear } from './clearRecord';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { INCOMPATIBLE_MATCHUP_STATUS } from '@Constants/errorConditionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';

function setup() {
  const [left, right] = defined(matchUpsOf(draw().structures?.[0])).filter((m) => m.roundNumber === 1);
  return { left: left.matchUpId, right: right.matchUpId, final: defined(left.winnerMatchUpId) };
}

function play(matchUpId: string, outcome: object, propagateExitStatus = true) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome: structuredClone(outcome), propagateExitStatus });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

beforeEach(() => {
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawSize: 4 }],
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
      nonRandom: 1,
      setState: true,
    }).success,
  ).toBe(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
});

describe.each([false, true])('receiver scores, force previous writer %s', (previous) => {
  describe.each([false, true])('arrival first %s', (arrivalFirst) => {
    it.each([
      [DOUBLE_WALKOVER, WALKOVER],
      [DOUBLE_DEFAULT, DEFAULTED],
    ] as const)('receives %s without introducing a score on the award or its withdrawal', (exit, pending) => {
      const { left, right, final } = setup();
      if (previous) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
      const unscored = () => expect(Object.hasOwn(stored(final), 'score')).toBe(false);
      unscored();
      if (arrivalFirst) play(right, { winningSide: 1 });
      play(left, { matchUpStatus: exit });
      unscored();
      expect(stored(final).matchUpStatus).toBe(pending);
      if (!arrivalFirst) play(right, { winningSide: 1 });
      expect(stored(final).winningSide).toBeDefined();
      unscored();
      play(right, clear);
      expect(stored(final).matchUpStatus).toBe(pending);
      expect(Object.hasOwn(stored(final), 'winningSide')).toBe(false);
      unscored();
      play(left, clear);
      expect(stored(final).matchUpStatus).toBe(TO_BE_PLAYED);
      unscored();
    });
  });

  it.each([false, true])('a scored pending default blocks its feeder clear, propagation %s', (propagateExitStatus) => {
    const { left, right, final } = setup();
    play(left, { winningSide: 1 }, propagateExitStatus);
    const sets = [{ setNumber: 1, side1Score: 3, side2Score: 1 }];
    play(
      final,
      toEngineOutcome({ matchUpStatus: DEFAULTED, winningSide: 2, sets: structuredClone(sets) }),
      propagateExitStatus,
    );
    expect(stored(final).score?.sets).toStrictEqual(sets);
    expect(Object.hasOwn(stored(final), 'winningSide')).toBe(false);
    const protect = (matchUpId: string) => {
      const before = structuredClone(storedRecord());
      const result = engine.setMatchUpStatus({
        drawId,
        matchUpId,
        outcome: structuredClone(clear),
        propagateExitStatus,
      });
      expect(result.error).toEqual(INCOMPATIBLE_MATCHUP_STATUS);
      expect(storedRecord()).toStrictEqual(before);
    };
    if (previous) vi.spyOn(decision, 'decideOutcomeV2').mockReturnValue({});
    protect(left);
    play(right, { winningSide: 1 }, propagateExitStatus);
    expect(stored(final).winningSide).toBe(2);
    expect(stored(final).score?.sets).toStrictEqual(sets);
    protect(left);
    protect(right);
  });
});
