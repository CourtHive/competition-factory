import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import { ABANDONED, COMPLETED, DOUBLE_WALKOVER } from '@Constants/matchUpStatusConstants';
import { DOUBLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import type { MatchUpOutcome } from '@Types/factoryTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'team-double-exit';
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
const dual = (structureName: string, roundNumber: number, roundPosition: number) =>
  defined(
    engine
      .allDrawMatchUps({ drawId, inContext: true })
      .matchUps?.find(
        (m) =>
          m.structureName === structureName &&
          m.roundPosition === roundPosition &&
          m.roundNumber === roundNumber &&
          !m.collectionId,
      ),
  );
const enter = (matchUpId: string, outcome: MatchUpOutcome) =>
  expect(engine.setMatchUpStatus({ matchUpId, outcome, drawId }).success).toBe(true);

it('a double walkover takes the score of a team match away, also where its loser stands in a called-off match', () => {
  mocks.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, drawType: DOUBLE_ELIMINATION, drawId, eventType: TEAM, tieFormat } as any],
    nonRandom: 1,
    setState: true,
  });
  engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
  const { outcome } = mocks.generateOutcomeFromScoreString({
    matchUpFormat: FORMAT_STANDARD,
    scoreString: '6-1 6-1',
    winningSide: 1,
  });
  const played = dual('Main', 1, 3);
  for (const line of played.tieMatchUps?.slice(0, 2) ?? []) enter(line.matchUpId, outcome);
  enter(dual('Main', 1, 4).matchUpId, { winningSide: 1 });
  const calledOff = [1, 2].map((position) => dual('Backdraw', 1, position)).find((m) => m.sides?.[1]?.participantId);
  enter(defined(calledOff).matchUpId, { matchUpStatus: ABANDONED });
  expect(dual('Main', 1, 3).score?.scoreStringSide1).toBe('2-0');

  enter(played.matchUpId, { matchUpStatus: DOUBLE_WALKOVER });
  const doubled = dual('Main', 1, 3);
  expect(doubled.matchUpStatus).toBe(DOUBLE_WALKOVER);
  expect(doubled.score?.scoreStringSide1).toBeUndefined();
  // the lines were played, and stay
  expect(doubled.tieMatchUps?.filter((line) => line.matchUpStatus === COMPLETED).length).toBe(2);
});
