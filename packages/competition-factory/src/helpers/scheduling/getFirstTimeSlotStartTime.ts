import { extractTime, minutesDifference, timeToDate } from '@Tools/dateTime';
import { generateTimeSlots } from '@Helpers/scheduling/generateTimeSlots';
import { getDateTimeBoundary } from '@Helpers/scheduling/getTimeBoundary';
import { getCourtDateAvailability } from './getCourtDateAvailability';
import { now } from '@Tools/clock';

import type { Court } from '@Types/tournamentTypes';

export function getFirstTimeSlotStartTime({
  averageMinutes,
  startTime,
  endTime,
  courts,
  date,
}: {
  averageMinutes: number;
  startTime?: string;
  endTime?: string;
  courts?: Court[];
  date: string;
}) {
  // find the first timeSlot across all courts between startTime and endTime that can accommodate averageMatchUpMinutes
  // TODO(B10): Without courts or explicit hours, calculating the time boundary throws.
  startTime =
    startTime ||
    getDateTimeBoundary({ courts, scheduleDate: date, startTime: true } as Parameters<typeof getDateTimeBoundary>[0]);
  endTime =
    endTime ||
    getDateTimeBoundary({ courts, scheduleDate: date, endTime: true } as Parameters<typeof getDateTimeBoundary>[0]);

  let firstTimeSlotStartTime: string | undefined;
  if (startTime && endTime) {
    const dateStartTime = timeToDate(startTime, now());
    const dateEndTime = timeToDate(endTime, now());
    for (const court of courts ?? []) {
      if (!Array.isArray(court.dateAvailability)) continue;
      const courtDate = getCourtDateAvailability({ court, date });
      const { timeSlots } = generateTimeSlots({ courtDate });
      timeSlots?.forEach((timeSlot) => {
        const timeSlotStartTime = timeToDate(timeSlot.startTime, now());
        const timeSlotEndTime = timeToDate(timeSlot.endTime, now());
        // TODO(B10): A 09:00–12:00 window is rejected for a 10:00 start, but admits an hour before a 09:30 end.
        if (timeSlotStartTime > dateEndTime || timeSlotStartTime < dateStartTime) return false;
        if (timeSlotEndTime < dateStartTime) return false;
        const timeSlotMinutes = minutesDifference(timeSlotStartTime, timeSlotEndTime);
        const available = timeSlotMinutes >= averageMinutes;
        if (available) {
          const timeString = extractTime(timeSlotStartTime.toISOString());
          if (timeString && (!firstTimeSlotStartTime || timeString < firstTimeSlotStartTime)) {
            firstTimeSlotStartTime = timeString;
          }
        }
        return undefined;
      });
    }
  }

  return { firstTimeSlotStartTime };
}
