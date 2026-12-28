import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';
import { defined } from '@Tests/helpers/defined';
import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants and types
import {
  ABANDONED,
  COMPLETED,
  DEFAULTED,
  DOUBLE_DEFAULT,
  DOUBLE_WALKOVER,
  WALKOVER,
} from '@Constants/matchUpStatusConstants';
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

it.each([
  { status: DOUBLE_WALKOVER, score: undefined },
  { status: DOUBLE_DEFAULT, score: '2-0' },
  { status: WALKOVER, winningSide: 1, score: undefined },
  { status: DEFAULTED, winningSide: 1, score: '2-0' },
] as const)('a walkover takes the score of a team match away and a default keeps it: $status', (entered) => {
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

  const { status: matchUpStatus, score } = entered;
  const winningSide = 'winningSide' in entered ? entered.winningSide : undefined;
  const { error } = engine.setMatchUpStatus({
    outcome: { matchUpStatus, winningSide },
    matchUpId: played.matchUpId,
    propagateExitStatus: true,
    drawId,
  });
  expect(error).toBeUndefined();
  const left = dual('Main', 1, 3);
  expect(left.matchUpStatus).toBe(matchUpStatus);
  expect(left.score?.scoreStringSide1).toBe(score);
  // the lines were played, and stay
  expect(left.tieMatchUps?.filter((line) => line.matchUpStatus === COMPLETED).length).toBe(2);
});
