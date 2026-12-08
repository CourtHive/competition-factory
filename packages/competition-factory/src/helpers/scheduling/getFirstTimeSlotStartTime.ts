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
  // without courts there is no boundary to find, and no slot
  startTime = startTime || getDateTimeBoundary({ courts: courts ?? [], scheduleDate: date, startTime: true });
  endTime = endTime || getDateTimeBoundary({ courts: courts ?? [], scheduleDate: date, endTime: true });

  let firstTimeSlotStartTime: string | undefined;
  if (startTime && endTime) {
    const dateStartTime = timeToDate(startTime, now());
    const dateEndTime = timeToDate(endTime, now());
    for (const court of courts ?? []) {
      if (!Array.isArray(court.dateAvailability)) continue;
      const courtDate = getCourtDateAvailability({ court, date });
      const { timeSlots } = generateTimeSlots({ courtDate });
      timeSlots?.forEach((timeSlot) => {
        // only the part of the slot inside the window counts: a slot opening before the window starts at the window's
        // start, and one running past the window's end has only the minutes before it
        const slotStart = timeToDate(timeSlot.startTime, now());
        const slotEnd = timeToDate(timeSlot.endTime, now());
        const timeSlotStartTime = slotStart < dateStartTime ? dateStartTime : slotStart;
        const timeSlotEndTime = slotEnd > dateEndTime ? dateEndTime : slotEnd;
        if (timeSlotEndTime <= timeSlotStartTime) return false;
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
