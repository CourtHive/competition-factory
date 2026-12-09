import { extractDate, extractTime, isValidDateString, sameDay, zeroPad } from '@Tools/dateTime';
import { overnightRestWarningsFor } from '@Query/matchUps/scheduling/getOvernightRestWarnings';
import { drawDefaultPeriodLengthResolver } from '@Query/scheduling/defaultPeriodLength';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { eventDateResolver, EventDateReason } from '@Query/events/eventPlaysOnDate';
import { allCompetitionMatchUps } from '@Query/matchUps/getAllCompetitionMatchUps';
import { assignMatchUpVenue } from '@Mutate/matchUps/schedule/assignMatchUpVenue';
import { addMatchUpScheduledTime } from '@Mutate/matchUps/schedule/scheduledTime';
import { getPersonRequests } from '@Query/matchUps/scheduling/getPersonRequests';
import { checkRequestConflicts, RequestConflict } from './checkRequestConflicts';
import { getMatchUpDailyLimits } from '@Query/extensions/getMatchUpDailyLimits';
import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import { resolveScheduleMatchUpsTiming } from './resolveScheduleMatchUpsTiming';
import { getParticipantReachability } from './getParticipantReachability';
import { checkDependenciesScheduled } from './checkDependenciesScheduled';
import { hasByeSide } from '@Mutate/matchUps/schedule/byeScheduling';
import { onTheGrid, timedGridConflicts } from './timedGridConflicts';
import { modifyParticipantDayMatchUps } from './participantDayLoad';
import { updateTimeAfterRecovery } from './updateTimeAfterRecovery';
import { calculateScheduleTimes } from './calculateScheduleTimes';
import { findDrawDefinition } from '@Acquire/findDrawDefinition';
import { checkPlayedOrder } from '../scheduleItems/playedOrder';
import { getMatchUpIds } from '@Functions/global/extractors';
import { processNextMatchUps } from './processNextMatchUps';
import { checkRecoveryTime } from './checkRecoveryTime';
import { checkDailyLimits } from './checkDailyLimits';

// constants and types
import { BYE, ABANDONED, DEFAULTED, RETIRED, WALKOVER, COMPLETED } from '@Constants/matchUpStatusConstants';
import { EVENT_DATE_INACTIVE, INVALID_DATE, INVALID_VALUES } from '@Constants/errorConditionConstants';
import type { IndividualParticipantProfiles } from './checkParticipantProfileInitialization';
import type { MatchUpDependencies, TournamentRecords } from '@Types/factoryTypes';
import { DO_NOT_SCHEDULE } from '@Constants/requestConstants';
import type { DailyLimits } from '@Types/dailyLimitTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import { SUCCESS } from '@Constants/resultConstants';
import {
  AVERAGE_MATCHUP_MINUTES,
  INVALID,
  MATCHUP_IDS,
  PERIOD_LENGTH,
  RECOVERY_MINUTES,
  SCHEDULE_DATE,
  TOURNAMENT_RECORDS,
  VALIDATE,
} from '@Constants/attributeConstants';

/**
 *
 * @param {object[]} tournamentRecords - provided by competitionEngine
 * @param {string[]} matchUpIds - matchUpIds to schedule
 * @param {string[]} venueIds - venueIds of venues where dateAvailability for courts is found
 * @param {string} scheduleDate - YYYY-MM-DD string representing day on which matchUps should be scheduled
 * @param {string} startTime - 00:00 - military time string
 * @param {string} endTime - 00:00 - military time string
 *
 * @param {number} periodLength - granularity of time blocks to consider, in minutes; absent, the smallest
 *   `defaultPeriodLength` the listed matchUps' scheduling policies state (draw, else event, else tournament), else 30
 * @param {number} averageMatchUpMinutes - how long the expected matchUps are expected to last, in minutes, on average
 * @param {number} recoveryMinutes - time in minutes that should be alloted for participants to recover between matches
 *   (when neither is stated, a timing in the tournament or the event decides; with none, 90 and 0)
 * @param {object} matchUpDailyLimits - { SINGLES, DOUBLES, TOTAL } - maximum number of matches allowed per participant
 * @param {boolean} checkPotentialRequestConflicts - check personRequests when person is only potentially in matchUp being scheduled
 *
 * @returns scheduledMatchUpIds, individualParticipantProfiles
 */
