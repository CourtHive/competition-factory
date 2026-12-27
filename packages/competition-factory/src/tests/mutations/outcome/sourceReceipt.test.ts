import { findTarget, MAIN } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { clear, frozenInstant, snapshot, stored } from './clearRecord';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  vi.restoreAllMocks();
  engine.reset();
  setClock();
});

function generate(drawType: typeof SINGLE_ELIMINATION | typeof FIRST_MATCH_LOSER_CONSOLATION) {
  setClock(frozenInstant);
  expect(
    mocks.generateTournamentRecord({ drawProfiles: [{ drawType, drawId, drawSize: 8 }], nonRandom: 1, setState: true })
      .success,
  ).toBe(true);
}

function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome: structuredClone(outcome),
    propagateExitStatus: true,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

it.each([WALKOVER, DEFAULTED] as const)(
  'clears a %s entered here before the second player arrived',
  (matchUpStatus) => {
    generate(SINGLE_ELIMINATION);
    const source = findTarget(MAIN(2, 2));
    const other = findTarget(MAIN(1, 3));
    enter(findTarget(MAIN(1, 4)), { winningSide: 2 });
    const start = structuredClone(storedRecord());
    enter(other, { winningSide: 1 });
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, { matchUpStatus, winningSide: 1 });
    enter(other, { winningSide: 1 });
    expect(stored(source).winningSide).toBe(1);
    expect(Object.values(stored(source).sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: source }]);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, { ...clear, matchUpStatus: TO_BE_PLAYED });
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(source).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(source).sideExitProvenance).toBeUndefined();
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('re-entering a carried walkover leaves the original exit with the losing feeder', () => {
  generate(FIRST_MATCH_LOSER_CONSOLATION);
  const from = findTarget(MAIN(1, 1));
  enter(from, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(findTarget(MAIN(1, 2)), { winningSide: 1 });
  const receiving = findTarget({ structureName: 'Consolation', roundNumber: 1, roundPosition: 1 });
  const before = snapshot().record;
  expect(Object.values(stored(receiving).sideExitProvenance ?? {})).toMatchObject([{ sourceMatchUpId: from }]);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(receiving, { matchUpStatus: WALKOVER, winningSide: 2 });
  expect(recorder).not.toHaveBeenCalled();
  expect(snapshot().record).toStrictEqual(before);
});
