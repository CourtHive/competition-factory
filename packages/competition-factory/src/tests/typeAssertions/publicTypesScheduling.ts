/** Compiler assertions for the 8.0.0 scheduling, venue and publishing types that were `any`; imported by nothing. */
import type { EventMatchUpFormatTiming } from '@Query/extensions/matchUpFormatTiming/getEventMatchUpFormatTiming';
import type { SchedulingProfileIssue } from '@Query/matchUps/scheduling/getSchedulingProfileIssues';
import type { VirtualCourt, VirtualCourtBooking } from '@Helpers/scheduling/generateVirtualCourts';
import type { ScheduleItemsWarning } from '@Mutate/matchUps/schedule/scheduleItems/scheduleItems';
import type { ResolvedMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import type { ProfileRoundReference } from '@Query/matchUps/scheduling/getProfileRounds';
import type { ParticipantSchedule } from '@Query/participants/getParticipantSchedules';
import type { FactoryEngineTyped } from '@Assemblies/engines/types/engineTypes';
import type { ScheduleRound } from '@Query/matchUps/scheduling/getRounds';
import type { getPublishState } from '@Query/publishing/getPublishState';
import type { CourtGridRow } from '@Helpers/scheduling/courtGridRows';
import type { VenueReport } from '@Query/venues/venuesReport';
import type { DailyLimits } from '@Types/dailyLimitTypes';
import type { HydratedMatchUp } from '@Types/hydrated';
import type {
  CompetitionPublishState,
  DrawPublishState,
  EventData,
  EventPublishStateEntry,
  PublishState,
  ScheduleRow,
  TournamentPublishState,
} from '@Types/viewTypes';
import type {
  EventPublishStatus,
  SchedulingCategoryTimes,
  SchedulingRecoveryTimes,
  ScheduleTimesResult,
} from '@Types/factoryTypes';
import type {
  Availability,
  Booking,
  Court,
  Event,
  HydratedMatchUpSchedule,
  ScheduleProfileDate,
  ScheduleProfileRound,
} from '@Types/tournamentTypes';
import type {
  ScheduledMatchUpMinutes,
  ScheduledRoundsDetail,
} from '@Query/matchUps/scheduling/getScheduledRoundsDetails';

type Assert<T extends true> = T;
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Method<M extends keyof FactoryEngineTyped> = FactoryEngineTyped[M] extends (...args: infer A) => infer R
  ? { params: NonNullable<A[0]>; result: R }
  : never;
type Param<M extends keyof FactoryEngineTyped, K extends keyof Method<M>['params']> = Method<M>['params'][K];
type Payload<M extends keyof FactoryEngineTyped, K extends string> = NonNullable<
  Extract<Method<M>['result'], { [P in K]?: unknown }>[K]
>;

// 8.0.0: venues, courts and the court grid
export type VenueAndCourtTypes = [
  Assert<Equal<Param<'addCourt', 'court'>, Partial<Court> | undefined>>,
  Assert<Equal<Param<'addCourts', 'courtTimings'>, Partial<Availability>[] | undefined>>,
  Assert<Equal<Param<'addVenue', 'context'>, Record<string, unknown> | undefined>>,
  Assert<Equal<Param<'enableCourts', 'courtIds'>, string[] | undefined>>,
  Assert<Equal<Param<'publicFindCourt', 'courtId'>, string | undefined>>,
  Assert<Equal<Payload<'addCourtGridBooking', 'booking'>, Booking>>,
  Assert<Equal<Payload<'removeCourtGridBooking', 'booking'>, Booking>>,
  Assert<Equal<Payload<'generateVirtualCourts', 'virtualCourts'>, VirtualCourt[]>>,
  Assert<Equal<Payload<'generateVirtualCourts', 'assignedBookings'>, VirtualCourtBooking[]>>,
  Assert<Equal<Payload<'getVenuesReport', 'venuesReport'>, VenueReport[]>>,
  Assert<Equal<NonNullable<Booking['courtOrder']>, number>>,
  // a grid built from hydrated matchUps is a ScheduleRow
  Assert<Equal<CourtGridRow<HydratedMatchUp>, ScheduleRow>>,
];

// 8.0.0: format timing, daily limits and the scheduling profile
export type TimingAndProfileTypes = [
  Assert<Equal<Payload<'findMatchUpFormatTiming', 'recoveryMinutes'>, number>>,
  Assert<Equal<Payload<'findMatchUpFormatTiming', 'averageMinutes'>, number>>,
  Assert<Equal<Payload<'getEventMatchUpFormatTiming', 'eventMatchUpFormatTiming'>, EventMatchUpFormatTiming[]>>,
  Assert<Equal<Payload<'getModifiedMatchUpFormatTiming', 'recoveryTimes'>, SchedulingRecoveryTimes[]>>,
  Assert<Equal<Payload<'getModifiedMatchUpFormatTiming', 'averageTimes'>, SchedulingCategoryTimes[]>>,
  Assert<Equal<Param<'modifyMatchUpFormatTiming', 'averageTimes'>, SchedulingCategoryTimes[] | undefined>>,
  Assert<Equal<Payload<'getMatchUpDailyLimits', 'matchUpDailyLimits'>, DailyLimits>>,
  Assert<Equal<Payload<'getSchedulingProfile', 'schedulingProfile'>, ScheduleProfileDate[]>>,
  Assert<Equal<Param<'getProfileRounds', 'schedulingProfile'>, ScheduleProfileDate[] | undefined>>,
  Assert<Equal<Payload<'getProfileRounds', 'profileRounds'>, ProfileRoundReference[]>>,
  Assert<Equal<Param<'getRounds', 'schedulingProfile'>, ScheduleProfileDate[] | undefined>>,
  Assert<Equal<Payload<'getRounds', 'rounds'>, ScheduleRound[]>>,
  Assert<Equal<Param<'getScheduledRoundsDetails', 'rounds'>, ScheduleProfileRound[] | undefined>>,
  Assert<Equal<Payload<'getScheduledRoundsDetails', 'scheduledRoundsDetails'>, (ScheduledRoundsDetail | undefined)[]>>,
  Assert<Equal<Payload<'getScheduledRoundsDetails', 'minutesMap'>, { [matchUpId: string]: ScheduledMatchUpMinutes }>>,
  Assert<Equal<Payload<'getSchedulingProfileIssues', 'issues'>, SchedulingProfileIssue[]>>,
];

// 8.0.0: the scheduling mutations
export type SchedulingMutationTypes = [
  Assert<Equal<Payload<'addMatchUpScheduleItems', 'warnings'>, ScheduleItemsWarning[]>>,
  Assert<Equal<Payload<'calculateScheduleTimes', 'scheduleTimes'>, ScheduleTimesResult[]>>,
  Assert<Equal<Param<'scheduleMatchUps', 'matchUpIds'>, string[] | undefined>>,
  Assert<Equal<Payload<'scheduleMatchUps', 'remainingScheduleTimes'>, string[]>>,
  Assert<Equal<Payload<'scheduleMatchUps', 'noTimeMatchUpIds'>, string[]>>,
  Assert<Equal<Payload<'getMatchUpsToSchedule', 'matchUpsToSchedule'>, HydratedMatchUp[]>>,
  Assert<Equal<Param<'reorderUpcomingMatchUps', 'firstToLast'>, boolean | undefined>>,
  Assert<Equal<Param<'removeMatchUpCourtAssignment', 'courtId'>, string | undefined>>,
  Assert<Equal<Param<'matchUpScheduleChange', 'targetCourtId'>, string | undefined>>,
  Assert<Equal<Param<'modifyPersonRequests', 'personId'>, string | undefined>>,
  Assert<Equal<Payload<'getMatchUpScheduleDetails', 'schedule'>, HydratedMatchUpSchedule>>,
  Assert<Equal<Payload<'getMatchUpDependencies', 'sourceMatchUpIds'>, { [matchUpId: string]: string[] }>>,
];

// 8.0.0: publishing the order of play, participants and tournament information
export type PublishingTypes = [
  Assert<Equal<Param<'publishOrderOfPlay', 'dateEmbargoes'>, { [scheduledDate: string]: string } | null | undefined>>,
  Assert<Equal<Param<'publishParticipants', 'columns'>, unknown>>,
  Assert<Equal<Param<'publishTournamentInfo', 'eventIds'>, string[] | undefined>>,
  Assert<Equal<Param<'unPublishOrderOfPlay', 'status'>, string | undefined>>,
  Assert<Equal<Param<'getTournamentPublishStatus', 'status'>, string | undefined>>,
  Assert<Equal<ReturnType<FactoryEngineTyped['getEventPublishStatus']>, EventPublishStatus | undefined>>,
  Assert<Equal<TournamentPublishState['language'], string | undefined>>,
];

// 8.0.0: the publish state by what is asked, the published event data, participant schedules and the dependency graph
export type PublishStateTypes = [
  Assert<Equal<Payload<'getPublishState', 'publishState'>, PublishState>>,
  Assert<Equal<Payload<'publishEvent', 'eventData'>, EventData>>,
  Assert<Equal<Payload<'getParticipantSchedules', 'participantSchedules'>, ParticipantSchedule[]>>,
  Assert<Equal<Payload<'getMatchUpDependencies', 'matchUpDependencies'>, ResolvedMatchUpDependencies>>,
];

/** Uncalled: tsc checks that each form of the call selects its state. */
export function publishStateCompileChecks(event: Event) {
  const competition: CompetitionPublishState | undefined = getPublishStateOf({}).publishState;
  const eventState: EventPublishStateEntry | undefined = getPublishStateOf({ event }).publishState;
  const drawState: DrawPublishState | undefined = getPublishStateOf({ event, drawId: 'd1' }).publishState;
  const byEvent: { [eventId: string]: EventPublishStateEntry } | undefined = getPublishStateOf({
    eventIds: ['e1'],
  }).publishState;
  const tournament: TournamentPublishState | undefined = competition?.tournament;
  return { eventState, drawState, byEvent, tournament };
}
declare const getPublishStateOf: typeof getPublishState;
