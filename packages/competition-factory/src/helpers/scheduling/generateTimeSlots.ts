import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { timeToDate, extractTime, tidyTime } from '@Tools/dateTime';
import { now } from '@Tools/clock';

// constants and types
import { ARRAY, OBJECT } from '@Constants/attributeConstants';
import type { Booking } from '@Types/tournamentTypes';
import { ResultType } from '@Types/factoryTypes';

type GenerateTimeSlotsArgs = {
  includeBookingTypes?: string[];
  courtDate: any;
};

export function generateTimeSlots(params: GenerateTimeSlotsArgs): ResultType & { timeSlots?: any[] } {
  const paramsCheck = checkRequiredParameters(params, [
    { courtDate: true, _ofType: OBJECT },
    { includeBookingTypes: false, _ofType: ARRAY },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { includeBookingTypes = [], courtDate } = params;

  const timeSlots: any[] = [];
  let startTime = timeToDate(courtDate.startTime, now());
  const closingTime = courtDate.endTime ? timeToDate(courtDate.endTime, now()) : undefined;

  ((courtDate.bookings ?? []) as Booking[])
    .filter((booking) => !booking.bookingType || !includeBookingTypes.includes(booking.bookingType))
    .sort((a, b) => (tidyTime(a.startTime) || '').localeCompare(tidyTime(b.startTime) || ''))
    .forEach((booking) => {
      // a free slot ends at the booking or at closing, whichever is first: a booking beginning after closing does not
      // extend the court's day
      const bookingStart = timeToDate(booking.startTime, now());
      const slotEndsAtClosing = closingTime && closingTime < bookingStart;
      const timeSlot = {
        startTime: extractTime(startTime.toISOString()),
        endTime: slotEndsAtClosing ? courtDate.endTime : booking.startTime,
      };
      if ((slotEndsAtClosing ? closingTime : bookingStart) > startTime) {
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
