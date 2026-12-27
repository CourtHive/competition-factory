import { findTarget } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { BYE, COMPLETED, DEFAULTED, DOUBLE_DEFAULT, WALKOVER } from '@Constants/matchUpStatusConstants';
import { FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';

const drawId = 'd';
afterEach(() => {
  vi.restoreAllMocks();
  setClock();
  engine.reset();
});

function start(nonRandom: number, participantsCount: number) {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawSize: 8, participantsCount, drawType: FIRST_MATCH_LOSER_CONSOLATION }],
    nonRandom,
    setState: true,
  });
}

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

const at = (structureName: string, roundNumber: number, roundPosition = 1) =>
  findTarget({ structureName, roundNumber, roundPosition });

it.each([1, 2] as const)(
  'retains the consolation BYE when both players won before and side %i now wins',
  (winningSide) => {
    start(20163074, 8);
    const recorder = vi.spyOn(recording, 'recordWholeCall');
    const source = at('Main', 2, 2);
    const final = at('Main', 3);
    const bye = at('Consolation', 2, 2);
    const opponent = at('Consolation', 3);
    enter(at('Main', 1, 3), { winningSide: 1 });
    enter(at('Main', 1, 4), { winningSide: 2 });
    enter(at('Consolation', 1, 2), { winningSide: 2 });
    const initial = structuredClone(storedRecord());
    const walkover: MatchUpOutcome = { winningSide, matchUpStatus: WALKOVER };
    enter(source, walkover);
    const fresh = snapshot().record;
    expect(engine.setState(initial, false).success).toBe(true);
    enter(source, { winningSide: winningSide === 1 ? 2 : 1 });
    const held = structuredClone([stored(bye), stored(opponent)]);
    expect(held[0].matchUpStatus).toBe(BYE);
    expect(held[1].drawPositions).toStrictEqual([6]);

    enter(source, walkover);
    expect(recorder).not.toHaveBeenCalled();
    expect(stored(final).drawPositions).toStrictEqual([winningSide === 1 ? 5 : 8]);
    expect([stored(bye), stored(opponent)]).toStrictEqual(held);
    expect(snapshot().record).toStrictEqual(fresh);
  },
);

it('keeps an independent double default beyond the reserved BYE when the same winner is entered again', () => {
  start(20023982, 5);
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  const source = at('Main', 2);
  const final = at('Consolation', 3);
  const bye = at('Consolation', 2);
  enter(at('Main', 1, 2), { winningSide: 2 });
  enter(at('Main', 2, 2), { winningSide: 2 });
  const initial = structuredClone(storedRecord());
  const close = () => enter(final, { matchUpStatus: DOUBLE_DEFAULT });
  enter(source, { winningSide: 1 });
  close();
  const fresh = snapshot().record;
  expect(engine.setState(initial, false).success).toBe(true);
  enter(source, { matchUpStatus: DEFAULTED, winningSide: 1 });
  close();
  const held = structuredClone([stored(bye), stored(final)]);
  expect(held[0].matchUpStatus).toBe(BYE);
  expect(held[1].matchUpStatus).toBe(DOUBLE_DEFAULT);

  enter(source, { winningSide: 1 });
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source).matchUpStatus).toBe(COMPLETED);
  expect([stored(bye), stored(final)]).toStrictEqual(held);
  expect(snapshot().record).toStrictEqual(fresh);
});
