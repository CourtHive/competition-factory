import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS } from '@Constants/drawDefinitionConstants';
import { CANNOT_CHANGE_WINNING_SIDE } from '@Constants/errorConditionConstants';
import { TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'reset-scorecard-withdraws';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const at = (roundNumber: number, roundPosition: number) =>
  defined(
    duals().find((m) => m.stage === 'MAIN' && m.roundNumber === roundNumber && m.roundPosition === roundPosition),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(playFixtureResult({ propagateExitStatus: true, matchUpId, outcome, drawId }).success).toBe(true);
const stored = () =>
  duals().map((m) => ({
    lines: m.tieMatchUps?.map((line) => [line.matchUpStatus, line.winningSide]),
    drawPositions: m.drawPositions,
    status: m.matchUpStatus,
    winner: m.winningSide,
  }));

afterEach(() => vi.restoreAllMocks());

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])('%s', (drawType) => {
  function generate() {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    attachTeamLineUps(drawId);
  }

  it.each([
    ['a winner entered on the team match', { winningSide: 1 }],
    ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
  ] as [string, MatchUpOutcome][])('resetting takes back both teams after %s', (_name, outcome) => {
    generate();
    const before = stored();
    const { matchUpId, tieMatchUps } = at(1, 1);
    enter(defined(tieMatchUps)[0].matchUpId, { winningSide: 2 });
    enter(matchUpId, outcome);
    expect(at(2, 1).drawPositions?.filter(Boolean)).toHaveLength(1);

    const recorder = vi.spyOn(recording, 'recordWholeCall');
    expect(engine.resetScorecard({ matchUpId, drawId }).success).toBe(true);
    expect(recorder).not.toHaveBeenCalled();
    expect(at(1, 1).matchUpStatus).toBe(TO_BE_PLAYED);
    expect(stored()).toEqual(before);
  });

  it('a reset is refused, and changes nothing, once its winner has played on', () => {
    generate();
    enter(at(1, 1).matchUpId, { winningSide: 1 });
    enter(at(1, 2).matchUpId, { winningSide: 1 });
    enter(at(2, 1).matchUpId, { winningSide: 1 });
    const before = stored();
    const refused = engine.resetScorecard({ matchUpId: at(1, 1).matchUpId, drawId });
    expect(refused.error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(refused.context).toStrictEqual({ blockingMatchUpId: at(2, 1).matchUpId });
    expect(stored()).toEqual(before);
  });
});
