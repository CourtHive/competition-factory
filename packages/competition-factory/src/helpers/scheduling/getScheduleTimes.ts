import { getUTCdateString, extractTime, extractDate, timeStringMinutes, dayMinutesToTimeString } from '@Tools/dateTime';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getCourtsAvailableAtPeriodStart } from './getCourtsAvailableAtPeriodStart';
import { calculatePeriodLength } from '@Helpers/scheduling/calculatePeriodLength';
import { generateVirtualCourts } from '@Helpers/scheduling/generateVirtualCourts';
import { getDateTimeBoundary } from '@Helpers/scheduling/getTimeBoundary';
import { getFirstTimeSlotStartTime } from './getFirstTimeSlotStartTime';
import { courtGenerator } from '@Helpers/scheduling/courtGenerator';
import { generateRange } from '@Tools/arrays';
import { now } from '@Tools/clock';

// constants and types
import { ScheduleTimesResult, ResultType } from '@Types/factoryTypes';
import { INVALID_VALUES } from '@Constants/errorConditionConstants';
import { ARRAY } from '@Constants/attributeConstants';

import type { VirtualCourtBooking, VirtualCourtInput } from '@Helpers/scheduling/generateVirtualCourts';

const ROUNDING_EPSILON = 1e-9;
const DEFAULT_AVERAGE_MATCHUP_MINUTES = 90;

type GetScheduleTimesArgs = {
  /** the day scheduled; today (UTC) when not given */
  date?: string;
  startTime?: string;
  endTime?: string;
  periodLength?: number;
  courts?: VirtualCourtInput[];
  /** without `courts`: that many courts, open for the whole window */
  courtsCount?: number;
  calculateStartTimeFromCourts?: boolean;
  /** per court, by index: the end time of time already allocated from the court's start */
  remainingScheduleTimes?: string[];
  clearScheduleDates?: boolean | string[];
  bookings?: VirtualCourtBooking[];
  averageMatchUpMinutes?: number;
};

