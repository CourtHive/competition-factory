import { setMatchUpHomeParticipantId } from '@Mutate/matchUps/schedule/scheduleItems/setMatchUpHomeParticipantId';
import { calledBeforeTournamentStart, setMatchUpCalledAt } from '@Mutate/matchUps/schedule/setMatchUpCalledAt';
import { collectionChoiceRefusal, collectionChoiceScheduleRefusal } from '@Query/matchUp/collectionChoice';
import { setMatchUpFirstClassOrTimeItem } from '@Mutate/timeItems/matchUps/setMatchUpFirstClassOrTimeItem';
import { addMatchUpScheduledDate } from '@Mutate/matchUps/schedule/scheduleItems/addMatchUpScheduledDate';
import { allocateTeamMatchUpCourts } from '@Mutate/matchUps/schedule/allocateTeamMatchUpCourts';
import { getMatchUpOfficialConflicts } from '@Query/officiating/getMatchUpOfficialConflicts';
import { checkRequiredParameters } from '@Helpers/parameters/checkRequiredParameters';
import { canonicalDate, canonicalTime, isClearingValue } from '@Tools/canonicalClock';
import { addMatchUpTimeOrder, TIME_ORDER_INVALID, validTimeOrder } from './timeOrder';
import { assignMatchUpCourt } from '@Mutate/matchUps/schedule/assignMatchUpCourt';
import { assignMatchUpVenue } from '@Mutate/matchUps/schedule/assignMatchUpVenue';
import { addMatchUpTimeItem } from '@Mutate/timeItems/matchUps/matchUpTimeItems';
import { allTournamentMatchUps } from '@Query/matchUps/getAllTournamentMatchUps';
import { getMatchUpDependencies } from '@Query/matchUps/getMatchUpDependencies';
import { recordedOrderRefusal } from '@Query/matchUps/scheduling/recordedOrder';
import { modifyMatchUpNotice } from '@Mutate/notifications/drawNotifications';
import { scheduledMatchUpDate } from '@Query/matchUp/scheduledMatchUpDate';
import { matchUpAssignedCourtId } from '@Query/matchUp/courtAssignment';
import { scheduleLockConflicts } from '@Query/matchUp/isScheduleLocked';
import { getParticipants } from '@Query/participants/getParticipants';
import { checkPlayedOrder, PendingPlacements } from './playedOrder';
import { eventDateWarning } from '@Query/events/eventDateWarning';
import { decorateResult } from '@Functions/global/decorateResult';
import { findDrawMatchUp } from '@Acquire/findDrawMatchUp';
import { findParticipant } from '@Acquire/findParticipant';
import { validTimeString } from '@Tools/dateTimePatterns';
import { isConvertableInteger } from '@Tools/math';
import { competitionNow } from '@Tools/clock';
import { ensureInt } from '@Tools/ensureInt';
import { isString } from '@Tools/objects';
import {
  convertTime,
  dateStringDaysChange,
  extractDate,
  extractTime,
  formatDate,
  getIsoDateString,
  validTimeValue,
} from '@Tools/dateTime';
import {
  addMatchUpScheduledTime,
  addMatchUpTimeModifiers,
  DATE_TIME_ANOTHER_DAY,
  datedOnAnotherDay,
} from '@Mutate/matchUps/schedule/scheduledTime';

// constants and types
import {
  AddScheduleAttributeArgs,
  PolicyDefinitions,
  ResultType,
  ResultWarning,
  TournamentRecords,
  MatchUpDependencies,
  MatchUpScheduleRequest,
} from '@Types/factoryTypes';
import { DrawDefinition, Event, MatchUp, MatchUpScheduleItems, Tournament } from '@Types/tournamentTypes';
import { OFFICIAL_CONFLICT_OF_INTEREST } from '@Constants/officiatingConstants';
import { POLICY_TYPE_OFFICIATING_CONFLICT } from '@Constants/policyConstants';
import type { EventDateWarning } from '@Query/events/eventDateWarning';
import { OBJECT, OF_TYPE } from '@Constants/attributeConstants';
import type { OfficialRecord } from '@Types/officiatingTypes';
import { INDIVIDUAL } from '@Constants/participantConstants';
import { OFFICIAL } from '@Constants/participantRoles';
import { SUCCESS } from '@Constants/resultConstants';
import { GroupedMatchUp } from '@Types/hydrated';
import {
  SCHEDULE_CONFLICT_DOUBLE_BOOKING,
  SCHEDULE_LOCKED,
  MISSING_MATCHUP_ID,
  INVALID_RESUME_TIME,
  INVALID_START_TIME,
  EXISTING_END_TIME,
  INVALID_STOP_TIME,
  INVALID_END_TIME,
  INVALID_TIME,
  INVALID_DATE,
  ANACHRONISM,
  UNWRITABLE_SCHEDULE_ATTRIBUTES,
  INVALID_VALUES,
  ErrorType,
  MISSING_TOURNAMENT_RECORD,
  MISSING_PARTICIPANT_ID,
  PARTICIPANT_NOT_FOUND,
  MATCHUP_NOT_FOUND,
} from '@Constants/errorConditionConstants';
import {
  START_TIME,
  STOP_TIME,
  RESUME_TIME,
  END_TIME,
  END_DATE,
  COURT_ORDER,
  COURT_ANNOTATION,
} from '@Constants/timeItemConstants';

/**
 * Court identities from an `allocatedCourts` value, in the bare-string form the
 * allocation mutation expects. Accepts what a matchUp reads back — hydrated
 * court objects — as well as plain ids, so read → write round-trips.
 *
 * Returns `undefined` for a non-array (nothing to alias) and passes an empty
 * array through unchanged, so `allocatedCourts: []` behaves exactly as
 * `courtIds: []` does rather than acquiring new semantics here.
 */
function allocatedCourtIds(value: MatchUpScheduleItems['allocatedCourts']): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((entry) => (typeof entry === 'string' ? entry : entry?.courtId)).filter(Boolean);
}

function timeDate(value: unknown, scheduledDate: string | undefined) {
  const time = (validTimeString.test as (input: unknown) => boolean)(value) ? value : extractTime(value);
  const date = extractDate(value) || extractDate(scheduledDate) || formatDate(competitionNow());

  // doesn't matter if this is invalid due to undefined time because this is used for sorting only
  return new Date(`${date}T${time}`).getTime();
}

type ScheduleWrite = Pick<
  AddMatchUpScheduleItemsArgs,
  'tournamentRecord' | 'drawDefinition' | 'matchUpId' | 'removePriorValues' | 'event'
> & {
  workingMatchUp: MatchUp;
  matchUp: MatchUp;
  stack: string;
};

