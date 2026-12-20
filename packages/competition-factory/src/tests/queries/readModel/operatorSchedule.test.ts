import { matchUpResultRow, matchUpRowSet } from '@Query/readModel';
import { describe, expect, it } from 'vitest';

// constants and types
import { ASSIGN_COURT, ASSIGN_VENUE, COURT_ORDER, SCHEDULED_TIME } from '@Constants/timeItemConstants';

const ctx = { tournamentId: 't', providerId: 'p', published: false, embargo: null };

function check(matchUp: object, expected: object) {
  const stored = { matchUpId: 'm', ...matchUp };
  const full = matchUpRowSet(stored, ctx).matchUpRows[0];
  const slim = matchUpResultRow(stored, ctx.tournamentId, ctx.providerId);
  expect(full).toMatchObject(expected);
  expect(slim).toMatchObject(expected);
}

describe('operator schedule projection', () => {
  it('keeps court, order and wall time, including the date of an ISO start', () => {
    check(
      { schedule: { courtId: 'north', courtOrder: 2, scheduledTime: '2026-12-19T14:30:00' } },
      {
        scheduled_date: '2026-12-19',
        scheduled_time: '2026-12-19T14:30:00',
        court_id: 'north',
        court_order: 2,
        schedule_projected: true,
      },
    );
  });

  it('explicitly clears placement when only the date remains', () => {
    check(
      { schedule: { scheduledDate: '2026-12-20' } },
      {
        scheduled_date: '2026-12-20',
        venue_id: null,
        scheduled_time: null,
        court_id: null,
        court_order: null,
        schedule_projected: true,
      },
    );
  });

  it('reads legacy schedule items and gives first-class fields precedence', () => {
    const timeItems = [
      { itemType: ASSIGN_COURT, itemValue: 'old' },
      { itemType: ASSIGN_VENUE, itemValue: 'west' },
      { itemType: COURT_ORDER, itemValue: 3 },
      { itemType: SCHEDULED_TIME, itemValue: '2026-12-19T14:30' },
    ];
    check({ timeItems }, { court_id: 'old', venue_id: 'west', scheduled_date: '2026-12-19', court_order: 3 });
    check({ timeItems, schedule: { courtId: 'new', courtOrder: 1 } }, { court_id: 'new', court_order: 1 });
  });
});
