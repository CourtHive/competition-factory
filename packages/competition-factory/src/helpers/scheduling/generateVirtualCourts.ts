import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { generateTimeSlots } from '@Helpers/scheduling/generateTimeSlots';
import { isValidDateString, timeStringMinutes } from '@Tools/dateTime';
import { pushGlobalLog } from '@Functions/global/globalLog';
import { makeDeepCopy } from '@Tools/makeDeepCopy';

// constants
import { INVALID_BOOKINGS, INVALID_DATE, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { Availability, Booking } from '@Types/tournamentTypes';
import type { ResultType } from '@Types/factoryTypes';

/** A booking to place: on its court when it names one, otherwise on the court with free time around it. */
export type VirtualCourtBooking = {
  courtId?: string;
  venueId?: string;
  startTime?: string;
  endTime?: string;
  periodLength?: number;
  averageMinutes?: number;
  recoveryMinutes?: number;
  matchUpId?: string;
};

/** A court as `generateVirtualCourts` reads it: its id, name and stored availability. */
export type VirtualCourtInput = {
  courtId: string;
  courtName?: string;
  dateAvailability?: Availability[];
};

/** One day of a virtual court: the court's availability on the date with the placed bookings added. */
export type VirtualCourtAvailability = {
  bookings: (Booking | VirtualCourtBooking)[];
  startTime?: string;
  endTime?: string;
  date?: string;
};

export type VirtualCourt = {
  courtId: string;
  courtName?: string;
  dateAvailability: VirtualCourtAvailability[];
};

type GenerateVirtualCourtsArgs = {
  courts: VirtualCourtInput[];
  /** the date the virtual courts stand for */
  scheduleDate: string;
  bookings?: VirtualCourtBooking[];
  /** per court, by index: the end time of time already allocated from the court's start */
  remainingScheduleTimes?: string[];
  /** `true` drops every booking; a list of dates drops them when it holds `scheduleDate` */
  clearScheduleDates?: boolean | string[];
  periodLength?: number;
};

export function generateVirtualCourts(params: GenerateVirtualCourtsArgs): ResultType & {
  /** the courts given, on a refusal for an empty list */
  courts?: VirtualCourtInput[];
  virtualCourts?: VirtualCourt[];
  /** the court-less bookings placed on a court */
  assignedBookings?: VirtualCourtBooking[];
  /** court-less bookings no court had time for */
  unbookedMatchUpIds?: string[];
} {
  const { remainingScheduleTimes = [], clearScheduleDates, periodLength = 30, scheduleDate, courts = [] } = params;
  let { bookings = [] } = params;

  if (!Array.isArray(courts) || !courts.length) return { error: INVALID_VALUES, courts };
  if (!Array.isArray(bookings)) return { error: INVALID_BOOKINGS };
  if (!isValidDateString(scheduleDate)) return { error: INVALID_DATE };

  if (clearScheduleDates) {
    if (Array.isArray(clearScheduleDates)) {
      if (clearScheduleDates.includes(scheduleDate)) bookings = [];
    } else {
      bookings = [];
    }
  }

  const unbookedMatchUpIds: string[] = [];
  const knownCourtIds = new Set(courts.map(({ courtId }) => courtId));

  const { courtBookings, unassignedBookings } = bookings.reduce<{
    courtBookings: Record<string, VirtualCourtBooking[]>;
    unassignedBookings: VirtualCourtBooking[];
  }>(
    (accumulator, booking) => {
      const { courtId } = booking;
      // a booking naming a court that is not among the courts has nowhere to go: it is reported, not silently dropped
      if (courtId && !knownCourtIds.has(courtId)) {
        if (booking.matchUpId) unbookedMatchUpIds.push(booking.matchUpId);
        pushGlobalLog({ method: 'generateVirtualCourts', unknownCourtBooking: booking });
      } else if (courtId) {
        if (accumulator.courtBookings[courtId]) {
          accumulator.courtBookings[courtId].push(booking);
        } else {
          accumulator.courtBookings[courtId] = [booking];
        }
      } else {
        accumulator.unassignedBookings.push(booking);
      }
      return accumulator;
    },
    { courtBookings: {}, unassignedBookings: [] },
  );

  const inProcessCourts = courts.map((court, index) => {
    const { courtId, courtName } = court;
    const bookingsThisCourt = courtBookings[courtId] ?? [];
    const availability = getCourtDateAvailability({ date: scheduleDate, court }) ?? {};
    const { bookings: existingBookings = [], startTime, endTime, date } = availability;

    const allocatedTimeBooking = remainingScheduleTimes[index] && {
      startTime,
      endTime: remainingScheduleTimes[index],
    };

    const amendedBookings = [
      allocatedTimeBooking,
      ...makeDeepCopy(existingBookings, false, true),
      ...bookingsThisCourt,
    ].filter(Boolean) as VirtualCourtAvailability['bookings'];

    return {
      courtId,
      courtName,
      dateAvailability: {
        bookings: amendedBookings,
        startTime,
        endTime,
        date,
      },
    };
  });

  unassignedBookings.sort((a, b) => timeStringMinutes(a.startTime) - timeStringMinutes(b.startTime));

  const getCourtTimeSlots = () =>
    inProcessCourts.flatMap((court) => {
      const courtDate = court.dateAvailability;
      const { timeSlots = [] } = generateTimeSlots({ courtDate });
      return {
        courtName: court.courtName,
        courtId: court.courtId,
        timeSlots,
      };
    });

  const assignedBookings: VirtualCourtBooking[] = [];

  for (const unassignedBooking of unassignedBookings) {
    const { startTime, endTime, averageMinutes, recoveryMinutes, matchUpId } = unassignedBooking;
    const startMinutes = timeStringMinutes(startTime);
    const endMinutes = timeStringMinutes(endTime);
    const courtTimeSlots = getCourtTimeSlots();
    const bestCourt = courtTimeSlots.reduce((best: any, { courtId, courtName, timeSlots }) => {
      let startDifference;
      const timeSlot = timeSlots.find(({ startTime, endTime }) => {
        startDifference = timeStringMinutes(startTime) - startMinutes;
        const startFits = startMinutes >= timeStringMinutes(startTime);
        const endFits = endMinutes <= timeStringMinutes(endTime);
        return (
          endFits &&
          best.startDifference !== 0 &&
          (((startDifference === 0 || startDifference + periodLength >= 0) &&
            (best.startDifference === undefined || startDifference < best.startDifference)) ||
            startFits)
        );
      });
      return timeSlot ? { courtName, courtId, startDifference } : best;
    }, {});

    if (bestCourt.courtId) {
      const booking = {
        averageMinutes,
        recoveryMinutes,
        matchUpId,
        startTime,
        endTime,
      };
      assignedBookings.push(booking);
      const virtualCourt = inProcessCourts.find(({ courtId }) => courtId === bestCourt.courtId);
      virtualCourt?.dateAvailability.bookings.push(booking);
    } else {
      // no court has free time that ends around it (it runs past every court's close): reported, never silently dropped
      if (unassignedBooking.matchUpId) unbookedMatchUpIds.push(unassignedBooking.matchUpId);
      pushGlobalLog({ method: 'generateVirtualCourts', unassignedBooking });
    }
  }

  const virtualCourts: VirtualCourt[] = inProcessCourts.map(({ courtId, courtName, dateAvailability }) => ({
    dateAvailability: [dateAvailability],
    courtName,
    courtId,
  }));

  return { virtualCourts, assignedBookings, unbookedMatchUpIds };
}
