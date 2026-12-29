import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { ADAPTIVE, LUCKY_DRAW } from '@Constants/drawDefinitionConstants';
import { SINGLES, TEAM } from '@Constants/eventConstants';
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
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const matchUps = () =>
  (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter(({ collectionId }) => !collectionId);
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
    playFixtureResult({ matchUpId: first(roundPosition), propagateExitStatus: true, outcome, drawId }).success,
  ).toBe(true);

type Entry = [number, MatchUpOutcome];
function play(drawType: string, eventType: string, entries: Entry[]) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, eventType, ...(eventType === TEAM && { tieFormat }) } as any],
    nonRandom: 1,
    setState: true,
  });
  if (eventType === TEAM) generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
  for (const [roundPosition, outcome] of entries) enter(roundPosition, outcome);
}

const CLEAR = {
  score: { scoreStringSide1: '', scoreStringSide2: '' },
  matchUpStatus: TO_BE_PLAYED,
  clearStatusCodes: true,
} as MatchUpOutcome;

// match 4 plays the loser of match 3 next, in a draw where losers play on
describe.each([
  [ADAPTIVE, SINGLES],
  [LUCKY_DRAW, SINGLES],
  [ADAPTIVE, TEAM],
  [LUCKY_DRAW, TEAM],
])('%s %s: a double exit sends nobody on', (drawType, eventType) => {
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
        const recorded = vi.spyOn(recording, 'recordWholeCall');
        play(drawType, eventType, beside);
        recorded.mockClear();
        if (result !== CLEAR) enter(3, result);
        const firstCalls = recorded.mock.calls.length;
        const fresh = standing();
        play(drawType, eventType, beside);
        recorded.mockClear();
        enter(3, { matchUpStatus });
        enter(3, result);
        const calls = recorded.mock.calls.length;
        recorded.mockRestore();
        expect(standing(), JSON.stringify(result)).toEqual(fresh);
        // no more work than the same result entered first
        expect(calls, JSON.stringify(result)).toBe(firstCalls);
      }
    });
  });
});
