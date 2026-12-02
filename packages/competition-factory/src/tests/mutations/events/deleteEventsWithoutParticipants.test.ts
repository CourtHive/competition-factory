import { deleteEvents } from '@Mutate/events/deleteEvent';
import { expect, test } from 'vitest';

// constants and types
import { DOUBLES } from '@Constants/eventConstants';
import { Tournament } from '@Types/tournamentTypes';

test('deleteEvents with removePairParticipants succeeds on a record without participants', () => {
  const tournamentRecord = {
    events: [{ eventId: 'e1', eventType: DOUBLES, entries: [] }],
    tournamentId: 't1',
  } as unknown as Tournament;

  const result = deleteEvents({ tournamentRecord, eventIds: ['e1'], removePairParticipants: true });
  expect(result.success).toBe(true);
  expect(tournamentRecord.events).toEqual([]);
  expect(tournamentRecord.participants).toBeUndefined();
});
