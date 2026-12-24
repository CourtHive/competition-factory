import { findTarget, play, standaloneFull } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import { draw, stored } from './clearRecord';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import {
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
});

function id(structureName: string, roundNumber: number, roundPosition = 1) {
  return findTarget({ structureName, roundNumber, roundPosition });
}

function marks(matchUpId: string) {
  return Object.values(stored(matchUpId).sideExitProvenance ?? {});
}

it('a played result releases its loser against the other default and keeps the original winner and score', () => {
  const setup = defined(standaloneFull.setup);
  const last = setup.findIndex(
    ({ target, outcome }) =>
      target.structureName === 'Main' &&
      target.roundNumber === 2 &&
      target.roundPosition === 4 &&
      outcome.matchUpStatus === DEFAULTED,
  );
  expect(last).toBeGreaterThan(0);
  play({ ...standaloneFull, setup: setup.slice(0, last + 1), steps: [] });
  const source = id('Main', 2, 4);
  const winner = id('Main', 3, 2);
  const otherDefault = id('Main', 1, 2);
  const otherWalkover = id('Main', 2, 3);
  const [first, second, third, final] = [2, 3, 4, 5].map((round) => id('Consolation', round));
  const assignments = () => positionAssignmentsOf(draw().structures?.find((s) => s.structureName === 'Consolation'));
  const before = structuredClone(assignments());
  const score = structuredClone(defined(stored(source).score));
  expect(score.sets).toMatchObject([{ side1Score: 6, side2Score: 3 }]);
  expect(stored(source)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(stored(first).matchUpStatus).toBe(DOUBLE_DEFAULT);
  expect(stored(second).matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(stored(third).matchUpStatus).toBe(WALKOVER);
  expect(stored(final).drawPositions).toEqual([1]);

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  setClock('2026-10-25T00:01:00.000Z');
  const result = engine.setMatchUpStatus({
    drawId: draw().drawId,
    matchUpId: source,
    propagateExitStatus: true,
    outcome: { winningSide: 1 },
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source)).toMatchObject({ matchUpStatus: COMPLETED, winningSide: 1 });
  expect(stored(source).score).toStrictEqual(score);
  expect(stored(winner)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, drawPositions: [13] });
  expect(marks(winner)).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: source, previousMatchUpStatus: COMPLETED }),
  );
  expect(assignments()).toStrictEqual(before);
  expect(stored(first)).toMatchObject({ matchUpStatus: DEFAULTED, winningSide: 1, drawPositions: [3, 8] });
  expect(marks(first)).toEqual([expect.objectContaining({ sourceMatchUpId: otherDefault, matchUpStatus: DEFAULTED })]);
  expect(stored(second)).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 1, drawPositions: [3, 4] });
  expect(marks(second)).toContainEqual(
    expect.objectContaining({ sourceMatchUpId: otherWalkover, matchUpStatus: WALKOVER }),
  );
  expect(stored(third)).toMatchObject({ matchUpStatus: TO_BE_PLAYED, drawPositions: [1, 3] });
  expect(stored(third).winningSide).toBeUndefined();
  expect(marks(third)).toEqual([]);
  expect(stored(final).drawPositions ?? []).toEqual([]);
});
