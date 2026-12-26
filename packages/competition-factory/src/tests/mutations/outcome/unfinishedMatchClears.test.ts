import { afterEach, describe, expect, it, vi } from 'vitest';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { IN_PROGRESS, TO_BE_PLAYED, WALKOVER } from '@Constants/matchUpStatusConstants';
import { CLEAR_SCORE } from '@Constants/matchUpActionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { SINGLES, TEAM } from '@Constants/eventConstants';
import {
  FIRST_MATCH_LOSER_CONSOLATION,
  FIRST_ROUND_LOSER_CONSOLATION,
  FEED_IN_CHAMPIONSHIP,
  COMPASS,
} from '@Constants/drawDefinitionConstants';

const drawId = 'unfinished-match-clears';
const tieFormat = {
  collectionDefinitions: [
    { collectionId: 'singles', collectionName: 'Singles', matchUpType: 'SINGLES', matchUpCount: 3, matchUpValue: 1 },
  ],
  winCriteria: { valueGoal: 2 },
};
const partial = { sets: [{ setNumber: 1, side1Score: 3, side2Score: 1 }] };
const clear: MatchUpOutcome = { matchUpStatus: TO_BE_PLAYED, score: { sets: [] }, winningSide: undefined };

const matchUps = () => engine.allDrawMatchUps({ drawId, inContext: true }).matchUps ?? [];
const first = (roundPosition: number) =>
  defined(matchUps().find((m) => m.stage === 'MAIN' && m.roundNumber === 1 && m.roundPosition === roundPosition));
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  engine.setMatchUpStatus({ propagateExitStatus: true, matchUpId, outcome, drawId });
const others = (matchUpId: string) =>
  matchUps()
    .filter((m) => m.matchUpId !== matchUpId && !m.collectionId)
    .map(({ matchUpStatus, winningSide, drawPositions, score }) => ({
      matchUpStatus,
      winningSide,
      drawPositions,
      score,
    }));

afterEach(() => vi.restoreAllMocks());

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION, FEED_IN_CHAMPIONSHIP, COMPASS])(
  '%s',
  (drawType) => {
    it.each([SINGLES, TEAM])('an unfinished %s match clears beside an exit waiting for its loser', (eventType) => {
      const team = eventType === TEAM && { tieFormat, eventType };
      mocks.generateTournamentRecord({
        drawProfiles: [{ drawSize: 8, drawType, drawId, ...team } as any],
        nonRandom: 1,
        setState: true,
      });
      engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
      const { matchUpId, tieMatchUps } = first(1);
      // the loser of the match beside it takes a walkover to the consolation match both of them feed
      expect(enter(first(2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }).success).toBe(true);
      const waiting = matchUps().some((m) => m.stage !== 'MAIN' && m.matchUpStatus === WALKOVER);
      expect(waiting).toBe(true);

      const played = tieMatchUps
        ? enter(tieMatchUps[0].matchUpId, { winningSide: 1 })
        : enter(matchUpId, { matchUpStatus: IN_PROGRESS, score: partial });
      expect(played.success).toBe(true);
      expect(first(1).matchUpStatus).toBe(IN_PROGRESS);
      const before = others(matchUpId);

      const { validActions = [] } = engine.matchUpActions({ matchUpId, drawId });
      expect(validActions.map(({ type }: { type: string }) => type)).toContain(CLEAR_SCORE);
      const recorder = vi.spyOn(recording, 'recordWholeCall');
      const cleared = enter(matchUpId, clear);
      expect(cleared.success, JSON.stringify(cleared.error)).toBe(true);
      expect(recorder).not.toHaveBeenCalled();
      expect(first(1).matchUpStatus).toBe(TO_BE_PLAYED);
      expect(first(1).score?.sets?.length ?? 0).toBe(0);
      expect(others(matchUpId)).toEqual(before);
    });
  },
);
