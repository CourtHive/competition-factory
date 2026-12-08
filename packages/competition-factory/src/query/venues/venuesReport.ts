import { addMinutesToTimeString, extractTime, isValidDateString, sameDay, timeStringMinutes } from '@Tools/dateTime';
import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { firstClassOrExtension } from '@Helpers/extensions/firstClassOrExtension';
import { generateTimeSlots } from '@Helpers/scheduling/generateTimeSlots';
import { getDisabledStatus } from '@Query/extensions/getDisabledStatus';
import { getVenuesAndCourts } from './venuesAndCourtsGetter';
import { getInContextCourt } from './getInContextCourt';

// constants and types
import { INVALID_DATE, INVALID_VALUES, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import type { HydratedMatchUp, HydratedVenue } from '@Types/hydrated';
import { DISABLED } from '@Constants/extensionConstants';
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

  // a report restricted to one tournament reads only that tournament's venues and matchUps
  const reportRecords = Object.fromEntries(tournamentIds.map((id) => [id, tournamentRecords[id]]));

  const result = getVenuesAndCourts({
    tournamentRecords: reportRecords,
    ignoreDisabled,
  });
  if (result.error) return result;

  const venues = result?.venues?.filter(({ venueId }) => !venueIds?.length || venueIds.includes(venueId));

  // the requested dates, each reported; without any, the dates on which some court has hours of its own
  const reportDates = dates.length
    ? dates
    : (result.courts ?? []).reduce((courtDates: string[], court) => {
        court.dateAvailability?.forEach(({ date }) => {
          if (date && !courtDates.includes(date)) courtDates.push(date);
        });
        return courtDates;
      }, []);

  const matchUpFilters = { venueIds: venues?.map(({ venueId }) => venueId) };
  const { matchUps } = allCompetitionMatchUps({
    tournamentRecords: reportRecords,
    afterRecoveryTimes: true,
    matchUpFilters,
  });

  const venuesReport = venues?.map((venue) =>
    getVenueReport({ dates: reportDates, venue, matchUps: matchUps ?? [], ignoreDisabled }),
  );
  return { venuesReport };
}

function getVenueReport({
  ignoreDisabled,
  matchUps,
  venue,
  dates,
}: {
  ignoreDisabled: boolean;
  matchUps: HydratedMatchUp[];
  venue: HydratedVenue;
  dates: string[];
}): VenueReport {
  const { venueId, venueName } = venue;

  const venueReport: VenueReport['venueReport'] = {};

  dates.forEach((date) => {
    // for each venue court calculate the available minutes on specified date
    let availableMinutes = 0,
      scheduledMinutes = 0,
      availableCourts = 0;
    // each court as it stands on the date: a court disabled on it (with ignoreDisabled) is not counted, venue hours
    // apply, and a court with no hours on the date (its own default included) adds nothing
    for (const court of venue.courts ?? []) {
      if (ignoreDisabled) {
        const disabledValue = firstClassOrExtension({ element: court, attribute: 'disabled', name: DISABLED });
        if (getDisabledStatus({ disabledValue, dates: [date] })) continue;
      }
      const { inContextCourt } = getInContextCourt({ venue, court, ignoreDisabled, dates: [date] });
      const courtDate = getCourtDateAvailability({ court: inContextCourt, date });
      const timeSlots = courtDate ? (generateTimeSlots({ courtDate }).timeSlots ?? []) : [];
      const courtAvailableMinutes = timeSlots.reduce((minutes, timeSlot) => {
        const { startTime, endTime } = timeSlot;
        const timeSlotMinutes = timeStringMinutes(endTime) - timeStringMinutes(startTime);
        return minutes + timeSlotMinutes;
      }, 0);
      if (courtAvailableMinutes) availableCourts += 1;
      availableMinutes += courtAvailableMinutes;
    }
    const venueMatchUps = matchUps.filter(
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
