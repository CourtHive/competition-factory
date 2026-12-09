import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { RANKING, RATING } from '@Constants/scaleConstants';
import { WTN } from '@Constants/ratingConstants';

function scaleValuesOf(participants: { timeItems?: { itemType?: string; itemValue?: unknown }[] }[], prefix: string) {
  return participants.flatMap(
    ({ timeItems }) =>
      timeItems?.filter(({ itemType }) => itemType?.startsWith(prefix)).map(({ itemValue }) => itemValue) ?? [],
  );
}

describe('a mock category', () => {
  it('generates its rankings from its own rankingRange, both bounds included as at the top level', () => {
    const { participants = [] } = mocksEngine.generateParticipants({
      category: { categoryName: 'U18', rankingRange: [11, 20] },
      scaledParticipantsCount: 10,
      participantsCount: 10,
    });
    const rankings = scaleValuesOf(participants, `SCALE.${RANKING}.SINGLES.U18`);
    expect(rankings).toHaveLength(10);
    expect([...rankings].sort((a, b) => Number(a) - Number(b))).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  });

  it('refuses a category rankingRange that is not a [first, last] pair of numbers', () => {
    const result = mocksEngine.generateParticipants({
      category: { categoryName: 'U18', rankingRange: [11] },
      scaledParticipantsCount: 4,
      participantsCount: 4,
    });
    expect(result.error).toEqual(INVALID_VALUES);
  });

  it("overrides its rating's parameters with ratingAttributes", () => {
    const { participants = [] } = mocksEngine.generateParticipants({
      category: { ratingType: WTN, ratingAttributes: { range: [20, 25], decimalsCount: 0 } },
      scaledParticipantsCount: 12,
      participantsCount: 12,
    });
    const ratings = scaleValuesOf(participants, `SCALE.${RATING}.SINGLES.${WTN}`).map(
      (value) => (value as { wtnRating: number }).wtnRating,
    );
    expect(ratings).toHaveLength(12);
    for (const rating of ratings) {
      expect(Number.isInteger(rating)).toEqual(true);
      expect(rating).toBeGreaterThanOrEqual(20);
      expect(rating).toBeLessThanOrEqual(25);
    }
  });
});
