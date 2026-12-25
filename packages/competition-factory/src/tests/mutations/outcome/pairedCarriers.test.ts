import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { draw, frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS, OLYMPIC } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
}

const cases = (
  [
    { drawType: COMPASS, left: WALKOVER, right: WALKOVER, combined: DOUBLE_WALKOVER },
    { drawType: OLYMPIC, left: DEFAULTED, right: DEFAULTED, combined: DOUBLE_DEFAULT },
    { drawType: COMPASS, left: DEFAULTED, right: WALKOVER, combined: DOUBLE_WALKOVER },
  ] as const
).flatMap((pair) => [1, 2].map((cleared) => ({ ...pair, cleared })));

it.each(cases)(
  '$drawType clears feeder $cleared of $left and $right and leaves the other exit pending',
  ({ drawType, left, right, combined, cleared }) => {
    setClock(frozenInstant);
    expect(
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawType, drawId, drawSize: 16 }],
        nonRandom: 4242,
        setState: true,
      }).success,
    ).toBe(true);
    const east = (roundPosition: number) => findTarget({ structureName: 'East', roundNumber: 1, roundPosition });
    const west = findTarget({ structureName: 'West', roundNumber: 1, roundPosition: 1 });
    const start = structuredClone(storedRecord());
    const kept = east(3 - cleared);
    const removed = east(cleared);
    const remaining = cleared === 1 ? right : left;
    enter(kept, { winningSide: 1, matchUpStatus: remaining });
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(east(1), { winningSide: 1, matchUpStatus: left });
    enter(east(2), { winningSide: 1, matchUpStatus: right });
    expect(stored(west).matchUpStatus).toBe(combined);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(removed, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } });
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(west).matchUpStatus).toBe(remaining);
    expect(stored(west).winningSide).toBeUndefined();
    expect(Object.values(stored(west).sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: kept }]);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

// COMPASS 720843, step 12. Both West receipts came from double defaults.
// Removing one origin must keep the BYE still owed by the other.
it('retains the consolation BYE when the remaining exit has no losing player', () => {
  setClock(frozenInstant);
  expect(
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawType: COMPASS, drawId, drawSize: 16, participantsCount: 14 }],
      nonRandom: 720844,
      setState: true,
    }).success,
  ).toBe(true);
  const start = structuredClone(storedRecord());
  const apply = (roundPosition: number, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
    const matchUpId = findTarget({ structureName: 'East', roundNumber: 1, roundPosition });
    expect(
      engine.setMatchUpStatus({
        drawId,
        matchUpId,
        outcome,
        policyDefinitions: { progression: { doubleExitPropagateBye: false } },
        ...(propagateExitStatus === undefined ? {} : { propagateExitStatus }),
      }).success,
    ).toBe(true);
  };
  apply(5, { matchUpStatus: DOUBLE_DEFAULT });
  apply(4, { matchUpStatus: DOUBLE_DEFAULT }, true);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  apply(5, { matchUpStatus: DOUBLE_DEFAULT });
  apply(3, { matchUpStatus: DOUBLE_DEFAULT }, false);
  apply(4, { matchUpStatus: DOUBLE_DEFAULT }, true);
  const west = findTarget({ structureName: 'West', roundNumber: 1, roundPosition: 2 });
  expect(stored(west).matchUpStatus).toBe(DOUBLE_DEFAULT);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  apply(3, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, clearStatusCodes: true }, true);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(west).matchUpStatus).toBe(DEFAULTED);
  const south = draw().structures?.find((s) => s.structureName === 'South');
  expect(positionAssignmentsOf(south)?.find((a) => a.drawPosition === 2)).toMatchObject({
    bye: true,
    byeFromPropagation: true,
  });
  expect(snapshot().record).toStrictEqual(fresh);
});
