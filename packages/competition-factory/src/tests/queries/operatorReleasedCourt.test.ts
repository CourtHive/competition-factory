import { matchUpResultRow, matchUpRowSet } from '@Query/readModel';
import { describe, expect, it } from 'vitest';

// constants and types
import { ASSIGN_COURT, COURT_ORDER } from '@Constants/timeItemConstants';

const ctx = { tournamentId: 't', providerId: 'p', published: false, embargo: null };
describe('court release deltas', () => {
  it.each([true, false])('removes a cleared order on full and incremental rows, legacy %s', (legacy) => {
    const schedule = { scheduledDate: '2026-12-19', scheduledTime: '14:00', venueId: 'west' };
    const release = legacy
      ? {
          schedule,
          timeItems: [
            { itemType: ASSIGN_COURT, itemValue: '' },
            { itemType: COURT_ORDER, itemValue: '' },
          ],
        }
      : { schedule: { ...schedule, courtId: '', courtOrder: '' } };
    const match: object = { matchUpId: 'm', ...release };
    const expected = {
      scheduled_date: schedule.scheduledDate,
      scheduled_time: schedule.scheduledTime,
      court_id: null,
      court_order: null,
      venue_id: schedule.venueId,
    };
    expect(matchUpRowSet(match, ctx).matchUpRows[0]).toMatchObject(expected);
    expect(matchUpResultRow(match, ctx.tournamentId, ctx.providerId)).toMatchObject(expected);
  });
});
