import { generateAndAttachLineUps } from '@Tests/testHarness/generateAndAttachLineUps';
import * as recording from '@Mutate/matchUps/outcome/plan/recordedCall';
import { describe, expect, it, vi } from 'vitest';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';

// constants and types
import { FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION } from '@Constants/drawDefinitionConstants';
import {
  CANCELLED,
  DEAD_RUBBER,
  DEFAULTED,
  IN_PROGRESS,
  TO_BE_PLAYED,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { CANNOT_CHANGE_WINNING_SIDE, RESULTS_DOWNSTREAM } from '@Constants/errorConditionConstants';
import type { DrawTypeUnion } from '@Types/tournamentTypes';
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

/** a walkover carried to a consolation match, one of its lines entered, then the walkover withdrawn */
function withdrawnWalkover(drawType: DrawTypeUnion, lineOutcome: MatchUpOutcome) {
  generateDraw(drawType);
  const first = dual('MAIN', 1).matchUpId;
  const second = dual('MAIN', 2).matchUpId;
  enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
  enter(second, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
  expect(dual('CONSOLATION', 1).winningSide).toBeDefined();
  const line = defined(dual('CONSOLATION', 1).tieMatchUps?.[0]).matchUpId;
  enter(line, lineOutcome);
  enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
  return { first, second, line };
}

describe.each([FIRST_MATCH_LOSER_CONSOLATION, FIRST_ROUND_LOSER_CONSOLATION] as const)('%s', (drawType) => {
  it('a team match with a played line is in progress again once the walkover carried to it is withdrawn', () => {
    const { second, line } = withdrawnWalkover(drawType, { winningSide: 1 });
    const reopened = dual('CONSOLATION', 1);
    expect(reopened.winningSide).toBeUndefined();
    expect(reopened.matchUpStatus).toBe(IN_PROGRESS);
    expect(reopened.score?.sets?.[0]).toMatchObject({ side1Score: 1, side2Score: 0 });

    // the played line keeps both teams where they are until it is cleared
    const teams = reopened.sides?.map((side) => side.participantId);
    expect(call(second, { winningSide: 2 }).error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    expect(dual('CONSOLATION', 1).sides?.map((side) => side.participantId)).toEqual(teams);
    enter(line, { matchUpStatus: TO_BE_PLAYED });
    enter(second, { winningSide: 2 });
  });

  it.each([CANCELLED, DEAD_RUBBER] as const)('a line entered as %s does not put it in progress', (matchUpStatus) => {
    const { first, second } = withdrawnWalkover(drawType, { matchUpStatus });
    const reopened = dual('CONSOLATION', 1);
    expect(reopened.matchUpStatus).toBe(TO_BE_PLAYED);
    expect(reopened.score?.sets?.length ?? 0).toBe(0);

    // nothing was played, so both matches that feed it can still change
    enter(second, { winningSide: 2 });
    enter(first, { matchUpStatus: TO_BE_PLAYED });
  });

  it.each([WALKOVER, DEFAULTED] as const)('a line entered as %s for a team still waiting counts', (matchUpStatus) => {
    generateDraw(drawType);
    const first = dual('MAIN', 1).matchUpId;
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, true);
    const waiting = dual('CONSOLATION', 1);
    const winningSide = defined(waiting.sides?.find((side) => side.participantId)).sideNumber;
    enter(defined(waiting.tieMatchUps?.[0]).matchUpId, { matchUpStatus, winningSide });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    const points = { [`side${winningSide}Score`]: 1 };
    expect(dual('CONSOLATION', 1).matchUpStatus).toBe(IN_PROGRESS);
    expect(dual('CONSOLATION', 1).score?.sets?.[0]).toMatchObject(points);

    // it holds the team there until it is cleared
    const line = defined(waiting.tieMatchUps?.[0]).matchUpId;
    expect(call(first, { matchUpStatus: TO_BE_PLAYED }).error).toEqual(RESULTS_DOWNSTREAM);
    expect(call(first, { matchUpStatus: WALKOVER, winningSide: 2 }).error).toEqual(CANNOT_CHANGE_WINNING_SIDE);
    enter(line, { matchUpStatus: TO_BE_PLAYED });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 2 });
    enter(first, { matchUpStatus: WALKOVER, winningSide: 1 });
    enter(line, { matchUpStatus, winningSide });

    // and still counts when the opponent arrives
    const recorded = vi.spyOn(recording, 'recordWholeCall');
    enter(dual('MAIN', 2).matchUpId, { matchUpStatus: WALKOVER, winningSide: 1 }, false);
    expect(recorded).not.toHaveBeenCalled();
    recorded.mockRestore();
    expect(dual('CONSOLATION', 1).sides?.filter((side) => side.participantId).length).toBe(2);
    expect(dual('CONSOLATION', 1).matchUpStatus).toBe(IN_PROGRESS);
    expect(dual('CONSOLATION', 1).score?.sets?.[0]).toMatchObject(points);
  });
});
