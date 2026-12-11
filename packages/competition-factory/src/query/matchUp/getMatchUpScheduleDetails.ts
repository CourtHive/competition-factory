import { matchUpFormatTimes, resolveTimingDetails } from '@Query/extensions/matchUpFormatTiming/getMatchUpFormatTiming';
import { addMinutesToTimeString, extractDate, extractTime, getIsoDateString, timeStringMinutes } from '@Tools/dateTime';
import { getCachedVenueData, HydrationCache, type VenueData } from '@Query/matchUps/hydrationCache';
import { completedMatchUpStatuses } from '@Constants/matchUpStatusConstants';
import { scheduledMatchUpDate } from '@Query/matchUp/scheduledMatchUpDate';
import { scheduledMatchUpTime } from '@Query/matchUp/scheduledMatchUpTime';
import { matchUpDuration } from '@Query/matchUp/matchUpDuration';
import { definedAttributes } from '@Tools/definedAttributes';
import { matchUpStartTime } from '@Query/matchUp/startTime';
import { attributeFilter } from '@Tools/attributeFilter';
import { matchUpEndTime } from '@Query/matchUp/endTime';
import { addDaysToDate } from '@Tools/civilDateTime';
import { findEvent } from '@Acquire/findEvent';

// constants and types
import type { ResolvedScheduleTiming } from '@Query/extensions/matchUpFormatTiming/getScheduleTiming';
import { Event, Tournament, EventTypeUnion, DrawDefinition, HydratedMatchUpSchedule } from '@Types/tournamentTypes';
import { ScheduleVisibilityFilters, EventPublishStatus } from '@Types/factoryTypes';
import { ErrorType, MISSING_MATCHUP } from '@Constants/errorConditionConstants';
import { HydratedMatchUp } from '@Types/hydrated';
import { TEAM } from '@Constants/eventConstants';
import {
  ALLOCATE_COURTS,
  ASSIGN_COURT,
  ASSIGN_OFFICIAL,
  ASSIGN_SCOREKEEPER,
  ASSIGN_TIMEKEEPER,
  ASSIGN_VENUE,
  COURT_ANNOTATION,
  COURT_ORDER,
  END_DATE,
  HOME_PARTICIPANT_ID,
  SCHEDULED_DATE,
  SCHEDULED_TIME,
  TIME_MODIFIERS,
} from '@Constants/timeItemConstants';

type GetMatchUpScheduleDetailsArgs = {
  scheduleVisibilityFilters?: ScheduleVisibilityFilters;
  scheduleTiming?: ResolvedScheduleTiming;
  tournamentRecord?: Tournament;
  drawDefinition?: DrawDefinition;
  matchUpType?: EventTypeUnion;
  hydrationCache?: HydrationCache;
  afterRecoveryTimes?: boolean;
  usePublishState?: boolean;
  matchUp: HydratedMatchUp;
  matchUpFormat?: string;
  publishStatus?: EventPublishStatus;
  event?: Event;
};
/**
 * Whether a matchUp's start is still an open question.
 *
 * A `FOLLOWED_BY` or `AFTER_REST` / `NOT_BEFORE` annotation is a promise about
 * *when this matchUp may begin*. Once that is settled the annotation is not
 * merely redundant — on a published order of play it is misinformation, telling
 * a player and a referee that a match is waiting on something that has already
 * happened.
 *
 * Two settling signals, both local to the matchUp:
 *
 *   - **Called to court.** A match that has been called IS on court; "followed
 *     by" is moot for it whatever else on that court did or did not finish.
 *   - **Any score at all.** A single game is enough, and the partial case is the
 *     one that matters: that is the state a live match sits in for an hour while
 *     the annotation goes on claiming it has not begun. A completed status
 *     settles it too, walkovers included — resolved is resolved.
 */
function startIsSettled(matchUp: HydratedMatchUp): boolean {
  if (matchUp?.schedule?.calledAt) return true;
  if (matchUp?.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus)) return true;
  if (matchUp?.winningSide) return true;
  return !!matchUp?.score?.sets?.length;
}

