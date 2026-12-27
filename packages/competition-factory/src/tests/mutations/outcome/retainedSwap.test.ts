import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { BYE, DEFAULTED, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { COMPASS } from '@Constants/drawDefinitionConstants';

afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

it.each([WALKOVER, DEFAULTED] as const)(
  'swapping just the winner carries the retained %s past a BYE',
  (matchUpStatus) => {
    setClock(frozenInstant);
    const drawId = 'd';
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawType: COMPASS, drawSize: 16, participantsCount: 12, drawId }],
      nonRandom: 11,
      setState: true,
    });
    const matchUpId = findTarget({ structureName: 'East', roundNumber: 1, roundPosition: 2 });
    const bye = findTarget({ structureName: 'West', roundNumber: 1, roundPosition: 1 });
    const receiver = findTarget({ structureName: 'West', roundNumber: 2, roundPosition: 1 });
    const start = structuredClone(storedRecord());
    const call = { drawId, matchUpId, propagateExitStatus: true };
    expect(engine.setMatchUpStatus({ ...call, outcome: { winningSide: 1, matchUpStatus } }).success).toBe(true);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    expect(
      engine.setMatchUpStatus({ ...call, propagateExitStatus: false, outcome: { winningSide: 2, matchUpStatus } })
        .success,
    ).toBe(true);
    expect(stored(bye).matchUpStatus).toBe(BYE);
    expect(stored(receiver).matchUpStatus).toBe(TO_BE_PLAYED);
    const record = vi.spyOn(recording, 'recordWholeCall');
    expect(
      engine.setMatchUpStatus({ ...call, allowChangePropagation: true, outcome: { winningSide: 1 } }).success,
    ).toBe(true);
    expect(record).not.toHaveBeenCalled();
    expect(stored(matchUpId).matchUpStatus).toBe(matchUpStatus);
    expect(stored(receiver).matchUpStatus).toBe(matchUpStatus);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
