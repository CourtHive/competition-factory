import { analyzeMatchUpReadiness, parseClockMinutes } from '@Query/matchUps/scheduling/getMatchUpReadiness';
import { getCourtDateAvailability } from '@Helpers/scheduling/getCourtDateAvailability';
import { zonedWallClockToMs, zonedParts, offsetMinutesAt } from '@Tools/zonedDateTime';
import { getRecordLinkedTournamentIds } from '@Acquire/getRecordLinkedTournamentIds';
import { matchUpActions } from '@Query/drawDefinition/matchUpActions/matchUpActions';
import { getMatchUpScheduleBounds } from '@Query/matchUp/getMatchUpScheduleBounds';
import { getParticipantRest } from '@Query/matchUps/scheduling/getParticipantRest';
import { getTournamentTimeZone } from '@Query/tournaments/getTournamentTimeZone';
import { makeTimingResolver } from '@Query/matchUps/scheduling/schedulingTiming';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getPersonRequests } from '@Query/matchUps/scheduling/getPersonRequests';
import { individualIds } from '@Query/matchUps/scheduling/matchUpIndividuals';
import { checkScoreHasValue } from '@Scoring/analysis/checkScoreHasValue';
import { getVenuesAndCourts } from '@Query/venues/venuesAndCourtsGetter';
import { commitmentOf } from '@Query/matchUps/scheduling/timeCommitment';

// constants and types
import type { Availability, Tournament } from '@Types/tournamentTypes';
import { SCHEDULE_TIME } from '@Constants/matchUpActionConstants';
import { TO_BE_PLAYED } from '@Constants/matchUpStatusConstants';
import { SINGLES, DOUBLES } from '@Constants/matchUpTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type Target = { tournamentId: string; eventId: string; drawId: string; matchUpId: string };
type Window = { start: number; end: number };
type Choice = { venueId: string; courtId: string; venueName?: string; courtName?: string; courtOrder: number };
type PlacementOptions = {
  scheduledDate?: string;
  scheduledTime?: string;
  timeZone?: string;
  minutes?: number;
  choices: Choice[];
  reason?: 'assigned' | 'closed' | 'date' | 'time' | 'zone' | 'shared' | 'players' | 'rest' | 'unavailable';
};

const minute = (time?: string) => (time && /^\d{1,2}:\d{2}(:00)?$/.test(time) ? parseClockMinutes(time) : null);

// A time booking blocks its actual interval. A grid-only reservation cannot prove a free time window.
function fits(hours: Availability | undefined, slot: Window) {
  const from = minute(hours?.startTime);
  const until = minute(hours?.endTime);
  return (
    from !== null &&
    until !== null &&
    from <= slot.start &&
    until >= slot.end &&
    !hours?.bookings?.some((booking) => {
      const start = minute(booking.startTime);
      const end = minute(booking.endTime);
      return (
        booking.courtOrder != null ||
        start === null ||
        end === null ||
        start >= end ||
        (slot.start < end && slot.end > start)
      );
    })
  );
}

type Timing = ReturnType<typeof makeTimingResolver>;

// First assignment only. Never renumber another court's plan or infer a gap from an untimed row.
function appendOrder(rows: HydratedMatchUp[], slot: Window, timing: Timing) {
  let order = 0;
  for (const row of rows) {
    const schedule = row.schedule;
    const start = minute(schedule?.startTime ?? schedule?.scheduledTime);
    const finish = minute(schedule?.endTime);
    if (
      start === null ||
      !schedule?.courtOrder ||
      !Number.isSafeInteger(schedule.courtOrder) ||
      schedule.courtOrder < 1
    )
      return;
    if (schedule.startTime && !schedule.endTime) return;
    if (schedule.endDate && schedule.endDate !== schedule.scheduledDate) return;
    if (!finish && row.matchUpStatus !== TO_BE_PLAYED) return;
    const end = finish ?? start + timing(row).averageMinutes;
    if (!(end > start && end <= slot.start)) return;
    order = Math.max(order, schedule.courtOrder);
  }
  return order + 1;
}

