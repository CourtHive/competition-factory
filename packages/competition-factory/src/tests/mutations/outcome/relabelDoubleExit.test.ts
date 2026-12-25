import { findTarget, MAIN } from '@Tests/testHarness/outcome/directionFixtures';
import { positionAssignmentsOf } from '@Helpers/drawTopology/structureMembers';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { prepareDraw } from '@Tests/testHarness/exitPropagation/sweep';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { setSubscriptions } from '@Global/state/globalState';
import { afterEach, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

afterEach(() => {
  vi.restoreAllMocks();
  setSubscriptions({ subscriptions: {} });
  engine.reset();
  setClock();
});

it.each([
  [DOUBLE_DEFAULT, DOUBLE_WALKOVER],
  [DOUBLE_WALKOVER, DOUBLE_DEFAULT],
] as const)('replaces %s with %s beside a pending exit in the Consolation final', (previous, next) => {
  setClock(frozenInstant);
  const drawId = 'd';
  const config = {
    drawType: FIRST_MATCH_LOSER_CONSOLATION,
    propagateExitStatus: true,
    participantsCount: 7,
    seed: 20209866,
    drawSize: 8,
  };
  expect(prepareDraw(config, drawId)).toBe(true);
  const correction = findTarget(MAIN(1, 4));
  const adjacent = findTarget(MAIN(1, 3));
  const consolation = (roundNumber: number) =>
    findTarget({ structureName: 'Consolation', roundNumber, roundPosition: 1 });
  const final = consolation(3);
  const enter = (matchUpId: string, outcome: MatchUpOutcome) => {
    const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus: true });
    expect(result.error).toBeUndefined();
    expect(result.success).toBe(true);
  };
  function standing() {
    enter(consolation(2), { matchUpStatus: DOUBLE_WALKOVER });
    enter(adjacent, { matchUpStatus: DOUBLE_WALKOVER });
  }
  enter(findTarget(MAIN(1, 2)), { winningSide: 1 });
  enter(findTarget(MAIN(2, 1)), { winningSide: 2 });
  const opening = structuredClone(storedRecord());
  standing();
  enter(correction, { matchUpStatus: next });
  const fresh = snapshot().record;
  // A first entry can leave an own undefined on a propagated BYE.
  // Replacing the assignment must leave the key absent.
  const structure = fresh.events?.[0].drawDefinitions?.[0].structures?.find((s) => s.structureName === 'Consolation');
  const bye = defined(positionAssignmentsOf(structure)?.find((a) => a.drawPosition === 6));
  expect(bye.byeFromPropagation).toBe(true);
  expect(bye.participantId).toBeUndefined();
  delete bye.participantId;

  expect(engine.setState(opening, false).success).toBe(true);
  enter(correction, { matchUpStatus: previous });
  standing();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(correction, { matchUpStatus: next });
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(correction).matchUpStatus).toBe(next);
  expect(stored(final).drawPositions).toEqual([6]);
  expect(snapshot().record).toStrictEqual(fresh);
});
