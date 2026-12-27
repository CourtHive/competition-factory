import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { ADAPTIVE, LUCKY_DRAW } from '@Constants/drawDefinitionConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import {
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  RETIRED,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';

const drawId = 'lucky-draw-double-exits';
const matchUps = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const first = (roundPosition: number) =>
  defined(
    matchUps().find(
      (m) =>
        ['East', 'Main'].includes(m.structureName ?? '') && m.roundNumber === 1 && m.roundPosition === roundPosition,
    ),
  ).matchUpId;
/** every match: its status, winner, players and the exits recorded there */
const standing = () =>
  matchUps().map((m) => [
    `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
    m.matchUpStatus,
    m.winningSide,
    m.sides?.map((side) => [side.participantId, side.bye]),
    m.sideExitProvenance,
  ]);
const enter = (roundPosition: number, outcome: MatchUpOutcome) =>
  expect(
    engine.setMatchUpStatus({ matchUpId: first(roundPosition), propagateExitStatus: true, outcome, drawId }).success,
  ).toBe(true);

type Entry = [number, MatchUpOutcome];
function play(drawType: string, entries: Entry[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId } as any],
    nonRandom: 1,
    setState: true,
  });
  for (const [roundPosition, outcome] of entries) enter(roundPosition, outcome);
}

const CLEAR = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  clearStatusCodes: true,
} as MatchUpOutcome;

// match 4 plays the loser of match 3 next, in a draw where losers play on
describe.each([ADAPTIVE, LUCKY_DRAW])('%s: a double exit sends nobody on', (drawType) => {
  describe.each([
    ['nobody waits for the loser', []],
    ['a beaten opponent waits', [[4, { winningSide: 1 }]]],
    ['an opponent who walked over waits', [[4, { matchUpStatus: WALKOVER, winningSide: 2 }]]],
  ] as [string, Entry[]][])('%s', (_name, beside) => {
    it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)('%s, then every other result', (matchUpStatus) => {
      const results: MatchUpOutcome[] = [
        { winningSide: 1 },
        { matchUpStatus: WALKOVER, winningSide: 1 },
        { matchUpStatus: DEFAULTED, winningSide: 2 },
        { matchUpStatus: RETIRED, winningSide: 2 },
        CLEAR,
      ];
      for (const result of results) {
        play(drawType, result === CLEAR ? beside : [...beside, [3, result]]);
        const fresh = standing();
        play(drawType, beside);
        const recorded = vi.spyOn(recording, 'recordWholeCall');
        enter(3, { matchUpStatus });
        enter(3, result);
        const calls = recorded.mock.calls.length;
        recorded.mockRestore();
        expect(standing(), JSON.stringify(result)).toEqual(fresh);
        expect(calls, JSON.stringify(result)).toBe(0);
      }
    });
  });
});