function playerConflict(match: HydratedMatchUp, others: HydratedMatchUp[], slot: Window, timing: Timing) {
  const players = new Set(individualIds(match));
  if (players.size !== (match.matchUpType === DOUBLES ? 4 : 2)) return true;
  return others.some((other) => {
    if (!individualIds(other).some((id) => players.has(id))) return false;
    const start = minute(other.schedule?.startTime ?? other.schedule?.scheduledTime);
    if (start === null) return true;
    const before = start < slot.start;
    const prior = timing(before ? other : match);
    const recovery = other.matchUpType === match.matchUpType ? prior.recoveryMinutes : prior.typeChangeRecoveryMinutes;
    const end = before ? (minute(other.schedule?.endTime) ?? start + prior.averageMinutes) : slot.end;
    return (before ? slot.start : start) < end + recovery;
  });
}

/** Read only the supplied record. The caller repeats this on the locked record before a first placement. */
export function operatorPlacementOptions(params: {
  tournamentRecord: Tournament;
  target: Target;
  now: number;
  proposedTime?: string;
}): PlacementOptions {
  const { tournamentRecord, target, proposedTime, now } = params;
  const { tournamentId, eventId, drawId, matchUpId } = target;
  const event = tournamentRecord.events?.find((e) => e.eventId === eventId);
  const drawDefinition = event?.drawDefinitions?.find((d) => d.drawId === drawId);
  const blocked = (reason: PlacementOptions['reason']): PlacementOptions => ({ reason, choices: [] });
  if (!event || !drawDefinition || tournamentRecord.tournamentId !== tournamentId) return blocked('closed');
  if (getRecordLinkedTournamentIds(tournamentRecord).some((id) => id !== tournamentId)) return blocked('shared');
  const { matchUps = [] } = allTournamentMatchUps({ tournamentRecord, inContext: true, nextMatchUps: true });
  const matches = matchUps.filter((row) => row.matchUpId === matchUpId);
  const match = matches[0];
  if (matches.length !== 1 || match.drawId !== drawId || match.eventId !== eventId) return blocked('closed');
  const schedule = match.schedule;
  if (schedule?.courtId || schedule?.allocatedCourts?.length || schedule?.courtOrder) return blocked('assigned');
  if (
    match.matchUpStatus !== TO_BE_PLAYED ||
    schedule?.startTime ||
    schedule?.endTime ||
    schedule?.calledAt ||
    checkScoreHasValue({ score: match.score }) ||
    (event.eventType !== SINGLES && event.eventType !== DOUBLES)
  )
    return blocked('closed');
  const actions = matchUpActions({ tournamentRecord, drawDefinition, event, matchUpId });
  if (!actions.validActions?.some((a) => a.type === SCHEDULE_TIME)) return blocked('closed');
  const scheduledDate = schedule?.scheduledDate;
  if (
    !scheduledDate ||
    ![event, tournamentRecord].every(
      (source) =>
        (!source.startDate || source.startDate <= scheduledDate) &&
        (!source.endDate || source.endDate >= scheduledDate) &&
        (!source.activeDates?.length || source.activeDates.some((date) => date === scheduledDate)),
    )
  )
    return blocked('date');
  const { timeZone } = getTournamentTimeZone({ tournamentRecord });
  if (!timeZone) return blocked('zone');
  const scheduledTime = schedule?.scheduledTime || proposedTime;
  if (!scheduledTime) return { ...blocked('time'), timeZone, scheduledDate };
  const start = minute(scheduledTime);
  // A court offer must be directly reusable in the named HH:mm placement command.
  if (start === null || !/^\d{2}:\d{2}$/.test(scheduledTime) || schedule?.timeModifiers?.length)
    return blocked('closed');
  const clock = zonedWallClockToMs({ date: scheduledDate, time: scheduledTime, timeZone });
  if (!clock || clock.source !== 'zone') return blocked('zone');
  if (!(clock.ms > now)) return blocked('date');
  const timing = makeTimingResolver(tournamentRecord);
  const minutes = timing(match).averageMinutes;
  const slot = { start, end: start + minutes };
  if (!Number.isFinite(minutes) || minutes <= 0 || slot.end > 1440) return blocked('date');
  // Refuse gaps and repeated clocks including transitions inside the proposed match.
  const local = zonedParts({ ms: clock.ms, timeZone });
  if (
    local?.date !== scheduledDate ||
    minute(local?.time) !== start ||
    offsetMinutesAt(clock.ms - 7200000, timeZone) !==
      offsetMinutesAt(clock.ms + Math.max(minutes, 120) * 60000, timeZone)
  )
    return blocked('zone');

  const { bounds } = getMatchUpScheduleBounds({ tournamentRecord, drawDefinition, matchUpId });
  if (
    !bounds ||
    (bounds.earliestDate && scheduledDate < bounds.earliestDate) ||
    (bounds.latestDate && scheduledDate > bounds.latestDate) ||
    (bounds.scheduledAfter?.date === scheduledDate && start <= (minute(bounds.scheduledAfter.time) ?? 1440)) ||
    (bounds.scheduledBefore?.date === scheduledDate && slot.end > (minute(bounds.scheduledBefore.time) ?? 0))
  )
    return blocked('date');
  return buildChoices(
    tournamentRecord,
    matchUps,
    match,
    scheduledDate,
    scheduledTime,
    timeZone,
    clock.ms,
    slot,
    timing,
    event.discipline,
  );
}