function applyScheduleTiming({
  workingMatchUp,
  removePriorValues,
  tournamentRecord,
  drawDefinition,
  scheduledDate,
  scheduledTime,
  startTime,
  stopTime,
  resumeTime,
  endTime,
  calledAt,
  matchUpId,
  matchUp,
  event,
  stack,
}: ScheduleWrite &
  Pick<
    MatchUpScheduleRequest,
    'scheduledDate' | 'scheduledTime' | 'startTime' | 'stopTime' | 'resumeTime' | 'endTime'
  > & { calledAt?: string | null }) {
  // `calledAt` is an actual-play attribute and belongs with the four below it,
  // not with placement: the schedule lock deliberately does not guard any of
  // them, so a pinned matchUp can still be called, started, suspended and
  // completed.
  //
  // The guard is `!== undefined`, matching every sibling, and that is a
  // DELIBERATE narrowing of `setMatchUpCalledAt`'s own contract. Called
  // directly, that method reads `undefined` as "clear". Here an absent key
  // destructures to `undefined` too, so honouring that reading would make every
  // partial schedule write silently wipe a call-to-court. `null` remains the
  // explicit clear, which is what a caller round-tripping a schedule object
  // would send anyway.
  if (calledAt !== undefined) {
    const result = setMatchUpCalledAt({
      disableNotice: true,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      calledAt,
      event,
    });
    if (result?.error) return decorateResult({ result, stack, context: { calledAt } });
  }
  // the played order was asked of the whole write by addMatchUpScheduleItems, not of the date and the time apart
  if (scheduledDate !== undefined) {
    const result = addMatchUpScheduledDate({
      playedOrderChecked: true,
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      scheduledDate,
      matchUpId,
    });
    if (result?.error) return decorateResult({ result, stack, context: { scheduledDate } });
  }
  if (scheduledTime !== undefined) {
    const result = addMatchUpScheduledTime({
      // a date given beside a date-time is the matchUp's date: the time is written as HH:MM against it
      scheduledTime: scheduledDate ? (canonicalTime(scheduledTime) ?? scheduledTime) : scheduledTime,
      playedOrderChecked: true,
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      matchUp,
    });
    if (result?.error) return decorateResult({ result, stack, context: { scheduledTime } });
  }
  if (startTime !== undefined) {
    const result = addMatchUpStartTime({
      // the recorded order was asked of the whole write (start and end together) by addMatchUpScheduleItems
      recordedOrderChecked: true,
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      startTime,
      event,
    });
    if (result?.error) return decorateResult({ result, stack, context: { startTime } });
  }
  if (stopTime !== undefined) {
    const result = addMatchUpStopTime({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      stopTime,
      event,
    });
    if (result?.error) return decorateResult({ result, stack, context: { stopTime } });
  }
  if (resumeTime !== undefined) {
    const result = addMatchUpResumeTime({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      resumeTime,
      matchUpId,
      event,
    });
    if (result?.error) return decorateResult({ result, stack, context: { resumeTime } });
  }
  if (endTime !== undefined) {
    const result = addMatchUpEndTime({
      recordedOrderChecked: true,
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      endTime,
      event,
    });
    if (result?.error) return decorateResult({ result, stack, context: { endTime } });
  }
  return undefined;
}

function applyScheduleAssignments({
  workingMatchUp,
  deferVenueCopy,
  proConflictDetection,
  removePriorValues,
  tournamentRecords,
  tournamentRecord,
  drawDefinition,
  homeParticipantId,
  timeModifiers,
  courtAnnotation,
  scheduledDate,
  courtOrder,
  timeOrder,
  courtIds,
  courtId,
  venueId,
  matchUpId,
  matchUp,
  stack,
}: ScheduleWrite &
  Pick<AddMatchUpScheduleItemsArgs, 'tournamentRecords'> & { proConflictDetection: boolean } & Pick<
    MatchUpScheduleRequest,
    | 'homeParticipantId'
    | 'timeModifiers'
    | 'courtAnnotation'
    | 'scheduledDate'
    | 'courtOrder'
    | 'timeOrder'
    | 'courtIds'
    | 'courtId'
    | 'venueId'
  > & { deferVenueCopy: (commit: () => void) => void }) {
  if (courtIds !== undefined) {
    const result = allocateTeamMatchUpCourts({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      courtIds,
    });
    if (result?.error) return decorateResult({ result, stack, context: { courtIds } });
  }

  const conflictResult = checkScheduleConflicts({
    proConflictDetection,
    tournamentRecord,
    scheduledDate,
    courtOrder,
    matchUpId,
    courtId,
    stack,
  });
  if (conflictResult) return conflictResult;

  // A court is ASSIGNED for a day, so an assignment needs the date. A CLEAR needs no day: without this it was silently
  // skipped while the venue and court order (applied unconditionally below) were cleared, leaving a matchUp with a court
  // and no place on the grid (TMX "take it off the court, keep its time", 2026-11-17).
  const clearsCourt = courtId !== undefined && !courtId;
  if (courtId !== undefined && (scheduledDate !== undefined || clearsCourt)) {
    const result = assignMatchUpCourt({
      deferVenueCopy,
      courtDayDate: scheduledDate,
      disableNotice: true,
      removePriorValues,
      tournamentRecords,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      courtId,
    });
    if (result?.error) return decorateResult({ result, stack, context: { courtId } });
  }

  if (venueId !== undefined) {
    const result = assignMatchUpVenue({
      deferVenueCopy,
      disableNotice: true,
      removePriorValues,
      tournamentRecords,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      venueId,
    });
    if (result?.error) return decorateResult({ result, stack, context: { venueId } });
  }

  if (courtOrder !== undefined) {
    // The schedule request also accepts a numeric string. The writer validates and converts it with ensureInt.
    const result = (
      addMatchUpCourtOrder as (
        args: AddScheduleAttributeArgs & Pick<MatchUpScheduleRequest, 'courtOrder'>,
      ) => ReturnType<typeof addMatchUpCourtOrder>
    )({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      courtOrder,
      matchUpId,
    });
    if (result?.error) return decorateResult({ result, stack, context: { courtOrder } });
  }

  // written after the date and time (applyScheduleTiming), whose change removes the prior timeOrder: a new one given in
  // the same call is the matchUp's order within the block it moves to
  if (timeOrder !== undefined) {
    const result = addMatchUpTimeOrder({
      disableNotice: true,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
      timeOrder,
    });
    if (result?.error) return decorateResult({ result, stack, context: { timeOrder } });
  }

  if (courtAnnotation !== undefined) {
    const result = addMatchUpCourtAnnotation({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      courtAnnotation,
      matchUpId,
    });
    if (result?.error) return decorateResult({ result, stack, context: { courtAnnotation } });
  }

  if (timeModifiers !== undefined) {
    const result = addMatchUpTimeModifiers({
      disableNotice: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      timeModifiers,
      matchUpId,
      matchUp,
    });
    if (result?.error) return decorateResult({ result, stack, context: { timeModifiers } });
  }

  if (isString(homeParticipantId)) {
    const result = setMatchUpHomeParticipantId({
      disableNotice: true,
      homeParticipantId,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      matchUpId,
    });
    if (result.error) return decorateResult({ result, stack, context: { homeParticipantId } });
  }

  return undefined;
}

// courtOrder/courtId describe a position on ONE day's schedule grid. When a
// matchUp is re-dated they no longer apply and are removed, so the match does not
// inherit the prior day's row on the new day. The venue goes with them when it came
// with a court (`clearVenue`); a venue placed without a court, as the timed
// schedulers place one, is where the match is played and stays.
// The court is removed, not written as '' (it was until 2026-10-27).
//
// `calledAt` is the fourth of those, and was the one left behind. It asserts
// "called to court" — to THAT court, on THAT day. Once the court and the day
// have both gone the stamp describes nothing, and a matchUp that was never
// played goes on reporting a call. Measured on a live tournament: four
// quarterfinals called on the afternoon of one day, re-dated to 08:00 the next
// with court and venue shed, kept stamps ~17 hours "early" and rendered as
// -1009/-1026 minutes in the call-timing variance report.
//
// `clearCalledAt` is false when the SAME call supplies a `calledAt` — clearing
// it there would wipe the value the caller just wrote.
function unassignGridPosition({
  tournamentRecords,
  tournamentRecord,
  drawDefinition,
  clearCalledAt,
  courtDayDate,
  workingMatchUp,
  deferVenueCopy,
  clearVenue,
  matchUpId,
  event,
}: {
  deferVenueCopy?: (commit: () => void) => void;
  workingMatchUp?: MatchUp;
  tournamentRecords?: TournamentRecords;
  tournamentRecord: Tournament;
  drawDefinition: DrawDefinition;
  clearCalledAt: boolean;
  courtDayDate: string;
  clearVenue: boolean;
  matchUpId: string;
  event?: Event;
}) {
  const shared = {
    removePriorValues: true,
    disableNotice: true,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    matchUpId,
  };
  addMatchUpCourtOrder({ ...shared, courtOrder: undefined });
  assignMatchUpCourt({ ...shared, deferVenueCopy, tournamentRecords, courtDayDate, courtId: undefined });
  if (clearVenue) assignMatchUpVenue({ ...shared, deferVenueCopy, tournamentRecords, venueId: undefined });
  if (clearCalledAt) {
    const clear = { disableNotice: true, tournamentRecord, workingMatchUp, drawDefinition, matchUpId, calledAt: null };
    setMatchUpCalledAt({ ...clear, event });
  }
}

