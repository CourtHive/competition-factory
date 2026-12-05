import { matchUpFormatTimes, resolveTimingDetails } from '@Query/extensions/matchUpFormatTiming/getMatchUpFormatTiming';
import { getScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { calculatePeriodLength } from '@Helpers/scheduling/calculatePeriodLength';
import { getAppliedPolicies } from '@Query/extensions/getAppliedPolicies';
import { recordsDefaultPeriodLength } from './defaultPeriodLength';
import { addDaysToDate, endOnTheDay } from '@Tools/civilDateTime';
import { extractDate, extractTime } from '@Tools/dateTime';
import { hasSchedule } from '@Query/matchUp/hasSchedule';

// constants and types
import { MISSING_MATCHUPS, MISSING_TOURNAMENT_RECORDS } from '@Constants/errorConditionConstants';
import { Event, EventTypeUnion, Tournament } from '@Types/tournamentTypes';
import { POLICY_TYPE_SCHEDULING } from '@Constants/policyConstants';
import { BYE } from '@Constants/matchUpStatusConstants';
import { HydratedMatchUp } from '@Types/hydrated';

type ScheduleTiming = ReturnType<typeof getScheduleTiming>['scheduleTiming'];

/** an event as bookings read it: its type, and the scheduling policy timing that applies to it */
export type EventBookingTiming = {
  scheduleTiming?: ScheduleTiming;
  /** the timing of each of its draws that carries a scheduling policy of its own (draw > event > tournament) */
  drawScheduleTimings?: { [drawId: string]: ScheduleTiming };
  eventType?: EventTypeUnion;
};

/**
 * The timing a matchUp is booked with: its draw's when the draw carries its own policy, else its event's; and its own
 * type, so a line of a TEAM event is timed as the SINGLES or DOUBLES it is. A team matchUp holds no court of its own.
 */
export function bookingTimingFor(
  eventTiming: EventBookingTiming | undefined,
  matchUp: { drawId?: string; matchUpType?: string },
): { scheduleTiming?: ScheduleTiming; eventType?: EventTypeUnion } {
  const drawTiming = matchUp.drawId ? eventTiming?.drawScheduleTimings?.[matchUp.drawId] : undefined;
  return {
    scheduleTiming: drawTiming ?? eventTiming?.scheduleTiming,
    eventType: (matchUp.matchUpType as EventTypeUnion | undefined) ?? eventTiming?.eventType,
  };
}

/** an event's booking timing: its own, and that of each draw whose scheduling policy is its own */
export function eventBookingTiming(tournamentRecord: Tournament, event: Event): EventBookingTiming {
  const { scheduleTiming } = getScheduleTiming({ tournamentRecord, event });
  const drawScheduleTimings: { [drawId: string]: ScheduleTiming } = {};
  for (const drawDefinition of event.drawDefinitions ?? []) {
    const { appliedPolicies } = getAppliedPolicies({ drawDefinition, policyTypes: [POLICY_TYPE_SCHEDULING] });
    const policy = appliedPolicies?.[POLICY_TYPE_SCHEDULING];
    if (policy) drawScheduleTimings[drawDefinition.drawId] = { ...scheduleTiming, policy };
  }
  return {
    eventType: event.eventType,
    scheduleTiming,
    ...(Object.keys(drawScheduleTimings).length ? { drawScheduleTimings } : {}),
  };
}
export type EventBookingTimings = { [eventId: string]: EventBookingTiming };

type GenerateBookingsArgs = {
  tournamentRecords?: { [key: string]: Tournament };
  /** the events' timing already resolved (`getEventBookingTimings`): when given, no record is read */
  eventTimings?: EventBookingTimings;
  dateScheduledMatchUps?: HydratedMatchUp[];
  defaultRecoveryMinutes?: number;
  averageMatchUpMinutes?: number;
  matchUps?: HydratedMatchUp[];
  periodLength?: number;
  scheduleDate?: string;
  /** the tournament's only venue, when it has exactly one: a timed matchUp with no venue is booked there */
  soleVenueId?: string;
  /** planned dates whose schedule the call clears: nothing stored on them carries into the next date */
  clearedDates?: string[];
  venueIds?: string[];
};
export function generateBookings({
  defaultRecoveryMinutes = 0,
  averageMatchUpMinutes = 90,
  dateScheduledMatchUps,
  tournamentRecords,
  eventTimings,
  venueIds = [],
  periodLength,
  scheduleDate,
  soleVenueId,
  clearedDates,
  matchUps,
}: GenerateBookingsArgs) {
  if (!eventTimings && typeof tournamentRecords !== 'object') return { error: MISSING_TOURNAMENT_RECORDS };

  // a booking reads a matchUp's schedule, never its draw positions: one malformed matchUp must not drop every booking
  if (!Array.isArray(matchUps) && !Array.isArray(dateScheduledMatchUps)) return { error: MISSING_MATCHUPS };

  periodLength =
    periodLength ??
    recordsDefaultPeriodLength(tournamentRecords) ??
    calculatePeriodLength({
      recoveryMinutes: defaultRecoveryMinutes,
      averageMatchUpMinutes,
    });

  const eventDetails = eventTimings ?? getEventBookingTimings(tournamentRecords ?? {});

  dateScheduledMatchUps ??= matchUps?.filter((matchUp) => {
    const schedule = matchUp.schedule;
    // compare calendar dates: a stored scheduledDate may carry a time component
    // a BYE is never played: it holds no court and no participant, so it is not already scheduled
    return (
      matchUp.matchUpStatus !== BYE &&
      hasSchedule({ schedule }) &&
      (!scheduleDate || extractDate(schedule?.scheduledDate) === extractDate(scheduleDate))
    );
  });

  // a timed matchUp with no venue is at the tournament's only venue, if it has exactly one; otherwise it books no court
  const venueOf = (matchUp: HydratedMatchUp) => matchUp.schedule?.venueId ?? soleVenueId;
  const inVenues = (matchUp: HydratedMatchUp) =>
    (!venueIds.length || venueIds.includes(venueOf(matchUp) ?? '')) && matchUp.matchUpStatus !== BYE;
  const relevantMatchUps = dateScheduledMatchUps?.filter(inVenues);

  const timingOf = (matchUp: HydratedMatchUp) => {
    const { matchUpFormat } = matchUp;
    const { eventType, scheduleTiming } = bookingTimingFor(eventDetails[matchUp.eventId], matchUp);
    // the same minutes the matchUp is timed with (§ 3.3): the record's timing, else the default policy
    const timingDetails = resolveTimingDetails({
      defaultAverageMinutes: averageMatchUpMinutes,
      scheduleTiming,
      defaultRecoveryMinutes,
      matchUpFormat,
    });
    // an event with no type was always read untyped here: the timing falls back to its defaults
    return matchUpFormatTimes({ eventType: eventType as EventTypeUnion, timingDetails });
  };

  // only a matchUp timed on the date holds a court (§ 3.9): one dated without a time has no start to hold one from
  const timedMatchUps = (relevantMatchUps ?? []).filter((matchUp) => matchUp.schedule?.scheduledTime);
  const bookings: Booking[] = timedMatchUps.map((matchUp) => {
    const { averageMinutes, recoveryMinutes } = timingOf(matchUp);
    const courtId = matchUp.schedule?.courtId;
    const venueId = venueOf(matchUp);
    const startTime = extractTime(matchUp.schedule?.scheduledTime);
    // a booking that would end past midnight holds its court to the end of its day (scheduling-pipeline.md § 9.8)
    const { endTime } = endOnTheDay(startTime, averageMinutes);
    const { matchUpId } = matchUp;
    return { recoveryMinutes, averageMinutes, periodLength, matchUpId, startTime, courtId, endTime, venueId };
  });

  // a matchUp of the day before that runs past midnight holds its court from 00:00 into this date
  // a cleared previous date keeps nothing stored on it, so nothing of it carries (as the recovery carry reads it)
  const dayBefore = scheduleDate && matchUps ? addDaysToDate(extractDate(scheduleDate), -1) : undefined;
  const previousDate = dayBefore && !clearedDates?.includes(dayBefore) ? dayBefore : undefined;
  for (const matchUp of previousDate ? (matchUps ?? []) : []) {
    const schedule = matchUp.schedule;
    if (!hasSchedule({ schedule }) || extractDate(schedule?.scheduledDate) !== previousDate || !inVenues(matchUp))
      continue;
    const { averageMinutes, recoveryMinutes } = timingOf(matchUp);
    const { minutesPastMidnight } = endOnTheDay(extractTime(schedule?.scheduledTime), averageMinutes);
    if (!minutesPastMidnight) continue;
    const courtId = schedule?.courtId;
    const venueId = venueOf(matchUp);
    const endTime = endOnTheDay('00:00', minutesPastMidnight).endTime;
    const { matchUpId } = matchUp;
    bookings.push({
      recoveryMinutes,
      averageMinutes,
      periodLength,
      matchUpId,
      startTime: '00:00',
      courtId,
      endTime,
      venueId,
    });
  }

  return { bookings, relevantMatchUps, dateScheduledMatchUps };
}

type Booking = {
  recoveryMinutes?: number;
  matchUpId?: string;
  averageMinutes?: number;
  periodLength?: number;
  startTime?: string;
  courtId?: string;
  endTime: string;
  venueId?: string;
};

/** every event's booking timing, by eventId, across the records */
export function getEventBookingTimings(tournamentRecords: { [key: string]: Tournament }): EventBookingTimings {
  const timings: EventBookingTimings = {};
  for (const tournamentRecord of Object.values(tournamentRecords)) {
    for (const event of tournamentRecord.events ?? []) {
      timings[event.eventId] = eventBookingTiming(tournamentRecord, event);
    }
  }
  return timings;
}