type ScheduleMatchUpsArgs = {
  tournamentRecords: TournamentRecords;
  /** the matchUps to time, in the order to time them */
  matchUpIds: string[];
  scheduleDate: string;
  venueIds?: string[];
  startTime?: string;
  endTime?: string;
  periodLength?: number;
  averageMatchUpMinutes?: number;
  recoveryMinutes?: number;
  /** for matchUpIds batched by averageMatchUpMinutes: each matchUp's own recovery */
  recoveryMinutesMap?: { [matchUpId: string]: number };
  matchUpDailyLimits?: DailyLimits;
  /** the matchUps whose dependencies are waited for; by default those being timed and those already on the date */
  allDateMatchUpIds?: string[];
  /** carried from an earlier call of the same run (scheduleProfileRounds) */
  individualParticipantProfiles?: IndividualParticipantProfiles;
  /** carried from an earlier call of the same run: the earliest time each matchUp may start */
  matchUpNotBeforeTimes?: { [matchUpId: string]: string };
  /** carried from an earlier call of the same run: the times its courts have left */
  remainingScheduleTimes?: string[];
  checkPotentialRequestConflicts?: boolean;
  /** time a matchUp on a date its event does not play, with a warning */
  allowInactiveEventDates?: boolean;
  /** disregard the bookings already on the date */
  clearScheduleDates?: boolean;
  /** report the placements without writing them */
  dryRun?: boolean;
  /** the competition's hydrated matchUps, when the caller already holds them */
  competitionMatchUps?: HydratedMatchUp[];
  matchUpDependencies?: MatchUpDependencies;
};

