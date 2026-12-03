import { getScheduleTimes } from '@Helpers/scheduling/getScheduleTimes';
import { expect, it, vi } from 'vitest';

// constants
import { MISSING_VALUE } from '@Constants/errorConditionConstants';

/**
 * A period whose court availability is refused refuses the schedule times: the error is the result, not an entry in
 * the timing profile beside the periods that were read.
 */
vi.mock('@Helpers/scheduling/getCourtsAvailableAtPeriodStart', () => ({
  getCourtsAvailableAtPeriodStart: () => ({ error: MISSING_VALUE }),
}));

it('getScheduleTimes returns a period refusal as its result', () => {
  const result: any = getScheduleTimes({
    averageMatchUpMinutes: 90,
    date: '2026-06-01',
    startTime: '08:00',
    endTime: '10:00',
    periodLength: 30,
    courts: [],
  });
  expect(result.error).toEqual(MISSING_VALUE);
  expect(result.timingProfile).toBeUndefined();
  expect(result.scheduleTimes).toBeUndefined();
});
