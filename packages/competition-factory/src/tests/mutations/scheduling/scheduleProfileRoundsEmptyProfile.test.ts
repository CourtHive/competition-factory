import tournamentEngine from '@Engines/syncEngine';
import mocksEngine from '@Assemblies/engines/mock';
import { expect, test } from 'vitest';

/**
 * A run with no stored scheduling profile schedules nothing — and reports so in the shape every other run reports in.
 * It returned only `{ success: true }`, so a caller reading `noTimeMatchUpIds` or `scheduledMatchUpIds` threw.
 */
test('scheduleProfileRounds without a scheduling profile returns empty maps, and writes nothing', () => {
  mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 4 }],
    drawProfiles: [{ drawSize: 16 }],
    setState: true,
  });
  expect(tournamentEngine.getSchedulingProfile().schedulingProfile ?? []).toEqual([]);
  const before = tournamentEngine.getTournament().tournamentRecord;

  const result = tournamentEngine.scheduleProfileRounds();
  expect(result.success).toEqual(true);
  expect(result.scheduledMatchUpIds).toEqual({});
  expect(result.noTimeMatchUpIds).toEqual({});
  expect(result.matchUpScheduleTimes).toEqual({});
  expect(result.overLimitMatchUpIds).toEqual({});
  expect(result.scheduledDates).toEqual([]);
  expect(Object.values(result.noTimeMatchUpIds).flat()).toEqual([]);

  expect(tournamentEngine.getTournament().tournamentRecord).toEqual(before);
});

test('scheduleProfileRounds without a scheduling profile, for named dates, keys nothing it did not plan', () => {
  const { startDate } = mocksEngine.generateTournamentRecord({
    venueProfiles: [{ courtsCount: 4 }],
    drawProfiles: [{ drawSize: 16 }],
    setState: true,
  }).tournamentRecord;

  const result = tournamentEngine.scheduleProfileRounds({ scheduleDates: [startDate] });
  expect(result.success).toEqual(true);
  expect(result.scheduledDates.length).toEqual(Object.keys(result.scheduledMatchUpIds).length);
  expect(Object.values(result.scheduledMatchUpIds).flat()).toEqual([]);
  expect(Object.values(result.noTimeMatchUpIds).flat()).toEqual([]);
});
