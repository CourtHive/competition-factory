import { getParticipantIds } from '@Generators/drawDefinitions/drawTypes/adHoc/drawMatic/getParticipantIds';
import { participantScheduledMatchUps } from '@Query/matchUps/participantScheduledMatchUps';
import { calculateNewRatings } from '@Helpers/ratings/calculateNewRatings';
import { describe, expect, it } from 'vitest';

// constants
import { DUPLICATE_VALUE } from '@Constants/errorConditionConstants';

describe('participantScheduledMatchUps', () => {
  it('returns a matchUp scheduled by a bare time, with no date, in undatedMatchUps', () => {
    const matchUps: any[] = [
      { matchUpId: 'dated', schedule: { scheduledDate: '2026-12-07', scheduledTime: '10:00' } },
      { matchUpId: 'late', schedule: { scheduledTime: '14:00' } },
      { matchUpId: 'early', schedule: { scheduledTime: '09:30' } },
    ];
    const result: any = participantScheduledMatchUps({ matchUps });
    expect(Object.keys(result.scheduledMatchUps)).toEqual(['2026-12-07']);
    expect(result.undatedMatchUps.map(({ matchUpId }) => matchUpId)).toEqual(['early', 'late']);
  });
});

describe('drawMatic participant selection', () => {
  it('refuses a participant entered in more than one stage when no stage is targeted', () => {
    const drawDefinition = {
      entries: [
        { participantId: 'a', entryStage: 'MAIN' as const },
        { participantId: 'b', entryStage: 'MAIN' as const },
        { participantId: 'a', entryStage: 'VOLUNTARY_CONSOLATION' as const },
      ],
    };
    const refused: any = getParticipantIds({ drawDefinition });
    expect(refused.error).toEqual(DUPLICATE_VALUE);
    expect(refused.info.duplicateParticipantIds).toEqual(['a']);
    const targeted: any = getParticipantIds({ drawDefinition, targetStage: 'MAIN' });
    expect(targeted.participantIds).toEqual(['a', 'b']);
  });
});

describe('calculateNewRatings', () => {
  it('clamps a new rating to the scale instead of discarding the update', () => {
    // an upset at the top of the ELO scale [0, 3000] would carry the winner past the ceiling
    const atCeiling: any = calculateNewRatings({ ratingType: 'ELO', winnerRating: 2995, loserRating: 3000 });
    expect(atCeiling.newWinnerRating).toEqual(3000);
    expect(atCeiling.newLoserRating).toBeLessThan(3000);
    // and a loss at the floor stays at 0, never negative
    const atFloor: any = calculateNewRatings({ ratingType: 'ELO', winnerRating: 0, loserRating: 2 });
    expect(atFloor.newLoserRating).toEqual(0);
    expect(atFloor.newWinnerRating).toBeGreaterThan(0);
  });
});
