import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it, vi } from 'vitest';

// constants
import { INVALID_SCALE_ITEM } from '@Constants/errorConditionConstants';

/**
 * A seeding scale item the record refuses refuses the generation: the mock does not report success for a draw whose
 * requested seeds were never recorded.
 */
vi.mock('@Assemblies/generators/mocks/recordedWrites', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@Assemblies/generators/mocks/recordedWrites')>()),
  setParticipantScaleItemRecorded: () => ({ error: INVALID_SCALE_ITEM }),
}));

describe('a refused seeding scale item', () => {
  it('refuses a draw profile requesting seeds', () => {
    const result: any = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 8, seedsCount: 2 }] });
    expect(result.error).toEqual(INVALID_SCALE_ITEM);
  });

  it('refuses a flight requesting seeds', () => {
    const result: any = mocksEngine.generateTournamentRecord({
      eventProfiles: [{ drawProfiles: [{ drawSize: 8, seedsCount: 2 }] }],
    });
    expect(result.error).toEqual(INVALID_SCALE_ITEM);
  });
});
