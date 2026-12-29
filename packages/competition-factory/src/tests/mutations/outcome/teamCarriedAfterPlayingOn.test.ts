import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { playFixtureResult } from '@Tests/testHarness/outcome/fixtureResult';
import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { COMPASS, FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { DEFAULTED, DOUBLE_WALKOVER, WALKOVER } from '@Constants/matchUpStatusConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'carried-after-the-winner-played-on';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
function generateDraw(drawType: DrawTypeUnion) {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
    nonRandom: 1,
    setState: true,
  });

  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
}
const call = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) =>
  playFixtureResult({ matchUpId, outcome, drawId, propagateExitStatus });
const enter = (...args: Parameters<typeof call>) => expect(call(...args).success).toBe(true);

const main = (roundNumber: number, roundPosition: number) =>
  defined(
    duals().find(
      (m) =>
        ['Main', 'East'].includes(m.structureName ?? '') &&
        m.roundNumber === roundNumber &&
        m.roundPosition === roundPosition,
    ),
  ).matchUpId;

/** each team match outside the main draw: its status, winner, teams and the exits recorded there */
const beyond = () =>
  duals()
    .filter((m) => !['Main', 'East'].includes(m.structureName ?? ''))
    .map((m) => [
      `${m.structureName} ${m.roundNumber}/${m.roundPosition}`,
      m.matchUpStatus,
      m.winningSide,
      m.sides?.map((side) => [side.participantId, side.bye]),
      m.sideExitProvenance,
    ]);

describe.each([FEED_IN_CHAMPIONSHIP, FIRST_ROUND_LOSER_CONSOLATION, COMPASS] as const)('%s', (drawType) => {
  describe.each([
    ['an opponent beaten', { winningSide: 1 }],
    ['a bye', { matchUpStatus: DOUBLE_WALKOVER }],
  ] as [string, MatchUpOutcome][])('the loser meets %s', (_name, beside) => {
    // the winner has played the next match already, so only the loser's exit goes on
    it.each([
      ['a walkover', { matchUpStatus: WALKOVER, winningSide: 1 }],
      ['a default', { matchUpStatus: DEFAULTED, winningSide: 1 }],
      ['a played win', { winningSide: 1 }],
    ] as [string, MatchUpOutcome][])('%s is entered again as a walkover carried on', (_first, earlier) => {
      const play = (results: [number, MatchUpOutcome, boolean][]) => {
        generateDraw(drawType);
        enter(main(1, 2), beside);
        for (const [round, outcome, carry] of results) enter(main(round, 1), outcome, carry);
      };
      const carried: [number, MatchUpOutcome, boolean] = [1, { matchUpStatus: WALKOVER, winningSide: 1 }, true];
      const onward: [number, MatchUpOutcome, boolean] = [2, { matchUpStatus: WALKOVER, winningSide: 1 }, false];

      play([carried, onward]);
      const fresh = beyond();
      play([[1, earlier, false], onward]);
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      enter(main(1, 1), carried[1], true);
      const calls = recorded.mock.calls.length;
      recorded.mockRestore();
      expect(beyond()).toEqual(fresh);
      expect(calls).toBe(0);
    });
  });
});
