import { participantScheduledMatchUps } from '@Query/matchUps/participantScheduledMatchUps';
import { describe, expect, it } from 'vitest';

describe('participantScheduledMatchUps', () => {
  it('returns a matchUp scheduled by a bare time, with no date, in undatedMatchUps', () => {
    const matchUps: any[] = [
      { matchUpId: 'dated', schedule: { scheduledDate: '2026-12-07', scheduledTime: '10:00' } },
      { matchUpId: 'late', schedule: { scheduledTime: '14:00' } },
      { matchUpId: 'early', schedule: { scheduledTime: '09:30' } },
    ];
    const result: any = participantScheduledMatchUps({ matchUps });
    expect(Object.keys(result.scheduledMatchUps)).toEqual(['2026-12-07']);
    expect(result.undatedMatchUps.map(({ matchUpId }) => matchUpId)).toEqual(['early', 'late']);
  });
});