/**
 * Every attribute this facade actually writes.
 *
 * Kept as an explicit set rather than derived from the destructure so that
 * adding a key to one and forgetting the other is a test failure rather than a
 * silent no-op — which is the exact defect this guard exists to close.
 */
const WRITABLE_SCHEDULE_ATTRIBUTES = new Set([
  'allocatedCourts',
  'calledAt',
  'courtAnnotation',
  'courtId',
  'courtIds',
  'courtOrder',
  'endTime',
  'homeParticipantId',
  'resumeTime',
  'scheduledDate',
  'scheduledTime',
  'startTime',
  'stopTime',
  'timeModifiers',
  'timeOrder',
  'venueId',
]);

/**
 * Hydrator output that a caller can only ever be echoing back, never setting.
 *
 * Reading a matchUp's schedule and writing it back is a supported pattern — it
 * is what the `courtIds` / `allocatedCourts` accommodation above exists to
 * protect — and a hydrated schedule carries fourteen keys this facade does not
 * write. Warning about these would make every round-trip noisy for values the
 * caller had no way to omit and no ability to influence, so they are dropped in
 * silence, deliberately.
 */
const DERIVED_SCHEDULE_ATTRIBUTES = new Set([
  'averageMinutes',
  'courtName',
  'endDate',
  'isoDateString',
  'milliseconds',
  'recoveryMinutes',
  'time',
  'timeAfterRecovery',
  'typeChangeRecoveryMinutes',
  'typeChangeTimeAfterRecovery',
  'venueAbbreviation',
  'venueName',
]);

/**
 * Attributes this facade ignores, reported rather than dropped in silence.
 *
 * The dangerous class is NOT the typo — it is the **real attribute this function
 * does not happen to write**. `calledAt` was one: hydrated, storable, accepted
 * without complaint and never written, so a caller got `{ success: true }` and
 * no call-to-court. `allocatedCourts` was another, fixed in place above. A guard
 * that only caught unrecognised names would have caught neither, because both
 * are names the hydrator emits.
 *
 * So anything neither written nor purely derived is named back to the caller —
 * `lock` most of all, since silently discarding a director's pin is the worst of
 * these to discover later. Warnings, not errors, because callers in the field
 * round-trip locked and scored matchUps today and breaking them to make a point
 * about hygiene would be the wrong trade; `errorOnUnknownAttributes` escalates
 * per call, mirroring how `errorOnAnachronism` escalates ANACHRONISM.
 */
function unwritableScheduleAttributes(schedule: Record<string, unknown>): string[] {
  return Object.keys(schedule ?? {}).filter(
    (key) =>
      schedule[key] !== undefined && !WRITABLE_SCHEDULE_ATTRIBUTES.has(key) && !DERIVED_SCHEDULE_ATTRIBUTES.has(key),
  );
}

export const COURT_NEEDS_DATE = 'courtId is assigned only with a scheduledDate in the same call';

/**
 * A court is assigned for a day, so a `courtId` sent without `scheduledDate` is not written (the clear, a falsy
 * `courtId`, needs no day). How a court assigned before its day should behave is not designed yet (#7053), so it stays
 * unwritten; until then the caller is told. A `courtId` the matchUp already has loses nothing, so a read-modify-write
 * of a dateless schedule stays silent.
 */
function courtWithoutDate(schedule: MatchUpScheduleRequest, matchUp?: MatchUp): boolean {
  const { courtId, scheduledDate } = schedule ?? {};
  if (!courtId || scheduledDate !== undefined) return false;
  return courtId !== matchUpAssignedCourtId({ matchUp }).courtId;
}

/** Why an attribute is named back, where the name alone does not say. */
function unwritableInfo(unwritable: string[]): string | undefined {
  return unwritable.includes('courtId') ? COURT_NEEDS_DATE : undefined;
}

/** The unwritable attributes, plus the error to return if this caller asked to be stopped by them. */
function checkUnwritableAttributes(
  schedule: MatchUpScheduleRequest,
  errorOnUnknownAttributes: boolean,
  stack: string,
  matchUp?: MatchUp,
) {
  const unwritable = [
    ...unwritableScheduleAttributes(schedule),
    ...(courtWithoutDate(schedule, matchUp) ? ['courtId'] : []),
  ];
  if (!unwritable.length || !errorOnUnknownAttributes) return { unwritable };
  const reason = unwritableInfo(unwritable);
  const notWritten = `not written: ${unwritable.join(', ')}`;
  return {
    unwritable,
    error: decorateResult({
      result: { error: UNWRITABLE_SCHEDULE_ATTRIBUTES },
      info: reason ? `${notWritten} (${reason})` : notWritten,
      stack,
    }),
  };
}

/** EVENT_DATE_INACTIVE when the call sets a date (`scheduledDate`, else a date-time's date) its event does not play */
function scheduleDateWarning({
  tournamentRecord,
  drawDefinition,
  matchUpId,
  schedule,
  event,
}: {
  drawDefinition: DrawDefinition;
  tournamentRecord: Tournament;
  schedule: MatchUpScheduleRequest;
  matchUpId: string;
  event?: Event;
}): EventDateWarning | undefined {
  const { scheduledDate, scheduledTime } = schedule;
  const date = isClearingValue(scheduledDate) ? extractDate(scheduledTime) : extractDate(scheduledDate);
  if (!date) return undefined;
  return eventDateWarning({ tournamentRecord, drawDefinition, scheduledDate: date, matchUpId, event });
}

function unwritableWarning(unwritable: string[]) {
  const info = unwritableInfo(unwritable);
  return { ...UNWRITABLE_SCHEDULE_ATTRIBUTES, attributes: unwritable, ...(info ? { info } : {}) };
}

/** Success, carrying whatever the call has to say for itself. */
function scheduleItemsResult(given: (ErrorType | EventDateWarning | undefined)[], unwritable: string[]) {
  const warnings = [
    ...given.filter((warning) => !!warning),
    ...(unwritable.length ? [unwritableWarning(unwritable)] : []),
  ];
  return warnings.length ? { ...SUCCESS, warnings } : { ...SUCCESS };
}

