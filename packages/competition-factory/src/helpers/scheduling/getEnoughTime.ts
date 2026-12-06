import { generateTimeSlots } from '@Helpers/scheduling/generateTimeSlots';
import { minutesDifference, timeToDate } from '@Tools/dateTime';
import { now } from '@Tools/clock';

import type { Availability } from '@Types/tournamentTypes';

export function getEnoughTime({ averageMatchUpMinutes, includeBookingTypes, periodStartTime, periodEndTime }) {
  // TODO(B10): The period-start caller accepts a boolean booking filter, which throws with a typed booking.
  const enoughTime = (courtDate: Availability) => {
    const { timeSlots } = generateTimeSlots({
      includeBookingTypes,
      courtDate,
    });
    const availableTimeSlots = timeSlots?.filter(validTimeSlot);
    return !!availableTimeSlots?.length;
  };

  function validTimeSlot(timeSlot: Pick<Availability, 'startTime' | 'endTime'>) {
    const slotStartTime = timeToDate(timeSlot.startTime, now());
    const slotEndTime = timeToDate(timeSlot.endTime, now());
    if (slotStartTime > periodStartTime) return false;
    if (slotEndTime < periodEndTime) return false;

    const timeSlotMinutes = minutesDifference(periodStartTime, slotEndTime);
    return timeSlotMinutes >= averageMatchUpMinutes;
  }

  return { enoughTime };
}
