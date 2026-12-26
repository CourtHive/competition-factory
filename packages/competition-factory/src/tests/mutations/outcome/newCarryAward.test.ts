import { findTarget, won } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

import { FEED_IN_CHAMPIONSHIP, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});
const main = (roundNumber: number, roundPosition: number) =>
  findTarget({ structureName: 'Main', roundNumber, roundPosition });
function enter(matchUpId: string, outcome: MatchUpOutcome) {
  const result = engine.setMatchUpStatus({
    drawId,
    matchUpId,
    outcome,
    propagateExitStatus: true,
    allowChangePropagation: true,
  });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

it.each([
  [false, false],
  [true, false],
  [true, true],
])(
  'carries a walkover after the winner has played on, changing winner %s, retirement policy %s',
  (swap, propagateRetirementAsExit) => {
    setClock(frozenInstant);
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          drawId,
          drawType: swap ? FEED_IN_CHAMPIONSHIP : FIRST_MATCH_LOSER_CONSOLATION,
          drawSize: 8,
          participantsCount: swap ? 5 : 8,
        },
      ],
      policyDefinitions: { scoring: { propagateRetirementAsExit } },
      nonRandom: swap ? 20029086 : 1,
      setState: true,
    });
    const source = swap ? main(2, 2) : main(1, 1);
    const later = main(swap ? 3 : 2, 1);
    const walkover: MatchUpOutcome = { matchUpStatus: WALKOVER, winningSide: swap ? 2 : 1 };
    const original: MatchUpOutcome = swap
      ? { matchUpStatus: RETIRED, winningSide: 1, score: { sets: [{ side1Score: 6, side2Score: 3 }] } }
      : won(1);
    const standing: MatchUpOutcome = swap ? { matchUpStatus: DEFAULTED, winningSide: 2 } : won(1);
    if (swap) {
      enter(main(1, 2), { winningSide: 1 });
      enter(main(2, 1), { matchUpStatus: WALKOVER, winningSide: 1 });
    } else enter(main(1, 2), won(1));
    const start = structuredClone(storedRecord());
    enter(source, walkover);
    enter(later, standing);
    const fresh = snapshot().record;
    expect(engine.setState(start, false).success).toBe(true);
    enter(source, original);
    enter(later, standing);
    expect(stored(source).score?.sets?.length).toBeGreaterThan(0);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    enter(source, walkover);
    expect(recorder.mock.calls).toHaveLength(0);
    expect(Object.hasOwn(stored(source), 'score')).toBe(false);
    expect(stored(later).winningSide).toBe(standing.winningSide);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);
