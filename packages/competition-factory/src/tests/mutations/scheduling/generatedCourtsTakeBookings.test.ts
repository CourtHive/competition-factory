import garman from '@Assemblies/generators/scheduling/garman/garman';
import { expect, it } from 'vitest';

const date = '2026-12-09';
const window = { startTime: '08:00', endTime: '12:00' };
const bookings = [{ matchUpId: 'm1', startTime: '08:00', endTime: '09:30', averageMinutes: 90 }];

it('gives each generated court an id of its own', () => {
  const courts = garman.courtGenerator({ ...window, count: 3, date });
  const courtIds = courts.map(({ courtId }) => courtId);
  expect(courtIds.every((courtId) => typeof courtId === 'string' && courtId.length > 0)).toBe(true);
  expect(new Set(courtIds).size).toEqual(3);
});

it.each([
  { label: 'a count of courts', args: { courtsCount: 1 } },
  { label: 'generated courts', args: { courts: garman.courtGenerator({ ...window, count: 1, date }) } },
  {
    label: 'a named court (control)',
    args: { courts: [{ courtId: 'c1', dateAvailability: [{ date, ...window }] }] },
  },
])('places a court-less booking on $label', ({ args }) => {
  const result = garman.getScheduleTimes({ ...window, date, bookings, ...args });
  expect(result.unbookedMatchUpIds).toEqual([]);
  expect(result.scheduleTimes?.map(({ scheduleTime }) => scheduleTime)).toEqual(['09:30']);
});
