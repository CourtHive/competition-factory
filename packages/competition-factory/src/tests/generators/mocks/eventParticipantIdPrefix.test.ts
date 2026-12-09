import mocksEngine from '@Assemblies/engines/mock';
import { describe, expect, it } from 'vitest';

describe('prefixed participant ids of events generated one at a time', () => {
  it('two events generated into one record with the same idPrefix enter their own participants', () => {
    const { tournamentRecord } = mocksEngine.generateTournamentRecord({});
    const generate = (ageCategoryCode: string) =>
      mocksEngine.generateEventWithDraw({
        drawProfile: { drawSize: 4, category: { ageCategoryCode } },
        participantsProfile: { idPrefix: 'P' },
        addToRecord: true,
        tournamentRecord,
      });
    const first = generate('U12');
    const second = generate('U14');
    expect(first.error).toBeUndefined();
    expect(second.error).toBeUndefined();

    const entriesOf = (event) => (event?.entries ?? []).map(({ participantId }) => participantId);
    const [firstEntries, secondEntries] = [entriesOf(first.event), entriesOf(second.event)];
    expect(firstEntries).toHaveLength(4);
    expect(secondEntries).toHaveLength(4);
    expect(secondEntries.filter((participantId) => firstEntries.includes(participantId))).toEqual([]);

    const participantIds = (tournamentRecord.participants ?? []).map(({ participantId }) => participantId);
    expect(new Set(participantIds).size).toEqual(participantIds.length);
    for (const participantId of [...firstEntries, ...secondEntries]) {
      expect(participantIds).toContain(participantId);
      expect(participantId).not.toContain('undefined');
    }
  });
});
