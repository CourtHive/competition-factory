import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import { describe, expect, it } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import { IN_PROGRESS, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-reopened-with-its-points';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const dual = (stage: string, roundPosition: number) =>
  defined(duals().find((m) => m.stage === stage && m.roundNumber === 1 && m.roundPosition === roundPosition));

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION])('%s', (drawType) => {
  it('a team match with a played line is in progress again once the walkover carried to it is withdrawn', () => {
    mocks.generateTournamentRecord({
      drawProfiles: [{ drawSize: 8, drawType, drawId, tieFormat, eventType: TEAM } as any],
      nonRandom: 1,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    generateAndAttachLineUps(engine, { useDefaultEventRanking: true, drawId } as any);
    const enter = (matchUpId: string, outcome: MatchUpOutcome, propagateExitStatus?: boolean) => {
      const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId, propagateExitStatus });
      expect(result.success).toBe(true);
    };
    const first = dual('MAIN', 1).matchUpId;
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
    enter(dual('MAIN', 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    expect(dual('CONSOLATION', 1).winningSide).toBeDefined();
    const line = defined(dual('CONSOLATION', 1).tieMatchUps?.[0]);
    enter(line.matchUpId, { winningSide: 1 });

    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    const reopened = dual('CONSOLATION', 1);
    expect(reopened.winningSide).toBeUndefined();
    expect(reopened.matchUpStatus).toBe(IN_PROGRESS);
    expect(reopened.score?.sets?.[0]).toMatchObject({ side1Score: 1, side2Score: 0 });
  });
});
