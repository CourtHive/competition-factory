import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getCourtDateAvailability } from './getCourtDateAvailability';
import { addMinutes, timeToDate } from '@Tools/dateTime';
import { getEnoughTime } from './getEnoughTime';
import { now } from '@Tools/clock';

// constants and types
import { ARRAY } from '@Constants/attributeConstants';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';
import { Court } from '@Types/tournamentTypes';

type GetCourtsAvailableAtPeriodStartArgs = {
  averageMatchUpMinutes: number;
  /** the booking types whose time counts as free */
  includeBookingTypes?: string[];
  periodStart: string;
  courts: any[];
  date: string;
};
export function getCourtsAvailableAtPeriodStart(params: GetCourtsAvailableAtPeriodStartArgs): ResultType & {
  availableToScheduleCount?: number;
} {
  const paramsCheck = checkRequiredParameters(params, [
    { periodStart: true, date: true },
    { courts: true, _ofType: ARRAY },
    // a list of booking types: anything else cannot be matched against a booking's type
    { includeBookingTypes: false, _ofType: ARRAY },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { averageMatchUpMinutes, includeBookingTypes, periodStart, date } = params;
  const courts = params.courts as Court[];
  const periodStartTime = timeToDate(periodStart, now());
  const periodEndTime = addMinutes(periodStartTime, averageMatchUpMinutes);

  const { enoughTime } = getEnoughTime({
    averageMatchUpMinutes,
    includeBookingTypes,
    periodStartTime,
    periodEndTime,
  });

  const availableCourts =
    courts?.filter((court) => {
      if (!Array.isArray(court.dateAvailability)) return false;
      const courtDate = getCourtDateAvailability({ date, court });
      return !!(courtDate && enoughTime(courtDate));
    }) ?? [];

  return {
    availableToScheduleCount: availableCourts.length,
    ...SUCCESS,
  };
}
