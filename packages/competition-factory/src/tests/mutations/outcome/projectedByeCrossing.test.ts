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
  recorder.mockClear();
  enter(source, { matchUpStatus: TO_BE_PLAYED });
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(final).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(decider).matchUpStatus).toBe(TO_BE_PLAYED);
});

it.each([false, true])('closes a temporary reservation when the second BYE arrives, propagation %s', (propagate) => {
  setClock(frozenInstant);
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawId, drawType: DOUBLE_ELIMINATION, drawSize: 8, participantsCount: 5 }],
    nonRandom: 18,
    setState: true,
  });
  const main = (roundNumber: number, roundPosition: number) =>
    findTarget({ structureName: 'Main', roundNumber, roundPosition });
  const left = () => enter(main(2, 1), { matchUpStatus: DOUBLE_DEFAULT }, propagate);
  const right = () => enter(main(1, 3), { matchUpStatus: DOUBLE_WALKOVER }, propagate);
  const back = (roundNumber: number) => findTarget({ structureName: 'Backdraw', roundNumber, roundPosition: 1 });
  // The first pair of BYEs to close supplies the empty position in the next round.
  // Keep the exact positions for each order and compare every other result and receipt.
  const completed = (third: number[], fourth: number[]) => {
    const state = snapshot();
    for (const [round, positions] of [
      [3, third],
      [4, fourth],
    ] as const) {
      const match = state.entities.get('match ' + back(round))!.content;
      expect(match).toMatchObject({ matchUpStatus: BYE, drawPositions: positions });
      if ('drawPositions' in match) delete match.drawPositions;
    }
    const structures = state.record.events![0].drawDefinitions![0].structures!;
    const empty = structures.find((s) => s.structureName === 'Backdraw')!;
    if ('positionAssignments' in empty) {
      expect(empty.positionAssignments).toHaveLength(7);
      for (const seat of empty.positionAssignments!) {
        expect(seat.bye).toBe(true);
        expect(seat.participantId).toBeUndefined();
        delete seat.participantId;
      }
    }
    return state.record;
  };
  const start = structuredClone(storedRecord());
  right();
  left();
  const fresh = completed([2, 3], [1, 2]);
  expect(engine.setState(start, false).success).toBe(true);
  left();
  const recorder = vi.spyOn(recording, 'recordWholeCall');
  right();
  expect(recorder).not.toHaveBeenCalled();
  expect(stored(main(4, 1)).matchUpStatus).toBe(BYE);
  expect(stored(findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 })).matchUpStatus).toBe(
    DEAD_RUBBER,
  );
  const donors = Object.values(stored(main(3, 1)).sideExitProvenance ?? {}).map((r) => r.sourceMatchUpId);
  expect(donors.sort()).toStrictEqual([main(2, 1), main(2, 2)].sort());
  expect(completed([3, 4], [1, 3])).toStrictEqual(fresh);
  enter(main(1, 3), { matchUpStatus: TO_BE_PLAYED });
  expect(stored(main(4, 1)).matchUpStatus).toBe(TO_BE_PLAYED);
  expect(stored(findTarget({ structureName: 'Decider', roundNumber: 1, roundPosition: 1 })).matchUpStatus).toBe(
    TO_BE_PLAYED,
  );
});
