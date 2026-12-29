import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import {
  FEED_IN_CHAMPIONSHIP,
  FIRST_MATCH_LOSER_CONSOLATION,
  SINGLE_ELIMINATION,
} from '@Constants/drawDefinitionConstants';
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'a-line-sends-no-exit-on';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const duals = () => (engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? []).filter((m) => m.tieMatchUps);
const dual = (stage: string, roundPosition: number) =>
  defined(duals().find((m) => m.stage === stage && m.roundNumber === 1 && m.roundPosition === roundPosition));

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
  engine.setMatchUpStatus({ matchUpId, outcome, drawId, propagateExitStatus });
const enter = (...args: Parameters<typeof call>) => expect(call(...args).success).toBe(true);

describe.each([SINGLE_ELIMINATION, FIRST_MATCH_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP] as const)('%s', (drawType) => {
  // a line sends no exit on, whatever its status, so clearing its match leaves nothing else to do
  it.each([DOUBLE_WALKOVER, DOUBLE_DEFAULT] as const)(
    'clearing the team walkover leaves a line that is a %s',
    (matchUpStatus) => {
      generateDraw(drawType);
      const match = () => dual('MAIN', 1);
      const next = () =>
        defined(duals().find((m) => m.stage === 'MAIN' && m.roundNumber === 2 && m.roundPosition === 1));
      const { matchUpId } = match();
      enter(matchUpId, { matchUpStatus: WALKOVER, winningSide: 2 }, false);
      enter(defined(match().tieMatchUps?.[1]).matchUpId, { matchUpStatus });
      expect(next().sides?.filter((side) => side.participantId)).toHaveLength(1);
      const recorded = vi.spyOn(recording, 'recordWholeCall');
      const outcome = { matchUpStatus: TO_BE_PLAYED, score: { scoreStringSide1: '', scoreStringSide2: '' } } as const;
      const result = engine.setMatchUpStatus({ matchUpId, outcome, drawId });
      const calls = recorded.mock.calls.length;
      recorded.mockRestore();
      expect([result.success, calls]).toEqual([true, 0]);
      // the winner leaves the next match too
      expect(next().sides?.filter((side) => side.participantId)).toHaveLength(0);
      expect(match().winningSide).toBeUndefined();
      expect(match().tieMatchUps?.[1].matchUpStatus).toBe(matchUpStatus);
    },
  );
});
