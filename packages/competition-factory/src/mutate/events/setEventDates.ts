import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { getEventDateIssues } from '@Query/matchUps/scheduling/getEventDateIssues';
import { modifyEventNotice } from '@Mutate/notifications/eventNotifications';
import { isValidWeekdaysValue } from '@Validators/isValidWeekdaysValue';
import { decorateResult } from '@Functions/global/decorateResult';
import { requireParams } from '@Helpers/parameters/requireParams';
import { canonicalDate } from '@Tools/canonicalClock';
import { makeDeepCopy } from '@Tools/makeDeepCopy';
import { extractDate } from '@Tools/dateTime';

// constants and types
import {
  EVENT_DATE_INACTIVE,
  INVALID_DATE,
  INVALID_TOURNAMENT_DATES,
  INVALID_VALUES,
} from '@Constants/errorConditionConstants';
import { TOURNAMENT_RECORD, EVENT, INVALID, VALIDATE } from '@Constants/attributeConstants';
import { Event, Tournament, WeekdayUnion } from '@Types/tournamentTypes';
import { SUCCESS } from '@Constants/resultConstants';
import { ResultType } from '@Types/factoryTypes';

type SetEventStartDateArgs = {
  tournamentRecord?: Tournament;
  event?: Event;
  startDate: string;
};
export function setEventStartDate({ tournamentRecord, event, startDate }: SetEventStartDateArgs) {
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;
  if (!canonicalDate(startDate)) return { error: INVALID_DATE };
  const result = getTournamentDates(tournamentRecord);
  const stack = 'setEventStartDate';
  if (result.error) return decorateResult({ result, stack });
  const { tournamentStartDate, tournamentEndDate } = result;

  // use extractDate() to ensure that only the YYYY-MM-DD part of date is used for comparison
  // 1970-01-01 is timestamp 0, a real date: the bounds are checked for presence, not truthiness
  const newEventStartDate = new Date(extractDate(startDate)).getTime();
  if (
    tournamentStartDate == null ||
    tournamentEndDate == null ||
    newEventStartDate < tournamentStartDate ||
    newEventStartDate > tournamentEndDate
  )
    return decorateResult({
      result: { error: INVALID_DATE },
      stack,
      info: 'startDate must be within tournament start and end dates',
    });

  // use extractDate() to ensure that only the YYYY-MM-DD part of date is used for comparison
  const eventEndDate = event!.endDate ? new Date(extractDate(event!.endDate)).getTime() : undefined;
  if (eventEndDate !== undefined && newEventStartDate > eventEndDate) {
    // if the new startDate is after an existing endDate set the endDate to the startDate
    event!.endDate = startDate;
  }

  event!.startDate = startDate;

  // event dates are first-class + projected (read-model events row); the standalone
  // setter must dispatch its own MODIFY_EVENT (setEventDates only fires it from the
  // wrapper). Deduped by eventId, so the wrapper's redundant notice is harmless.
  modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });

  return { ...SUCCESS };
}

export function setEventEndDate(params: { tournamentRecord?: Tournament; event?: Event; endDate: string }) {
  const { tournamentRecord, event, endDate } = params;
  const paramsCheck = requireParams({ tournamentRecord, event }, [TOURNAMENT_RECORD, EVENT]);
  if (paramsCheck.error) return paramsCheck;
  if (!canonicalDate(endDate)) return { error: INVALID_DATE };
  const result = getTournamentDates(tournamentRecord);
  if (result.error) return result;
  const { tournamentStartDate, tournamentEndDate } = result;

  // use extractDate() to ensure that only the YYYY-MM-DD part of date is used for comparison
  const newEventEndDate = new Date(extractDate(endDate)).getTime();
  if (
    tournamentStartDate == null ||
    tournamentEndDate == null ||
    newEventEndDate < tournamentStartDate ||
    newEventEndDate > tournamentEndDate
  )
    return { error: INVALID_DATE };

  // use extractDate() to ensure that only the YYYY-MM-DD part of date is used for comparison
  const eventStartDate = event!.startDate ? new Date(extractDate(event!.startDate)).getTime() : undefined;
  if (eventStartDate !== undefined && newEventEndDate < eventStartDate) {
    // if the new endDate is before an existing startDate set the startDate to the endDate
    event!.startDate = endDate;
  }

  event!.endDate = endDate;

  // see setEventStartDate: dispatch MODIFY_EVENT from the standalone setter (deduped by eventId).
  modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });

  return { ...SUCCESS };
}

type SetEventDatesArgs = {
  tournamentRecord: Tournament;
  weekdays?: WeekdayUnion[];
  activeDates?: string[];
  startDate?: string;
  endDate?: string;
  event: Event;
};

