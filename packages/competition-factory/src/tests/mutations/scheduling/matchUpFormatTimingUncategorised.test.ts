import mocksEngine from '@Assemblies/engines/mock';
import tournamentEngine from '@Engines/syncEngine';
import { describe, expect, it } from 'vitest';

// constants and fixtures
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { FORMAT_STANDARD } from '@Fixtures/scoring/matchUpFormats';

// modifyMatchUpFormatTiming writes per-category timing. An entry naming neither categoryNames nor categoryTypes was
// dropped while the rest of the call was written; it is now refused, and nothing is written
const named = { categoryNames: ['U18'], minutes: { default: 80 } };
const uncategorised = { minutes: { default: 70 } };

describe('modifyMatchUpFormatTiming refuses an entry that names no category', () => {
  it.each([
    ['averageTimes', { averageTimes: [named, uncategorised] }],
    ['recoveryTimes', { recoveryTimes: [named, uncategorised] }],
    ['an empty categoryNames', { averageTimes: [named, { categoryNames: [], minutes: { default: 70 } }] }],
  ])('%s', (_label, times) => {
    const {
      eventIds: [eventId],
    } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
    const before = JSON.stringify(tournamentEngine.getTournament().tournamentRecord);

    for (const scope of [{}, { eventId }]) {
      const result: any = tournamentEngine.modifyMatchUpFormatTiming({
        matchUpFormat: FORMAT_STANDARD,
        ...scope,
        ...times,
      });
      expect(result.error).toEqual(INVALID_VALUES);
      expect(result.context).toBeDefined();
    }
    expect(JSON.stringify(tournamentEngine.getTournament().tournamentRecord)).toEqual(before);
  });

  it('writes entries that each name a category', () => {
    mocksEngine.generateTournamentRecord({ setState: true });
    const result: any = tournamentEngine.modifyMatchUpFormatTiming({
      averageTimes: [named, { categoryTypes: ['JUNIOR'], minutes: { default: 75 } }],
      matchUpFormat: FORMAT_STANDARD,
    });
    expect(result.success).toBe(true);
    const { averageMinutes } = tournamentEngine.getMatchUpFormatTiming({
      matchUpFormat: FORMAT_STANDARD,
      categoryName: 'U18',
    });
    expect(averageMinutes).toEqual(80);
  });
});