export function getScheduleTimes(params: GetScheduleTimesArgs): ResultType & {
  /** timed matchUps at a venue with no court that no court could hold (§ 3.9 rule 4) */
  unbookedMatchUpIds?: string[];
  scheduleTimes?: ScheduleTimesResult[];
  totalMatchUps?: number;
  timingProfile?: any;
} {
  let { date = getUTCdateString(now()), startTime, endTime, periodLength, courts } = params;

  // without courts, a count of courts stands for that many courts open for the whole window
  const { courtsCount } = params;
  if (courts == null && courtsCount != null) {
    if (!Number.isInteger(courtsCount) || courtsCount < 0)
      return { error: INVALID_VALUES, info: 'courtsCount must be a whole number of courts' };
    courts = courtGenerator({ startTime, endTime, count: courtsCount, date: extractDate(date) });
  }

  const paramsCheck = checkRequiredParameters({ ...params, courts }, [{ courts: true, _ofType: ARRAY }]);
  if (paramsCheck.error) return paramsCheck;
  // the check above refuses courts that are not a list; this names that for the type
  if (!Array.isArray(courts)) return { error: INVALID_VALUES, info: 'courts must be a list of courts' };

  // the day runs from the courts' earliest opening to their latest closing on the date, unless the caller bounds it
  startTime = startTime ?? getDateTimeBoundary({ courts, scheduleDate: extractDate(date), startTime: true });
  endTime = endTime ?? getDateTimeBoundary({ courts, scheduleDate: extractDate(date), endTime: true });
  if (!startTime || !endTime) return { scheduleTimes: [], timingProfile: [], totalMatchUps: 0 };

  const {
    calculateStartTimeFromCourts = true,
    remainingScheduleTimes, // times remaining from previous scheduling iteration
    clearScheduleDates,
    bookings,
  } = params;
  // the average a matchUp lasts when none is given: the 90 minutes the period length defaults to
  const averageMatchUpMinutes = params.averageMatchUpMinutes ?? DEFAULT_AVERAGE_MATCHUP_MINUTES;

  periodLength = periodLength || calculatePeriodLength({ averageMatchUpMinutes });

  // standardize date as YYYY-MM-DD
  date = extractDate(date);

  // standardize time as 00:00
  startTime = extractTime(startTime);
  endTime = extractTime(endTime);

  // keeps track of value of calculation after previous iteration
  let previousCalculation = 0;

  // keeps track of # of courts available during previous iteration
  let previousAvailableCourts = 0;

  // cumulativeMatches (float) number of matchUps possible for averageCourts
  // over # of periods of length periodLength
  let cumulativeMatches = 0;

  // accumulated matchUps which have been scheduled
  let totalMatchUps = 0;

  // accumulated time periods when a court was available for scheduling
  let cumulativePeriods = 0;

  const { virtualCourts, unbookedMatchUpIds } = generateVirtualCourts({
    remainingScheduleTimes,
    clearScheduleDates,
    scheduleDate: date,
    periodLength,
    bookings,
    courts,
  });

  const { firstTimeSlotStartTime } = getFirstTimeSlotStartTime({
    averageMinutes: averageMatchUpMinutes,
    courts: virtualCourts,
    startTime,
    endTime,
    date,
  });

  if (calculateStartTimeFromCourts && firstTimeSlotStartTime) {
    startTime = firstTimeSlotStartTime ?? startTime;
  }

  // startTime, endTime and periodLength are used to calculate periodCount
  const dayStartMinutes = timeStringMinutes(startTime);
  const dayEndMinutes = timeStringMinutes(endTime);
  const dayMinutes = dayEndMinutes - dayStartMinutes;
  const periodCount = Math.floor(dayMinutes / periodLength);
  const periods = generateRange(0, periodCount + 1);

  const timingProfile = periods.map((period) => {
    const periodStartMinutes = dayStartMinutes + period * periodLength;
    const periodStart = dayMinutesToTimeString(periodStartMinutes);

    // availableToScheduleCount calculated from periodStartTime and averageMatchUpMinutes
    // a court is only available if it can accommodate matchUps of duration averageMatchUpMinutes
    const availableResult = getCourtsAvailableAtPeriodStart({
      courts: virtualCourts ?? [],
      averageMatchUpMinutes,
      periodStart,
      date,
    });
    if (availableResult.error) return { error: availableResult.error };
    const { availableToScheduleCount = 0 } = availableResult;

    // newCourts are courts which have become available for the start of current time period
    const newCourts =
      availableToScheduleCount > previousAvailableCourts ? availableToScheduleCount - previousAvailableCourts : 0;

    cumulativePeriods += period ? availableToScheduleCount : 0;
    const averageCourts = period ? cumulativePeriods / period : availableToScheduleCount;

    // calculatedTotal uses Revised Garman Formula to calculate total number of matchUps
    // which should be possible given a number of periods and an average number of courts
    // available over the accumulated time
    const accumulatedTime = periodLength * averageCourts;
    const matchesCalculation = accumulatedTime / averageMatchUpMinutes;
    const calculatedTotal = period ? matchesCalculation * (period - 1) + averageCourts : averageCourts;

    // what the period adds to cumulativeMatches: nothing with no courts available; the newly available courts after a
    // period with none (an opening, or a reopening after a closure); otherwise the change in the calculated total. This
    // read `(previous && difference) || newCourts`, so a difference of exactly 0 added the new courts instead.
    let calculationDifference = 0;
    if (availableToScheduleCount) {
      calculationDifference = previousAvailableCourts ? calculatedTotal - previousCalculation : newCourts;
    }

    previousCalculation = calculatedTotal;
    previousAvailableCourts = availableToScheduleCount;
    cumulativeMatches += calculationDifference;

    // the matches expected by this period, to the NEAREST whole match, as Brian Garman's published tables round them
    // ("The Revised Garman System", 2009-10: 10 courts of 1 hr 30 min matches total 10, 10, 13, 17, 20, ... 77, 80).
    // Truncating left a period short whenever the fraction passed one half: one court of 90-minute matchUps in
    // 30-minute periods took its second matchUp at 12:00, not 11:30. The epsilon keeps a sum that is a
    // half in exact arithmetic from rounding down on floating-point drift.
    const addToSchedule = Math.round(cumulativeMatches + ROUNDING_EPSILON) - totalMatchUps;
    totalMatchUps += addToSchedule;

    return {
      periodStart,
      add: addToSchedule,
      availableToScheduleCount,
      newCourts,
      totalMatchUps,
    };
  });

  // a period whose court availability is refused refuses the whole: the error is the result, not a profile entry
  const refusal = timingProfile.find((profile) => 'error' in profile);
  if (refusal && 'error' in refusal) return { error: refusal.error };

  const scheduleTimes = timingProfile
    .reduce((scheduleTimes, profile) => {
      const stRange: number[] = generateRange(0, profile.add);
      const newTimes: any[] = stRange.map(() => {
        const scheduleTime = profile.periodStart;
        return { scheduleTime };
      });
      return scheduleTimes.concat(...newTimes);
    }, [])
    .flat();

  return { scheduleTimes, timingProfile, totalMatchUps, unbookedMatchUpIds };
}
