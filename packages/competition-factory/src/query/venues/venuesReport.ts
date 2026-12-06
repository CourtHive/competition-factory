import { addMinutesToTimeString, extractTime, isValidDateString, sameDay, timeStringMinutes } from '@Tools/dateTime';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { generateTimeSlots } from '@Helpers/scheduling/generateTimeSlots';
import { getVenuesAndCourts } from './venuesAndCourtsGetter';

// constants and types
import { INVALID_DATE, INVALID_VALUES, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp, HydratedVenue } from '@Types/hydrated';
import { TournamentRecords } from '@Types/factoryTypes';

/** one date of a venue's report: its courts' available minutes and the minutes its scheduled matchUps take */
export type VenueDateReport = {
  scheduledMatchUpsCount: number;
  availableCourts: number;
  availableMinutes: number;
  scheduledMinutes: number;
  /** scheduled as a percentage of available, to two decimals; `'100'` when no minutes are available */
  percentUtilization: string;
};

export type VenueReport = {
  venueId: string;
  venueName?: string;
  venueReport: { [date: string]: VenueDateReport };
};

type GetVenueReportArgs = {
  tournamentRecords: TournamentRecords;
  ignoreDisabled?: boolean;
  tournamentId?: string;
  venueIds?: string[];
  dates?: string[];
};
export function getVenuesReport({
  ignoreDisabled = true,
  tournamentRecords,
  tournamentId,
  venueIds = [],
  dates = [],
}: GetVenueReportArgs) {
  if (!Array.isArray(dates)) return { error: INVALID_VALUES, dates };
  if (!Array.isArray(venueIds)) return { error: INVALID_VALUES, venueIds };

  const tournamentIds =
    (tournamentRecords && Object.keys(tournamentRecords).filter((id) => !tournamentId || id === tournamentId)) ?? [];
  if (!tournamentIds.length) return { error: MISSING_TOURNAMENT_RECORDS };

  const validDates = dates.every(isValidDateString);
  if (!validDates) return { error: INVALID_DATE };

  // TODO(B10): A report restricted to one tournament includes venues from the other tournaments.
  const result = getVenuesAndCourts({
    tournamentRecords,
    ignoreDisabled,
    dates,
  });
  if (result.error) return result;

  const venues = result?.venues?.filter(({ venueId }) => !venueIds?.length || venueIds.includes(venueId));

  // TODO(B10): With only default court hours, a requested calendar date gets no report entry.
  const courtDates = result.courts
    ?.reduce((dates: string[], court) => {
      court.dateAvailability?.forEach((availability: any) => {
        const date: string = availability.date;
        if (!dates.includes(date)) dates.push(date);
      });
      return dates;
    }, [])
    .filter((date) => !dates.length || dates.includes(date));

  const matchUpFilters = { venueIds: venues?.map(({ venueId }) => venueId) };
  const { matchUps } = allCompetitionMatchUps({
    afterRecoveryTimes: true,
    tournamentRecords,
    matchUpFilters,
  });

  const venuesReport = venues?.map((venue) => getVenueReport(courtDates, venue, matchUps));
  return { venuesReport };
}

function getVenueReport(
  dates: string[] | undefined,
  venue: HydratedVenue,
  matchUps: HydratedMatchUp[] | undefined,
): VenueReport {
  const { venueId, courts, venueName } = venue;

  const venueReport: VenueReport['venueReport'] = {};

  dates!.forEach((date) => {
    // for each venue court calculate the available minutes on specified date
    let availableMinutes = 0,
      scheduledMinutes = 0,
      availableCourts = 0;
    // TODO(B10): The report counts disabled courts even with ignoreDisabled. A venue omitting courts throws here.
    for (const court of courts!) {
      // TODO(B10): A court with no dateAvailability throws when another court has hours on the requested date.
      const courtDate = court.dateAvailability!.find((availability) => availability.date === date);
      const timeSlots = courtDate && generateTimeSlots({ courtDate }).timeSlots;
      const courtAvailableMinutes = timeSlots?.reduce((minutes, timeSlot) => {
        const { startTime, endTime } = timeSlot;
        const timeSlotMinutes = timeStringMinutes(endTime) - timeStringMinutes(startTime);
        return minutes + timeSlotMinutes;
      }, 0);
      if (courtAvailableMinutes) availableCourts += 1;
      // TODO(B10): One court missing this date changes the available minutes to NaN, even if another court is open.
      availableMinutes += courtAvailableMinutes!;
    }
    const venueMatchUps = matchUps!.filter(
      ({ schedule }) => schedule!.venueId === venueId && sameDay(date, schedule!.scheduledDate),
    );
    venueMatchUps.forEach(({ schedule }) => {
      const startTime = extractTime(schedule!.scheduledTime);
      const endTime = addMinutesToTimeString(startTime, schedule!.averageMinutes);
      const matchUpScheduledMinutes = timeStringMinutes(endTime) - timeStringMinutes(startTime);
      scheduledMinutes += matchUpScheduledMinutes;
    });

    const percentUtilization = availableMinutes ? ((scheduledMinutes / availableMinutes) * 100).toFixed(2) : '100';
    venueReport[date] = {
      scheduledMatchUpsCount: venueMatchUps.length,
      availableCourts,
      availableMinutes,
      scheduledMinutes,
      percentUtilization,
    };
  });

  return {
    venueId,
    venueName,
    venueReport,
  };
}
