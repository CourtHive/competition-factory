import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

// constants
import { INVALID_VALUES } from '@Constants/errorConditionConstants';

describe('an eventProfile ballType', () => {
  it("is written onto the event's category, where the event's ball type is kept", () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({
      eventProfiles: [
        { eventName: 'with category', ballType: 'STAGE1GREEN', category: { ageCategoryCode: 'U10' } },
        { eventName: 'without category', ballType: 'STAGE2ORANGE' },
      ],
    });
    const [withCategory, withoutCategory] = tournamentRecord.events ?? [];
    expect(withCategory.category).toMatchObject({ ageCategoryCode: 'U10', ballType: 'STAGE1GREEN' });
    expect(withoutCategory.category?.ballType).toEqual('STAGE2ORANGE');
    for (const event of [withCategory, withoutCategory]) expect(Object.keys(event)).not.toContain('ballType');
  });

  it('is refused when it is not a ball type, or when the category names another', () => {
    const unknown = mocksEngine.generateTournamentRecord({ eventProfiles: [{ ballType: 'BOUNCY' }] });
    expect(unknown.error).toEqual(INVALID_VALUES);
    const conflicting = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ ballType: 'STAGE1GREEN', category: { ageCategoryCode: 'U10', ballType: 'STAGE3RED' } }],
    });
    expect(conflicting.error).toEqual(INVALID_VALUES);
  });
});