export function scheduleMatchUps(params: ScheduleMatchUpsArgs) {
  const {
    tournamentRecords,
    allDateMatchUpIds: statedAllDateMatchUpIds,

    averageMatchUpMinutes: statedAverageMinutes,
    recoveryMinutes: statedRecoveryMinutes,
    recoveryMinutesMap: statedRecoveryMinutesMap, // for matchUpIds batched by averageMatchUpMinutes: varying recovery

    individualParticipantProfiles = {},
    matchUpNotBeforeTimes = {},
    matchUpDailyLimits = {},

    checkPotentialRequestConflicts = true,
    allowInactiveEventDates = false,
    remainingScheduleTimes,
    clearScheduleDates,

    periodLength: statedPeriodLength,
    scheduleDate,
    matchUpIds,
    venueIds,

    startTime,
    endTime,
    dryRun,
  } = params;
  const paramCheck = checkRequiredParameters(params, [
    { [TOURNAMENT_RECORDS]: true, [MATCHUP_IDS]: true },
    {
      [VALIDATE]: isValidDateString,
      [INVALID]: INVALID_DATE,
      [SCHEDULE_DATE]: true,
    },
    {
      [VALIDATE]: (value: unknown) => !value || !Number.isNaN(Number(value)),
      [AVERAGE_MATCHUP_MINUTES]: false,
      [INVALID]: INVALID_VALUES,
      [RECOVERY_MINUTES]: false,
      [PERIOD_LENGTH]: false,
    },
  ]);
  if (paramCheck.error) return paramCheck;

  // if competitionMatchUps not provided as a parameter
  // scheduleMatchUpProfiles has already called processNextMatchUps for all
  const competitionMatchUps =
    params.competitionMatchUps ??
    allCompetitionMatchUps({
      nextMatchUps: true,
      tournamentRecords,
    }).matchUps ??
    [];

  const matchUpDependencies =
    params.matchUpDependencies ??
    getMatchUpDependencies({
      includeParticipantDependencies: true,
      matchUps: competitionMatchUps,
      tournamentRecords,
    }).matchUpDependencies;

  // who can play each matchUp, across dates: the basis of recovery bookings and daily limits
  const participantReachability = getParticipantReachability({ matchUpDependencies, matchUps: competitionMatchUps });

  competitionMatchUps.forEach((matchUp) => {
    if (matchUp.schedule?.scheduledDate && sameDay(scheduleDate, extractDate(matchUp.schedule.scheduledDate))) {
      processNextMatchUps({
        matchUpNotBeforeTimes,
        matchUp,
      });
    }
  });

  // this must be done to preserve the order of matchUpIds
  const targetMatchUps = matchUpIds
    .map((matchUpId) => competitionMatchUps.find((matchUp) => matchUp.matchUpId === matchUpId))
    .filter(Boolean) as HydratedMatchUp[];
  // the call's period, else the smallest default the listed matchUps' scheduling policies state, else 30
  const policyPeriodLength = drawDefaultPeriodLengthResolver(tournamentRecords);
  const policyPeriodLengths = targetMatchUps
    .map((matchUp) => policyPeriodLength(matchUp))
    .filter((minutes): minutes is number => minutes !== undefined);
  const periodLength =
    statedPeriodLength ?? (policyPeriodLengths.length ? Math.min(...policyPeriodLengths) : undefined) ?? 30;

  const listedMatchUps = Object.fromEntries(targetMatchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));

  const dateMatchUps = competitionMatchUps.filter(
    (matchUp) => matchUp.schedule?.scheduledDate && sameDay(scheduleDate, extractDate(matchUp.schedule.scheduledDate)),
  );
  const { averageMatchUpMinutes, recoveryMinutes, recoveryMinutesMap } = resolveScheduleMatchUpsTiming({
    matchUps: [...targetMatchUps, ...dateMatchUps],
    averageMatchUpMinutes: statedAverageMinutes,
    recoveryMinutesMap: statedRecoveryMinutesMap,
    recoveryMinutes: statedRecoveryMinutes,
    tournamentRecords,
  });

  // determines court availability taking into account already scheduled matchUps on the scheduleDate
  // optimization to pass already retrieved competitionMatchUps to avoid refetch (requires refactor)
  const { venueId, scheduleTimes, dateScheduledMatchUpIds, dateTimedMatchUpIds } = calculateScheduleTimes({
    tournamentRecords,
    remainingScheduleTimes,
    startTime: extractTime(startTime),
    endTime: extractTime(endTime),
    scheduleDate: extractDate(scheduleDate),
    averageMatchUpMinutes,
    clearScheduleDates,
    periodLength,
    venueIds,
  });
  // a source outside this set is not waited for (checkDependenciesScheduled). With none stated it is the matchUps being
  // scheduled and those already on the date: the empty default waited for nobody, so a final took the first free slot
  // before both its semifinals (C2, SCHEDULING_PIPELINE_VNEXT.md § 5)
  const allDateMatchUpIds: string[] = statedAllDateMatchUpIds ?? [...matchUpIds, ...(dateScheduledMatchUpIds ?? [])];
  const requestConflicts: { [scheduleDate: string]: RequestConflict[] } = { [scheduleDate]: [] };
  const skippedScheduleTimes: string[] = [];
  const matchUpScheduleTimes: { [matchUpId: string]: string } = {};
  const recoveryTimeDeferred: { [matchUpId: string]: { scheduleTime: string }[] } = {};
  const dependencyDeferred: { [matchUpId: string]: { scheduleTime: string; remainingDependencies: string[] }[] } = {};

  // first build up a map of matchUpNotBeforeTimes
  // based on already scheduled matchUps
  // what is already there (§ 6 rule 4): every matchUp on the date counts toward its participants' loads (§ 3.5), but
  // one dated without a time that is listed is to be timed here, and is counted when it is taken (rule 5)
  const dateScheduledMatchUps = competitionMatchUps.filter(
    ({ matchUpId }) =>
      dateTimedMatchUpIds?.includes(matchUpId) ||
      (dateScheduledMatchUpIds?.includes(matchUpId) && !matchUpIds.includes(matchUpId)),
  );
  dateScheduledMatchUps.forEach((matchUp) => {
    modifyParticipantDayMatchUps({
      reachability: participantReachability,
      individualParticipantProfiles,
      matchUp,
      value: 1,
    });
    const scheduleTime = matchUp.schedule?.scheduledTime;
    if (scheduleTime) {
      matchUpScheduleTimes[matchUp.matchUpId] = scheduleTime;
      const mappedRecoveryMinutes = recoveryMinutesMap?.[matchUp.matchUpId];
      updateTimeAfterRecovery({
        recoveryMinutes: mappedRecoveryMinutes || recoveryMinutes,
        individualParticipantProfiles,
        matchUpNotBeforeTimes,
        averageMatchUpMinutes,
        reachability: participantReachability,
        scheduleTime,
        matchUp,
      });
    }
  });

  // matchUps are assumed to be in the desired order for scheduling
  const otherDayMatchUpIds: string[] = [];
  // a matchUp whose event does not play on the date is not timed (§ 6 rule 1), unless the call allows it and is warned
  const resolveEventDate = eventDateResolver(tournamentRecords);
  const eventDateSkips: EventDateSkip[] = [];
  const eventDateInactive: EventDateSkip[] = [];
  let matchUpsToSchedule = targetMatchUps.filter((matchUp) => {
    // only a matchUp already timed on the date is left where it is (§ 6 rule 1): one dated without a time is timed
    const alreadyScheduled = dateTimedMatchUpIds?.includes(matchUp.matchUpId);

    const doNotSchedule = (
      [BYE, DEFAULTED, COMPLETED, ABANDONED, RETIRED, WALKOVER] as (string | undefined)[]
    ).includes(matchUp?.matchUpStatus);
    // a line of a BYE dual is stored TO_BE_PLAYED but has a BYE side: it will never be played
    if (alreadyScheduled || matchUp.winningSide || doNotSchedule || hasByeSide(matchUp)) return false;

    // a matchUp dated on another day is scheduled on that day: a call for this one never moves it, and reports it
    // (§ 6 rule 1)
    const datedDay = extractDate(matchUp.schedule?.scheduledDate);
    if (datedDay && !sameDay(scheduleDate, datedDay)) {
      otherDayMatchUpIds.push(matchUp.matchUpId);
      return false;
    }

    const { matchUpId, eventId, tournamentId } = matchUp;
    const verdict = resolveEventDate({ tournamentId, eventId, date: extractDate(scheduleDate) });
    if (!verdict.plays) {
      const skip = { matchUpId, eventId, reason: verdict.reason };
      if (!allowInactiveEventDates) {
        eventDateSkips.push(skip);
        return false;
      }
      eventDateInactive.push(skip);
    }
    return true;
  });

  // the limits of each matchUp's own tournament, and the policy's per-participant ones (§ 3.5); the call's
  // matchUpDailyLimits stand where a tournament states none
  const { dailyLimitOverrides } = getMatchUpDailyLimits({ tournamentRecords });

  // for optimization, build up an object for each tournament and an array for each draw with target matchUps
  // keep track of matchUps counts per participant and don't add matchUps for participants beyond those limits
  const { matchUpMap, overLimitMatchUpIds, participantIdsAtLimit } = matchUpsToSchedule.reduce(
    (aggregator, matchUp) => {
      const { drawId, tournamentId } = matchUp;

      const { participantIdsAtLimit } = checkDailyLimits({
        reachability: participantReachability,
        individualParticipantProfiles,
        dailyLimitOverrides,
        matchUpDailyLimits,
        matchUp,
      });

      if (participantIdsAtLimit?.length) {
        aggregator.overLimitMatchUpIds.push(matchUp.matchUpId);
        aggregator.participantIdsAtLimit.push(...participantIdsAtLimit);
        return aggregator;
      }

      modifyParticipantDayMatchUps({
        reachability: participantReachability,
        individualParticipantProfiles,
        value: 1,
        matchUp,
      });

      if (!aggregator.matchUpMap[tournamentId]) aggregator.matchUpMap[tournamentId] = {};
      if (!aggregator.matchUpMap[tournamentId][drawId]) {
        aggregator.matchUpMap[tournamentId][drawId] = [matchUp];
      } else {
        aggregator.matchUpMap[tournamentId][drawId].push(matchUp);
      }

      // since this matchUp is to be scheduled, update the matchUpNotBeforeTimes
      processNextMatchUps({
        matchUpNotBeforeTimes,
        matchUp,
      });

      return aggregator;
    },
    { matchUpMap: {}, overLimitMatchUpIds: [], participantIdsAtLimit: [] } as {
      matchUpMap: { [tournamentId: string]: { [drawId: string]: HydratedMatchUp[] } };
      overLimitMatchUpIds: string[];
      participantIdsAtLimit: string[];
    },
  );

  matchUpsToSchedule = matchUpsToSchedule.filter(({ matchUpId }) => !overLimitMatchUpIds.includes(matchUpId));

  let iterations = 0;
  const failSafe = scheduleTimes?.length ?? 0;

  const { personRequests } = getPersonRequests({
    tournamentRecords,
    requestType: DO_NOT_SCHEDULE,
  });

  // while there are still matchUps to schedule and scheduleTimes, assign scheduleTimes to matchUps;
  while (scheduleTimes?.length && matchUpsToSchedule.length && iterations <= failSafe) {
    iterations++;
    const { scheduleTime } = scheduleTimes.shift()!;

    // find a matchUp where all individual participants had enough recovery time
    const scheduledMatchUp = matchUpsToSchedule.find((matchUp) => {
      const { matchUpId } = matchUp;
      const { dependenciesScheduled, remainingDependencies } = checkDependenciesScheduled({
        matchUpScheduleTimes,
        matchUpDependencies,
        allDateMatchUpIds,
        matchUp,
      });
      if (!dependenciesScheduled) {
        if (!dependencyDeferred[matchUpId]) dependencyDeferred[matchUpId] = [];
        dependencyDeferred[matchUpId].push({
          scheduleTime,
          remainingDependencies,
        });
        return false;
      }

      // the window proposed is the matchUp's own minutes and recovery, so a placement before a participant's booked
      // matchUp is checked too: the gate is the timed pipeline's, in either order (scheduling-pipeline.md § 6, § 3.4)
      const minutes = {
        recoveryMinutes: recoveryMinutesMap?.[matchUpId] || recoveryMinutes,
        averageMinutes: averageMatchUpMinutes,
      };
      const { enoughTime } = checkRecoveryTime({
        details: { minutesMap: { [matchUpId]: minutes } },
        reachability: participantReachability,
        individualParticipantProfiles,
        matchUpNotBeforeTimes,
        scheduleTime,
        matchUp,
      });
      if (!enoughTime) {
        if (!recoveryTimeDeferred[matchUpId]) recoveryTimeDeferred[matchUpId] = [];
        recoveryTimeDeferred[matchUpId].push({
          scheduleTime,
        });
        return false;
      }

      const { conflicts } = checkRequestConflicts({
        potentials: checkPotentialRequestConflicts,
        averageMatchUpMinutes,
        requestConflicts,
        personRequests,
        scheduleTime,
        scheduleDate,
        matchUp,
      });

      if (conflicts?.length) return false;

      const mappedRecoveryMinutes = recoveryMinutesMap?.[matchUp.matchUpId];

      updateTimeAfterRecovery({
        recoveryMinutes: mappedRecoveryMinutes || recoveryMinutes,
        individualParticipantProfiles,
        matchUpNotBeforeTimes,
        averageMatchUpMinutes,
        reachability: participantReachability,
        scheduleTime,
        matchUp,
      });

      matchUpScheduleTimes[matchUp.matchUpId] = scheduleTime;
      return true;
    });

    matchUpsToSchedule = matchUpsToSchedule.filter(({ matchUpId }) => matchUpId !== scheduledMatchUp?.matchUpId);

    if (!scheduledMatchUp) {
      skippedScheduleTimes.push(scheduleTime);
    }
  }

  // cleanup limits counters for matchUps which could not be scheduled due to recovery times
  matchUpsToSchedule.forEach((matchUp) => {
    modifyParticipantDayMatchUps({
      individualParticipantProfiles,
      reachability: participantReachability,
      value: -1,
      matchUp,
    });
  });

  const scheduledMatchUpIds: string[] = [];
  const refusedMatchUpIds: string[] = [];
  Object.keys(matchUpMap).forEach((tournamentId) => {
    const tournamentRecord = tournamentRecords[tournamentId];
    if (tournamentRecord) {
      Object.keys(matchUpMap[tournamentId]).forEach((drawId) => {
        const { drawDefinition } = findDrawDefinition({
          tournamentRecord,
          drawId,
        });
        if (drawDefinition) {
          const drawMatchUps = matchUpMap[tournamentId][drawId];
          drawMatchUps.forEach(({ matchUpId }) => {
            const scheduleTime = matchUpScheduleTimes[matchUpId];
            if (scheduleTime) {
              // must include scheduleDate being scheduled to generate proper ISO string
              const formatTime = scheduleTime.split(':').map(zeroPad).join(':');
              const scheduledTime = `${extractDate(scheduleDate)}T${formatTime}`;

              if (dryRun) {
                scheduledMatchUpIds.push(matchUpId);
              } else {
                // asked once per placement with the graph this call already holds, not rebuilt by the write
                const refusal = checkPlayedOrder({
                  schedule: { scheduledDate: extractDate(scheduleDate), scheduledTime },
                  inContextMatchUps: competitionMatchUps,
                  matchUpDependencies,
                  drawDefinition,
                  matchUpId,
                });
                const result =
                  refusal ??
                  addMatchUpScheduledTime({
                    playedOrderChecked: true,
                    drawDefinition,
                    matchUpId,
                    scheduledTime,
                  });
                // a refused write (a played matchUp it depends on is later) leaves the matchUp unscheduled, and no venue
                if (!result.success) {
                  refusedMatchUpIds.push(matchUpId);
                  return;
                }
                scheduledMatchUpIds.push(matchUpId);

                if (venueId) {
                  assignMatchUpVenue({
                    tournamentRecords,
                    tournamentRecord,
                    drawDefinition,
                    matchUpId,
                    venueId,
                  });
                }
              }
            }
          });
        }
      });
    }
  });

  const eventDateSkippedIds = eventDateSkips.map(({ matchUpId }) => matchUpId);
  const noTimeMatchUpIds: string[] = [
    ...getMatchUpIds(matchUpsToSchedule),
    ...refusedMatchUpIds,
    ...otherDayMatchUpIds,
    ...eventDateSkippedIds,
  ];
  // with allowInactiveEventDates, each placement on a day its event does not play is warned about
  const placed = new Set(scheduledMatchUpIds);
  const warnings = eventDateInactive
    .filter(({ matchUpId }) => placed.has(matchUpId))
    .map(({ matchUpId, eventId, reason }) => ({
      ...EVENT_DATE_INACTIVE,
      scheduledDate: extractDate(scheduleDate),
      matchUpId,
      eventId,
      reason,
    }));
  // a matchUp already on the court grid without a time has just been timed: what its time contradicts there is reported
  const scheduledOnGrid = scheduledMatchUpIds.filter((matchUpId) => onTheGrid(listedMatchUps[matchUpId]?.schedule));
  const proConflicts = dryRun
    ? []
    : timedGridConflicts({
        tournamentRecords,
        griddedMatchUpIds: scheduledOnGrid,
        scheduleDate: extractDate(scheduleDate),
      });
  // overnight rest is warned, not held (§ 9.8); a dry run's placements are read over the records
  const scheduleOverrides = dryRun
    ? Object.fromEntries(
        scheduledMatchUpIds.map((matchUpId) => [
          matchUpId,
          { scheduledDate: extractDate(scheduleDate), scheduledTime: matchUpScheduleTimes[matchUpId] },
        ]),
      )
    : undefined;
  const overnightRestWarnings = overnightRestWarningsFor({
    scheduleDates: [scheduleDate],
    tournamentRecords,
    scheduleOverrides,
  });

  return {
    ...SUCCESS,
    requestConflicts: requestConflicts[scheduleDate],
    remainingScheduleTimes: scheduleTimes?.map(({ scheduleTime }) => scheduleTime),
    individualParticipantProfiles,
    matchUpNotBeforeTimes,
    participantIdsAtLimit, // at the moment this is only those participants at limit BEFORE scheduling begins
    skippedScheduleTimes,
    overLimitMatchUpIds,
    overnightRestWarnings,
    scheduledMatchUpIds,
    proConflicts,
    noTimeMatchUpIds,

    recoveryTimeDeferred,
    dependencyDeferred,
    ...(eventDateSkips.length ? { eventDateSkippedMatchUpIds: { [extractDate(scheduleDate)]: eventDateSkips } } : {}),
    ...(warnings.length ? { warnings } : {}),
  };
}

type EventDateSkip = { matchUpId: string; eventId: string; reason: EventDateReason };
