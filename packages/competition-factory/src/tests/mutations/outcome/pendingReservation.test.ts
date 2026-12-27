import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { BYE, DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_PROGRESSION } from '@Constants/policyConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  setClock();
  engine.reset();
});

// The BYE from East meets West's own exit. Taking it back reopens
// the path for the player who will eventually take the empty seat.
it('restores the open position when a double walkover is cleared', () => {
  const drawId = 'd';
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: COMPASS, drawId, drawSize: 16 }],
    nonRandom: 1,
    setState: true,
  });
  const at = (structureName: string, roundNumber: number, roundPosition: number) =>
    findTarget({ structureName, roundNumber, roundPosition });
  const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  };
  const won = { winningSide: 1 } as const;
  const closed = { matchUpStatus: DOUBLE_WALKOVER } as const;
  const source = at('East', 1, 8);
  const holder = at('West', 2, 2);
  const next = at('West', 3, 1);
  const linked = at('Southwest', 1, 1);
  enter(at('East', 1, 5), won);
  enter(at('East', 1, 6), won);
  enter(at('West', 1, 3), closed);
  enter(at('East', 1, 7), closed);
  const start = structuredClone(storedRecord());
  const fresh = snapshot().record;
  expect(stored(holder).matchUpStatus).toBe(WALKOVER);
  expect(stored(next).drawPositions).toContain(8);
  expect(stored(linked).matchUpStatus).toBe(BYE);
  expect(engine.setState(start, false).success).toBe(true);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source, closed);
  expect(stored(holder).matchUpStatus).toBe(BYE);
  expect(stored(next).matchUpStatus).toBe(WALKOVER);
  expect(stored(next).drawPositions).not.toContain(8);
  expect(stored(next).winningSide).toBeUndefined();
  expect(recorder).not.toHaveBeenCalled();
  enter(source, { matchUpStatus: TO_BE_PLAYED, score: { sets: [] } });
  expect(snapshot().record).toStrictEqual(fresh);
  expect(recorder).not.toHaveBeenCalled();
});

it.each([false, true])('keeps the exit pending when the loser arrives last, replacing a double exit %s', (correct) => {
  const drawId = 'd';
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawType: COMPASS, drawId, drawSize: 32, participantsCount: 27 }],
    policyDefinitions: { [POLICY_TYPE_PROGRESSION]: { doubleExitPropagateBye: false } },
    nonRandom: 20521366,
    setState: true,
  });
  const enter = (roundPosition: number, outcome: MatchUpOutcome) => {
    const matchUpId = findTarget({ structureName: 'East', roundNumber: 1, roundPosition });
    expect(engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true }).success).toBe(true);
  };
  const winner = { winningSide: 2, matchUpStatus: WALKOVER } as const;
  const closed = { matchUpStatus: DOUBLE_WALKOVER } as const;
  enter(4, { matchUpStatus: WALKOVER, winningSide: 1 });
  enter(8, { matchUpStatus: DOUBLE_DEFAULT });
  const start = structuredClone(storedRecord());
  enter(7, winner);
  enter(2, closed);
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(2, closed);
  if (correct) enter(7, closed);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(7, winner);
  const waiting = findTarget({ structureName: 'Southwest', roundNumber: 2, roundPosition: 1 });
  expect(stored(waiting).matchUpStatus).toBe(WALKOVER);
  expect(stored(waiting).winningSide).toBeUndefined();
  expect(snapshot().record).toStrictEqual(fresh);
  expect(recorder).not.toHaveBeenCalled();
});