type AddMatchUpScheduleItemsArgs = {
  inContextMatchUps?: GroupedMatchUp[];
  drawMatchUps?: MatchUp[];
  overrideScheduleLock?: boolean;
  proConflictDetection?: boolean;
  drawDefinition: DrawDefinition;
  errorOnUnknownAttributes?: boolean;
  errorOnAnachronism?: boolean;
  /** the other placements of the same batch, judged in place of what is stored (see checkPlayedOrder) */
  pendingPlacements?: PendingPlacements;
  /** set by a bulk caller that asked `checkPlayedOrder` of the whole batch before writing any of it */
  playedOrderChecked?: boolean;
  /** false: only a played matchUp orders, as before 2026-10-30 (default true: plans order too) */
  plannedOrder?: boolean;
  /** plan the request, every refusal included, and commit none of it */
  validateOnly?: boolean;
  removePriorValues?: boolean;
  checkChronology?: boolean;
  matchUpDependencies?: MatchUpDependencies;
  disableNotice?: boolean;
  tournamentRecords?: TournamentRecords;
  tournamentRecord: Tournament;
  matchUpId: string;
  schedule: MatchUpScheduleRequest;
  event?: Event;
};

/** Outcome and scheduling callers use the same complete preflight: the plan, never committed. */
export function scheduleRefusal(params: Omit<AddMatchUpScheduleItemsArgs, 'validateOnly'>) {
  const plan = planScheduleItems(params);
  return 'commit' in plan ? undefined : plan;
}

/**
 * What a scheduling write warns of while succeeding: a refusal it worked around, a date the event does not play
 * (EVENT_DATE_INACTIVE), attributes it accepted and did not write (UNWRITABLE_SCHEDULE_ATTRIBUTES, with them), or a
 * warning a step it took returned.
 */
export type ScheduleItemsWarning =
  ErrorType | EventDateWarning | (ErrorType & { attributes: string[]; info?: string }) | ResultWarning;
type ScheduleResult = { error?: ErrorType; success?: boolean; warnings?: ScheduleItemsWarning[]; info?: unknown };
type SchedulePlan = { result: ScheduleResult; commit: () => void };

/**
 * One schedule request, planned and then committed. Every rule is evaluated, in its public order, against the
 * record as it stands and a working copy of the target matchUp (its own `schedule` and `timeItems`); the draw is never
 * copied and never written while planning. The commit then installs the working matchUp's changed fields on the stored
 * matchUp, stores any linked venue copy and announces the matchUp. `validateOnly` plans and commits nothing.
 */
export function addMatchUpScheduleItems(params: AddMatchUpScheduleItemsArgs): ScheduleResult {
  const plan = planScheduleItems(params);
  if (!('commit' in plan)) return plan;
  if (!params.validateOnly) plan.commit();
  return plan.result;
}

export function planScheduleItems(params: AddMatchUpScheduleItemsArgs): ScheduleResult | SchedulePlan {
  const stack = 'addMatchUpScheduleItems';

  const paramsCheck = checkRequiredParameters(
    params,
    [
      { drawDefinition: true, matchUpId: true },
      { schedule: true, [OF_TYPE]: OBJECT },
    ],
    stack,
  );
  if (paramsCheck.error) return paramsCheck;

  let { matchUpDependencies, inContextMatchUps } = params;
  const {
    errorOnUnknownAttributes = false,
    proConflictDetection = false,
    errorOnAnachronism = false,
    checkChronology = true,
    playedOrderChecked,
    pendingPlacements,
    plannedOrder,
    overrideScheduleLock,
    removePriorValues,
    tournamentRecords,
    tournamentRecord,
    drawDefinition,
    disableNotice,
    drawMatchUps,
    matchUpId,
    schedule,
    event,
  } = params;
  let matchUp, warning;

  if (drawMatchUps) {
    matchUp = drawMatchUps.find((drawMatchUp) => drawMatchUp.matchUpId === matchUpId);
    // the plan writes a copy of its target, so a target the caller's matchUps do not hold is refused as the draw's is
    if (!matchUp) return decorateResult({ result: { error: MATCHUP_NOT_FOUND }, stack });
  } else {
    const result = findDrawMatchUp({ drawDefinition, event, matchUpId });
    if (result.error) return result;
    matchUp = result.matchUp;
  }

  const refusals = checkScheduleRefusals({
    errorOnUnknownAttributes,
    overrideScheduleLock,
    tournamentRecord,
    drawDefinition,
    event,
    schedule,
    matchUp,
    stack,
  });
  if (refusals.error) return refusals.error;
  const { unwritable } = refusals;

  const {
    endTime,
    calledAt,
    courtId,
    courtAnnotation,
    courtOrder,
    resumeTime,
    homeParticipantId,
    scheduledDate,
    scheduledTime,
    startTime,
    stopTime,
    timeModifiers,
    timeOrder,
    venueId,
  } = schedule;

  // `courtIds` is the write spelling; `allocatedCourts` is what a matchUp READS
  // back (`[{ courtId, venueId }]`, hydrated with court/venue names). Accept
  // both so a schedule object round-trips: reading a matchUp's schedule and
  // writing it back used to drop a TEAM court allocation silently, because this
  // function destructured only `courtIds` and ignored the other key entirely.
  // An explicit `courtIds` wins when a caller supplies both.
  const courtIds = schedule.courtIds ?? allocatedCourtIds(schedule.allocatedCourts);

  if (checkChronology && (!matchUpDependencies || !inContextMatchUps)) {
    ({ matchUpDependencies, matchUps: inContextMatchUps } = getMatchUpDependencies({
      drawDefinition,
    }));
  }

  const priorMatchUpIds = matchUpDependencies?.[matchUpId]?.matchUpIds;
  if (schedule.scheduledDate && checkChronology && priorMatchUpIds) {
    const priorMatchUpTimes = inContextMatchUps
      ?.filter(
        (matchUp) =>
          (matchUp.schedule?.scheduledDate || extractDate(matchUp.schedule?.scheduledTime)) &&
          priorMatchUpIds.includes(matchUp.matchUpId),
      )
      .map(({ schedule }) => {
        const isoDateString = getIsoDateString(schedule!);
        return new Date(isoDateString ?? '').getTime();
      });

    if (priorMatchUpTimes?.length) {
      const isoDateString = getIsoDateString(schedule);
      const matchUpTime = new Date(isoDateString ?? '').getTime();
      const maxPriorMatchUpTime = Math.max(...priorMatchUpTimes);
      if (maxPriorMatchUpTime >= matchUpTime) {
        if (errorOnAnachronism) {
          return decorateResult({ result: { error: ANACHRONISM }, stack });
        } else {
          warning = ANACHRONISM;
        }
      }
    }
  }

  // not waived by `checkChronology: false`: that skips the ANACHRONISM warning, never this refusal
  if (!playedOrderChecked) {
    const refusal = checkPlayedOrder({
      schedule: { scheduledDate, scheduledTime },
      matchUpDependencies,
      inContextMatchUps,
      pendingPlacements,
      plannedOrder,
      drawDefinition,
      matchUpId,
    });
    if (refusal) return decorateResult({ result: refusal, stack });
  }

  // Detect a day change BEFORE applyScheduleTiming mutates the matchUp's date.
  // When the date moves and the caller supplies no explicit grid position, the
  // prior day's courtOrder/court/venue are stale and get cleared below.
  const priorScheduledDate = scheduledMatchUpDate({ matchUp })?.scheduledDate;
  const nextScheduledDate = scheduledDate !== undefined ? extractDate(scheduledDate) : undefined;
  const clearGridPositionOnDateChange =
    !!nextScheduledDate &&
    !!priorScheduledDate &&
    extractDate(priorScheduledDate) !== nextScheduledDate &&
    courtOrder === undefined &&
    courtId === undefined &&
    venueId === undefined;

  // a venue that came with a court goes with it; one placed without a court (a timed scheduler's) stays
  const hadCourt = !!matchUpAssignedCourtId({ matchUp }).courtId;

  const dateWarning = scheduleDateWarning({ tournamentRecord, drawDefinition, schedule, matchUpId, event });

  // every write below lands on the working matchUp; a linked venue's copy is planned and held for the commit
  const workingMatchUp = workingCopy(matchUp);
  const venueCopies: (() => void)[] = [];
  const deferVenueCopy = (commit: () => void) => venueCopies.push(commit);

  const timingResult = applyScheduleTiming({
    workingMatchUp,
    removePriorValues,
    tournamentRecord,
    drawDefinition,
    scheduledDate,
    scheduledTime,
    startTime,
    stopTime,
    resumeTime,
    endTime,
    calledAt,
    matchUpId,
    matchUp: workingMatchUp,
    event,
    stack,
  });
  if (timingResult?.error) return timingResult;

  const assignmentResult = applyScheduleAssignments({
    workingMatchUp,
    deferVenueCopy,
    proConflictDetection,
    removePriorValues,
    tournamentRecords,
    tournamentRecord,
    drawDefinition,
    homeParticipantId,
    timeModifiers,
    courtAnnotation,
    scheduledDate,
    courtOrder,
    timeOrder,
    courtIds,
    courtId,
    venueId,
    matchUpId,
    matchUp: workingMatchUp,
    stack,
  });
  if (assignmentResult?.error) return assignmentResult;

  if (clearGridPositionOnDateChange) {
    unassignGridPosition({
      workingMatchUp,
      deferVenueCopy,
      courtDayDate: nextScheduledDate,
      clearCalledAt: calledAt === undefined,
      clearVenue: hadCourt,
      tournamentRecords,
      tournamentRecord,
      drawDefinition,
      matchUpId,
      event,
    });
  }

  const commit = () => {
    for (const venueCopy of venueCopies) venueCopy();
    installWorkingMatchUp(matchUp, workingMatchUp);
    if (!disableNotice) {
      modifyMatchUpNotice({
        tournamentId: tournamentRecord?.tournamentId,
        eventId: event?.eventId,
        context: stack,
        drawDefinition,
        matchUp,
        event,
      });
    }
  };

  return { result: scheduleItemsResult([warning, dateWarning], unwritable), commit };
}