function buildChoices(
  tournamentRecord: Tournament,
  matchUps: HydratedMatchUp[],
  match: HydratedMatchUp,
  scheduledDate: string,
  scheduledTime: string,
  timeZone: string,
  at: number,
  slot: Window,
  timing: Timing,
  discipline?: string,
): PlacementOptions {
  const blocked = (reason: PlacementOptions['reason']): PlacementOptions => ({ reason, choices: [] });
  const { matchUpId, schedule } = match;
  const { tournamentId } = tournamentRecord;
  const minutes = slot.end - slot.start;
  const candidate = { ...match, schedule: { ...schedule, scheduledTime } };
  const proposed = matchUps.map((row) => (row === match ? candidate : row));
  const others = matchUps.filter((m) => m !== match && m.schedule?.scheduledDate === scheduledDate);
  const readiness = analyzeMatchUpReadiness({ matchUpId, matchUps: proposed, timingFor: timing });
  if (!readiness.evaluated || readiness.findings.length || commitmentOf(candidate.schedule) !== 'firm')
    return blocked('players');
  const { rest } = getParticipantRest({
    tournamentRecord,
    matchUps: proposed,
    matchUpId,
    scheduledDate,
    asOf: new Date(at).toISOString(),
    timeZone,
  });
  if (
    !rest?.evaluated ||
    rest.rows.some((r) => r.status === 'onCourt' || r.status === 'resting' || r.load.atLimit.length)
  )
    return blocked('rest');
  if (playerConflict(match, others, slot, timing)) return blocked('players');
  const { personRequests } = getPersonRequests({ tournamentRecords: { [tournamentId]: tournamentRecord } });
  const players = new Set(individualIds(match));
  if (
    tournamentRecord.participants?.some(
      (p) => players.has(p.participantId) && p.person?.personId && personRequests?.[p.person.personId]?.length,
    )
  )
    return blocked('players');

  const choices = availableCourts(tournamentRecord, scheduledDate, schedule?.venueId, discipline, others, slot, timing);
  return {
    scheduledDate,
    scheduledTime,
    timeZone,
    minutes,
    choices,
    ...(!choices.length && { reason: 'unavailable' }),
  };
}

function availableCourts(
  tournamentRecord: Tournament,
  scheduledDate: string,
  requiredVenue: string | undefined,
  discipline: string | undefined,
  others: HydratedMatchUp[],
  slot: Window,
  timing: Timing,
) {
  const { venues = [], courts = [] } = getVenuesAndCourts({
    tournamentRecord,
    dates: [scheduledDate],
    ignoreDisabled: true,
  });
  const choices: Choice[] = [];
  for (const court of courts) {
    const { venueId, courtId, courtName } = court;
    const venue = venues.find((v) => v.venueId === venueId);
    if (!venue || venue.facilityId || (requiredVenue && requiredVenue !== venueId)) continue;
    if (discipline && court.discipline && discipline !== court.discipline) continue;
    // Check explicit venue closures even when the court inherits undated hours.
    const venueHours = getCourtDateAvailability({ court: venue, date: scheduledDate });
    if (venue.dateAvailability?.length && !fits(venueHours, slot)) continue;
    if (!fits(getCourtDateAvailability({ court, date: scheduledDate }), slot)) continue;
    const occupied = others.filter(
      (m) => m.schedule?.courtId === courtId || m.schedule?.allocatedCourts?.some((c) => c.courtId === courtId),
    );
    const courtOrder = appendOrder(occupied, slot, timing);
    if (!courtOrder) continue;
    choices.push({ venueId, courtId, courtOrder, courtName, venueName: venue.venueName });
  }
  return choices;
}
