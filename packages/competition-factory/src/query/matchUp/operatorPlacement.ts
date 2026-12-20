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
import { TO_BE_PLAYED, completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { SCHEDULE_TIME, START, SCORE } from '@Constants/matchUpActionConstants';
import type { Availability, Tournament } from '@Types/tournamentTypes';
import { SINGLES, DOUBLES } from '@Constants/matchUpTypes';
import type { HydratedMatchUp } from '@Types/hydrated';

type Target = { tournamentId: string; eventId: string; drawId: string; matchUpId: string };
type Window = { start: number; end: number };
type Choice = { venueId: string; courtId: string; venueName?: string; courtName?: string; courtOrder: number };
type PlacementOptions = {
  current?: QueueSlot;
  exchanges?: Exchange[];
  scheduledDate?: string;
  scheduledTime?: string;
  timeZone?: string;
  minutes?: number;
  choices: Choice[];
  calledAt?: string;
  reason?:
    | 'assigned'
    | 'early'
    | 'unassigned'
    | 'closed'
    | 'date'
    | 'time'
    | 'zone'
    | 'shared'
    | 'players'
    | 'rest'
    | 'unavailable';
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
type SlotRequest = {
  tournamentRecord: Tournament;
  target: Target;
  now: number;
  proposedTime?: string;
  reviewAssignment?: boolean;
};

export function operatorPlacementOptions(params: SlotRequest): PlacementOptions {
  return evaluateSlot(params, false);
}

/** An offer to call a due match on its assigned court. A call never changes the planned time or court. */
export function operatorDispatch(params: Omit<SlotRequest, 'proposedTime'>) {
  const { choices, reason, calledAt } = evaluateSlot(params, true);
  const court = choices[0];
  return { ready: !!court, courtName: court?.courtName, venueName: court?.venueName, reason, calledAt };
}

function checkAssignment(schedule: HydratedMatchUp['schedule'], dispatch: boolean): PlacementOptions | undefined {
  const blocked = (reason: PlacementOptions['reason']): PlacementOptions => ({ reason, choices: [] });
  if (dispatch) {
    if (schedule?.calledAt) return { ...blocked('closed'), calledAt: schedule.calledAt };
    if (
      !schedule?.venueId ||
      !schedule.courtId ||
      !schedule.courtOrder ||
      !Number.isSafeInteger(schedule.courtOrder) ||
      schedule.courtOrder < 1 ||
      schedule.allocatedCourts?.length
    )
      return blocked('unassigned');
    if (minute(schedule.scheduledTime) === null) return blocked('time');
  } else if (schedule?.courtId || schedule?.allocatedCourts?.length || schedule?.courtOrder) return blocked('assigned');
  return undefined;
}

function evaluateSlot(params: SlotRequest, dispatch: boolean, exchange?: HydratedMatchUp[]): PlacementOptions {
  const { tournamentRecord, target, proposedTime, now } = params;
  const { tournamentId, eventId, drawId, matchUpId } = target;
  const event = tournamentRecord.events?.find((e) => e.eventId === eventId);
  const drawDefinition = event?.drawDefinitions?.find((d) => d.drawId === drawId);
  const blocked = (reason: PlacementOptions['reason']): PlacementOptions => ({ reason, choices: [] });
  if (!event || !drawDefinition || tournamentRecord.tournamentId !== tournamentId) return blocked('closed');
  if (getRecordLinkedTournamentIds(tournamentRecord).some((id) => id !== tournamentId)) return blocked('shared');
  const matchUps =
    exchange ?? allTournamentMatchUps({ tournamentRecord, inContext: true, nextMatchUps: true }).matchUps ?? [];
  const reviewing = !dispatch && params.reviewAssignment === true;
  const matches = matchUps.filter((row) => row.matchUpId === matchUpId);
  const match = matches[0];
  if (matches.length !== 1 || match.drawId !== drawId || match.eventId !== eventId) return blocked('closed');
  const schedule = match.schedule;
  const refusal = checkAssignment(schedule, dispatch || reviewing);
  if (refusal) return refusal;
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
  const required = dispatch ? [START, SCORE] : [SCHEDULE_TIME];
  if (!required.every((type) => actions.validActions?.some((a) => a.type === type))) return blocked('closed');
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
  const current = dispatch ? zonedParts({ ms: now, timeZone }) : undefined;
  if (dispatch && current?.date !== scheduledDate) return blocked('date');
  if (dispatch && (minute(schedule?.scheduledTime) ?? 1440) > (minute(current?.time) ?? -1)) return blocked('early');
  const scheduledTime = current?.time ?? (schedule?.scheduledTime || proposedTime);
  if (!scheduledTime) return { ...blocked('time'), timeZone, scheduledDate };
  const start = minute(scheduledTime);
  // A court offer must be directly reusable in the named HH:mm placement command.
  if (start === null || !/^\d{2}:\d{2}$/.test(scheduledTime) || schedule?.timeModifiers?.length)
    return blocked('closed');
  const clock = zonedWallClockToMs({ date: scheduledDate, time: scheduledTime, timeZone });
  if (!clock || clock.source !== 'zone') return blocked('zone');
  if (!dispatch && !(clock.ms > now)) return blocked('date');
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
  const result = buildChoices(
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
    dispatch,
    !!exchange,
  );
  return reviewing && !exchange ? reviewQueue(params, matchUps, match, result) : result;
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
  dispatch = false,
  exchange = false,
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

  if (
    dispatch &&
    others.some(
      (other) =>
        !finished(other) &&
        individualIds(other).some((id) => players.has(id)) &&
        (other.schedule?.calledAt ||
          other.schedule?.startTime ||
          other.matchUpStatus !== TO_BE_PLAYED ||
          (minute(other.schedule?.scheduledTime) ?? 0) <= slot.start),
    )
  )
    return blocked('players');
  const choices = availableCourts(
    tournamentRecord,
    scheduledDate,
    schedule?.venueId,
    discipline,
    others,
    slot,
    timing,
    dispatch ? match : undefined,
    exchange ? match : undefined,
  );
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
  dispatch?: HydratedMatchUp,
  exchange?: HydratedMatchUp,
) {
  const { venues = [], courts = [] } = getVenuesAndCourts({
    tournamentRecord,
    dates: [scheduledDate],
    ignoreDisabled: true,
  });
  const choices: Choice[] = [];
  for (const court of courts) {
    const { venueId, courtId, courtName } = court;
    if (exchange && courtId !== exchange.schedule?.courtId) continue;
    if (dispatch && courtId !== dispatch.schedule?.courtId) continue;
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
    let courtOrder: number | undefined;
    if (exchange) courtOrder = fitsOrder(exchange, occupied, slot, timing);
    else if (dispatch) courtOrder = dispatchOrder(dispatch, occupied, slot);
    else courtOrder = appendOrder(occupied, slot, timing);
    if (!courtOrder) continue;
    choices.push({ venueId, courtId, courtOrder, courtName, venueName: venue.venueName });
  }
  return choices;
}

function finished(row: HydratedMatchUp) {
  return !!row.matchUpStatus && completedMatchUpStatuses.includes(row.matchUpStatus);
}

// Never jump an unfinished queue entry. A later reservation must leave the full playing interval free.
function dispatchOrder(match: HydratedMatchUp, occupied: HydratedMatchUp[], slot: Window) {
  const order = match.schedule?.courtOrder;
  if (!order) return;
  for (const row of occupied) {
    if (finished(row)) continue;
    const schedule = row.schedule;
    if (
      !schedule?.courtOrder ||
      !Number.isSafeInteger(schedule.courtOrder) ||
      schedule.courtOrder <= order ||
      schedule.calledAt ||
      schedule.startTime ||
      row.matchUpStatus !== TO_BE_PLAYED ||
      (minute(schedule.scheduledTime) ?? 0) < slot.end
    )
      return;
  }
  return order;
}

type QueueSlot = Choice & { scheduledTime: string };
type Exchange = QueueSlot & { target: Target };

function slotOf(m: HydratedMatchUp): QueueSlot | undefined {
  const s = m.schedule;
  if (
    !s?.courtId ||
    !s.venueId ||
    !s.scheduledTime ||
    !s.courtOrder ||
    !Number.isSafeInteger(s.courtOrder) ||
    s.courtOrder < 1 ||
    s.allocatedCourts?.length ||
    s.calledAt ||
    s.startTime ||
    s.endTime ||
    ('stopTime' in s && s.stopTime) ||
    ('resumeTime' in s && s.resumeTime) ||
    s.timeModifiers?.length ||
    m.matchUpStatus !== TO_BE_PLAYED ||
    checkScoreHasValue({ score: m.score })
  )
    return;
  return { venueId: s.venueId, courtId: s.courtId, courtOrder: s.courtOrder, scheduledTime: s.scheduledTime };
}

function exchangeRows(rows: HydratedMatchUp[], first: string, second: string) {
  const left = rows.find((m) => m.matchUpId === first);
  const right = rows.find((m) => m.matchUpId === second);
  const a = left && slotOf(left);
  const b = right && slotOf(right);
  if (!a || !b) return [];
  return rows.map((m) =>
    m === left || m === right ? { ...m, schedule: { ...m.schedule, ...(m === left ? b : a) } } : m,
  );
}

function reviewQueue(
  request: SlotRequest,
  rows: HydratedMatchUp[],
  match: HydratedMatchUp,
  result: PlacementOptions,
): PlacementOptions {
  const current = slotOf(match);
  const closed: PlacementOptions = { choices: [], reason: 'closed' };
  if (!current || !result.scheduledDate || !result.timeZone) return closed;
  const venue = request.tournamentRecord.venues?.find((v) => v.venueId === current.venueId);
  const court = venue?.courts?.find((c) => c.courtId === current.courtId);
  if (!venue || !court || venue.facilityId) return closed;
  const queue = rows
    .filter((m) => m.schedule?.scheduledDate === result.scheduledDate && m.schedule?.courtId === current.courtId)
    .sort((a, b) => (a.schedule?.courtOrder ?? 0) - (b.schedule?.courtOrder ?? 0));
  const index = queue.indexOf(match);
  if (
    index === -1 ||
    queue.some((m, i) => !m.schedule?.courtOrder || (i && m.schedule.courtOrder === queue[i - 1].schedule?.courtOrder))
  )
    return closed;
  const exchanges: Exchange[] = [];
  for (const other of [queue[index - 1], queue[index + 1]]) {
    const slot = other && slotOf(other);
    if (
      !slot ||
      slot.venueId !== current.venueId ||
      !other.eventId ||
      !other.drawId ||
      slot.scheduledTime === current.scheduledTime ||
      slot.scheduledTime < current.scheduledTime !== slot.courtOrder < current.courtOrder
    )
      continue;
    const target = {
      tournamentId: request.target.tournamentId,
      eventId: other.eventId,
      drawId: other.drawId,
      matchUpId: other.matchUpId,
    };
    const proposed = exchangeRows(rows, match.matchUpId, other.matchUpId);
    const first = evaluateSlot(request, false, proposed);
    if (!first.choices.some((c) => c.courtId === current.courtId)) continue;
    const second = evaluateSlot({ ...request, target }, false, proposed);
    if (second.choices.some((c) => c.courtId === current.courtId)) exchanges.push({ ...slot, target });
  }
  return {
    ...result,
    current: { ...current, courtName: court.courtName, venueName: venue.venueName },
    exchanges,
    choices: result.choices.filter((c) => c.courtId !== current.courtId),
  };
}

// When exchanging slots both matches must still fit. Keep every other row in its reviewed position.
function fitsOrder(match: HydratedMatchUp, occupied: HydratedMatchUp[], slot: Window, timing: Timing) {
  const order = match.schedule?.courtOrder;
  if (!order) return;
  for (const row of occupied) {
    const s = row.schedule;
    const start = minute(s?.startTime ?? s?.scheduledTime);
    if (
      !s?.courtOrder ||
      s.courtOrder === order ||
      start === null ||
      s.allocatedCourts?.length ||
      s.calledAt ||
      (s.startTime && !s.endTime)
    )
      return;
    const end = minute(s.endTime) ?? start + timing(row).averageMinutes;
    if (s.courtOrder < order ? !(end <= slot.start) : !(start >= slot.end)) return;
  }
  return order;
}