/** The target matchUp as the plan writes it: its own `schedule` and `timeItems` are copies, every other field shared. */
function workingCopy(matchUp: MatchUp): MatchUp {
  const working = { ...matchUp };
  if (matchUp.schedule) working.schedule = { ...matchUp.schedule };
  if (matchUp.timeItems) working.timeItems = [...matchUp.timeItems];
  return working;
}

/**
 * The commit: the stored matchUp takes exactly what the working matchUp changed. Its own `schedule` object is kept and
 * edited field by field; `timeItems` keeps its array and is appended to when the plan only appended, and otherwise
 * takes the plan's array, as the writers that filter it always replaced it. An absent field stays absent.
 */
function installWorkingMatchUp(stored: MatchUp, working: MatchUp) {
  const target = stored as unknown as Record<string, unknown>;
  const source = working as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const key of Object.keys(source)) {
    const value = source[key];
    if (key === 'schedule' && stored.schedule && working.schedule) installFields(stored.schedule, working.schedule);
    else if (key === 'timeItems' && stored.timeItems && working.timeItems) installTimeItems(stored, working.timeItems);
    else if (target[key] !== value) target[key] = value;
  }
}

function installFields(stored: object, working: object) {
  const target = stored as Record<string, unknown>;
  const source = working as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const key of Object.keys(source)) if (target[key] !== source[key]) target[key] = source[key];
}

function installTimeItems(stored: MatchUp, timeItems: NonNullable<MatchUp['timeItems']>) {
  const current = stored.timeItems ?? [];
  const appended =
    timeItems.length >= current.length && current.every((timeItem, index) => timeItems[index] === timeItem);
  if (!appended) stored.timeItems = timeItems;
  else if (timeItems.length > current.length) current.push(...timeItems.slice(current.length));
}

/**
 * Every refusal `addMatchUpScheduleItems` can raise about the VALUES it was handed, evaluated
 * without writing any of them.
 *
 * `setMatchUpStatus` accepts a `schedule` alongside an outcome and applied it at the TOP of
 * `resolveAndApplyOutcome`, above the branch that can refuse — so a rejected outcome still left the
 * scheduled date, time and court order behind. A rejected call must change nothing
 * (`ERROR_IMPLIES_NO_MUTATION`).
 *
 * Moving the apply below the dispatch is not enough on its own: `applyScheduleTiming` and
 * `applyScheduleAssignments` interleave validate-and-write per attribute, so a malformed value
 * would then error over an outcome that had already landed — the same defect, inverted. Hence a
 * pure pass first.
 *
 * NOTHING here is a second spelling of a rule. Each check calls the SAME predicate its writer
 * calls: `canonicalTime`, `canonicalDate`, `validTimeValue`, `isConvertableInteger`, `calledBeforeTournamentStart`.
 * A guard that restated its writer's rule is how the two come to disagree.
 *
 * Tournament-range checks are included deliberately. They read `tournamentRecord`, but nothing here
 * requires the write to have begun — every refusal is computable from (schedule, tournamentRecord),
 * which is what makes the hoist possible at all.
 */
/**
 * A date change with no grid position of its own clears the matchUp's court, venue and courtOrder (see
 * `clearGridPositionOnDateChange`). The lock check sees those clears as the writes they are, so a lock that pins only
 * the court refuses a date change that would remove it.
 */
function withGridPositionCleared({ matchUp, schedule }: { matchUp?: MatchUp; schedule?: MatchUpScheduleRequest }) {
  const { scheduledDate, courtOrder, courtId, venueId } = schedule ?? {};
  const priorScheduledDate = matchUp && scheduledMatchUpDate({ matchUp })?.scheduledDate;
  const dateChange =
    scheduledDate !== undefined &&
    !!priorScheduledDate &&
    extractDate(priorScheduledDate) !== extractDate(scheduledDate);
  if (!dateChange || courtOrder !== undefined || courtId !== undefined || venueId !== undefined) return schedule;
  // the venue is cleared with the court it came with, and kept when there was none (see unassignGridPosition)
  const hadCourt = !!matchUpAssignedCourtId({ matchUp }).courtId;
  return { ...schedule, courtOrder: undefined, courtId: undefined, ...(hadCourt ? { venueId: undefined } : {}) };
}

/** the recorded-order refusal for a write's START_TIME and END_TIME together; undefined when it states neither */
function recordedTimesRefusal({
  drawDefinition,
  matchUpId,
  schedule,
}: {
  drawDefinition: DrawDefinition;
  schedule: MatchUpScheduleRequest;
  matchUpId: string;
}): ResultType | undefined {
  const stated = (value: unknown) => (isString(value) && value ? convertTime(value, true, true) : undefined);
  const startTime = stated(schedule.startTime);
  const endTime = stated(schedule.endTime);
  if (!startTime && !endTime) return undefined;
  return recordedOrderRefusal({
    override: { ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}) },
    drawDefinition,
    matchUpId,
  });
}

/**
 * The refusals that are decided BEFORE anything is written, in one place.
 *
 * Extracted from `addMatchUpScheduleItems` when adding `validateOnly` took that function's
 * cognitive complexity to 31 against a standing threshold of 30. Grouping them is also what makes
 * the two modes obviously equivalent: there is one prefix, and `validateOnly` simply stops after it.
 */