export function getMatchUpScheduleDetails(params: GetMatchUpScheduleDetailsArgs): {
  schedule?: HydratedMatchUpSchedule;
  /** a completed matchUp's end date: its stored endDate, else the date it ended or was scheduled */
  endDate?: string;
  error?: ErrorType;
} {
  let event = params.event;
  let matchUpType: EventTypeUnion | false | undefined = params.matchUpType;
  const {
    scheduleVisibilityFilters,
    afterRecoveryTimes,
    tournamentRecord,
    usePublishState,
    hydrationCache,
    scheduleTiming,
    matchUpFormat,
    publishStatus,
    matchUp,
  } = params;

  if (!matchUp) return { error: MISSING_MATCHUP };

  // matchUpType is required to derive averageMatchUpMinutes and recoveryMinutes.
  /// If matchUpType is not provided or is not present on matchUp...
  // ...attempt to derive by interrogating structure, draw, and event
  if (
    afterRecoveryTimes &&
    !matchUp.matchUpType &&
    !params.matchUpType &&
    (event || tournamentRecord) &&
    matchUp.drawId
  ) {
    let drawDefinition =
      params.drawDefinition ??
      event?.drawDefinitions?.find((drawDefinition) => drawDefinition.drawId === matchUp.drawId);

    if (!drawDefinition && tournamentRecord) {
      ({ drawDefinition, event } = findEvent({
        drawId: matchUp.drawId,
        tournamentRecord,
      }));
    }

    const structure = matchUp.structureId
      ? drawDefinition?.structures?.find(({ structureId }) => structureId === matchUp.structureId)
      : undefined;

    matchUpType =
      (params.matchUpType ?? structure?.matchUpType) ||
      drawDefinition?.matchUpType ||
      (event?.eventType !== TEAM && event?.eventType);
  }

  const { milliseconds, time } = matchUpDuration({ matchUp });
  const { startTime } = matchUpStartTime({ matchUp });
  const { endTime } = matchUpEndTime({ matchUp });

  // Hydration reads the stored matchUp, which names neither its draw nor its event: they are the draw and the event
  // it is read with. Without them every listed event and draw was hidden, and a draw's display settings never applied.
  const drawId = matchUp.drawId ?? params.drawDefinition?.drawId;
  const eventId = matchUp.eventId ?? event?.eventId;

  const { eventIds, drawIds } = scheduleVisibilityFilters ?? {};
  const isVisible = (!eventIds || eventIds.includes(eventId)) && (!drawIds || drawIds.includes(drawId));

  let schedule = isVisible
    ? buildFullSchedule({
        tournamentRecord,
        hydrationCache,
        scheduleTiming,
        afterRecoveryTimes,
        matchUpFormat,
        matchUpType,
        matchUp,
        endTime,
        startTime,
        milliseconds,
        time,
      })
    : definedAttributes({ milliseconds, startTime, endTime, time });

  // A schedule lock is an internal operations annotation — it means nothing to
  // a published or public view, and `lock.reason` is the director's own note.
  if (usePublishState && schedule?.lock) delete schedule.lock;

  const { scheduledDate } = scheduledMatchUpDate({ matchUp });
  const { scheduledTime } = scheduledMatchUpTime({ matchUp });

  if (usePublishState && publishStatus?.displaySettings?.draws) {
    const drawSettings = publishStatus.displaySettings.draws;
    const scheduleDetails = ((drawId ? drawSettings?.[drawId] : undefined) ?? drawSettings?.default)?.scheduleDetails;
    if (scheduleDetails) {
      const scheduleAttributes = (
        scheduleDetails.find((details) => scheduledDate && details.dates?.includes(scheduledDate)) ??
        scheduleDetails.find((details) => !details.dates?.length)
      )?.attributes;

      if (scheduleAttributes) {
        // set all attributes to true
        const template = Object.assign(
          {},
          ...Object.keys(schedule).map((key) => ({ [key]: true })),
          // overwrite with publishStatus attributes
          scheduleAttributes,
        );
        schedule = withholdDerivedTimes(
          attributeFilter({
            source: schedule,
            template,
          }),
        );
      }
    }
  }

  const hasCompletedStatus = matchUp.matchUpStatus && completedMatchUpStatuses.includes(matchUp.matchUpStatus);

  const endDate =
    (hasCompletedStatus &&
      (schedule?.endDate || extractDate(endTime) || extractDate(scheduledDate) || extractDate(scheduledTime))) ||
    undefined;

  return { schedule, endDate };
}

/**
 * Fields figured from the scheduled date and time follow what the display settings leave of them: a published
 * schedule that hides the time carries no `isoDateString` with the time in it, and no time after recovery reckoned
 * from it. An `isoDateString` is refigured from the date and time left visible (the date alone when the time is
 * hidden; nothing when both are). A recovery window reckoned from a recorded end of play stays while that end is shown.
 */
