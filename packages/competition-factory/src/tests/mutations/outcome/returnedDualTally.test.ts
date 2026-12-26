import mocks from '@Assemblies/engines/mock';
import engine from '@Engines/syncEngine';
import { expect, it } from 'vitest';

// constants
import { DOUBLE_DEFAULT, DOUBLE_WALKOVER, IN_PROGRESS } from '@Constants/matchUpStatusConstants';
import { SINGLE_ELIMINATION } from '@Constants/drawDefinitionConstants';
import { POLICY_TYPE_SCORING } from '@Constants/policyConstants';
import { SINGLES } from '@Constants/matchUpTypes';
import { TEAM } from '@Constants/eventConstants';

const drawId = 'returned-dual-tally';

// A client that shows the dual while its lines are scored takes the new team score from the result.
it.each([DOUBLE_DEFAULT, DOUBLE_WALKOVER] as const)(
  'a line changed to a %s returns the score of the dual it reopens',
  (matchUpStatus) => {
    mocks.generateTournamentRecord({
      drawProfiles: [
        {
          tieFormat: {
            winCriteria: { valueGoal: 2 },
            collectionDefinitions: [
              {
                matchUpFormat: 'SET1-S:T10',
                collectionName: 'Singles',
                collectionId: 'singles',
                matchUpType: SINGLES,
                matchUpCount: 3,
                matchUpValue: 1,
              },
            ],
          },
          drawType: SINGLE_ELIMINATION,
          eventType: TEAM,
          drawSize: 4,
          drawId,
        },
      ],
      nonRandom: 9,
      setState: true,
    });
    engine.attachPolicies({ policyDefinitions: { [POLICY_TYPE_SCORING]: { requireParticipantsForScoring: false } } });
    const read = () =>
      engine.allDrawMatchUps({ drawId, inContext: true }).matchUps!.find(({ tieMatchUps }) => tieMatchUps)!;
    const [first, second] = read().tieMatchUps!.map(({ matchUpId }) => matchUpId);
    for (const matchUpId of [first, second]) {
      expect(engine.setMatchUpStatus({ outcome: { winningSide: 1 }, matchUpId, drawId }).success).toBe(true);
    }
    expect(read().winningSide).toBe(1);

    const result = engine.setMatchUpStatus({ outcome: { matchUpStatus }, matchUpId: first, drawId });
    expect(result.success).toBe(true);
    const dual = read();
    expect(dual).toMatchObject({ matchUpStatus: IN_PROGRESS, score: { scoreStringSide1: '1-0' } });
    expect(dual.winningSide).toBeUndefined();
    expect(result.tieMatchUpResult?.score).toEqual(dual.score);
  },
);
