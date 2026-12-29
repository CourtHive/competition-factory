import { previouslyDeclaredWinner } from '@Tests/testHarness/outcome/manualTeamWinner';
import { attachTeamLineUps, playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';
import engine from '@Engines/syncEngine';

// constants and types
import { FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, OLYMPIC } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_DEFAULT, DOUBLE_WALKOVER, RETIRED, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'beneath';
const all = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const at = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    all().find(
      (m) =>
        !m.collectionId &&
        m.structureName === structureName &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  );
const won = (winningSide: 1 | 2): MatchUpOutcome =>
  mocks.generateOutcomeFromScoreString({ matchUpFormat: FORMAT_STANDARD, scoreString: '6-1 6-1', winningSide }).outcome;

/** Players change places beneath results that were played on. The match beside theirs was a double exit. */
describe.each([FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP])(
  '%s: another winner beneath later results',
  (drawType) => {
    const play = (doubleExit: MatchUpOutcome['matchUpStatus'], doubleExitPropagateBye: boolean) => {
      const policyDefinitions = { progression: { doubleExitPropagateBye } };
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType, drawId }],
        nonRandom: 1,
        setState: true,
      });
      const enter = (roundNumber: number, roundPosition: number, outcome: MatchUpOutcome, params = {}) => {
        const { matchUpId } = at('Main', roundNumber, roundPosition);
        const result = engine.setMatchUpStatus({ policyDefinitions, matchUpId, outcome, drawId, ...params });
        expect(result.success).toBe(true);
      };
      enter(1, 2, { matchUpStatus: doubleExit });
      enter(1, 1, won(1));
      enter(1, 3, won(1));
      enter(1, 4, won(1));
      enter(2, 2, won(1));
      enter(3, 1, won(1));
      return (outcome: MatchUpOutcome) =>
        enter(1, 1, outcome, { allowChangePropagation: true, propagateExitStatus: true });
    };

    it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
      'a loser who carries an exit meets the exit a %s produced there',
      (doubleExit) => {
        play(doubleExit, false)({ matchUpStatus: WALKOVER, winningSide: 2 });
        const receiver = defined(all().find((m) => m.matchUpId === at('Main', 1, 1).loserMatchUpId));
        expect(receiver.matchUpStatus).toBe(DOUBLE_WALKOVER);
        expect(receiver.winningSide).toBeUndefined();
      },
    );

    it.each([RETIRED, DEFAULTED] as const)('a %s with an empty score takes the old points away', (matchUpStatus) => {
      const score = { scoreStringSide1: '', scoreStringSide2: '' };
      play(DOUBLE_WALKOVER, true)({ clearStatusCodes: true, winningSide: 2, matchUpStatus, score });
      expect(at('Main', 1, 1).matchUpStatus).toBe(matchUpStatus);
      expect(at('Main', 1, 1).score?.scoreStringSide1).toBeFalsy();
    });
  },
);

it('a line can change its team match beneath a later default only where that is asked for', () => {
  const tieFormat = {
    collectionDefinitions: [
      {
        collectionId: 'singles',
        collectionName: 'Singles',
        matchUpType: 'SINGLES',
        matchUpCount: 3,
        matchUpValue: 1,
        matchUpFormat: FORMAT_STANDARD,
      },
    ],
    winCriteria: { valueGoal: 2 },
  };
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType: OLYMPIC, drawId, eventType: TEAM, tieFormat } as any],
    nonRandom: 1,
    setState: true,
  });
  attachTeamLineUps(drawId);
  const enter = (matchUpId: string, outcome: MatchUpOutcome, allowChangePropagation?: boolean) =>
    playFixtureResult({ allowChangePropagation, matchUpId, outcome, drawId });
  const line = (index: number) => defined(at('East', 1, 1).tieMatchUps?.[index]).matchUpId;
  // the lines say one team and the result entered by hand the other
  expect(enter(line(0), won(1)).success).toBe(true);
  expect(
    previouslyDeclaredWinner({ drawId, matchUpId: at('East', 1, 1).matchUpId, outcome: { winningSide: 2 } }).success,
  ).toBe(true);
  expect(enter(at('East', 1, 2).matchUpId, { winningSide: 1 }).success).toBe(true);
  expect(enter(at('West', 1, 1).matchUpId, { matchUpStatus: DEFAULTED, winningSide: 1 }).success).toBe(true);

  expect(enter(line(1), won(1)).error).toBeDefined();
  expect(at('East', 1, 1).winningSide).toBe(2);
  expect(enter(line(1), won(1), true).success).toBe(true);
  expect(at('East', 1, 1).winningSide).toBe(1);
});