function checkScheduleRefusals({
  errorOnUnknownAttributes,
  overrideScheduleLock,
  tournamentRecord,
  drawDefinition,
  event,
  schedule,
  matchUp,
  stack,
}: Pick<
  AddMatchUpScheduleItemsArgs,
  'overrideScheduleLock' | 'tournamentRecord' | 'drawDefinition' | 'event' | 'schedule'
> & { matchUp: MatchUp; stack: string; errorOnUnknownAttributes: boolean }): {
  error?: ResultType;
  unwritable: string[];
} {
  const choice = collectionChoiceScheduleRefusal({ drawDefinition, event, matchUp, schedule });
  if (choice) return { error: choice, unwritable: [] };
  // A director's schedule lock pins PLACEMENT. Actual-play attributes
  // (startTime / stopTime / resumeTime / endTime) are never guarded, so a
  // locked matchUp can still be started, suspended and completed. Callers that
  // have confirmed the move with the operator pass `overrideScheduleLock`.
  if (!overrideScheduleLock) {
    const lockedAttributes = scheduleLockConflicts({
      matchUp,
      schedule: withGridPositionCleared({ matchUp, schedule }),
    });
    if (lockedAttributes.length) {
      return {
        error: decorateResult({
          info: `schedule locked: ${lockedAttributes.join(', ')}`,
          result: { error: SCHEDULE_LOCKED },
          stack,
        }),
        unwritable: [],
      };
    }
  }

  // Reported before anything is written, so a caller learns what will be ignored
  // even when a later step errors out.
  const { unwritable, error: unwritableError } = checkUnwritableAttributes(
    schedule,
    errorOnUnknownAttributes,
    stack,
    matchUp,
  );
  if (unwritableError) return { error: unwritableError, unwritable: unwritable ?? [] };

  // Every value-shape and tournament-range refusal, evaluated before the first write. This runs in
  // BOTH modes on purpose: the writers below still check, so `validateOnly` cannot drift from the
  // apply path by being the only caller of a rule.
  const valuesError = checkScheduleValues({ tournamentRecord, schedule });
  if (valuesError) return { error: decorateResult({ result: valuesError, stack }), unwritable: unwritable ?? [] };

  // a date-time given with no date beside it names its day: one that is not the matchUp's own day is refused, before
  // anything is written (§ 9.9; addMatchUpScheduledTime refuses it too)
  const timeDay = isClearingValue(schedule?.scheduledTime) ? undefined : extractDate(schedule?.scheduledTime);
  if (schedule?.scheduledDate === undefined && timeDay && datedOnAnotherDay(matchUp, timeDay)) {
    const result = { error: INVALID_DATE };
    return { error: decorateResult({ result, info: DATE_TIME_ANOTHER_DAY, stack }), unwritable: unwritable ?? [] };
  }

  // the recorded times of linked matchUps, judged once against the start and the end the whole write leaves, before
  // anything is written: a schedule given with an outcome is validated here before the outcome lands
  const recordedRefusal = recordedTimesRefusal({ drawDefinition, matchUpId: matchUp?.matchUpId, schedule });
  if (recordedRefusal)
    return { error: decorateResult({ result: recordedRefusal, stack }), unwritable: unwritable ?? [] };

  return { unwritable: unwritable ?? [] };
}

export function checkScheduleValues({
  tournamentRecord,
  schedule,
}: {
  tournamentRecord?: Tournament;
  schedule: MatchUpScheduleRequest;
}): { error?: ErrorType; info?: string } | undefined {
  const { calledAt, courtOrder, endTime, resumeTime, scheduledDate, scheduledTime, startTime, stopTime, timeOrder } =
    schedule;

  // `!== undefined` throughout, matching the apply path's own guard: an absent key is "leave it",
  // `null` is the explicit clear.
  // a scheduled time converts to HH:MM or is refused (scheduling-pipeline.md § 9.9); '' clears it
  if (!isClearingValue(scheduledTime) && !canonicalTime(scheduledTime)) return { error: INVALID_TIME };
  // the match clock's times are instants, validated as they always were
  for (const timeValue of [startTime, stopTime, resumeTime, endTime]) {
    if (timeValue !== undefined && timeValue !== null && !validTimeValue(timeValue)) return { error: INVALID_TIME };
  }

  if (courtOrder !== undefined && courtOrder !== null && courtOrder && !isConvertableInteger(courtOrder))
    return { error: INVALID_VALUES, info: 'courtOrder must be convertable to an integer' };
  if (timeOrder !== undefined && !validTimeOrder(timeOrder)) return { error: INVALID_VALUES, info: TIME_ORDER_INVALID };

  if (scheduledDate !== undefined && scheduledDate !== null && scheduledDate) {
    const dateError = checkTournamentDate({ tournamentRecord, date: scheduledDate });
    if (dateError) return dateError;
  }
  // a scheduled time given as a date-time carries its date, which the write stores when the matchUp has none: it is
  // checked here like a scheduledDate, so it cannot be refused after an outcome given with it has landed
  const timeDate = isClearingValue(scheduledTime) ? undefined : extractDate(scheduledTime);
  if (timeDate) {
    const dateError = checkTournamentDate({ tournamentRecord, date: timeDate });
    if (dateError) return dateError;
  }

  if (calledAt !== undefined && calledAt !== null) {
    if (!isString(calledAt)) return { error: INVALID_VALUES, info: 'calledAt must be an ISO string' };
    if (Number.isNaN(Date.parse(calledAt)))
      return { error: INVALID_DATE, info: 'calledAt must be a parseable ISO string' };
    if (calledBeforeTournamentStart({ tournamentRecord, calledAt }))
      return { error: INVALID_DATE, info: 'calledAt cannot precede tournament startDate' };
  }

  return undefined;
}

function checkTournamentDate({ tournamentRecord, date }: { tournamentRecord?: Tournament; date: string }) {
  const day = canonicalDate(date);
  if (!day) return { error: INVALID_DATE };
  if (tournamentRecord?.startDate && tournamentRecord?.endDate) {
    const scheduleTime = new Date(day).getTime();
    const start = new Date(extractDate(tournamentRecord.startDate)).getTime();
    const end = new Date(extractDate(tournamentRecord.endDate)).getTime();
    if (scheduleTime < start || scheduleTime > end)
      return { error: INVALID_DATE, info: 'scheduledDate must be within tournament start and end dates' };
  }
  return undefined;
}

function checkScheduleConflicts({
  proConflictDetection,
  tournamentRecord,
  scheduledDate,
  courtOrder,
  matchUpId,
  courtId,
  stack,
}: {
  proConflictDetection: boolean;
  tournamentRecord: Tournament;
  scheduledDate?: string;
  courtOrder?: MatchUpScheduleRequest['courtOrder'];
  matchUpId: string;
  courtId?: string;
  stack: string;
}) {
  if (
    !proConflictDetection ||
    courtId === undefined ||
    scheduledDate === undefined ||
    courtOrder === undefined ||
    !isConvertableInteger(courtOrder)
  ) {
    return undefined;
  }

  const targetCourtOrder = ensureInt(courtOrder);
  const allMatchUps = allTournamentMatchUps({ tournamentRecord })?.matchUps ?? [];

  const conflictingMatchUp = allMatchUps.find((m) => {
    if (m.matchUpId === matchUpId) return false;
    const matchUpCourtOrder = m.schedule?.courtOrder ? ensureInt(m.schedule.courtOrder) : undefined;
    return (
      m.schedule?.courtId === courtId &&
      matchUpCourtOrder === targetCourtOrder &&
      m.schedule?.scheduledDate === scheduledDate
    );
  });

  if (conflictingMatchUp) {
    return decorateResult({
      result: {
        error: SCHEDULE_CONFLICT_DOUBLE_BOOKING,
        info: `Court slot already occupied by matchUp ${conflictingMatchUp.matchUpId}`,
      },
      stack,
      context: { courtId, courtOrder, scheduledDate },
    });
  }

  return undefined;
}