function withholdDerivedTimes(schedule: HydratedMatchUpSchedule): HydratedMatchUpSchedule {
  const { scheduledDate, scheduledTime, endTime } = schedule;
  if ('isoDateString' in schedule) {
    const isoDateString = getIsoDateString({ scheduledDate, scheduledTime });
    if (isoDateString) schedule.isoDateString = isoDateString;
    else delete schedule.isoDateString;
  }
  if (!endTime) {
    if (!scheduledTime) {
      delete schedule.timeAfterRecovery;
      delete schedule.typeChangeTimeAfterRecovery;
    }
    if (!scheduledDate && !scheduledTime) {
      delete schedule.dateAfterRecovery;
      delete schedule.typeChangeDateAfterRecovery;
    }
  }
  return schedule;
}

function buildFullSchedule({
  tournamentRecord,
  hydrationCache,
  scheduleTiming,
  afterRecoveryTimes,
  matchUpFormat,
  matchUpType,
  matchUp,
  endTime,
  startTime,
  milliseconds,
  time,
}: Pick<
  GetMatchUpScheduleDetailsArgs,
  'tournamentRecord' | 'hydrationCache' | 'scheduleTiming' | 'afterRecoveryTimes' | 'matchUpFormat' | 'matchUp'
> & {
  matchUpType?: EventTypeUnion | false;
  endTime?: string;
  startTime?: string;
  milliseconds?: number;
  time?: string;
}) {
  const getTimeStamp = (item: NonNullable<HydratedMatchUp['timeItems']>[number]) =>
    item.createdAt ? new Date(item.createdAt).getTime() : 0;

  const timeItemMap = new Map();
  const sortedTimeItems = matchUp.timeItems?.toSorted((a, b) => getTimeStamp(a) - getTimeStamp(b)) ?? [];
  for (const timeItem of sortedTimeItems) {
    timeItemMap.set(timeItem.itemType, timeItem.itemValue);
  }

  // CODES: prefer first-class `matchUp.schedule.*` attributes; fall back to
  // the legacy timeItem entry. Records written in NATIVE / BRIDGE / LEGACY all
  // hydrate to the same shape.
  const firstClass = matchUp.schedule ?? {};
  const homeParticipantId = firstClass.homeParticipantId ?? timeItemMap.get(HOME_PARTICIPANT_ID);
  const courtAnnotation = firstClass.courtAnnotation ?? timeItemMap.get(COURT_ANNOTATION);
  const allocatedCourts = firstClass.allocatedCourts ?? timeItemMap.get(ALLOCATE_COURTS);
  const scheduledTime = firstClass.scheduledTime ?? timeItemMap.get(SCHEDULED_TIME);
  // SUPPRESSED, never cleared: the stored value is the operator's stated intent
  // and stays exactly where they put it. Hiding it here rather than deleting it
  // on score entry means the reverse case needs no rule of its own — remove the
  // score and the annotation is simply visible again, because the condition that
  // hid it has lapsed. It also means no score-entry path can forget: hydration is
  // downstream of the draw view, the schedule, the relay and every import.
  //
  // Read-side only. The write path (`matchUpTimeModifiers`, used by
  // `mutate/matchUps/schedule/scheduledTime.ts`) reads storage directly, so
  // adding and removing modifiers still operates on the real value.
  const storedTimeModifiers = firstClass.timeModifiers ?? timeItemMap.get(TIME_MODIFIERS);
  const timeModifiers = startIsSettled(matchUp) ? undefined : storedTimeModifiers;
  let scheduledDate = firstClass.scheduledDate ?? timeItemMap.get(SCHEDULED_DATE);
  const endDate = firstClass.endDate ?? timeItemMap.get(END_DATE);
  const official = firstClass.official ?? timeItemMap.get(ASSIGN_OFFICIAL);
  const scorekeeper = firstClass.scorekeeper ?? timeItemMap.get(ASSIGN_SCOREKEEPER);
  const timekeeper = firstClass.timekeeper ?? timeItemMap.get(ASSIGN_TIMEKEEPER);
  const courtOrder = firstClass.courtOrder ?? timeItemMap.get(COURT_ORDER);
  const venueId = firstClass.venueId ?? timeItemMap.get(ASSIGN_VENUE);
  const courtId = firstClass.courtId ?? timeItemMap.get(ASSIGN_COURT);
  // First-class only — a schedule lock has no legacy timeItem mirror. Hydrated
  // here (rather than merged in addMatchUpContext alongside calledAt) so that
  // the embargo filter strips it with the rest of the placement.
  const lock = firstClass.lock;
  // First-class only, like the lock: the order within the time block, removed when the block's date or time changes
  const timeOrder = firstClass.timeOrder;

  if (!scheduledDate && scheduledTime) scheduledDate = extractDate(scheduledTime);

  const recoveryTimes = computeRecoveryTimes({
    scheduleTiming,
    afterRecoveryTimes,
    matchUpFormat,
    scheduledDate,
    matchUpType,
    matchUp,
    endTime,
    scheduledTime,
  });

  const isoDateString = getIsoDateString({ scheduledDate, scheduledTime });

  const { venueName, venueAbbreviation, courtName, hydratedAllocatedCourts } = resolveVenueAndCourt({
    tournamentRecord,
    hydrationCache,
    allocatedCourts,
    venueId,
    courtId,
  });

  return definedAttributes({
    typeChangeTimeAfterRecovery: recoveryTimes.typeChangeTimeAfterRecovery,
    typeChangeDateAfterRecovery: recoveryTimes.typeChangeDateAfterRecovery,
    typeChangeRecoveryMinutes: recoveryTimes.typeChangeRecoveryMinutes,
    timeAfterRecovery: recoveryTimes.timeAfterRecovery,
    dateAfterRecovery: recoveryTimes.dateAfterRecovery,
    recoveryMinutes: recoveryTimes.recoveryMinutes,
    averageMinutes: recoveryTimes.averageMinutes,
    homeParticipantId,
    courtAnnotation,
    venueAbbreviation,
    lock,
    allocatedCourts: hydratedAllocatedCourts,
    scheduledDate,
    scheduledTime,
    isoDateString,
    endDate,
    timeModifiers,
    venueName,
    venueId,
    courtOrder,
    timeOrder,
    courtName,
    courtId,
    official,
    scorekeeper,
    timekeeper,
    milliseconds,
    startTime,
    endTime,
    time,
  });
}

