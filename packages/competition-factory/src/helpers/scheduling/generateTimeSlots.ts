import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { timeToDate, extractTime, tidyTime } from '@Tools/dateTime';
import { now } from '@Tools/clock';

// constants and types
import { OBJECT } from '@Constants/attributeConstants';
import type { Booking } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

type GenerateTimeSlotsArgs = {
  includeBookingTypes?: string[];
  courtDate: any;
};

export function generateTimeSlots(params: GenerateTimeSlotsArgs): ResultType & { timeSlots?: any[] } {
  const paramsCheck = checkRequiredParameters(params, [{ courtDate: true, _ofType: OBJECT }]);
  if (paramsCheck.error) return paramsCheck;

  const { includeBookingTypes = [], courtDate } = params;

  const timeSlots: any[] = [];
  let startTime = timeToDate(courtDate.startTime, now());

  ((courtDate.bookings ?? []) as Booking[])
    .filter((booking) => !booking.bookingType || !includeBookingTypes.includes(booking.bookingType))
    .sort((a, b) => (tidyTime(a.startTime) || '').localeCompare(tidyTime(b.startTime) || ''))
    .forEach((booking) => {
      const timeSlot = {
        startTime: extractTime(startTime.toISOString()),
        endTime: booking.startTime,
      };
      // TODO(B10): A booking beginning after closing extends the returned free slot past closing.
      if (timeToDate(booking.startTime, now()) > startTime) {
        timeSlots.push(timeSlot);
      }
      if (timeToDate(booking.endTime, now()) > startTime) {
        startTime = timeToDate(booking.endTime, now());
      }
    });

  const timeSlot = {
    startTime: extractTime(startTime.toISOString()),
    endTime: courtDate.endTime,
  };
  if (timeToDate(courtDate.endTime, now()) > startTime) {
    timeSlots.push(timeSlot);
  }

  return { timeSlots };
}