export function setEventDates(params: SetEventDatesArgs): ResultType {
  const stack = 'setEventDates';
  const paramsCheck = checkRequiredParameters(params, [
    { tournamentRecord: true, event: true },
    {
      [VALIDATE]: (value: unknown) => !!canonicalDate(value),
      [INVALID]: INVALID_DATE,
      startDate: false,
      endDate: false,
    },
    {
      // anything but an array of dates is refused as an invalid date rather than thrown on
      [VALIDATE]: (value: unknown) => Array.isArray(value) && value.filter(Boolean).every((d) => !!canonicalDate(d)),
      [INVALID]: INVALID_DATE,
      activeDates: false,
    },
    {
      [VALIDATE]: isValidWeekdaysValue,
      weekdays: false,
    },
  ]);
  if (paramsCheck.error) return paramsCheck;

  const { tournamentRecord, weekdays, event, startDate, endDate } = params;
  const activeDates = params.activeDates?.filter(Boolean);

  if (startDate && endDate) {
    const newStartDate = new Date(extractDate(startDate)).getTime();
    const newEndDate = new Date(extractDate(endDate)).getTime();
    if (newStartDate > newEndDate)
      return decorateResult({ result: { error: INVALID_VALUES }, stack, info: 'startDate cannot be after endDate' });
  }

  if (activeDates) {
    const start = startDate || tournamentRecord.startDate;
    const end = endDate || tournamentRecord.endDate;
    const validStart = !start || activeDates.every((d) => new Date(d) >= new Date(start));
    const validEnd = !end || activeDates.every((d) => new Date(d) <= new Date(end));
    if (!validStart || !validEnd) return decorateResult({ result: { error: INVALID_DATE }, stack });
  }

  // every refusal comes before the first write: the setters below write as they go, so a start date inside the
  // tournament followed by an end date outside it would otherwise leave the new start date applied
  const outsideTournament = datesOutsideTournament({ tournamentRecord, dates: [startDate, endDate] });
  if (outsideTournament.error) return decorateResult({ result: outsideTournament, stack });
  if (outsideTournament.dates?.length)
    return decorateResult({
      result: { error: INVALID_DATE },
      context: { dates: outsideTournament.dates },
      info: 'event dates must be within tournament start and end dates',
      stack,
    });

  if (startDate) {
    const result = setEventStartDate({ tournamentRecord, event, startDate });
    if (result.error) return decorateResult({ result, stack });
  }

  if (endDate) {
    const result = setEventEndDate({ tournamentRecord, event, endDate });
    if (result.error) return decorateResult({ result, stack });
  }

  if (activeDates) event.activeDates = activeDates;
  // a copy: the caller's array is not stored (activeDates, filtered above, is already a new one)
  if (weekdays) event.weekdays = makeDeepCopy(weekdays, false, true);

  modifyEventNotice({ event, tournamentId: tournamentRecord?.tournamentId });

  // the new dates still land when scheduled matchUps now sit on days the event does not play: each is warned about
  // (a warning only; setTournamentDates refuses the same thing for the tournament's own range)
  const warnings = (
    getEventDateIssues({
      tournamentRecords: { [tournamentRecord.tournamentId]: tournamentRecord },
      eventIds: [event.eventId],
    }).eventDateIssues ?? []
  ).map(({ matchUpId, eventId, scheduledDate, reason }) => ({
    ...EVENT_DATE_INACTIVE,
    scheduledDate,
    matchUpId,
    eventId,
    reason,
  }));

  return warnings.length ? { ...SUCCESS, warnings } : { ...SUCCESS };
}

function datesOutsideTournament({
  tournamentRecord,
  dates,
}: {
  tournamentRecord: Tournament;
  dates: (string | undefined)[];
}): ResultType & { dates?: string[] } {
  const given = dates.filter((date): date is string => !!date);
  if (!given.length) return { dates: [] };
  const result = getTournamentDates(tournamentRecord);
  if (result.error) return result;
  const { tournamentStartDate, tournamentEndDate } = result;
  const outside = given.filter((date) => {
    const time = new Date(extractDate(date)).getTime();
    return (
      tournamentStartDate == null || tournamentEndDate == null || time < tournamentStartDate || time > tournamentEndDate
    );
  });
  return { dates: outside };
}

function getTournamentDates(
  tournamentRecord: Tournament | undefined,
): ResultType & { tournamentStartDate?: number; tournamentEndDate?: number } {
  const { startDate, endDate } = tournamentRecord!;
  if (!canonicalDate(startDate) || !canonicalDate(endDate)) {
    return decorateResult({
      result: { error: INVALID_TOURNAMENT_DATES },
      context: { startDate, endDate },
    });
  }

  // use extractDate() to ensure that only the YYYY-MM-DD part of date is used for comparison
  return {
    tournamentStartDate: new Date(extractDate(startDate)).getTime(),
    tournamentEndDate: new Date(extractDate(endDate)).getTime(),
  };
}