/**
 * The wall-clock time and the date a recovery ends: from the recorded end of play, else
 * the start plus the average minutes, on the matchUp's date. An end of play recorded as a time earlier than the start was
 * after midnight. Past midnight the date is the next day's; an unparseable time gives neither, not '00:00'.
 */
type AfterRecoveryArgs = { endTime?: string; scheduledTime?: string; scheduledDate?: string; minutes: number };
function afterRecovery({ endTime, scheduledTime, scheduledDate, minutes }: AfterRecoveryArgs): {
  time?: string;
  date?: string;
} {
  const start = extractTime(scheduledTime);
  const end = endTime ? extractTime(endTime) : undefined;
  const from = endTime ? end : start;
  if (!from) return {};
  let fromDate = (endTime && extractDate(endTime)) || scheduledDate;
  if (endTime && end && start && !extractDate(endTime) && timeStringMinutes(end) < timeStringMinutes(start))
    fromDate = fromDate && addDaysToDate(fromDate, 1);
  const total = Math.floor(timeStringMinutes(from) + minutes);
  const days = Math.floor(total / 1440);
  return {
    time: addMinutesToTimeString(from, minutes),
    date: fromDate ? (addDaysToDate(fromDate, days) ?? undefined) : undefined,
  };
}

type RecoveryWindowsArgs = {
  typeChangeRecoveryMinutes?: number;
  recoveryMinutes?: number;
  averageMinutes?: number;
  scheduledDate?: string;
  scheduledTime?: string;
  endTime?: string;
};
/**
 * When a matchUp's recovery ends, by time and date, and when it ends before a matchUp of another type: from the
 * recorded end of play plus the recovery minutes, else from the start plus the average and the recovery minutes.
 */
export function recoveryWindows({
  typeChangeRecoveryMinutes = 0,
  recoveryMinutes = 0,
  averageMinutes = 0,
  scheduledDate,
  scheduledTime,
  endTime,
}: RecoveryWindowsArgs): {
  typeChangeTimeAfterRecovery?: string;
  typeChangeDateAfterRecovery?: string;
  timeAfterRecovery?: string;
  dateAfterRecovery?: string;
} {
  let timeAfterRecovery, dateAfterRecovery, typeChangeTimeAfterRecovery, typeChangeDateAfterRecovery;
  if (averageMinutes || recoveryMinutes) {
    const minutes = endTime ? recoveryMinutes : averageMinutes + recoveryMinutes;
    ({ time: timeAfterRecovery, date: dateAfterRecovery } = afterRecovery({
      scheduledDate,
      scheduledTime,
      endTime,
      minutes,
    }));
  }
  if (typeChangeRecoveryMinutes) {
    const minutes = endTime ? typeChangeRecoveryMinutes : averageMinutes + typeChangeRecoveryMinutes;
    ({ time: typeChangeTimeAfterRecovery, date: typeChangeDateAfterRecovery } = afterRecovery({
      scheduledDate,
      scheduledTime,
      endTime,
      minutes,
    }));
  }
  return { timeAfterRecovery, dateAfterRecovery, typeChangeTimeAfterRecovery, typeChangeDateAfterRecovery };
}

