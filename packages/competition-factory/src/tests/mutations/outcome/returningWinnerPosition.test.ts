import { findTarget, MAIN, won } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import {
  BYE,
  DEAD_RUBBER,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

const drawId = 'd';
const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
  expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
};

// Both Backdraw finalists already have a Main position. Only one can advance into the Main final.
it.each([TO_BE_PLAYED, 'other winner', DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
  'takes back the returning winner on a correction to %s',
  (change) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 4 }],
      policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
      nonRandom: 20522496,
      setState: true,
    });
    const back = (roundNumber: number) => findTarget({ structureName: 'Backdraw', roundNumber, roundPosition: 1 });
    enter(findTarget(MAIN(1, 1)), won(1));
    enter(findTarget(MAIN(1, 2)), won(1));
    enter(findTarget(MAIN(2, 1)), won(1));
    enter(back(1), won(1));
    const id = back(2);
    const initial = structuredClone(storedRecord());
    const outcome = change === 'other winner' ? won(2) : { matchUpStatus: change };
    if (change !== TO_BE_PLAYED) enter(id, outcome);
    const fresh = snapshot().record;

    expect(engine.setState(initial, false).success).toBe(true);
    // The two corrections to a double exit replace an unscored decision.
    enter(id, change === DOUBLE_DEFAULT || change === DOUBLE_WALKOVER ? { winningSide: 1 } : won(1));
    const finalId = findTarget(MAIN(3, 1));
    expect(stored(finalId).drawPositions).toHaveLength(2);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(id, outcome);
    expect(recorder).not.toHaveBeenCalled();
    expect(snapshot().record).toStrictEqual(fresh);
    if (change === DOUBLE_DEFAULT || change === DOUBLE_WALKOVER) {
      expect(stored(finalId).drawPositions).toHaveLength(1);
      expect(stored(findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 })).matchUpStatus).toBe(
        DEAD_RUBBER,
      );
    }
  },
);

it.each([
  [DOUBLE_DEFAULT, TO_BE_PLAYED],
  [DOUBLE_WALKOVER, TO_BE_PLAYED],
  [DOUBLE_DEFAULT, 'winner'],
  [DOUBLE_WALKOVER, 'winner'],
] as const)('withdraws the winner who returned through the loser BYE on %s → %s', (status, change) => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 4 }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: true } },
    nonRandom: 20522496,
    setState: true,
  });
  enter(findTarget(MAIN(1, 1)), won(1));
  enter(findTarget(MAIN(1, 2)), won(1));
  enter(findTarget({ structureName: 'Backdraw', roundNumber: 1, roundPosition: 1 }), won(1));
  const id = findTarget(MAIN(2, 1));
  const final = findTarget(MAIN(3, 1));
  const decider = findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 });
  const initial = structuredClone(storedRecord());
  const outcome: MatchUpOutcome = change === 'winner' ? won(2) : { matchUpStatus: TO_BE_PLAYED };
  if (change === 'winner') enter(id, outcome);
  const fresh = snapshot().record;
  expect(engine.setState(initial, false).success).toBe(true);
  enter(id, { matchUpStatus: status });
  expect(stored(final).drawPositions).toHaveLength(1);
  expect(stored(decider).matchUpStatus).toBe(DEAD_RUBBER);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(id, outcome);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(snapshot().record).toStrictEqual(fresh);
});

it.each([
  [TO_BE_PLAYED, { matchUpStatus: TO_BE_PLAYED }],
  ['played', { winningSide: 2 }],
  [WALKOVER, { matchUpStatus: WALKOVER, winningSide: 1 }],
] as const)('withdraws the Backdraw feed-arm BYE on a change to %s with propagation disabled', (change, outcome) => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 7 }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    nonRandom: 20092939,
    setState: true,
  });
  const id = findTarget(MAIN(3, 1));
  const final = findTarget(MAIN(4, 1));
  const back = findTarget({ structureName: 'Backdraw', roundNumber: 4, roundPosition: 1 });
  const decider = findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 });
  enter(findTarget(MAIN(1, 2)), { matchUpStatus: DOUBLE_DEFAULT });
  enter(findTarget(MAIN(1, 3)), { winningSide: 1 });
  enter(findTarget(MAIN(1, 4)), { matchUpStatus: DOUBLE_WALKOVER });
  const initial = structuredClone(storedRecord());
  if (change !== TO_BE_PLAYED) enter(id, outcome);
  const fresh = snapshot().record;
  expect(engine.setState(initial, false).success).toBe(true);
  enter(id, { matchUpStatus: DOUBLE_WALKOVER });
  expect(stored(back).matchUpStatus).toBe(BYE);
  expect(stored(final)).toMatchObject({ matchUpStatus: WALKOVER, drawPositions: [6], winningSide: 1 });
  expect(stored(decider).matchUpStatus).toBe(DEAD_RUBBER);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(id, outcome);
  expect(recorder).not.toHaveBeenCalled();
  // A new carried walkover awards the Backdraw to position 6 again.
  if (change === WALKOVER) {
    expect(stored(back).matchUpStatus).toBe(WALKOVER);
    expect(stored(final).drawPositions).toStrictEqual([1, 6]);
  } else {
    expect(stored(back).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored(final).drawPositions ?? []).toStrictEqual(change === 'played' ? [5] : []);
  }
  expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(snapshot().record).toStrictEqual(fresh);
});