export function addMatchUpCourtOrder({
  removePriorValues,
  tournamentRecord,
  drawDefinition,
  workingMatchUp,
  disableNotice,
  courtOrder,
  matchUpId,
}: AddScheduleAttributeArgs & { courtOrder?: number }) {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };

  if (courtOrder && !isConvertableInteger(courtOrder))
    return { error: INVALID_VALUES, info: 'courtOrder must be numeric' };

  const itemValue = courtOrder && ensureInt(courtOrder);

  return setMatchUpFirstClassOrTimeItem({
    duplicateValues: false,
    attribute: 'courtOrder',
    itemType: COURT_ORDER,
    value: itemValue,
    removePriorValues,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    disableNotice,
    matchUpId,
  });
}

export function addMatchUpCourtAnnotation({
  removePriorValues,
  tournamentRecord,
  drawDefinition,
  courtAnnotation,
  workingMatchUp,
  disableNotice,
  matchUpId,
}: AddScheduleAttributeArgs & { courtAnnotation?: string }) {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };

  // undefined or empty string clears the annotation
  const itemValue = courtAnnotation || undefined;

  return setMatchUpFirstClassOrTimeItem({
    duplicateValues: false,
    attribute: 'courtAnnotation',
    itemType: COURT_ANNOTATION,
    value: itemValue,
    removePriorValues,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    disableNotice,
    matchUpId,
  });
}

export function addMatchUpOfficial({
  removePriorValues,
  policyDefinitions,
  tournamentRecord,
  organisationIds,
  nationalityCode,
  drawDefinition,
  officialRecord,
  disableNotice,
  participantId,
  officialType,
  matchUpId,
  event,
}: AddScheduleAttributeArgs & {
  policyDefinitions?: PolicyDefinitions;
  officialRecord?: OfficialRecord;
  organisationIds?: string[];
  nationalityCode?: string;
  participantId?: string;
  officialType?: string;
}) {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };

  if (!participantId) return { error: MISSING_PARTICIPANT_ID };

  if (tournamentRecord) {
    const tournamentParticipants =
      getParticipants({
        tournamentRecord,
        participantFilters: {
          participantTypes: [INDIVIDUAL],
          participantRoles: [OFFICIAL],
        },
      }).participants ?? [];

    const participant = findParticipant({
      tournamentParticipants,
      participantId,
    });

    if (!participant) return { error: PARTICIPANT_NOT_FOUND };
  }

  // Conflict-of-interest gate — opt-in, and scoped to THIS matchUp's sides rather than the whole
  // field. An `officialRecord` is NOT required: the official's own participantId is a sufficient
  // declaration source via tournament GROUP membership, so the gate works with nothing but the
  // tournamentRecord. A registry record, when supplied, adds durable cross-tournament declarations.
  if (policyDefinitions?.[POLICY_TYPE_OFFICIATING_CONFLICT]) {
    if (!tournamentRecord) return { error: MISSING_TOURNAMENT_RECORD };

    const conflictResult = getMatchUpOfficialConflicts({
      // The official being assigned IS the subject of the check — their participantId unlocks the
      // tournament-scoped SHARED_GROUPING rule with no registry record required.
      officialParticipantId: participantId,
      policyDefinitions,
      tournamentRecord,
      organisationIds,
      nationalityCode,
      drawDefinition,
      officialRecord,
      matchUpId,
      event,
    });
    if (conflictResult.error) return { error: conflictResult.error };
    if (conflictResult.blocked) {
      return { error: OFFICIAL_CONFLICT_OF_INTEREST, conflicts: conflictResult.conflicts };
    }

    const result = setMatchUpFirstClassOrTimeItem({
      duplicateValues: false,
      attribute: 'official',
      itemType: 'SCHEDULE.ASSIGNMENT.OFFICIAL',
      itemSubTypes: officialType ? [officialType] : undefined,
      value: participantId,
      removePriorValues,
      tournamentRecord,
      drawDefinition,
      disableNotice,
      matchUpId,
    });

    // Non-blocking (WARN) conflicts ride back with the successful assignment.
    return conflictResult.conflicts?.length ? { ...result, conflicts: conflictResult.conflicts } : result;
  }

  return setMatchUpFirstClassOrTimeItem({
    duplicateValues: false,
    attribute: 'official',
    itemType: 'SCHEDULE.ASSIGNMENT.OFFICIAL',
    itemSubTypes: officialType ? [officialType] : undefined,
    value: participantId,
    removePriorValues,
    tournamentRecord,
    drawDefinition,
    disableNotice,
    matchUpId,
  });
}

export function addMatchUpStartTime({
  recordedOrderChecked,
  removePriorValues,
  tournamentRecord,
  workingMatchUp,
  drawDefinition,
  disableNotice,
  matchUpId,
  startTime,
  event,
}: AddScheduleAttributeArgs & { startTime?: string; recordedOrderChecked?: boolean }): ResultType {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };
  if (!validTimeValue(startTime)) return { error: INVALID_TIME };

  const matchUp = workingMatchUp ?? findDrawMatchUp({ drawDefinition, event, matchUpId }).matchUp;
  const choice = collectionChoiceRefusal({ drawDefinition, event, matchUp });
  if (choice) return choice;
  const { scheduledDate } = scheduledMatchUpDate({ matchUp });
  const timeItems = matchUp?.timeItems ?? [];

  const earliestRelevantTimeValue = timeItems
    .filter((timeItem: any) => [STOP_TIME, RESUME_TIME, END_TIME].includes(timeItem?.itemType))
    .map((timeItem) => timeDate(timeItem.itemValue, scheduledDate))
    .reduce<number | undefined>(
      (earliest, timeValue) => (!earliest || timeValue < earliest ? timeValue : earliest),
      undefined,
    );

  // START_TIME must be prior to any STOP_TIMEs, RESUME_TIMEs and STOP_TIME
  if (!earliestRelevantTimeValue || timeDate(startTime, scheduledDate) < earliestRelevantTimeValue) {
    const militaryTime = convertTime(startTime, true, true);
    // nor may it conflict with the recorded times of a linked matchUp
    if (!recordedOrderChecked) {
      const refusal = recordedOrderRefusal({ drawDefinition, matchUpId, override: { startTime: militaryTime } });
      if (refusal) return refusal;
    }

    // there can be only one START_TIME; if a prior START_TIME exists, remove it
    if (matchUp?.timeItems) {
      matchUp.timeItems = matchUp.timeItems.filter((timeItem) => timeItem.itemType !== START_TIME);
    }

    const timeItem = { itemType: START_TIME, itemValue: militaryTime };

    return addMatchUpTimeItem({
      duplicateValues: false,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      disableNotice,
      matchUpId,
      timeItem,
      event,
    });
  } else {
    return { error: INVALID_START_TIME };
  }
}

// Sanity cap for rolling an after-midnight END_TIME onto the next calendar day.
// A same-day end that sorts before the latest START/STOP/RESUME is treated as
// crossing midnight only if the rolled interval is within this span; beyond it,
// the value is rejected as a genuine "end before start" error.
const MAX_CROSS_MIDNIGHT_SPAN_MS = 12 * 60 * 60 * 1000;