type ComputeRecoveryTimesArgs = {
  scheduleTiming?: ResolvedScheduleTiming;
  afterRecoveryTimes?: boolean;
  matchUpFormat?: string;
  scheduledDate?: string;
  matchUpType?: EventTypeUnion | false;
  matchUp: { matchUpType?: EventTypeUnion; matchUpFormat?: string; collectionId?: string };
  endTime?: string;
  scheduledTime?: string;
};
function computeRecoveryTimes({
  scheduleTiming,
  afterRecoveryTimes,
  matchUpFormat,
  scheduledDate,
  matchUpType,
  matchUp,
  endTime,
  scheduledTime,
}: ComputeRecoveryTimesArgs) {
  let timeAfterRecovery, averageMinutes, recoveryMinutes, typeChangeRecoveryMinutes, typeChangeTimeAfterRecovery;
  let dateAfterRecovery, typeChangeDateAfterRecovery;

  const eventType = matchUp.matchUpType ?? matchUpType;
  if (scheduleTiming && scheduledTime && afterRecoveryTimes && eventType) {
    // the fallbacks the scheduler reads too (C3): the default policy when none is attached, a timed format's own minutes
    const timingDetails = resolveTimingDetails({
      matchUpFormat: matchUp.matchUpFormat ?? matchUpFormat,
      categoryType: scheduleTiming.categoryType,
      scheduleTiming,
    });
    ({
      averageMinutes = 0,
      recoveryMinutes = 0,
      typeChangeRecoveryMinutes = 0,
    } = matchUpFormatTimes({
      timingDetails,
      eventType,
    }));

    ({ timeAfterRecovery, dateAfterRecovery, typeChangeTimeAfterRecovery, typeChangeDateAfterRecovery } =
      recoveryWindows({
        typeChangeRecoveryMinutes,
        recoveryMinutes,
        averageMinutes,
        scheduledDate,
        scheduledTime,
        endTime,
      }));
  }

  return {
    typeChangeDateAfterRecovery,
    typeChangeTimeAfterRecovery,
    typeChangeRecoveryMinutes,
    dateAfterRecovery,
    timeAfterRecovery,
    recoveryMinutes,
    averageMinutes,
  };
}

type AllocatedCourt = { venueId?: string; courtId?: string; [key: string]: unknown };

function resolveVenueAndCourt({
  tournamentRecord,
  hydrationCache,
  allocatedCourts,
  venueId,
  courtId,
}: Pick<GetMatchUpScheduleDetailsArgs, 'tournamentRecord' | 'hydrationCache'> & {
  allocatedCourts?: AllocatedCourt[];
  venueId?: string;
  courtId?: string;
}) {
  const venueDataMap: Record<string, VenueData | undefined> = {};
  // An empty venue ID also has none of the optional venue details read below.
  const venueData = ((tournamentRecord &&
    venueId &&
    getCachedVenueData({ hydrationCache, tournamentRecord, venueId })) ??
    {}) as VenueData;

  if (venueId) venueDataMap[venueId] = venueData;
  const { venueName, venueAbbreviation, courtsInfo } = venueData;

  const courtInfo = courtId && courtsInfo?.find((courtInfo) => courtInfo.courtId === courtId);
  const courtName = (courtInfo as NonNullable<VenueData['courtsInfo']>[number] | undefined)?.courtName;

  // The allocatedCourts handed in are the STORED ones: the names go on new objects, never onto those.
  const hydratedAllocatedCourts = allocatedCourts?.map((allocatedCourt: AllocatedCourt) => {
    if (!tournamentRecord) return { ...allocatedCourt };
    if (allocatedCourt.venueId && !venueDataMap[allocatedCourt.venueId]) {
      venueDataMap[allocatedCourt.venueId] = getCachedVenueData({
        venueId: allocatedCourt.venueId,
        tournamentRecord,
        hydrationCache,
      });
    }
    const vData = allocatedCourt.venueId ? venueDataMap[allocatedCourt.venueId] : undefined;
    const cInfo = vData?.courtsInfo?.find((ci) => ci.courtId === allocatedCourt.courtId);
    return { ...allocatedCourt, venueName: vData?.venueName, courtName: cInfo?.courtName };
  });

  return { venueName, venueAbbreviation, courtName, hydratedAllocatedCourts };
}
