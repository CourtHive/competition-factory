import { findTarget, won } from '@Tests/testHarness/outcome/directionFixtures';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { storedRecord } from '@Tests/testHarness/outcome/objectGraph';
import { frozenInstant, snapshot, stored } from './clearRecord';
import { afterEach, expect, it, vi } from 'vitest';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { setClock } from '@Tools/clock';

// constants and types
import { DOUBLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  BYE,
  DEAD_RUBBER,
  TO_BE_PLAYED,
  WALKOVER,
  DEFAULTED,
} from '@Constants/matchUpStatusConstants';

const drawId = 'd';
afterEach(() => {
  setClock();
  vi.restoreAllMocks();
  engine.reset();
});

function enter(matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) {
  const result = engine.setMatchUpStatus({ drawId, matchUpId, outcome, propagateExitStatus });
  expect(result.success, JSON.stringify(result.error)).toBe(true);
}

it('keeps the earlier BYE position when the winner link stays within the structure', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: FIRST_MATCH_LOSER_CONSOLATION, drawSize: 16, participantsCount: 13 }],
    nonRandom: 20474808,
    setState: true,
  });
  const source = findTarget({ structureName: 'Main', roundNumber: 1, roundPosition: 4 });
  const receiver = findTarget({ structureName: 'Consolation', roundNumber: 3, roundPosition: 1 });
  enter(
    findTarget({ structureName: 'Main', roundNumber: 1, roundPosition: 2 }),
    { matchUpStatus: DEFAULTED, winningSide: 1 },
    true,
  );
  enter(
    findTarget({ structureName: 'Main', roundNumber: 2, roundPosition: 1 }),
    { matchUpStatus: WALKOVER, winningSide: 2 },
    true,
  );
  enter(source, { matchUpStatus: DOUBLE_WALKOVER }, true);
  expect(stored(receiver)).toMatchObject({ matchUpStatus: BYE, drawPositions: [2] });

  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(receiver).matchUpStatus).toBe(WALKOVER);
  expect(stored(receiver).winningSide).toBeUndefined();
});

const scenarios = ([1, 2] as const).flatMap((side) =>
  ([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const).map((status) => ({ side, status })),
);

it.each(scenarios)('advances the lone finalist after side $side is replaced by $status', ({ side, status }) => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 3 }],
    nonRandom: 1,
    setState: true,
  });
  const at = (structureName: string, roundNumber: number) =>
    findTarget({ structureName, roundNumber, roundPosition: 1 });
  const source = at('Main', 2);
  const final = at('Main', 4);
  const back = at('Backdraw', 4);
  const decider = at('Decider', 1);
  const start = structuredClone(storedRecord());
  const played = won(side);
  // A double default retains the games, a double walkover discards them.
  const outcome = { matchUpStatus: status };
  const score = status === DOUBLE_DEFAULT ? played.score : undefined;
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  enter(source, outcome);
  expect(recorder).not.toHaveBeenCalled();
  const fresh = snapshot().record;
  expect(engine.setState(start, false).success).toBe(true);
  enter(source, played, true);
  recorder.mockClear();
  enter(source, outcome);
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(source).score).toStrictEqual(score);
  if (!score) expect(Object.hasOwn(stored(source), 'score')).toBe(false);
  expect(stored(back).matchUpStatus).toBe(BYE);
  expect(stored(final).matchUpStatus).toBe(BYE);
  expect(stored(decider).matchUpStatus).toBe(DEAD_RUBBER);
  const actual = snapshot();
  // The fresh default has no prior games. Compare the entire draw apart from the score asserted above.
  const result = actual.entities.get('match ' + source)?.content;
  if (score && result && 'score' in result) delete result.score;
  expect(actual.record).toStrictEqual(fresh);
  enter(source, { matchUpStatus: TO_BE_PLAYED });
  expect(stored(final).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
});
