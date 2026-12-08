import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { RATING } from '@Constants/scaleConstants';
import { WTN } from '@Constants/ratingConstants';

function scaleValuesOf(participants: { timeItems?: { itemType?: string; itemValue?: unknown }[] }[], prefix: string) {
  return participants.flatMap(
    ({ timeItems }) =>
      timeItems?.filter(({ itemType }) => itemType?.startsWith(prefix)).map(({ itemValue }) => itemValue) ?? [],
  );
}

describe('a mock category', () => {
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
