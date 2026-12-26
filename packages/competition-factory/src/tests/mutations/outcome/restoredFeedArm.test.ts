import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CURTIS_CONSOLATION, DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

it.each([
  [true, false],
  [false, false],
  [true, true],
  [false, true],
])(
  'keeps both receipts on an automatic award after reopening a feed arm, retirement entered first on fresh draw %s, retirement policy %s',
  (first, propagateRetirementAsExit) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 6 }],
      policyDefinitions: {
        [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false },
        scoring: { propagateRetirementAsExit },
      },
      nonRandom: 20701264,
      setState: true,
    });
    const main = (roundNumber: number, roundPosition: number) =>
      findTarget({ structureName: 'Main', roundNumber, roundPosition });
    const back = (roundNumber: number, roundPosition: number) =>
      findTarget({ structureName: 'Backdraw', roundNumber, roundPosition });
    const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
      const result = engine.setMatchUpStatus({
        drawId,
        matchUpId,
        outcome,
        propagateExitStatus: true,
        allowChangePropagation: true,
      });
      expect(result.success, JSON.stringify(result.error)).toBe(true);
    };
    const source = main(2, 1);
    const paired = back(2, 2);
    const receiving = back(2, 1);
    const later = back(3, 1);
    const retired: MatchUpOutcome = {
      matchUpStatus: RETIRED,
      winningSide: 1,
      score: { sets: [{ side1Score: 6, side2Score: 3 }] },
    };
    const double: MatchUpOutcome = { matchUpStatus: DOUBLE_WALKOVER };
    enter(main(1, 3), { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(main(1, 2), { winningSide: 1 });
    enter(main(2, 2), { winningSide: 2 });
    const start = structuredClone(storedRecord());
    if (first) enter(source, retired);
    enter(paired, double);
    if (!first) enter(source, retired);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, { matchUpStatus: DOUBLE_DEFAULT });
    enter(paired, double);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, retired);
    expect(recorder.mock.calls).toHaveLength(0);
    if (propagateRetirementAsExit) {
      expect(stored(later)).toMatchObject({ matchUpStatus: DOUBLE_WALKOVER, drawPositions: [] });
      expect(stored(later).winningSide).toBeUndefined();
    } else expect(stored(later)).toMatchObject({ winningSide: 1, matchUpStatus: WALKOVER, drawPositions: [2] });
    const donors = Object.values(stored(later).sideExitProvenance ?? {}).map((r) => r.sourceMatchUpId);
    expect(donors.sort()).toEqual([receiving, paired].sort());
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('keeps the first scoring time when the same player keeps the award', () => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: CURTIS_CONSOLATION, drawSize: 16, participantsCount: 11 }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    nonRandom: 20520641,
    setState: true,
  });
  const main = (roundNumber: number, roundPosition: number, outcome: MatchUpOutcome) => {
    const matchUpId = findTarget({ structureName: 'Main', roundNumber, roundPosition });
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  };
  main(1, 4, { matchUpStatus: DOUBLE_WALKOVER });
  main(1, 2, { winningSide: 2 });
  main(2, 1, { matchUpStatus: DEFAULTED, winningSide: 1 });
  main(1, 5, { winningSide: 2 });
  main(2, 3, { winningSide: 2 });
  main(2, 3, { matchUpStatus: DOUBLE_WALKOVER });
  main(1, 2, { matchUpStatus: WALKOVER, winningSide: 2 });
  main(2, 4, { matchUpStatus: WALKOVER, winningSide: 1 });
  const award = findTarget({ structureName: 'Consolation 1', roundNumber: 4, roundPosition: 1 });
  const before = structuredClone(stored(award));
  expect(before).toMatchObject({ matchUpStatus: WALKOVER, winningSide: 2, schedule: { scoredTime: frozenInstant } });
  setClock('2026-05-01T12:05:00.000Z');
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  main(2, 3, { matchUpStatus: DEFAULTED, winningSide: 1 });
  expect(recorder.mock.calls).toHaveLength(0);
  expect(stored(award)).toMatchObject({
    matchUpStatus: WALKOVER,
    winningSide: 2,
    drawPositions: before.drawPositions,
    schedule: { scoredTime: frozenInstant },
  });
});
