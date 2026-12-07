import { scheduleItemSort } from '@Query/participants/getParticipantEntries';
import { describe, expect, it } from 'vitest';

describe('schedule items ordered for conflict detection', () => {
  it('orders schedule items by their scheduled date and time', () => {
    const items = [
      { matchUpId: 'c', scheduledDate: '2026-12-07', scheduledTime: '2026-12-07T14:30' },
      { matchUpId: 'a', scheduledDate: '2026-12-07', scheduledTime: '09:00' },
      { matchUpId: 'd', scheduledDate: '2026-12-08', scheduledTime: '08:00' },
      { matchUpId: 'b', scheduledDate: '2026-12-07', scheduledTime: '10:15' },
    ];
    expect([...items].sort(scheduleItemSort).map(({ matchUpId }) => matchUpId)).toEqual(['a', 'b', 'c', 'd']);
  });
});