function resolveEndTimePlacement({
  latestRelevantTimeValue,
  validateTimeSeries,
  scheduledDate,
  endTime,
}: {
  latestRelevantTimeValue?: number;
  validateTimeSeries?: boolean;
  scheduledDate?: string;
  endTime?: string;
}): { acceptable: boolean; endDate?: string } {
  const sameDayEnd = timeDate(endTime, scheduledDate);
  if (!validateTimeSeries || !latestRelevantTimeValue || sameDayEnd > latestRelevantTimeValue) {
    return { acceptable: true };
  }

  // The same-day end sorts at/before the latest START/STOP/RESUME — the match ran
  // past midnight. Roll the end onto the following calendar day if the resulting
  // span is plausible; otherwise it's a genuine end-before-start error.
  if (scheduledDate) {
    const endDate = dateStringDaysChange(scheduledDate, 1);
    const rolledEnd = timeDate(endTime, endDate);
    if (rolledEnd > latestRelevantTimeValue && rolledEnd - latestRelevantTimeValue <= MAX_CROSS_MIDNIGHT_SPAN_MS) {
      return { acceptable: true, endDate };
    }
  }

  return { acceptable: false };
}

export function addMatchUpEndTime({
  validateTimeSeries = true,
  recordedOrderChecked,
  removePriorValues,
  tournamentRecord,
  workingMatchUp,
  drawDefinition,
  disableNotice,
  matchUpId,
  endTime,
  event,
}: AddScheduleAttributeArgs & {
  /** set by a caller that has already asked `recordedOrderRefusal` of the whole write */
  recordedOrderChecked?: boolean;
  validateTimeSeries?: boolean;
  endTime?: string;
}): ResultType {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };
  if (!validTimeValue(endTime)) return { error: INVALID_TIME };

  const matchUp = workingMatchUp ?? findDrawMatchUp({ drawDefinition, event, matchUpId }).matchUp;
  const choice = collectionChoiceRefusal({ drawDefinition, event, matchUp });
  if (choice) return choice;
  const { scheduledDate } = scheduledMatchUpDate({ matchUp });
  const timeItems = matchUp?.timeItems ?? [];

  const latestRelevantTimeValue = timeItems
    .filter((timeItem: any) => [START_TIME, RESUME_TIME, STOP_TIME].includes(timeItem?.itemType))
    .map((timeItem) => timeDate(timeItem.itemValue, scheduledDate))
    .reduce<number | undefined>((latest, timeValue) => (!latest || timeValue > latest ? timeValue : latest), undefined);

  const placement = resolveEndTimePlacement({ latestRelevantTimeValue, validateTimeSeries, scheduledDate, endTime });
  if (!placement.acceptable) return { error: INVALID_END_TIME };

  // All times stored as military time; END_TIME stays a bare HH:MM value
  const militaryTime = convertTime(endTime, true, true);

  // nor may the end conflict with the recorded times of a linked matchUp
  if (validateTimeSeries && !recordedOrderChecked) {
    const override = { endTime: militaryTime, endDate: placement.endDate };
    const refusal = recordedOrderRefusal({ drawDefinition, matchUpId, override });
    if (refusal) return refusal;
  }

  // there can be only one END_TIME / END_DATE; remove any prior values before writing
  if (matchUp?.timeItems) {
    matchUp.timeItems = matchUp.timeItems.filter(
      (timeItem) => timeItem.itemType !== END_TIME && timeItem.itemType !== END_DATE,
    );
  }

  const endTimeResult = addMatchUpTimeItem({
    duplicateValues: false,
    removePriorValues,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    disableNotice,
    matchUpId,
    timeItem: { itemType: END_TIME, itemValue: militaryTime },
  });
  if (endTimeResult?.error) return endTimeResult;

  // when the match crossed midnight, record the end's calendar day (scheduledDate + 1)
  if (placement.endDate) {
    const endDateResult = addMatchUpTimeItem({
      duplicateValues: false,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      disableNotice,
      matchUpId,
      timeItem: { itemType: END_DATE, itemValue: placement.endDate },
    });
    if (endDateResult?.error) return endDateResult;
  }

  return endTimeResult;
}

function addChronologicalTimeItem({
  removePriorValues,
  tournamentRecord,
  workingMatchUp,
  drawDefinition,
  disableNotice,
  invalidError,
  matchUpId,
  itemType,
  timeValue,
  event,
}: AddScheduleAttributeArgs & {
  invalidError: ErrorType;
  timeValue?: string;
  itemType: string;
}) {
  if (!matchUpId) return { error: MISSING_MATCHUP_ID };
  if (!validTimeValue(timeValue)) return { error: INVALID_TIME };

  const matchUp = workingMatchUp ?? findDrawMatchUp({ drawDefinition, event, matchUpId }).matchUp;
  const choice = collectionChoiceRefusal({ drawDefinition, event, matchUp });
  if (choice) return choice;
  const { scheduledDate } = scheduledMatchUpDate({ matchUp });
  const timeItems = matchUp?.timeItems ?? [];

  const hasEndTime = timeItems.reduce<boolean | undefined>((hasEndTime, timeItem) => {
    return timeItem.itemType === END_TIME || hasEndTime;
  }, undefined);

  if (hasEndTime) return { error: EXISTING_END_TIME };

  const relevantTimeItems = timeItems
    .filter((timeItem: any) => [START_TIME, RESUME_TIME, STOP_TIME].includes(timeItem?.itemType))
    .sort((a, b) => timeDate(a.itemValue, scheduledDate) - timeDate(b.itemValue, scheduledDate));

  const lastRelevantTimeItem = relevantTimeItems.at(-1);
  const lastRelevantTimeItemIsTarget = lastRelevantTimeItem?.itemType === itemType;

  const latestRelevantTimeValue = relevantTimeItems
    .filter((timeItem) => !lastRelevantTimeItemIsTarget || timeItem !== lastRelevantTimeItem)
    .map((timeItem) => timeDate(timeItem.itemValue, scheduledDate))
    .reduce((latest: any, timeValue) => (!latest || timeValue > latest ? timeValue : latest), undefined);

  if (timeDate(timeValue, scheduledDate) > latestRelevantTimeValue) {
    if (matchUp?.timeItems && lastRelevantTimeItemIsTarget) {
      matchUp.timeItems = matchUp.timeItems.filter((timeItem) => timeItem !== lastRelevantTimeItem);
    }

    const militaryTime = convertTime(timeValue, true, true);
    const timeItem = {
      itemValue: militaryTime,
      itemType,
    };

    return addMatchUpTimeItem({
      duplicateValues: true,
      removePriorValues,
      tournamentRecord,
      workingMatchUp,
      drawDefinition,
      disableNotice,
      matchUpId,
      timeItem,
      event,
    });
  } else {
    return { error: invalidError };
  }
}

export function addMatchUpStopTime({
  removePriorValues,
  tournamentRecord,
  workingMatchUp,
  drawDefinition,
  disableNotice,
  matchUpId,
  stopTime,
  event,
}: AddScheduleAttributeArgs & {
  stopTime?: string;
}): ResultType {
  return addChronologicalTimeItem({
    invalidError: INVALID_STOP_TIME,
    timeValue: stopTime,
    itemType: STOP_TIME,
    removePriorValues,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    disableNotice,
    matchUpId,
    event,
  });
}

export function addMatchUpResumeTime({
  removePriorValues,
  tournamentRecord,
  workingMatchUp,
  drawDefinition,
  disableNotice,
  resumeTime,
  matchUpId,
  event,
}: AddScheduleAttributeArgs & {
  resumeTime?: string;
}): ResultType {
  return addChronologicalTimeItem({
    invalidError: INVALID_RESUME_TIME,
    timeValue: resumeTime,
    itemType: RESUME_TIME,
    removePriorValues,
    tournamentRecord,
    workingMatchUp,
    drawDefinition,
    disableNotice,
    matchUpId,
    event,
  });
}
