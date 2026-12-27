---
title: Schedule Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`validateScheduleScenario`](/docs/implementation/validation/validateScheduleScenario). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0).

:::

The **Schedule Governor** provides methods for assigning dates, times, venues, and courts to tournament matchUps. It supports manual assignment, automated scheduling, and hybrid approaches for tournaments ranging from simple club events to complex multi-day professional circuits.

```ts
import { scheduleGovernor } from 'competition-factory';
```

:::info Also on tools

These scheduleGovernor queries read no tournament state, so each is also on `tools`, the same function, called with the same params object: `tools.matchUps.courtGridRows`, `tools.matchUps.matchUpScheduleLocked`. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject).

:::

:::tip
See **[Scheduling Overview](../concepts/scheduling-overview.mdx)**, **[Automated Scheduling](../concepts/automated-scheduling.md)**, **[Pro Scheduling](../concepts/pro-scheduling.md)**, and **[Scheduling Policy](../policies/scheduling.md)** for comprehensive scheduling concepts.
:::

## Manual Scheduling Methods

### addCourtGridBooking

Adds a booking to the court grid for pro scheduling.

```ts
const { booking } = engine.addCourtGridBooking({
  courtId, // required
  scheduledDate: '2026-06-02', // required - date string (YYYY-MM-DD)
  courtOrder: 1, // required - positive integer: the grid row the booking starts on
  bookingType: 'PRACTICE', // required - type of booking (e.g. 'PRACTICE', 'MAINTENANCE', 'BLOCKED')
  rowCount: 2, // optional - positive integer, number of consecutive rows blocked (default: 1)
  notes: 'Seeded players practice', // optional
});
```

---

### addMatchUpScheduledDate

Assigns a scheduled date to a matchUp.

```ts
engine.addMatchUpScheduledDate({
  matchUpId, // required
  drawId, // required
  scheduledDate: '2026-06-02', // required - ISO date string (YYYY-MM-DD)
  disableNotice: false, // optional boolean - suppress notifications
});
```

A day the matchUp's event does not play (see [Event playing days](#event-playing-days)) is written, and the result
carries an `EVENT_DATE_INACTIVE` warning: `{ code, message, matchUpId, eventId, scheduledDate, reason }`. It is never
a refusal.

**Example**:

```ts
engine.addMatchUpScheduledDate({
  matchUpId,
  drawId,
  scheduledDate: '2026-06-03',
});
```

---

### addMatchUpScheduledTime

Assigns a scheduled time to a matchUp. A date-time (`2026-10-02T09:00`) gives a matchUp with no `scheduledDate` that
date; one naming another day than the matchUp's `scheduledDate` is refused with `INVALID_DATE`. To move a matchUp to
another day, write its `scheduledDate`. When the date-time gives the matchUp a day its event does not play, the
result carries the same `EVENT_DATE_INACTIVE` warning as `addMatchUpScheduledDate`.

```ts
engine.addMatchUpScheduledTime({
  matchUpId, // required
  drawId, // required
  scheduledTime: '09:00', // required - time string (HH:mm), or a date-time (YYYY-MM-DDTHH:mm)
  disableNotice: false, // optional boolean - suppress notifications
});
```

**Example**:

```ts
engine.addMatchUpScheduledTime({
  matchUpId,
  drawId,
  scheduledTime: '14:30',
});
```

---

### addSchedulingProfileRound

Adds a round to an existing scheduling profile.

```ts
const { warnings } = engine.addSchedulingProfileRound({
  scheduleDate: '2026-06-02', // required - date string
  venueId, // required
  round: { tournamentId, eventId, drawId, structureId, roundNumber: 1 }, // required
});
```

A `scheduleDate` not yet in the profile is refused with `INVALID_DATE` when it falls outside the competition's dates.
A date already in the profile is not re-judged. Whatever `setSchedulingProfile` warns of the stored profile's other
dates (`SCHEDULING_PROFILE_DATES_OUT_OF_RANGE`) is passed on in `warnings`.

A round whose event does not play on `scheduleDate` (see [Event playing days](#event-playing-days)) is added, and the
result carries an `EVENT_DATE_INACTIVE` warning: `{ code, message, eventId, scheduledDate, reason, roundKey }`.
`eventId` is the round's, `scheduledDate` the date part of `scheduleDate`, and `roundKey` is
`tournamentId|eventId|drawId|structureId|roundNumber|segment`: the round's `containerStructureId` stands for its
`structureId` when `isRoundRobin`, an absent value is empty, and `segment` is `segmentNumber/segmentsCount` for a
`roundSegment` that states a `segmentsCount`, else empty (so a key without a segment ends in `|`). Any warning
`setSchedulingProfile` gives for the profile comes before it. `getSchedulingProfileIssues` reports such rounds for as
long as they stay profiled.

---

### assignMatchUpVenue

Assigns a venue to a matchUp.

```ts
engine.assignMatchUpVenue({
  matchUpId, // required
  drawId, // required
  venueId, // required
  disableNotice: false, // optional boolean - suppress notifications
});
```

**Example**:

```ts
engine.assignMatchUpVenue({
  matchUpId,
  drawId,
  venueId: 'docs-venue',
});
```

---

### assignMatchUpCourt

Assigns a specific court to a matchUp.

```ts
engine.assignMatchUpCourt({
  matchUpId, // required
  drawId, // required
  courtId, // required
  courtDayDate: '2026-06-02', // optional - date string for multi-day scheduling
  disableNotice: false, // optional boolean - suppress notifications
});
```

**Example**:

```ts
engine.assignMatchUpCourt({
  matchUpId,
  drawId,
  courtId,
  courtDayDate: '2026-06-02',
});
```

---

### assignMatchUpScorekeeper

Nominates a tournament participant as the official **scorekeeper** of a matchUp.
The nominee must be an `INDIVIDUAL` participant in the tournament; unlike an
official there is no role restriction — a competitor may also be nominated to
keep score. Stored the same way as court/official assignments (a
`SCHEDULE.ASSIGNMENT.SCOREKEEPER` first-class value surfaced as
`matchUp.schedule.scorekeeper`). Not cleared by rescheduling.

```ts
engine.assignMatchUpScorekeeper({
  matchUpId, // required
  drawId, // required
  participantId, // required - an INDIVIDUAL participant in the tournament
  disableNotice: false, // optional boolean - suppress notifications
});
```

Clear a nomination with `removeMatchUpScorekeeper`:

```ts
engine.removeMatchUpScorekeeper({ matchUpId, drawId });
```

A participant may instead (or additionally) be approved to keep score for **any**
matchUp by carrying the `SCOREKEEPER` role in `participantRoleResponsibilities`
(set via `modifyParticipant`), which is filterable via `getParticipants`:

```ts
engine.modifyParticipant({
  participant: { participantId, participantRoleResponsibilities: ['SCOREKEEPER'] },
});
```

---

### assignMatchUpTimekeeper

Assigns a tournament participant as the **timekeeper** of a matchUp — relevant
for timed `matchUpFormat`s (e.g. INTENNSE bolt/serve clocks). Same participant
rule and storage as the scorekeeper (a `SCHEDULE.ASSIGNMENT.TIMEKEEPER`
first-class value surfaced as `matchUp.schedule.timekeeper`). Not cleared by
rescheduling. The `TIMEKEEPER` role is also available as a
`participantRoleResponsibility`.

```ts
engine.assignMatchUpTimekeeper({
  matchUpId, // required
  drawId, // required
  participantId, // required - an INDIVIDUAL participant in the tournament
  disableNotice: false, // optional boolean - suppress notifications
});

engine.removeMatchUpTimekeeper({ matchUpId, drawId });
```

---

### setMatchUpScheduleLock

Pins a matchUp's **placement** so bulk and automated scheduling cannot move it —
the marquee match that must keep centre court at 19:00 while the rest of the day
is rebuilt around it. Stored first-class as `matchUp.schedule.lock`. Presence of
the object is the lock; `attributes` narrows it to specific placement fields.

Guards placement only: `startTime` / `stopTime` / `resumeTime` / `endTime` stay
writable so a pinned matchUp can still be played. Every placement mutation
accepts `overrideScheduleLock: true` for callers that have confirmed the move
with the operator; an override moves the placement but never removes the lock.
The lock goes inert (it is not deleted) once the matchUp completes, or while it
has no placement to guard.

See [Schedule Locks](../concepts/schedule-locks.mdx) for the full model.

```ts
engine.setMatchUpScheduleLock({
  matchUpId, // required
  drawId, // required
  lock: { reason: 'marquee match' }, // required - a ScheduleLock { attributes?, reason?, lockedBy?, lockedAt? }, or null to unlock
  disableNotice: false, // optional boolean - suppress notifications
});

// pin only the clock time; the court stays free to move
engine.setMatchUpScheduleLock({ matchUpId, drawId, lock: { attributes: ['scheduledTime'] } });

// unlock
engine.setMatchUpScheduleLock({ matchUpId, drawId, lock: null });
```

---

## Automated Scheduling Methods

### scheduleMatchUps

Auto-schedules matchUps on a given date using the Garman formula for optimal court utilization. Intelligently assigns courts and times based on court availability, match duration estimates, recovery times, and participant daily limits.

```ts
engine.scheduleMatchUps({
  scheduleDate: '2026-06-02', // required - ISO date string (YYYY-MM-DD)
  matchUpIds: [matchUpId], // required - array of matchUpIds to schedule

  // Venue selection
  venueIds: [venueId], // optional - defaults to all venues

  // Scheduling parameters
  periodLength: 30, // optional - scheduling block size in minutes (default: the policy's defaultPeriodLength, else 30)
  averageMatchUpMinutes: 90, // optional - average match duration (see "Timing" below)
  recoveryMinutes: 30, // optional - recovery time between matches (see "Timing" below)

  // Time constraints
  startTime: '08:00', // optional - schedule start time (HH:mm)
  endTime: '18:00', // optional - schedule end time (HH:mm)

  // Limits and policies
  matchUpDailyLimits: { SINGLES: 2, DOUBLES: 1, total: 3 }, // optional - SINGLES, DOUBLES, total limits
  checkPotentialRequestConflicts: true, // optional boolean (default: true)
  allowInactiveEventDates: false, // optional boolean (default: false) - time matchUps on days their event does not play, and warn

  // Execution control
  dryRun: false, // optional boolean - preview without changes
});
```

**Event playing days**: a matchUp is never placed on a day its own event does not play (see
[Event playing days](#event-playing-days)); skipping is per event, so on one day an event may be skipped while another
is scheduled. What was skipped is reported in `eventDateSkippedMatchUpIds`, `{ [date]: [{ matchUpId, eventId, reason }] }`,
present only when something was skipped. `allowInactiveEventDates: true` places such matchUps instead, and the result's
`warnings` carry one `EVENT_DATE_INACTIVE` per such placement. A skipped matchUp is also listed in `noTimeMatchUpIds`.

#### Timing: where the minutes come from

Minutes stated in the call (`averageMatchUpMinutes`, `recoveryMinutes`, `recoveryMinutesMap`) always win. When the call
states none, `scheduleMatchUps` looks for a timing in the tournament or the matchUp's event: an attached scheduling
policy, the tournament's `scheduling.timing`, or the event's schedule timing. Each matchUp's recovery then comes from its
own format and event (as `getMatchUpFormatTiming` resolves it), and the time slots are sized by the greatest average
among the matchUps. With no timing stated anywhere, the defaults are 90 minutes and no recovery, as before.

#### Period Length: Scheduling Block Size

The `periodLength` parameter controls the granularity of scheduling blocks:

- **15 minutes**: Fine-grained scheduling for short-format matches
- **30 minutes** (default): Standard scheduling for most tournaments
- **60 minutes**: Coarse scheduling for long-format matches

Smaller period lengths provide more precise start times but may reduce court utilization. Larger periods improve grouping but reduce precision.

When the call states no `periodLength`, the scheduling policy's `defaultPeriodLength` is used: for each listed matchUp,
its draw's policy, else its event's, else the tournament's, and the smallest of those when the listed matchUps' policies
differ (one slot pool serves them all). With none stated, 30, as before. A `defaultPeriodLength` that is not a positive
number is ignored. See [Scheduling policy](../policies/scheduling.md#defaultperiodlength).

**See**: [Automated Scheduling - Period Length](../concepts/automated-scheduling.md#period-length-scheduling-block-size) for detailed explanation.

#### scheduleMatchUps Examples

**Basic Scheduling**:

```ts
const firstRound = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1);

engine.scheduleMatchUps({
  scheduleDate: '2026-06-02',
  matchUpIds: firstRound.map((m) => m.matchUpId),
});
```

**Custom Parameters**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId).map((m) => m.matchUpId);

engine.scheduleMatchUps({
  scheduleDate: '2026-06-02',
  matchUpIds,
  venueIds: [venueId],
  periodLength: 30,
  averageMatchUpMinutes: 90,
  recoveryMinutes: 60,
  startTime: '08:00',
  endTime: '18:00',
  matchUpDailyLimits: {
    SINGLES: 2,
    DOUBLES: 1,
    total: 2,
  },
});
```

**Dry Run Preview**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId).map((m) => m.matchUpId);

const result = engine.scheduleMatchUps({
  scheduleDate: '2026-06-02',
  matchUpIds,
  dryRun: true, // Preview without making changes
});

console.log('Would schedule:', result.scheduledMatchUpIds);
console.log('Would not fit:', result.noTimeMatchUpIds);
```

**See**: [Automated Scheduling Concepts](../concepts/automated-scheduling.md) for algorithm details.

---

### scheduleProfileRounds

Auto-schedules all rounds specified in a scheduling profile across multiple days and venues. Uses a pre-defined profile that maps rounds to specific dates and venues.

```ts
engine.scheduleProfileRounds({
  // Scheduling parameters
  periodLength: 30, // optional - scheduling block size; when stated, every round takes it (see "Period length" below)

  // Date selection
  scheduleDates: ['2026-06-02'], // optional - specific dates to schedule
  clearScheduleDates: false, // optional - true clears every scheduled matchUp in the tournament; an array clears those dates

  // Court selection
  courtIds: [courtId], // optional array - restrict scheduling to only these courts

  // Execution control
  dryRun: false, // optional boolean - preview without changes: nothing is written (not even the audit) and the result
  // carries `placements` (see "Dry run" below)
  matchUpDailyLimits: { SINGLES: 2, DOUBLES: 1, total: 3 }, // optional - { SINGLES, DOUBLES, TEAM, total }: this run's
  // daily limits in place of the records' (policy, tournament and participant overrides); never stored; {} enforces none
  checkPotentialRequestConflicts: true, // optional boolean (default: true)
  allowInactiveEventDates: false, // optional boolean (default: false) - schedule rounds on days their event does not play, and warn

  // Daily-limit accounting (apply to already-scheduled matchUps that contribute
  // to per-participant per-day counters)
  excludeNoDateCompleted: true, // optional boolean (default: true) - skip COMPLETED/BYE
  // matchUps that carry no scheduledDate
  excludePriorDates: true, // optional boolean (default: true) - skip matchUps whose
  // scheduledDate is strictly before the date being scheduled
});
```

With no scheduling profile stored, the run writes nothing and returns the result shape of any other run, its maps
(`scheduledMatchUpIds`, `noTimeMatchUpIds`, ...) empty.

**Dry run**: `dryRun: true` plans exactly as a run would and writes nothing to the records: no schedule, no cleared
date (a `clearScheduleDates` dry run plans on a cleared copy) and no `autoSchedulingAudit` time item. Its result adds
`placements`, `{ [date]: { [venueId]: [{ matchUpId, scheduleTime }] } }`: where each matchUp would go, the shape a
caller stores as a plan (for example a schedule scenario). With `matchUpDailyLimits` it answers a what-if ("with two
singles a day, what fits?") without touching the tournament's limits. A run without `dryRun` returns no `placements`.

**Period length**: each profiled round is planned with the first of these that is stated:

1. the call's `periodLength` (every round takes it);
2. the round's own `periodLength` in the scheduling profile;
3. the scheduling policy's `defaultPeriodLength` for the round's draw (the draw's policy, else its event's, else the
   tournament's);
4. otherwise the period derived from the venue's average minutes: 30, or the average when it is shorter.

When the rounds of one venue on one date resolve to different periods, they are planned in **stages**: consecutive
rounds with the same period form a stage, each stage takes Garman slots on its own grid (from the venue's opening, every
`L` minutes), and the next stage starts no earlier than the last slot the stage before took, continuing Garman's
cumulative count rather than restarting it. A coarser period after a finer one can therefore leave up to one coarse
period with no start at the hand-over. With one period across the venue (always when the call states one) the slots are
exactly as before. See [The scheduling pipeline § 4](../concepts/scheduling-pipeline.md#4-the-timed-pipeline-scheduleprofilerounds).

**Daily-limit accounting with `excludeNoDateCompleted` / `excludePriorDates`**:

The Day Plan defines what is being scheduled today. When the scheduler reconciles already-scheduled matchUps against the per-participant daily limits in the scheduling policy, historical or orphan matchUps should not consume today's budget:

- `excludeNoDateCompleted` (default `true`) drops `COMPLETED` and `BYE` matchUps that carry no `scheduledDate`. These represent finished play that was never anchored to a specific day; counting them would block legitimate scheduling for the day in question.
- `excludePriorDates` (default `true`) drops matchUps whose `scheduledDate` is strictly before the date being scheduled. This is a defensive filter: in normal flow same-day filtering already excludes them, but the flag guarantees historical records never leak into a future day's counters.

**Event playing days**: a matchUp is never placed on a day its own event does not play (see
[Event playing days](#event-playing-days)); skipping is per event, so on one day an event may be skipped while another
is scheduled. What was skipped is reported in `eventDateSkippedMatchUpIds`, `{ [date]: [{ matchUpId, eventId, reason }] }`,
present only when something was skipped. `allowInactiveEventDates: true` places such matchUps instead, and the result's
`warnings` carry one `EVENT_DATE_INACTIVE` per such placement. A skipped matchUp is also listed in `noTimeMatchUpIds`; a dry run reports the same skips.

Set either flag to `false` to restore the pre-defaults legacy semantics where every matchUp in the already-scheduled set consumes its participants' daily-limit budget regardless of status or date.

**Court filtering with `courtIds`**:

When `courtIds` is provided, the scheduler only considers those courts as available capacity. Useful when an operator wants auto-scheduling to operate against a subset of courts (e.g. when some courts are reserved for other purposes, or when scheduling is being applied per-court). Passing an empty array means "no courts are available" — the scheduler will run but place no matchUps. Omitting the parameter (the default) considers all enabled courts at the profile's venues.

The filter constrains capacity; `scheduleProfileRounds` assigns no court (court grid positions are placed by `scheduleProfileGrid`).

**Returns**:

```ts
{
  scheduledDates: string[]; // dates where matchUps were scheduled
  scheduledMatchUpIds: { [date: string]: string[] }; // matchUpIds that were scheduled
  noTimeMatchUpIds: { [date: string]: string[] }; // matchUpIds that couldn't fit, or whose date was refused (outside the tournament)
  overLimitMatchUpIds: { [date: string]: string[] }; // matchUpIds exceeding participant limits
  requestConflicts: { [date: string]: { request: any; scheduleTimes: string[]; matchUpIds: string[] }[] }; // one per request broken
}
```

#### scheduleProfileRounds Examples

**Schedule All Profile Dates**:

```ts
// a scheduling profile to run: the draw's first round, on the venue, on 2 June
engine.addSchedulingProfileRound({
  scheduleDate: '2026-06-02',
  venueId,
  round: { tournamentId, eventId, drawId, structureId, roundNumber: 1 },
});

const result = engine.scheduleProfileRounds({
  periodLength: 30,
});

console.log('Scheduled dates:', result.scheduledDates);
console.log('No time for:', Object.values(result.noTimeMatchUpIds).flat().length, 'matchUps');
```

**Schedule Specific Dates**:

```ts
engine.scheduleProfileRounds({
  scheduleDates: ['2026-06-02', '2026-06-03'],
  periodLength: 30,
});
```

**Clear and Reschedule**:

`clearScheduleDates: true` clears the schedule of **every** scheduled matchUp in the tournament records — on every
date, in every event, whether or not the scheduling profile mentions it — before scheduling. To rebuild only some
dates, pass those dates as an array: only matchUps scheduled on them are cleared. In both forms completed matchUps
and [locked](../concepts/schedule-locks.mdx) matchUps keep their schedules.

```ts
// Clear everything, then schedule the whole profile
engine.scheduleProfileRounds({
  clearScheduleDates: true,
  periodLength: 30,
});

// Rebuild only 2026-06-03; every other date is left as it is
engine.scheduleProfileRounds({
  clearScheduleDates: ['2026-06-03'],
  scheduleDates: ['2026-06-03'],
  periodLength: 30,
});
```

Clearing a date that is not also in `scheduleDates` leaves it cleared and unscheduled.

**Dry Run Preview**:

```ts
engine.addSchedulingProfileRound({
  scheduleDate: '2026-06-02',
  venueId,
  round: { tournamentId, eventId, drawId, structureId, roundNumber: 1 },
});

const result = engine.scheduleProfileRounds({
  dryRun: true,
});

console.log('Would schedule:', Object.values(result.scheduledMatchUpIds).flat().length, 'matchUps');
console.log('Request conflicts:', result.requestConflicts);
```

**`pro` and `useGarman` are removed** (ignored from 2026-10-28, removed in 8.0.0): every call
takes the profile scheduler. Court grid positions (`courtOrder`) are placed by
[`scheduleProfileGrid`](#scheduleprofilegrid), which can run after `scheduleProfileRounds`.

:::note
SINGLES and DOUBLES matchUps are scheduled automatically. TEAM matchUps require manual court allocation using `allocateTeamMatchUpCourts()`.
:::

**See**: [Scheduling Profile](../concepts/scheduling-profile.mdx) and [Pro Scheduling](../concepts/pro-scheduling.md) for details.

---

### scheduleProfileGrid

Profile-driven grid scheduling. Uses the scheduling profile to determine which rounds go on which dates at which venues, then places matchUps onto court grid positions (`courtOrder`) **without assigning times**. Used when an operator wants to manually assign times after the grid placement step.

```ts
engine.scheduleProfileGrid({
  scheduleDates: ['2026-06-02'], // optional - specific dates to schedule
  clearScheduleDates: false, // optional - as for scheduleProfileRounds; clears dates and times too, not only grid positions
  matchUpDailyLimits: { SINGLES: 2, DOUBLES: 1, total: 3 }, // optional - { SINGLES, DOUBLES, total } per-participant
  // daily limits; omitted: the tournament's limits, enforced; {}: none enforced, over-limit placements warned
  minCourtGridRows: 10, // optional number - rows per court (default: 10)
  courtIds: [courtId], // optional array - restrict placement to only these courts
  allowInactiveEventDates: false, // optional boolean (default: false) - place matchUps on days their event does not play, and warn
});
```

**Event playing days**: a matchUp is never placed on a day its own event does not play (see
[Event playing days](#event-playing-days)); skipping is per event, so on one day an event may be skipped while another
is scheduled. What was skipped is reported in `eventDateSkippedMatchUpIds`, `{ [date]: [{ matchUpId, eventId, reason }] }`,
present only when something was skipped. `allowInactiveEventDates: true` places such matchUps instead, and the result's
`warnings` carry one `EVENT_DATE_INACTIVE` per such placement. A skipped matchUp is also listed in `notScheduledMatchUpIds`.

When `courtIds` is provided, only courts in the set are considered as placement targets at each venue. Passing an empty array places nothing. Omitting the parameter places onto all courts at the profile's venues (the default).

**Completed matchUps**: By default the pro scheduler excludes matchUps that already carry a terminal status (`COMPLETED`, `RETIRED`, `WALKOVER`, `DEFAULTED`, etc.) from the placement pool — these don't need a court slot and would otherwise occupy grid rows, pushing newly-placed matchUps down. There is no override: completed matchUps are excluded from re-scheduling (`scheduleCompletedMatchUps` was removed in 8.0.0). A venue in the profile with no courts keeps its rounds; their matchUps are not placed on other venues' courts and are reported in `notScheduledMatchUpIds`.

**Daily limits**: the grid applies the limits `scheduleProfileRounds` applies, so the two schedulers agree.

- **Omitted** (the default): the limits are resolved as the timed pipeline resolves them (the scheduling policy's, the tournament's `scheduling.dailyLimits`, and each participant's override) and enforced.
- **`{}`**: the caller opts out. Nothing is refused for a limit, and a placement that would take a participant over the resolved limits is made and reported in `dailyLimitWarningMatchUpIds`.
- **Limits given**: those limits are enforced.

An enforced limit refuses a matchUp whose entered participants or winner-advancement potentials would push any single participant past the per-day cap for the matchUp type or for the daily `total`. Counters are seeded from matchUps already on the grid for the date so subsequent runs see total daily load. Refused matchUps are reported in `overLimitMatchUpIds`, NOT in `notScheduledMatchUpIds`.

**Returns**:

```ts
{
  scheduledDates: string[]; // dates where matchUps were placed
  scheduledMatchUpIds: Record<string, string[]>; // matchUps placed per date
  notScheduledMatchUpIds: Record<string, string[]>; // matchUps that didn't fit per date
  overLimitMatchUpIds: Record<string, string[]>; // matchUps rejected by daily limits
  dailyLimitWarningMatchUpIds: Record<string, string[]>; // placed over a limit the call waived ({})
  eventDateSkippedMatchUpIds?: Record<string, { matchUpId: string; eventId: string; reason: string }[]>; // present when any
  warnings?: any[]; // present when any - EVENT_DATE_INACTIVE per placement made with allowInactiveEventDates
}
```

---

## Bulk Operations

### bulkScheduleMatchUps

Schedules multiple matchUps at once with provided scheduling details, across every tournament in state.

```ts
const {
  scheduled, // number of matchUps scheduled
  lockedMatchUpIds, // present when any - schedule-locked matchUps that were skipped
  skippedMatchUpIds, // present when any - BYE or completed matchUps that were skipped
  notFoundMatchUpIds, // present when any - requested matchUpIds no tournament in state holds
  warnings, // present when any
} = engine.bulkScheduleMatchUps({
  // array of { matchUpId, schedule, tournamentId? } - each with its own schedule
  matchUpDetails: [{ matchUpId, schedule: { scheduledDate: '2026-06-02', scheduledTime: '09:00' } }],
  // or matchUpContextIds: [{ tournamentId, matchUpId }], all given the same `schedule` (required with it)

  scheduleCompletedMatchUps: false, // optional boolean - default false: completed matchUps are skipped
  scheduleByeMatchUps: false, // optional boolean - default false: BYE matchUps are skipped
  overrideScheduleLock: false, // optional boolean
  removePriorValues: false, // optional boolean
  plannedOrder: true, // optional boolean - default true; false: only a played matchUp orders (see Schedule order)
});
```

A detail's `tournamentId` is optional: when it is absent the tournament holding `matchUpId` is used. Nothing
requested is dropped in silence: a skipped BYE or completed matchUp is named in `skippedMatchUpIds`, and a
`matchUpId` that no tournament in state holds (or a detail naming a tournament that is not in state) in
`notFoundMatchUpIds`.

---

### bulkScheduleTournamentMatchUps

Efficiently schedules multiple matchUps with identical or varying schedule details.

```ts
// When all matchUps have the same schedule
engine.bulkScheduleTournamentMatchUps({
  matchUpIds: [matchUpId], // array of matchUpIds
  schedule: { scheduledDate: '2026-06-02', scheduledTime: '09:00', venueId, courtId }, // schedule object

  // Validation and control
  checkChronology: true, // optional boolean - warn on scheduling errors
  errorOnAnachronism: false, // optional boolean - refuse on chronological errors
  removePriorValues: false, // optional boolean - clear existing scheduling timeItems
  scheduleCompletedMatchUps: false, // optional boolean - default false: completed matchUps are skipped
  scheduleByeMatchUps: false, // optional boolean - default false: BYE matchUps are skipped
  overrideScheduleLock: false, // optional boolean
  plannedOrder: true, // optional boolean - default true; false: only a played matchUp orders (see Schedule order)
});

// When matchUps have different schedules
engine.bulkScheduleTournamentMatchUps({
  matchUpDetails: [{ matchUpId, schedule: { scheduledDate: '2026-06-03' } }], // array of { matchUpId, schedule }
});
```

Returns `scheduled` and, when any, `lockedMatchUpIds`, `skippedMatchUpIds` (BYE or completed, unless
`scheduleByeMatchUps` / `scheduleCompletedMatchUps`) and `notFoundMatchUpIds` (requested ids the tournament does
not hold), as [`bulkScheduleMatchUps`](#bulkschedulematchups) does.

#### bulkScheduleTournamentMatchUps Examples

**Same Schedule for All**:

```ts
const schedule = {
  scheduledDate: '2026-06-02',
  scheduledTime: '08:00',
  venueId,
};

engine.bulkScheduleTournamentMatchUps({
  matchUpIds: matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2).map((m) => m.matchUpId),
  schedule,
});
```

**Different Schedules**:

```ts
const [first, second] = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2);
const [court1, court2] = venue.courts;

const matchUpDetails = [
  {
    matchUpId: first.matchUpId,
    schedule: {
      scheduledDate: '2026-06-02',
      scheduledTime: '08:00',
      venueId,
      courtId: court1.courtId,
    },
  },
  {
    matchUpId: second.matchUpId,
    schedule: {
      scheduledDate: '2026-06-02',
      scheduledTime: '09:30',
      venueId,
      courtId: court2.courtId,
    },
  },
];

engine.bulkScheduleTournamentMatchUps({
  matchUpDetails,
  checkChronology: true,
  errorOnAnachronism: true,
});
```

**Replace All Schedules**:

```ts
engine.bulkScheduleTournamentMatchUps({
  matchUpIds: [matchUpId],
  schedule: { scheduledDate: '2026-06-03', scheduledTime: '10:00' },
  removePriorValues: true, // Clear previous scheduling
});
```

---

### bulkRescheduleMatchUps

Shifts scheduled matchUps by a specified number of days and/or minutes. Useful for weather delays or venue changes.

```ts
const {
  rescheduled, // array of inContext matchUps that were rescheduled
  notRescheduled, // array of inContext matchUps that were NOT rescheduled
  allRescheduled, // boolean - true if all matchUps rescheduled
  lockedMatchUpIds, // matchUpIds skipped because a schedule lock pins them (present when any were)
  warnings, // the warnings of each matchUp's write, each with its matchUpId (present when any), e.g. EVENT_DATE_INACTIVE
  dryRun, // boolean - indicates if this was a dry run
} = engine.bulkRescheduleMatchUps({
  matchUpIds: [matchUpId], // required - array of matchUpIds to reschedule
  scheduleChange: {
    daysChange: 1, // number of days +/- to shift
    minutesChange: 30, // number of minutes +/- to shift
  },
  overrideScheduleLock: false, // optional boolean - move locked matchUps too (the locks stay)
  dryRun: true, // optional boolean - preview without changes
});
```

Only scheduled matchUps that are not completed are considered. A matchUp is **not rescheduled**, and is
reported in `notRescheduled` with its schedule untouched, when either change would take it out of bounds:

- a `daysChange` that lands before the tournament `startDate` or after its `endDate`;
- a `minutesChange` that takes its `scheduledTime` out of its own day: before `00:00`, or to `24:00` and
  beyond (23:00 + 60 minutes is refused, as 23:00 + 61 is; the time never rolls over to another date).

The two are judged separately and either one refuses the matchUp, so a `daysChange` past `endDate` is not
rescued by a `minutesChange` given alongside it.

A `daysChange` moves the matchUp off its old day's grid: its `courtOrder` and `courtId` are removed, and its
`venueId` with them when it came with a court, as for any
[date change](#grid-position-is-cleared-on-a-date-change). A `minutesChange` alone keeps them.

A matchUp whose [schedule lock](../concepts/schedule-locks.mdx) pins what the shift would change is skipped, left
as it is, and reported in both `notRescheduled` and `lockedMatchUpIds`; a dry run reports it the same way. A shift
of a whole block therefore leaves a locked matchUp where it was, and a matchUp moved onto its court and time is a
court double booking that `proConflicts` reports. Pass `overrideScheduleLock: true` once the operator has confirmed
moving pinned matchUps as well.

#### bulkRescheduleMatchUps Examples

**Delay by One Day**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2).map((m) => m.matchUpId);
engine.bulkScheduleTournamentMatchUps({
  matchUpIds,
  schedule: { scheduledDate: '2026-06-02', scheduledTime: '10:00' },
});

const result = engine.bulkRescheduleMatchUps({
  matchUpIds,
  scheduleChange: {
    daysChange: 1, // Move forward one day
  },
});

console.log('Rescheduled:', result.rescheduled.length);
console.log('Failed:', result.notRescheduled.length);
```

**Shift Start Times**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2).map((m) => m.matchUpId);
engine.bulkScheduleTournamentMatchUps({
  matchUpIds,
  schedule: { scheduledDate: '2026-06-02', scheduledTime: '10:00' },
});

engine.bulkRescheduleMatchUps({
  matchUpIds,
  scheduleChange: {
    minutesChange: 30, // Start 30 minutes later
  },
});
```

**Weather Delay**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2).map((m) => m.matchUpId);
engine.bulkScheduleTournamentMatchUps({
  matchUpIds,
  schedule: { scheduledDate: '2026-06-02', scheduledTime: '10:00' },
});

// Rain delay - move all to next day, 2 hours earlier start
engine.bulkRescheduleMatchUps({
  matchUpIds,
  scheduleChange: {
    daysChange: 1,
    minutesChange: -120, // 2 hours earlier
  },
});
```

**Dry Run Preview**:

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2).map((m) => m.matchUpId);
engine.bulkScheduleTournamentMatchUps({
  matchUpIds,
  schedule: { scheduledDate: '2026-06-02', scheduledTime: '10:00' },
});

const result = engine.bulkRescheduleMatchUps({
  matchUpIds,
  scheduleChange: { daysChange: 1 },
  dryRun: true,
});

console.log('Would reschedule:', result.rescheduled.length);
console.log('Would fail:', result.notRescheduled.length);
```

---

### bulkUpdateCourtAssignments

Updates court assignments for multiple matchUps at once.

```ts
engine.bulkUpdateCourtAssignments({
  // required - array of { tournamentId, drawId, matchUpId, courtId? }; no courtId removes the court
  courtAssignments: [{ tournamentId, drawId, matchUpId, courtId }],
  courtDayDate: '2026-06-02', // date string of the court assignment
});
```

---

## Clearing and Removing Schedules

### clearMatchUpSchedule

Clears schedule information from a specific matchUp.

```ts
engine.clearMatchUpSchedule({
  matchUpId, // required
  drawId, // optional - optimizes lookup, triggers draw modification notice
  scheduleAttributes: ['SCHEDULED_TIME'], // optional - timeItem types to clear (timeItemConstants); default below
  overrideScheduleLock: false, // optional boolean - clear a locked matchUp; otherwise it is refused with SCHEDULE_LOCKED
});
```

The default `scheduleAttributes` are `ALLOCATE_COURTS`, `ASSIGN_COURT`, `ASSIGN_VENUE`, `SCHEDULED_DATE`,
`SCHEDULED_TIME`, `START_TIME`, `END_TIME`, `RESUME_TIME` and `STOP_TIME`. Anything not listed survives, including
`courtOrder`, `courtAnnotation`, `timeModifiers`, `homeParticipantId` and assigned officials, scorekeepers and
timekeepers; pass those item types to clear them. Clearing the court, date or time also clears `calledAt`, and
clearing the date or time clears `timeOrder`.

#### clearMatchUpSchedule Examples

**Clear All Schedule Attributes**:

```ts
engine.clearMatchUpSchedule({
  matchUpId,
  drawId,
});
```

**Clear Specific Attributes**:

```ts
import { timeItemConstants } from 'competition-factory';

// clears the time and keeps the date
engine.clearMatchUpSchedule({
  matchUpId,
  drawId,
  scheduleAttributes: [timeItemConstants.SCHEDULED_TIME],
});
```

---

### clearScheduledMatchUps

Clears schedules from multiple matchUps based on criteria.

```ts
engine.clearScheduledMatchUps({
  scheduledDates: ['2026-06-02'], // optional - array of dates to clear
  venueIds: [venueId], // optional - array of venueIds to clear
  scheduleAttributes: ['scheduledDate', 'scheduledTime', 'courtOrder'], // optional - which matchUps qualify (see below)
  ignoreMatchUpStatuses: ['COMPLETED'], // optional - matchUp statuses to skip; default: completed statuses (completedMatchUpStatuses)
  overrideScheduleLock: false, // optional boolean - also clear locked matchUps
});
// → { success, clearedScheduleCount, lockedMatchUpIds? } - lockedMatchUpIds: locked matchUps left as they were
```

`scheduleAttributes` selects matchUps, it does not limit what is cleared: a matchUp qualifies when its schedule has
any of the listed attributes (schedule field names such as `'scheduledTime'`), and its whole placement is cleared:
`allocatedCourts`, `courtId`, `venueId`, `courtAnnotation`, `courtOrder`, `scheduledDate`, `scheduledTime`,
`timeOrder` and `calledAt`. Officials, `timeModifiers` and other schedule items are kept. To clear only some attributes, use
`clearMatchUpSchedule` per matchUp.

#### clearScheduledMatchUps Examples

**Clear Specific Date**:

```ts
engine.clearScheduledMatchUps({
  scheduledDates: ['2026-06-02'],
});
```

**Clear Specific Venue**:

```ts
engine.clearScheduledMatchUps({
  venueIds: [venueId],
});
```

**Clear Only the MatchUps That Have a Time** (their dates are cleared too):

```ts
engine.clearScheduledMatchUps({
  scheduledDates: ['2026-06-02'],
  scheduleAttributes: ['scheduledTime'],
});
```

**Skip Only Some Statuses** (a list replaces the default, which skips every completed status):

```ts
import { matchUpStatusConstants } from 'competition-factory';

engine.clearScheduledMatchUps({
  scheduledDates: ['2026-06-02'],
  ignoreMatchUpStatuses: [
    matchUpStatusConstants.COMPLETED,
    matchUpStatusConstants.RETIRED,
    matchUpStatusConstants.DEFAULTED,
  ],
});
```

---

### calculateScheduleTimes

Calculates scheduling times based on match duration and court availability.

```ts
const { venueId, scheduleTimes, dateScheduledMatchUpIds, dateTimedMatchUpIds } = engine.calculateScheduleTimes({
  scheduleDate: '2026-06-02', // required
  venueIds: [venue.venueId], // optional
  periodLength: 30, // optional - minutes per period; else the smallest defaultPeriodLength the tournaments' scheduling policies state, else 30 or the average plus recovery when shorter
});
```

---

### isScheduleLocked

Whether a matchUp's placement is pinned by a director. Accepts the matchUp
either way round — `{ matchUpId, drawId }` when only ids are in hand, or
`{ matchUp }` when it isn't (the cheap form: a table rendering hundreds of rows
should not resolve each one by id).

Returns the lock alongside the verdict so a caller can show _why_ a matchUp is
pinned without a second lookup. `scheduleLocked` is `false` — with `lock` still
returned — when a lock exists but is inert: the matchUp completed, or there is
no placement left to guard. See [Schedule Locks](../concepts/schedule-locks.mdx).

```ts
engine.isScheduleLocked({ matchUpId, drawId });
// → { success: true, scheduleLocked: true, lock: { reason: 'featured' } }

engine.isScheduleLocked({ matchUp });
engine.isScheduleLocked({ matchUp, attributes: ['courtId'] }); // narrow to one placement field
```

`scheduleGovernor.matchUpScheduleLocked({ matchUp })` is the bare predicate
behind it — a plain boolean with no result envelope, used by the factory's own
enforcement. Consumers should prefer `isScheduleLocked`.

---

### courtGridRows

Builds court grid rows for pro scheduling visualization from courts data, e.g. the `courtsData` returned by
`competitionScheduleMatchUps`.

```ts
const { courtsData } = engine.competitionScheduleMatchUps();

const { rows, courtPrefix } = engine.courtGridRows({
  courtsData, // required - array of court objects, each with a matchUps array
  scheduledDate: '2026-06-02', // optional - when given, rows blocked by grid bookings on that date are marked isBlocked
  minRowsCount: 10, // optional - minimum number of rows
  courtPrefix: 'C|', // optional - prefix of each row's court keys; defaults to 'C|'
});
// rows: [{ rowId: 'rowId-1', 'C|0': matchUp or { schedule }, 'C|1': ... }]
```

---

### findMatchUpFormatTiming

Finds format timing for a specific matchUp format.

```ts
const { averageMinutes, recoveryMinutes, typeChangeRecoveryMinutes } = engine.findMatchUpFormatTiming({
  matchUpFormat: 'SET3-S:6/TB7', // required
  eventId, // optional - the event whose scheduling policy applies
  drawId, // optional - the draw whose scheduling policy applies (wins over the event's and the tournament's)
  eventType: 'SINGLES', // optional
  categoryName: 'U18', // optional
  categoryType: 'JUNIOR', // optional
  defaultAverageMinutes: 90, // optional - used when no policy states averageMinutes
  defaultRecoveryMinutes: 0, // optional - used when no policy states recoveryMinutes (default: 0)
});
// also overnightMinutes: minimum rest across a day boundary, undefined when no policy configures it
```

---

### findVenue

Finds a venue by ID with full details. Primarily used internally.

```ts
const { venue } = engine.findVenue({
  venueId, // required
});
```

**Returns:**

```ts
{
  venue?: Venue;
  error?: ErrorType;
}
```

---

### generateBookings

Generates booking objects for scheduled matchUps. Used internally for creating a "virtual" view of court availability.

```ts
const { bookings, relevantMatchUps, dateScheduledMatchUps } = engine.generateBookings({
  matchUps, // required unless dateScheduledMatchUps is given - in-context matchUps
  // dateScheduledMatchUps, optional - matchUps already filtered to the date; else derived from matchUps
  scheduleDate: '2026-06-02', // optional - only matchUps scheduled on this date are booked
  venueIds: [venueId], // optional - only matchUps at these venue(s) are booked
  defaultRecoveryMinutes: 0, // optional - defaults to 0
  averageMatchUpMinutes: 90, // optional - defaults to 90
  periodLength: 30, // optional - carried on each booking; else the tournaments' scheduling policy defaultPeriodLength, else derived
});
```

---

### generateVirtualCourts

Creates virtual courts for one date, with bookings allocated to them, for scheduling simulation.

```ts
const { virtualCourts, assignedBookings, unbookedMatchUpIds } = engine.generateVirtualCourts({
  courts: venue.courts, // required - non-empty array of courts
  scheduleDate: '2026-06-02', // required - date string
  bookings: [], // optional - courtId-less bookings are allocated to available court time
  periodLength: 30, // optional - defaults to 30
  // remainingScheduleTimes, optional - per-court end times already allocated
  clearScheduleDates: false, // optional - true, or an array of dates, to ignore bookings on scheduleDate
});
```

---

### getMatchUpsToSchedule

The matchUps of `orderedMatchUpIds`, in that order, that are still to be scheduled, from the in-context `matchUps` passed: complete matchUps, matchUps with a BYE side and matchUps already timed are left out. It reads only those params and changes none of them; `tools.matchUps.getMatchUpsToSchedule` is the same function. Full reference: [`getMatchUpsToSchedule`](/docs/implementation/scheduling/getMatchUpsToSchedule).

```ts
const orderedMatchUpIds = matchUps.filter((m) => m.drawId === drawId).map((m) => m.matchUpId);
const { matchUpsToSchedule } = engine.getMatchUpsToSchedule({ matchUps, orderedMatchUpIds });
```

### getPersonRequests

Returns scheduling requests for persons (officials, participants).

```ts
const { personRequests } = engine.getPersonRequests({
  requestType: 'DO_NOT_SCHEDULE', // optional - only requests of this type
});
// personRequests: { [personId]: requests }
```

---

### getProfileRounds

Returns rounds from a scheduling profile.

```ts
const schedulingProfile = [
  {
    scheduleDate: '2026-06-02',
    venues: [{ venueId, rounds: [{ tournamentId, eventId, drawId, structureId, roundNumber: 1 }] }],
  },
];

const { profileRounds, segmentedRounds } = engine.getProfileRounds({
  schedulingProfile, // optional - defaults to the tournament's stored scheduling profile
});
```

---

### getScheduledRoundsDetails

Returns detailed information about scheduled rounds.

```ts
const rounds = [{ tournamentId, eventId, drawId, structureId, roundNumber: 1 }];

const { scheduledRoundsDetails, greatestAverageMinutes, orderedMatchUpIds, minutesMap } =
  engine.getScheduledRoundsDetails({
    rounds, // required - array of profile rounds
    periodLength: 30, // optional (default: 30)
  });
```

A round that cannot be detailed is listed in an additive `roundErrors` array and its position
in the rounds holds `undefined`, so the other rounds still schedule.

---

### getSchedulingProfile

Returns the current scheduling profile. A stored profile that names a venue, event or draw no longer in the record is
returned repaired, with the count of `modifications` and the `issues`, and is never saved: the profile schedulers
refuse it with `SCHEDULING_PROFILE_REPAIR_REQUIRED` until the repaired profile is saved with `setSchedulingProfile`.

```ts
const { schedulingProfile, modifications, issues } = engine.getSchedulingProfile();
```

---

### getSchedulingProfileIssues

Validates scheduling profile and returns any issues.

```ts
const { profileIssues, roundIndexShouldBeAfter, eventDateIssues } = engine.getSchedulingProfileIssues({
  scheduleDates: ['2026-06-02'], // optional - only these profile dates
});
```

`eventDateIssues` lists, per profile date, the profiled rounds whose event does not play on that date (see
[Event playing days](#event-playing-days)): `{ [scheduleDate]: [{ roundKey, eventId, reason }] }`. It covers profiles
saved before the event's dates said so, and rounds made stale by a later date edit.

---

## Schedule Modifications

### matchUpScheduleChange

Swaps the schedule details of two scheduled matchUps. Useful for manual adjustments in schedule grid interfaces.

```ts
{
  courtDayDate: string; // required - date string
  sourceMatchUpContextIds: { tournamentId: string; drawId: string; matchUpId: string }; // required - source matchUp
  targetMatchUpContextIds: { tournamentId: string; drawId: string; matchUpId: string }; // required - target matchUp
  sourceCourtId?: string; // optional - source court
  targetCourtId?: string; // optional - target court
}
```

**Example**:

```ts
// two matchUps on two courts at the same time
const [source, target] = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2);
const [court1, court2] = venue.courts;
const schedule = { scheduledDate: '2026-06-02', scheduledTime: '10:00', venueId };
engine.bulkScheduleTournamentMatchUps({
  matchUpDetails: [
    { matchUpId: source.matchUpId, schedule: { ...schedule, courtId: court1.courtId } },
    { matchUpId: target.matchUpId, schedule: { ...schedule, courtId: court2.courtId } },
  ],
});

engine.matchUpScheduleChange({
  courtDayDate: '2026-06-02',
  sourceMatchUpContextIds: { tournamentId, drawId, matchUpId: source.matchUpId },
  targetMatchUpContextIds: { tournamentId, drawId, matchUpId: target.matchUpId },
  sourceCourtId: court1.courtId,
  targetCourtId: court2.courtId,
});
```

**Use Case**: Drag-and-drop schedule interfaces where matchUps are swapped between time slots or courts.

---

### modifyMatchUpFormatTiming

Updates the scheduling timing (average and recovery times) for a `matchUpFormat`, at the tournament level or, with an
`eventId`, on that event.

```ts
engine.modifyMatchUpFormatTiming({
  matchUpFormat: 'SET3-S:6/TB7', // required
  averageTimes: [{ categoryNames: ['U18'], minutes: { default: 90 } }], // optional - [{ categoryNames?, categoryTypes?, minutes: { default, ... } }]
  recoveryTimes: [{ categoryNames: ['U18'], minutes: { default: 60 } }], // optional - same shape as averageTimes
  eventId, // optional - write the event's timing instead of the tournament's
  tournamentId, // optional - only this tournament record
});
```

Each `averageTimes` and `recoveryTimes` entry must name `categoryNames` or `categoryTypes` (an empty list counts as
neither): an entry naming neither is refused with `INVALID_VALUES`, the entry in `context`, and nothing is written. The
method has no all-categories form; a timing for every category is a catch-all entry (no `categoryNames` or
`categoryTypes`) in the scheduling policy's `defaultTimes`, or in its `matchUpAverageTimes` / `matchUpRecoveryTimes`.

With an `eventId`, only the record that holds the event is written; an event no loaded record holds is refused with
`EVENT_NOT_FOUND` and nothing is written. A tournament-level change sends `modifyTournamentDetail`, an event-level change
`modifyEvent`.

---

### proAutoSchedule

Professional auto-scheduling with grid-based court assignment.

```ts
const { matchUps } = engine.allTournamentMatchUps({ inContext: true, nextMatchUps: true });

engine.proAutoSchedule({
  scheduledDate: '2026-06-02', // required
  matchUps: matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1), // required - { inContext: true, nextMatchUps: true }
  courtIds: [courtId], // optional
  allowInactiveEventDates: false, // optional boolean (default: false) - place matchUps on a day their event does not play, and warn
});
```

**Event playing days**: a matchUp is never placed on a day its own event does not play (see
[Event playing days](#event-playing-days)); skipping is per event, so on one day an event may be skipped while another
is scheduled. What was skipped is reported in `eventDateSkippedMatchUpIds`, `{ [date]: [{ matchUpId, eventId, reason }] }`,
present only when something was skipped. `allowInactiveEventDates: true` places such matchUps instead, and the result's
`warnings` carry one `EVENT_DATE_INACTIVE` per such placement. A skipped matchUp is also listed in `notScheduled`.

A completed matchUp is never placed: passed one, the write skips it and it is reported not scheduled.
`scheduleCompletedMatchUps` was removed in 8.0.0.

---

### proConflicts

Detects scheduling conflicts in pro grid scheduling: the grid's rows are `courtOrder`, its columns courts.

```ts
const { matchUps } = engine.allTournamentMatchUps({
  matchUpFilters: { scheduledDate: '2026-06-02' },
  inContext: true,
  nextMatchUps: true,
});

const { courtIssues, rowIssues } = engine.proConflicts({
  matchUps, // required — the day's court-placed matchUps, { inContext: true, nextMatchUps: true }
  useDeepDependencies: false, // optional — also check dependencies beyond adjacent rows
});
```

`courtIssues` is keyed by `courtId`, `rowIssues` by row index; each issue is
`{ matchUpId, issue, issueType, issueIds }`, where `issue` is the severity (`SCHEDULE_ERROR`,
`SCHEDULE_CONFLICT`, `SCHEDULE_ISSUE`, `SCHEDULE_WARNING`) and `issueIds` names the matchUps it is with:
for a participant issue, only the matchUps that matchUp's own participants clash with.
A matchUp carries one issue, the first and most severe found. The `issueType`s are `scheduleConstants`:

- `CONFLICT_PARTICIPANTS`, `CONFLICT_POTENTIAL_PARTICIPANTS` — the same participant, or one who may
  advance there, in two matchUps of one row;
- `CONFLICT_MATCHUP_ORDER` — a matchUp in the same row as, or earlier than, a matchUp that feeds it;
- `CONFLICT_COURT_IN_PLAY` — two or more matchUps live on one court and date, whatever their `courtOrder`: a
  court plays one at a time. Live is `IN_PROGRESS`, or scored with no winner, and neither `INCOMPLETE` nor
  `SUSPENDED`. It stands in front of a double booking;
- `CONFLICT_COURT_DOUBLE_BOOKING` — two matchUps in the same court and `courtOrder`;
- in adjacent rows, `CONFLICT_PARTICIPANTS`, `CONFLICT_POTENTIAL_PARTICIPANTS` and `CONFLICT_MATCHUP_ORDER` are
  a `SCHEDULE_WARNING` (back to back), and only when the time between the two matchUps is short of the
  participants' recovery: the earlier matchUp's finish plus its recovery minutes falls after the later
  matchUp begins. The finish is the earlier matchUp's `endTime`, else its `scoredTime`, else its
  `startTime`, `calledAt` or `scheduledTime` plus its average minutes; the later matchUp begins at its
  `startTime`, else its `calledAt`, else its `scheduledTime`. Average and recovery minutes come from the
  scheduling policy, with the singles ↔ doubles figure when the type changes. `calledAt` and `scoredTime` are
  UTC instants and are read only when the tournament's time zone is known (`localTimeZone`, or the venues'
  address zones). Without times the warning stands. A source on the same court as the matchUp it feeds is
  not warned of: the court plays them in order;
- `CONFLICT_BYE_SCHEDULED`, `CONFLICT_EXIT_SCHEDULED` — a court held by a matchUp that will never be
  played (see below);
- `CONFLICT_POSITION_LINK` — with `useDeepDependencies`, a matchUp whose position-linked source is
  not on the grid;
- `CONFLICT_COURT_TIME_ORDER` — a court's times out of step with its order of play: a later
  `courtOrder` at a time equal to or earlier than the matchUp before it. A `SCHEDULE_WARNING`, the
  lowest severity, so it never stands in front of another issue on the same matchUp. A matchUp that
  uses no court time (`WALKOVER`, `DOUBLE_WALKOVER`, `CANCELLED`, `DEAD_RUBBER`, a BYE, or an exit
  the cascade produced) is left out, so the matchUp a director puts on a walkover's court at the same
  time is not reported. `DEFAULTED`, `DOUBLE_DEFAULT` and `ABANDONED` still count: each can come after
  play has begun. Nothing schedules by this warning; `proAutoSchedule` does not read `proConflicts`.

---

### proColumnResolve

Court-preserving, `scheduledTime`-preserving conflict resolver. Where `proAutoSchedule` may reassign courts, `proColumnResolve` re-lays the grid **vertically only**: a matchUp never changes its `courtId` or its `scheduledTime` — only its `courtOrder` (row) changes, and blank rows are inserted to space colliding matchUps onto different rows.

It removes cross-column participant collisions — the same participant, or the same **potential** participant (winner advancement), appearing in two cells of the same row — by folding both `CONFLICT_PARTICIPANTS` and `CONFLICT_POTENTIAL_PARTICIPANTS` into each matchUp's deep dependency participant set.

Per-column ordering: completed matchUps are anchored at the top (in play order), in-progress beneath them, and to-be-played below in `scheduledTime` order (which also repairs a director's time-inversions). Every dependency source is placed in a strictly earlier row than the match it feeds.

```ts
const { matchUps } = engine.allTournamentMatchUps({ inContext: true, nextMatchUps: true });

const { resolved, unresolvable } = engine.proColumnResolve({
  scheduledDate: '2026-06-02', // required
  matchUps, // required — { inContext: true, nextMatchUps: true }
  courtIds: [courtId], // optional — restrict to specific courts
});
```

Returns:

- `resolved` — matchUps whose `courtOrder` changed: `{ matchUpId, courtId, from, to }`
- `unresolvable` — matchUps that cannot be deconflicted by spacing, each with a `reason`:
  - `chronology` — a director scheduled a feeder at a **later** clock time than the match it feeds (physically impossible; times are never changed)
  - `orderingDeadlock` — a same-column ordering cycle that had to be broken to make progress

Confirm the result by re-running `proConflicts` — every normally-placed row is conflict-free by construction.

---

### publicFindCourt

Finds a court and its venue, returning deep copies. No privacy policy is applied.

```ts
const { court, venue } = engine.publicFindCourt({
  courtId, // required
});
```

---

### removeCourtGridBooking

Removes a booking from the court grid, on `scheduledDate` only. A date that has no availability window of its own
reads the court's undated default, shared with every other such date; the date gets a window of its own, copied from
the default, and the booking is removed from that copy, as `addCourtGridBooking` does for an addition.

```ts
engine.addCourtGridBooking({ courtId, scheduledDate: '2026-06-02', courtOrder: 1, bookingType: 'PRACTICE' });

const { booking } = engine.removeCourtGridBooking({
  courtId, // required
  scheduledDate: '2026-06-02', // required - date string (YYYY-MM-DD)
  courtOrder: 1, // required - the grid row the booking starts on
});
```

---

### removeEventMatchUpFormatTiming

Removes custom format timing for an event.

```ts
engine.removeEventMatchUpFormatTiming({
  eventId, // required
});
```

---

### reorderUpcomingMatchUps

Reorders a time-ordered list of upcoming matchUps by rotating their `scheduledTime`s: with `firstToLast` the
first matchUp takes the last one's time and each other matchUp the time of the one before it; without it, the
rotation runs the other way. Only `scheduledTime` moves; `courtOrder`, court and venue are left as they are. A matchUp
whose time changes loses its [`timeOrder`](#timeorder).

```ts
{
  matchUpsContextIds: { tournamentId: string; drawId: string; matchUpId: string; schedule: any }[]; // required - in time order
  firstToLast?: boolean; // optional - direction of reorder
  overrideScheduleLock?: boolean; // optional - rotate locked times too (the locks stay)
}
```

Every matchUp is resolved before any time is written: if one cannot be (unknown draw or matchUp, invalid time)
the call returns `MODIFICATIONS_FAILED` and nothing is changed. If a [schedule lock](../concepts/schedule-locks.mdx)
pins the time of any of them, the call returns `SCHEDULE_LOCKED` with `context.lockedMatchUpIds` and nothing is
changed: the rotation moves every time in the list, so it is not applied in part.

**Example**:

```ts
const [m1, m2, m3] = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 2);

const matchUpsContextIds = [
  { tournamentId, drawId, matchUpId: m1.matchUpId, schedule: { scheduledTime: '10:00' } },
  { tournamentId, drawId, matchUpId: m2.matchUpId, schedule: { scheduledTime: '11:00' } },
  { tournamentId, drawId, matchUpId: m3.matchUpId, schedule: { scheduledTime: '12:00' } },
];

engine.reorderUpcomingMatchUps({
  matchUpsContextIds,
  firstToLast: true, // m1 → 12:00, m2 → 10:00, m3 → 11:00
});
```

---

### removeMatchUpCourtAssignment

Removes court assignment from a matchUp while preserving other schedule details.

```ts
engine.removeMatchUpCourtAssignment({
  tournamentId, // required - the tournament that holds the matchUp
  courtDayDate: '2026-06-02', // optional - date string
  matchUpId, // required
  drawId, // required
  courtId, // optional - TEAM matchUp: the court to take out of its allocation; absent, all of them
});
```

**Example**:

```ts
engine.removeMatchUpCourtAssignment({
  courtDayDate: '2026-06-02',
  tournamentId,
  matchUpId,
  drawId,
});
```

**Use Case**: Remove court assignment while keeping date/time (e.g., court becomes unavailable, need to reassign).

---

## Team Match Scheduling

### allocateTeamMatchUpCourts

Allocates courts to individual matchUps within a TEAM matchUp (tie). Used for team competitions where multiple singles/doubles matches occur simultaneously.

```ts
{
  matchUpId: string; // required - team matchUp ID
  drawId: string; // required
  courtIds: string[]; // required - array of courtIds to allocate
  removePriorValues?: boolean; // optional - clear previous allocations
}
```

**Example**:

```ts
// a TEAM event added to the loaded tournament
const { tournamentRecord: record } = engine.getTournament();
mocksEngine.modifyTournamentRecord({
  tournamentRecord: record,
  eventProfiles: [{ eventType: 'TEAM', drawProfiles: [{ drawId: 'team-draw', drawSize: 4 }] }],
});
engine.setState(record);
const { matchUps: teamMatchUps } = engine.allDrawMatchUps({
  drawId: 'team-draw',
  matchUpFilters: { matchUpTypes: ['TEAM'] },
});

// Team match with its lines on four courts
engine.allocateTeamMatchUpCourts({
  matchUpId: teamMatchUps[0].matchUpId,
  drawId: 'team-draw',
  courtIds: venue.courts.map((court) => court.courtId),
});
```

**Use Case**: Davis Cup or Fed Cup style ties where multiple matches play simultaneously on different courts.

---

## Scheduling Profile Management

### setSchedulingProfile

Stores a scheduling profile that defines which rounds are scheduled on which dates and venues. Used by `scheduleProfileRounds()`.

```ts
engine.setSchedulingProfile({
  // required - profile object: see "Profile Structure" below
  schedulingProfile: [
    {
      scheduleDate: '2026-06-02',
      venues: [{ venueId, rounds: [{ tournamentId, eventId, drawId, structureId, roundNumber: 1 }] }],
    },
  ],
});
```

**Dates outside the tournament.** A profile whose dates fall outside the competition's dates (every loaded tournament's
range combined, compared as calendar days) is still saved: a profile can outlive a change of tournament dates, the
repair of an orphaned round re-saves the whole profile, and clients save the whole profile on every edit. The result
carries a warning naming the out-of-range dates:

```ts
// the tournament ends on 2026-06-07
const schedulingProfile = [
  {
    scheduleDate: '2026-06-20',
    venues: [{ venueId, rounds: [{ tournamentId, eventId, drawId, structureId, roundNumber: 2 }] }],
  },
];
const result = engine.setSchedulingProfile({ schedulingProfile });
// result.success → true
// result.warnings → [{ code: 'SCHEDULING_PROFILE_DATES_OUT_OF_RANGE', message, scheduleDates: ['2026-06-20'] }]
```

No warning is returned when every date is in range, or when a tournament has no dates. The scheduling pipeline writes no
time for a matchUp whose profile date is refused (see `noTimeMatchUpIds`).

**Profile Structure**:

```ts
// the doubles draw: its event and its main structure
const doubles = engine.getEvent({ drawId: 'docs-doubles-draw' });
const doublesStructureId = doubles.drawDefinition.structures[0].structureId;

const schedulingProfile = [
  {
    scheduleDate: '2026-06-02',
    venues: [
      {
        venueId,
        rounds: [
          {
            tournamentId,
            eventId,
            drawId,
            structureId,
            roundNumber: 1,
          },
          {
            tournamentId,
            eventId: doubles.event.eventId,
            drawId: 'docs-doubles-draw',
            structureId: doublesStructureId,
            roundNumber: 1,
          },
        ],
      },
    ],
  },
  {
    scheduleDate: '2026-06-03',
    venues: [
      {
        venueId,
        rounds: [
          {
            tournamentId,
            eventId,
            drawId,
            structureId,
            roundNumber: 2,
          },
        ],
      },
    ],
  },
];

engine.setSchedulingProfile({ schedulingProfile });
```

**See**: [Scheduling Profile Concepts](../concepts/scheduling-profile.mdx) for detailed profile structure and creation.

---

## Schedule Scenario Methods

Named alternate ("contingency") scheduling plans stored first-class on `tournamentRecord.scheduling.scenarios`. See **[Schedule Scenarios](../concepts/schedule-scenarios.mdx)** for the full concept.

### addScheduleScenario

Creates an alternate scheduling plan. `scenarioName` is required; `scenarioId` is generated when omitted. The scenario is validated before it is stored.

<!-- docs-fences:setup — the scenario the scenario examples below read, update, apply and remove -->

```ts
const { scenarioId } = engine.addScheduleScenario({
  scenario: {
    scenarioName: 'Rain plan', // required
    scheduledDates: ['2026-06-03'], // optional - ISO 'YYYY-MM-DD' dates the plan re-plans
    // ScenarioPlacement[] — a bulkScheduleMatchUps matchUpDetails payload: { tournamentId, matchUpId, schedule }
    placements: [{ tournamentId, matchUpId, schedule: { scheduledDate: '2026-06-03', scheduledTime: '10:00' } }],
  },
});
```

---

### getScheduleScenarios / getScheduleScenario

Reads stored scenarios.

```ts
engine.getScheduleScenarios(); // → { scenarios: ScheduleScenario[] }
engine.getScheduleScenario({ scenarioId }); // → { scenario } | { error }
```

---

### updateScheduleScenario

Merges `updates` over an existing scenario (preserving `scenarioId`) and re-validates.

```ts
engine.updateScheduleScenario({
  scenarioId, // required
  updates: { scenarioName: 'Rain plan B' }, // Partial<ScheduleScenario>
});
```

---

### removeScheduleScenario

```ts
engine.removeScheduleScenario({ scenarioId });
```

---

### applyScheduleScenario

Commits a scenario's placements as the official schedule via `bulkScheduleMatchUps`. **Skips completed matchUps** by default; `removePriorValues` defaults to `true`. The scenario is left in place after commit.

```ts
const result = engine.applyScheduleScenario({
  scenarioId, // required
  removePriorValues: true, // optional - default true
  scheduleCompletedMatchUps: false, // optional - default false
});
// → { success: true, applied: <matchUps scheduled>, ... }
```

---

### validateScheduleScenario

**Removed in 8.0.0.** This governor route has no public replacement. See the [`validateScheduleScenario` reference](/docs/implementation/validation/validateScheduleScenario).

### getScenarioScheduleProjection

The unofficial "Plan mode" overlay — the official schedule with a scenario's placements laid on top, without writing to any matchUp. Cells are tagged `official` / `planned`; conflicts come from `mergeFacilitySchedule`.

```ts
const { scheduleCells, grid, conflicts, plannedMatchUpIds, skippedCompletedMatchUpIds } =
  engine.getScenarioScheduleProjection({
    scenarioId, // required
    venueIds: [venueId], // optional - restrict to these venues
  });
```

---

### getScheduleScenarioStatus

Reconciles a scenario against current state so a client can alert when a plan is out of date and preview what a commit would do.

```ts
engine.getScheduleScenarioStatus({ scenarioId });
// → { outOfDate, currentHash, basedOnHash, completedMatchUpIds, missingMatchUpIds, applicableMatchUpIds }
```

---

### getScenarioScheduleView

Grid-ready projection for a client "Plan mode" — returns the same shape as `competitionScheduleMatchUps` (`dateMatchUps` / `rows` / `courtsData` / `courtPrefix`) with the scenario's placements laid on top, so the client renders the plan through its existing grid path. The overlay is applied to a **throwaway deep copy**; the real records / engine state are never mutated, and no notice reaches a subscriber. Earlier releases delivered the copy's scheduling notices and stamped the real record as modified.

```ts
const view = engine.getScenarioScheduleView({
  scenarioId, // required
  matchUpFilters: { scheduledDate: '2026-06-03' }, // optional
  withCourtGridRows: true, // default true
  minCourtGridRows: 10, // optional
});
// → { dateMatchUps, rows, courtsData, courtPrefix, plannedMatchUpIds, skippedCompletedMatchUpIds, ... }
```

---

### rebaseScheduleScenario

Re-anchors a scenario's drift baseline (`basedOnHash`) to the official schedule as it stands now — the explicit "I've reconciled, this plan is current" action.

```ts
engine.rebaseScheduleScenario({ scenarioId });
```

---

### setMatchUpDailyLimits

Sets daily limits for participant matchUp participation.

```ts
engine.setMatchUpDailyLimits({
  dailyLimits: { SINGLES: 2, DOUBLES: 1, total: 3 }, // required - limits object
});
```

**Example**:

```ts
engine.setMatchUpDailyLimits({
  dailyLimits: {
    SINGLES: 2,
    DOUBLES: 1,
    total: 2,
  },
});
```

---

### setMatchUpHomeParticipantId

Designates a home participant for a matchUp (for home/away displays).

```ts
engine.setMatchUpHomeParticipantId({
  matchUpId, // required
  drawId, // required
  homeParticipantId: matchUp.sides[0].participantId, // required - must be the participantId of one of the matchUp's
  // sides, else INVALID_PARTICIPANT_ID
});
```

---

### toggleParticipantCheckInState

Toggles participant check-in status for scheduling.

```ts
engine.toggleParticipantCheckInState({
  participantId: matchUp.sides[0].participantId, // required - a participant of the matchUp
  matchUpId, // required
  drawId, // required
});
```

---

### validateSchedulingProfile

Validates a scheduling profile for errors or conflicts.

```ts
const schedulingProfile = [
  {
    scheduleDate: '2026-06-02',
    venues: [{ venueId, rounds: [{ tournamentId, eventId, drawId, structureId, roundNumber: 1 }] }],
  },
];

const { valid, error, info } = engine.validateSchedulingProfile({
  schedulingProfile, // required
});
```

---

## addMatchUpScheduleItems

Adds multiple schedule attributes to a matchUp in a single call. This is the method used internally by `setMatchUpStatus` when a `schedule` object is provided, and is the most efficient way to set date, time, court, and venue together.

```ts
engine.addMatchUpScheduleItems({
  matchUpId, // required — target matchUp
  drawId, // required — resolved to drawDefinition by engine
  schedule: {
    // required — schedule attributes to set
    scheduledDate: '2026-06-02', // optional — 'YYYY-MM-DD'
    scheduledTime: '10:00', // optional — 'HH:mm' or ISO datetime
    startTime: '10:05', // optional — actual start time
    stopTime: '10:40', // optional — suspension time
    resumeTime: '11:00', // optional — resume after suspension
    endTime: '11:45', // optional — actual end time
    courtId, // optional — assigned court
    venueId, // optional — assigned venue
    courtOrder: 1, // optional — order on court
    timeOrder: 0, // optional — order within the time block (see `timeOrder` below). `null` clears
    homeParticipantId: matchUp.sides[0].participantId, // optional — home team participant
    calledAt: '2026-06-02T09:55:00Z', // optional — ISO instant; call to court. `null` clears
    // courtIds, optional — for TEAM matchUps, allocate courts
    // allocatedCourts, optional — alias for courtIds; accepts the read-side shape
  },
  removePriorValues: false, // optional boolean — clear existing schedule timeItems first
  checkChronology: true, // optional boolean — defaults to true; warn on time ordering (see Schedule order below)
  errorOnAnachronism: false, // optional boolean — return error on chronological violations
  plannedOrder: true, // optional boolean — default true; false: only a played matchUp orders (see Schedule order below)
  errorOnUnknownAttributes: false, // optional boolean — error instead of warning on attributes that will not be written
  proConflictDetection: false, // deprecated, ignored: a held court row moves the write (see below)
  disableNotice: false, // optional boolean — suppress modification notices
});
```

### A held court row moves the write

A write that places the matchUp on a court row another matchUp holds, or a grid booking blocks, is not refused. At the
end of the engine call it moves to the first free row after the one asked for. Only the matchUp written moves: the
matchUps already on the court stay where they are. The result reports the move as
`courtRowMoves: [{ matchUpId, courtId, scheduledDate, from, to }]`. Rows are judged on the call's end state, so two
writes in one `executionQueue` that trade rows move nothing. See
[A held court row moves the write](../concepts/pro-scheduling.md#a-held-court-row-moves-the-write).

### A day the event does not play is warned, never refused

When the call sets a date (`scheduledDate`, or the date of a date-time `scheduledTime` given without one) on which the
matchUp's event does not play (see [Event playing days](#event-playing-days)), the schedule is written and the result's
`warnings` carry `EVENT_DATE_INACTIVE`: `{ code, message, matchUpId, eventId, scheduledDate, reason }`, with `code`
`'EVENT_DATE_INACTIVE'` and `message` `'The event does not play on this date.'` (the same in every `EVENT_DATE_INACTIVE`
warning). A call that sets no date (a court, a court order, a time alone) carries none. The bulk writes (`bulkScheduleMatchUps`,
`bulkScheduleTournamentMatchUps`, `bulkRescheduleMatchUps`) return the warning of each matchUp they write in their own
`warnings`.

### Schedule order: a matchUp is never placed at or before a matchUp it depends on

Every write that moves a matchUp's `scheduledDate` or `scheduledTime` (this method, `addMatchUpScheduledTime`,
`addMatchUpScheduledDate`, `bulkScheduleMatchUps`, `bulkRescheduleMatchUps` and the schedulers) is refused with
`ANACHRONISM`, writing nothing, when it would place the matchUp **at or before a matchUp it depends on**, or **after a
matchUp that depends on it**.

This began as the _played_ order (only a played matchUp imposed anything). Since 2026-10-30 it binds **plans as well as
history**: an impossible order is impossible whether or not the earlier matchUp has been played.

- **Imposes order**: every matchUp but a BYE. Walkovers, defaults and double exits order like any other matchUp.
- **Depends on**: winner and loser links, feed-in, qualifying to main, round robin group to playoff, however far
  downstream: a quarterfinal is not placed after a dated final because the semifinal between them is not yet dated.
  AD_HOC rounds and the rounds of a round robin carry no links and impose no order.
- **Before**: scheduled against scheduled. An earlier date; or the same date, both times set, at or before. A same-day
  placement without a time, or a matchUp without a date, proves nothing. Recorded start and end times are judged
  separately (below).
- Only a write that **moves** the matchUp is asked: a court, a court order, an official, or writing back an unchanged
  schedule is never refused, even when the stored order is already wrong.
- `checkChronology: false` does not waive it (that switch only turns off the `ANACHRONISM` _warning_ for a same-day
  placement without times, which the order cannot judge). Bulk writes are judged on the state the whole batch leaves,
  and refused whole, before any of it is written; a batch on a draw with nothing yet placed is judged against itself.
- `plannedOrder: false` (on `addMatchUpScheduleItems`, `bulkScheduleMatchUps` and `bulkScheduleTournamentMatchUps`)
  keeps the played order only: an unplayed matchUp imposes nothing, as before 2026-10-30. It exists for a caller whose own
  placements (a drag on a schedule grid, say) are not yet held to the planned order.

The refusal's `context.blockingMatchUps` names each blocking matchUp (`relation: 'source'`, `'playedSource'` or
`'dependent'`), with its date, time, status and round, so a client can say which matchUp stands in the way.
[`getMatchUpScheduleBounds`](#getmatchupschedulebounds) answers the same question before the write: where the matchUp
may go.

```ts
const drawMatchUps = matchUps.filter((m) => m.drawId === drawId);
const finalId = drawMatchUps.find((m) => m.roundNumber === 4).matchUpId;
const semifinalId = drawMatchUps.find((m) => m.roundNumber === 3).matchUpId;
engine.addMatchUpScheduleItems({
  matchUpId: semifinalId,
  drawId,
  schedule: { scheduledDate: '2026-06-06', scheduledTime: '10:00' },
});

const result = engine.addMatchUpScheduleItems({
  matchUpId: finalId,
  drawId,
  schedule: { scheduledDate: '2026-06-06', scheduledTime: '09:00' },
});
// semifinal placed at 10:00 → result.error === ANACHRONISM; result.context.blockingMatchUps[0].relation === 'source'
```

### Recorded times of linked matchUps

The recorded `startTime` and `endTime` of matchUps linked as above may not conflict: a source must have **ended by the
time its dependent started**, and must have started first. A source may end the very minute its dependent starts. An
end that falls after a dependent's _scheduled_ time is fine: only recorded times are compared.

- A recorded time is read on the matchUp's scheduled date; an end past midnight falls on the next day, as
  `addMatchUpEndTime` records it. A matchUp with no scheduled date proves nothing.
- Asked of every `startTime` or `endTime` write (this method, `bulkScheduleMatchUps`, `addMatchUpStartTime`,
  `addMatchUpEndTime`), with the start and end of one write judged together, before anything is written. A schedule
  given to `setMatchUpStatus` with an outcome is judged before the outcome lands, so a refusal leaves the score unset.
- Writing back a stored value is never refused, though an older engine may have stored a conflict.

The refusal is `ANACHRONISM`, with `context.blockingMatchUps` naming each conflicting matchUp's `startTime` and
`endTime`. A completed matchUp's times stay editable after the fact (`scheduleCompletedMatchUps` on the bulk writes).

### getMatchUpScheduleBounds

Where a matchUp may be scheduled, and when its recorded times may fall, without breaking the order of the matchUps
linked to it. A client limits its date and time pickers to these; the writes refuse what falls outside them. The bounds
read the same neighbours the writes judge, so the two agree. `matchUpActions` attaches them to its `SCHEDULE_DATE`,
`SCHEDULE_TIME`, `START` and `END` actions as `bounds`.

```ts
const { bounds } = engine.getMatchUpScheduleBounds({
  matchUpId, // required
  drawId, // required — resolved to drawDefinition by engine
  plannedOrder: true, // optional boolean — default true; false bounds by played matchUps only, as the writes' option
});

const {
  earliestDate, // the tournament's start, or the latest dated source's date
  latestDate, // the tournament's end, or the earliest dated dependent's date
  scheduledAfter, // { date, time, inclusive: false } — on earliestDate, a scheduledTime must come after it
  scheduledBefore, // { date, time, inclusive: false } — on latestDate, a scheduledTime must come before it
  recordedAfter, // { date, time, inclusive } — a recorded start or end may not come before it
  recordedBefore, // { date, time, inclusive } — a recorded start or end may not come after it
  orderedBy, // [{ matchUpId, relation: 'source' | 'dependent', scheduledDate, scheduledTime, startTime, endTime, roundNumber }]
} = bounds;
```

A date between `earliestDate` and `latestDate` is accepted; on a boundary date a placement with no time proves nothing
and is accepted too, while a time must fall strictly inside `scheduledAfter` / `scheduledBefore`.

### `calledAt`

`calledAt` is an **actual-play** attribute and sits with `startTime` / `stopTime` /
`resumeTime` / `endTime` — none of which a [schedule lock](#setmatchupschedulelock)
guards, so a pinned matchUp can still be called to court, started, suspended and
completed.

Its `undefined` handling differs from `setMatchUpCalledAt`
**deliberately**. Called directly, that method reads `undefined` as _clear_. Here an
omitted key destructures to `undefined` too, so honouring that reading would make
every partial schedule write silently wipe a call-to-court:

```ts
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { calledAt: '2026-06-02T09:55:00Z' } });

// later, a re-time that says nothing about calledAt — the call survives
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { scheduledTime: '15:00' } });

// explicit clear
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { calledAt: null } });
```

### `timeOrder`

`timeOrder` orders the matchUps that share one scheduled date and time, a time block: the order of play within
"10:00" when several matchUps start at 10:00. It is a non-negative integer, lowest first. Ties are allowed and keep the
order the matchUps would otherwise have; a matchUp without one follows every ordered matchUp in its block.
`competitionScheduleMatchUps` sorts each block of its `dateMatchUps` (and, with `sortCourtsData`, each court's
matchUps) by it ahead of the scheduling-profile order, and it is read back in the hydrated `schedule` of every
`inContext` query, so a client can sort its own lists by it.

It is not `courtOrder`. `courtOrder` is a matchUp's row on a court grid and is read by the grid conflict checks and
`proColumnResolve`; `timeOrder` places nothing on a court and conflicts with nothing.

- **Removed when the block changes.** The write that changes the matchUp's `scheduledDate` or `scheduledTime` removes
  its `timeOrder` in that same write, whichever method writes the date or the time (`addMatchUpScheduleItems`,
  `bulkScheduleMatchUps`, `addMatchUpScheduledDate`, `addMatchUpScheduledTime`, `reorderUpcomingMatchUps`, the
  automated schedulers, a `schedule` given to `setMatchUpStatus`). Re-sending the same date or time (in any spelling
  that converts to it, such as `9:00` for `09:00`) keeps it. Clearing the date or time (`clearMatchUpSchedule`,
  `clearScheduledMatchUps`) clears it.
- **A new one in the same call wins.** A call that moves the matchUp and states a `timeOrder` stores the new value: it
  is the matchUp's order within the block it moves to.
- **Kept by everything else**: a court, a venue, a `courtOrder`, an annotation, a call to court.
- **Refused before anything is written**: anything other than a non-negative integer or `null` (a numeric string, a
  negative or fractional number, `NaN`, `Infinity`) returns `INVALID_VALUES`, and the call writes nothing.
- Not guarded by a [schedule lock](#setmatchupschedulelock), like `courtAnnotation`: it annotates a placement and
  moves nothing.

```ts
const block = { scheduledDate: '2026-06-02', scheduledTime: '10:00' };
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { ...block, timeOrder: 0 } });

// a court leaves the order alone; a new time removes it
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { scheduledTime: '11:00' } });

// a new time with a new order: the new order is kept
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { scheduledTime: '12:00', timeOrder: 2 } });

// explicit clear
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { timeOrder: null } });
```

### Attributes that will not be written are reported

The method writes the attributes it recognises and, before 6.32.0, silently ignored
everything else while still returning `{ success: true }`. Two real attributes were
lost that way — `allocatedCourts` (see below) and `calledAt`.

Incoming keys are now sorted three ways:

| bucket            | attributes                                                                                                                                                                                                                              | behaviour              |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| **written**       | `scheduledDate`, `scheduledTime`, `startTime`, `stopTime`, `resumeTime`, `endTime`, `calledAt`, `courtId`, `courtIds`, `allocatedCourts`, `venueId`, `courtOrder`, `timeOrder`, `courtAnnotation`, `timeModifiers`, `homeParticipantId` | applied                |
| **derived**       | `isoDateString`, `milliseconds`, `time`, `venueName`, `venueAbbreviation`, `courtName`, `averageMinutes`, `recoveryMinutes`, `timeAfterRecovery`, `typeChangeRecoveryMinutes`, `typeChangeTimeAfterRecovery`, `endDate`                 | ignored silently       |
| **anything else** | `lock`, `official`, `scorekeeper`, `timekeeper`, `scoredTime`, misspellings                                                                                                                                                             | returned in `warnings` |

The **derived** bucket exists so that read-modify-write keeps working: a hydrated
schedule carries a dozen keys the caller cannot omit and cannot influence, and
warning about those would make every round-trip noisy.

```ts
const { warnings } = engine.addMatchUpScheduleItems({
  matchUpId,
  drawId,
  schedule: { scheduledDate: '2026-06-02', official: 'official-person-id' },
});
// warnings → [{ code: 'UNWRITABLE_SCHEDULE_ATTRIBUTES', attributes: ['official'] }]
```

`lock` is in the reported bucket on purpose — silently discarding a director's pin is
the worst of these to discover later. Assign officials through the
[officiating governor](./officiating-governor.md) and pin with
[`setMatchUpScheduleLock`](#setmatchupschedulelock).

Warnings rather than errors, because callers round-trip locked and scored matchUps
today. Pass `errorOnUnknownAttributes: true` to make it a hard error instead — the
same escalation `errorOnAnachronism` provides for chronology:

```ts
const result = engine.addMatchUpScheduleItems({
  matchUpId,
  drawId,
  errorOnUnknownAttributes: true,
  schedule: { scheduledDate: '2026-06-02', nonsense: true },
});
// result.error → UNWRITABLE_SCHEDULE_ATTRIBUTES; nothing is written
```

### A court needs its day: `courtId` without `scheduledDate`

A court is assigned for a day, so `courtId` is written only when `scheduledDate` is sent **in the same call**, even if
the matchUp already has a date. A `courtId` sent without one is not written: the rest of the schedule is, and the court
is named back as `UNWRITABLE_SCHEDULE_ATTRIBUTES` with the reason in `info`. Before this warning the call returned a
bare `{ success: true }`.

```ts
const result = engine.addMatchUpScheduleItems({
  matchUpId,
  drawId,
  schedule: { courtId, courtOrder: 1 },
});
// result.success → true; courtOrder is written, the court is not
// result.warnings → [{ code: 'UNWRITABLE_SCHEDULE_ATTRIBUTES', attributes: ['courtId'],
//                      info: 'courtId is assigned only with a scheduledDate in the same call' }]
```

Send the date with the court. `errorOnUnknownAttributes: true` refuses the call instead, before anything is written.
Clearing the court (`courtId: null` or `''`) needs no date, and re-sending the court the matchUp already has is silent.

### Court allocation: `courtIds` in, `allocatedCourts` out

A TEAM matchUp's court allocation is **written** as bare `courtIds` and **read back** as
`schedule.allocatedCourts` — court objects (`{ courtId, venueId }`, hydrated with `courtName` /
`venueName`). Because the write path originally destructured only `courtIds`, a schedule object read
off one matchUp and applied to another silently carried no allocation: the unrecognised key was
ignored, with no error and no warning.

`allocatedCourts` is now accepted as an alias, in either shape:

```ts
// a TEAM matchUp: a dual whose lines play on two courts
const { tournamentRecord: record } = engine.getTournament();
mocksEngine.modifyTournamentRecord({
  tournamentRecord: record,
  eventProfiles: [{ eventType: 'TEAM', drawProfiles: [{ drawId: 'team-draw', drawSize: 4 }] }],
});
engine.setState(record);
const teamMatchUpFilters = { matchUpTypes: ['TEAM'] };
const [dual, anotherMatchUp] = engine.allDrawMatchUps({
  drawId: 'team-draw',
  matchUpFilters: teamMatchUpFilters,
}).matchUps;
const [courtIdA, courtIdB] = venue.courts.map((court) => court.courtId);

engine.addMatchUpScheduleItems({
  matchUpId: anotherMatchUp.matchUpId,
  drawId: 'team-draw',
  schedule: { courtIds: [courtIdA, courtIdB] },
});
const { matchUp: allocated } = engine.findMatchUp({ matchUpId: anotherMatchUp.matchUpId, inContext: true });

engine.addMatchUpScheduleItems({
  matchUpId: dual.matchUpId,
  drawId: 'team-draw',
  schedule: { allocatedCourts: [courtIdA, courtIdB] },
});
engine.addMatchUpScheduleItems({ matchUpId: dual.matchUpId, drawId: 'team-draw', schedule: { ...allocated.schedule } }); // round-trips
```

An explicit `courtIds` wins when a caller supplies both. A non-array `allocatedCourts` is ignored
rather than treated as an error, since it cannot have come from a read.

### Grid position is cleared on a date change

`courtOrder` and `courtId` describe a matchUp's position on **one specific day's**
schedule grid. When a call changes `scheduledDate` to a different day and does
**not** supply an explicit `courtOrder`/`courtId`/`venueId` in the same `schedule`
object, the engine removes them so the matchUp does not inherit the prior day's row
on its new day.

- **The venue goes with the court.** A matchUp that had a court
  loses its `venueId` too: it came with the court. A matchUp placed at a venue
  without a court (as `scheduleProfileRounds` and `scheduleMatchUps` place one)
  keeps its `venueId`: it is where the match is played, and a moved matchUp keeps
  holding a court of that venue (see
  [court bookings](../concepts/scheduling-pipeline.md#39-court-bookings)).
- The attributes are removed from `matchUp.schedule`, not written as empty values.
- A date-only re-date (e.g. `schedule: { scheduledDate, scheduledTime }`) returns
  the matchUp to the unplaced pool for the new day — it keeps its date and time but
  is no longer pinned to a court or row.
- Re-applying the **same** date leaves the existing grid position untouched.
- Supplying an explicit `courtOrder` (and/or `courtId`/`venueId`) alongside the new
  date is honored verbatim — a deliberate "move to a new day and row" is respected.

This also governs `bulkScheduleMatchUps`, which delegates to
`addMatchUpScheduleItems` per matchUp, and the `daysChange` of `bulkRescheduleMatchUps`. The lower-level `addMatchUpScheduledDate`
primitive does **not** clear grid position; use `addMatchUpScheduleItems` (the path
TMX and integrations use) for date changes.

### Assigning a BYE preserves scheduling

A tournament director may schedule an entire event and then swap participants around,
placing byes temporarily or permanently. The engine therefore **never discards scheduling
on its own**: a matchUp that becomes a BYE keeps its court, courtOrder and times.

`assignDrawPositionBye` (and `setMatchUpStatus` with `matchUpStatus: 'BYE'`) accepts
`preserveScheduling`:

| value       | behaviour                                                                                                                                                                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `true`      | keep the placement                                                                                                                                                                                                                                                                                   |
| `false`     | release `allocatedCourts`, `courtId`, `venueId`, `courtAnnotation`, `courtOrder`, `timeOrder`, `scheduledDate`, `scheduledTime`, `timeModifiers` — on both `matchUp.schedule` and legacy `timeItems`. Actual-play timestamps (`startTime` / `stopTime` / `resumeTime` / `endTime`) are never touched |
| `undefined` | preserve — **except** on an operator position-action against a matchUp that already holds scheduling, which returns `MATCHUP_HAS_SCHEDULING`                                                                                                                                                         |

```ts
// an empty seat whose matchUp holds a court
const drawPosition = matchUp.drawPositions[0];
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { scheduledDate: '2026-06-02', courtId, venueId } });
engine.removeDrawPositionAssignment({ drawId, structureId, drawPosition });

engine.assignDrawPositionBye({ drawId, structureId, drawPosition, isPositionAction: true });
// → { error: MATCHUP_HAS_SCHEDULING } when that drawPosition's matchUp holds a court or a time

engine.assignDrawPositionBye({ drawId, structureId, drawPosition, preserveScheduling: false });
// → { success: true }, court released
```

The refusal is deliberately scoped to `isPositionAction` — the flag the engine's own
`positionActions` payload carries, i.e. an action an operator chose. Engine-internal callers
(`directLoser` while a score is being entered, `doubleExitAdvancement`, `positionSwap`, draw
generation, and this function's own BYE cascade) never receive it and take the preserving
default, so entering a score can never hard-fail because the draw happened to be scheduled.
An explicit `preserveScheduling: false` propagates through the cascade: one operator decision
covers every matchUp that BYE reaches.

The **BYE** that `positionActions` offers at a seat where this refusal would fire carries
`preserveScheduling: undefined` in its payload, a placeholder for the operator's answer: see
[A BYE at a Scheduled Seat](../policies/positionActions.md#a-bye-at-a-scheduled-seat).

### A BYE that holds a court is shown, not hidden

BYE matchUps are excluded from `competitionScheduleMatchUps` by default. Pass
**`courtByeMatchUps: true`** to include the ones holding a `courtId`, so they occupy a cell on
the schedule grid. `proConflicts` annotates them `CONFLICT_BYE_SCHEDULED` at `SCHEDULE_WARNING`
severity — a real double-booking or participant conflict on the same matchUp still outranks it.

This is what keeps a preserved placement honest. Before it, a byed matchUp kept its court and
disappeared from every schedule surface at once: the slot read as free, the next matchUp was
dropped onto it, and `proConflicts` reported a `courtDoubleBooking` naming a partner that had no
cell to click through to (production, 2026-08-22). Making the occupant visible — rather than
deleting the director's placement — is the fix.

Byes holding only a date/time occupy no cell and are not included; the WARNING tracks court
occupancy specifically.

### A produced exit holding a court is treated the same way

An exit the cascade produces — a `WALKOVER` or `DEFAULTED` stamped onto a side by an upstream double
exit, with nobody arriving to contest it — will never be played either, and its placement is
preserved for the same reason. It is shown the same way: `courtByeMatchUps: true`
includes a court-holding produced exit beside the byes, and `proConflicts` annotates it
`CONFLICT_EXIT_SCHEDULED` at `SCHEDULE_WARNING` — a code of its own, so a client can offer
"release" against a walkover and "re-seat" against a BYE. A walkover a director recorded between
two participants is not in this set: that is the director's own act.

### The mutation that preserved a placement says so

`setMatchUpStatus` returns, on success, a `warnings` array when the call left a BYE or a produced
exit holding a court or a time:

```ts
{
  success: true,
  warnings: [{ code: 'SCHEDULE_PRESERVED_ON_EXIT', matchUpIds: ['...', '...'] }],
}
```

The draw is right — the placement was preserved — but the client that just made the mutation is the
one that can offer "release these slots?", which maps to the same `preserveScheduling: false` the
operator's BYE action takes. The read-side flags above tell a scheduler view; the payload tells the
scorer. Only matchUps that became unplayable in that call are named, so a BYE reported when it was
placed is not repeated on every later score. `executionQueue` passes the field through unchanged.

---

## setMatchUpCalledAt

Sets or clears `matchUp.schedule.calledAt` — the ISO instant captured when a tournament director deliberately places a matchUp on the TMX active strip, signalling that it is imminent.

```ts
engine.setMatchUpCalledAt({
  matchUpId, // required
  drawId, // required
  calledAt: '2026-06-02T09:55:00Z', // ISO timestamp; `null` or `undefined` CLEARS the previous value
  disableNotice: false, // optional boolean
});
```

Called directly, `undefined` reads as **clear**. That differs deliberately from [`addMatchUpScheduleItems`](#calledat), where an omitted key must not wipe a call to court.

### A `calledAt` before the tournament starts is refused

Calling a match to court is a physical act at the venue, so it cannot happen before the venue opens. `addMatchUpScheduledDate` already refuses a `scheduledDate` outside the tournament's range; a `calledAt` predating `startDate` is the same class of impossibility and was previously accepted without complaint.

**The check needs a time zone to be correct.** `startDate` is a bare venue-local calendar day while `calledAt` is a UTC instant, and comparing them without a zone compares two different things. In Sydney (UTC+10) a 09:00 call on opening day is 23:00 UTC on the **previous** day, so a naive UTC-day comparison would reject a perfectly legitimate call — the opposite of the failure being fixed, and worse, because it blocks the running desk.

So the venue's zone resolves the instant to its real local day, via the same `localTimeZone` the rest of the venue time frame already depends on.

**Without a resolvable zone the guard weakens rather than guesses.** Many tournaments carry neither a `localTimeZone` nor a venue address, and there is then no exact answer to "which local day was that?" — only a bound. The furthest-ahead zone in use is UTC+14 (Kiritimati), so local midnight opening the tournament can be no earlier than `startDate 00:00 UTC − 14h`:

- an instant before that bound is before the start in **every** zone that exists, and is refused;
- an instant after it is opening day **somewhere**, and is admitted.

That is the most the check can soundly say without a zone. It is deliberately weaker than the zoned form — an evening-before call in New York is caught only when the tournament names its zone — because refusing a real call stops play, which is by far the worse of the two failures.

`endDate` is **not** guarded. A match called near midnight on the final day legitimately runs past it, and the last day's play routinely spills over; there is no equivalent impossibility on that side.

---

## Auto-captured `scoredTime`

`matchUp.schedule.scoredTime` is a first-class ISO-8601 timestamp that the engine
captures **automatically** the first time a matchUp becomes scored — that is, when
a score with value, a `winningSide`, or a completed `matchUpStatus` is applied via
`setMatchUpStatus`. No caller action is required.

Behavior:

- **Captured once.** The first scored mutation stamps the timestamp; later score
  corrections preserve the original value (it records when the result first
  entered the system, not the latest edit).
- **A TEAM dual decided by its lines** carries the `scoredTime` of its last
  scored line, and moves with it: a line scored after the dual is decided (a dead
  rubber) moves the dual's time on, and a line's score removed moves it back to the
  latest line remaining. A dual not yet decided keeps the time of its first score,
  its earliest scored line's, also when it was stored without a time; a line that
  leaves an unstamped dual's result unchanged gives it none. A result entered on
  the dual itself (a double walkover or double default, or COMPLETED with no
  winner) takes the time it is entered, and a dual decided by hand
  (`disableAutoCalc`) keeps its own. A correction never replaces a dual's time:
  a result entered on a dual that already holds one (COMPLETED with a winner,
  whether its lines decided it or not, or a result entered on the dual) keeps
  the time the dual holds.
- **Cleared on removal.** If the score is removed (the matchUp is reset to
  `TO_BE_PLAYED`), `scoredTime` is deleted, so a subsequent re-score gets a fresh
  stamp. A `schedule` left with no attribute is removed, never stored as `{}`.
- **Proxy for completion time.** It is a lightweight stand-in for "when did this
  match actually finish" when no explicit `END_TIME` time-item was recorded —
  useful for analytics on tournament-director behaviour (how promptly results are
  entered). An actual `endTime`, when present, supersedes it.
- **No legacy mirror.** Like `calledAt`, `scoredTime` is a CODES-native schedule
  attribute with no legacy time-item equivalent — it is always read from and
  written to `matchUp.schedule.scoredTime`.

This is engine-generated state, not an input: it is treated as read-only by
consumers and reflects the engine's own capture, not a value supplied by the
caller.

---

## `timeModifiers` are suppressed once a matchUp's start is settled

A `FOLLOWED_BY` or `AFTER_REST` / `NOT_BEFORE` annotation is a promise about **when a
matchUp may begin**. Once that question is settled the annotation is not merely
redundant — on a published order of play it is misinformation, telling a player and a
referee that a match is waiting on something that has already happened.

From **6.32.0**, hydration omits `schedule.timeModifiers` once either of two local
signals says the start is settled:

- **Called to court** — `schedule.calledAt` is present. A match that has been called
  _is_ on court; "followed by" is moot for it whatever else on that court did or did
  not finish.
- **Any score at all** — a single game is enough, and the partial case is the one that
  matters: that is the state a live match sits in for an hour while the annotation
  goes on claiming it has not begun. A completed status settles it too, walkovers
  included.

### Suppressed, never cleared

The stored value is untouched. That is what makes the behaviour reversible without a
rule of its own:

```ts
engine.addMatchUpScheduleItems({ matchUpId, drawId, schedule: { timeModifiers: ['FOLLOWED_BY'] } });

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1', matchUpStatus: 'IN_PROGRESS' });
engine.setMatchUpStatus({ matchUpId, drawId, outcome }); // any score
engine.findMatchUp({ matchUpId, inContext: true }).matchUp.schedule.timeModifiers; // undefined

// the score removed: the matchUp is to be played again
engine.setMatchUpStatus({ matchUpId, drawId, outcome: { matchUpStatus: 'TO_BE_PLAYED' } });
engine.findMatchUp({ matchUpId, inContext: true }).matchUp.schedule.timeModifiers; // ['FOLLOWED_BY']
```

Consequences worth knowing:

- **Read-side only.** The write path reads storage directly, so adding and removing
  modifiers still operates on the real value — a UI that renders annotation controls
  from a _hydrated_ matchUp will show none on a settled matchUp, which is intended.
- **Subscribers get it for free.** Score entry and `setMatchUpCalledAt` already emit
  notices, and subscribers receive matchUps through hydration, so no new notice type
  and no new mutation are involved.
- **Publishing inherits it.** Embargo and `scheduleVisibilityFilters` are applied to
  the hydrated schedule, downstream of this.
- **The record still carries the value.** A tournament record export will contain a
  `timeModifiers` entry that no longer displays anywhere. That is the price of not
  destroying an operator's stated intent.

---

## Readiness and rest queries

Two read-only queries answer, for **one** matchUp, what conflict reporting answers for a whole day.
Their payload shapes match the TMX client analyses they replace.

### getMatchUpReadiness

Can this placement happen at the time it is scheduled for? Anchored on the matchUp's own
`scheduledTime`; declines to evaluate when there is not one.

```ts
const { readiness } = tournamentEngine.getMatchUpReadiness({ matchUpId });
```

| parameter   | type              | notes                                                           |
| ----------- | ----------------- | --------------------------------------------------------------- |
| `matchUpId` | string            | **required**                                                    |
| `matchUps`  | HydratedMatchUp[] | optional; supply hydrated matchUps to avoid a second resolution |

Returns `{ readiness }`, either `{ evaluated: false, reason }` — `unknownMatchUp`, `bye`,
`completed`, `notScheduled`, `noTime`, `timeNotPromised` (a recorded time the schedule does not commit to) — or
`{ evaluated: true, findings }`. Each finding carries a
`kind` of `overlap`, `dependency`, `recovery` or `undetermined`, a `severity`, the participants and
matchUps involved, and a `notBefore` clock when the blocker can be projected. Findings are ordered
strongest-first.

A `dependency` finding also carries `readyAt`: the court-free `notBefore` plus the winner's
recovery, omitted when recovery is zero ("finishes ~15:30 → ready ~16:30"). An overlap is dated by when
the neighbour actually went on (`startTime`, then `scheduledTime`), and a neighbour nobody played (a
`WALKOVER` or `DOUBLE_WALKOVER`) projects no recovery window. The payload types are exported by name —
`ReadinessResult`, `ReadinessFinding` — so a consumer can type against them.

A TEAM dual follows the rule `getParticipantRest` follows: it puts no individual on court, its lines do.
An `overlap` or `recovery` finding for a line player names the lines they play and never the dual those
lines belong to. A squad member who plays no line, or whose dual has no lines assigned yet, gets no
finding from the dual, and a dual asked about gets no `overlap` or `recovery` for any individual, its
own lines included. A dual keeps its `dependency` findings on the duals that feed it, and a side whose
members are unknown still stands for itself by its own participantId.

### getParticipantRest

How long has each individual in this matchUp actually had off, and is it enough?

```ts
const { rest } = tournamentEngine.getParticipantRest({ matchUpId, asOf: new Date().toISOString() });
```

| parameter          | type              | notes                                                                      |
| ------------------ | ----------------- | -------------------------------------------------------------------------- |
| `matchUpId`        | string            | **required**                                                               |
| `asOf`             | ISO string        | **required** — the factory holds no clock; the caller supplies the instant |
| `scheduledDate`    | `YYYY-MM-DD`      | the day to measure; defaults to the matchUp's own                          |
| `timeZone`         | IANA zone         | defaults to the tournament's `localTimeZone`; DST-correct                  |
| `utcOffsetMinutes` | number            | fixed-offset fallback when no zone is available                            |
| `matchUps`         | HydratedMatchUp[] | optional; as above                                                         |

Returns `{ rest }`, either `{ evaluated: false, reason }` — `unknownMatchUp`, `bye`, `completed`,
`noParticipants`, `noAsOf` or `noDay` — or `{ evaluated: true, asOf, scheduledDate, rows }`, one row per individual, ordered
worst-first. Every row names the ladder rung its anchor came from, so an inferred figure never reads
as a measured one.

The result adds one `pendingUpstream` row per undecided side, built from the feeder that
decides it: `onCourt`, a projected `readyAt`, a `pending:<feederMatchUpId>` source and an all-zero
load, so a UI can show who is still to come. Both sides undecided gives two rows. `nameFor` returns a
doubles entrant's own name rather than the pair's. `RestResult` and `RestRow` are exported by name.

A TEAM dual adds no load and no rest of its own. An individual's `load` counts only the lines
(tieMatchUps) they played, and their rest runs only from those lines: the dual is never their previous
match. A squad member who played no line gets neither from the dual, and a dual whose result was
entered directly, with no line played, counts for no one. The one exception is a side whose members
are unknown, which stands for itself by its own participantId: that team participant is a row, and a
dual it played counts toward its load and rest as before.

`getParticipantRest` answers one matchUp. To answer many, which a schedule does once per card, use
`getParticipantsRest`; a single call is answered as a batch of one, so the two cannot disagree.

### getParticipantsRest

Participant rest for many matchUps in one call. `rests[i]` answers `requests[i]` exactly as
`getParticipantRest` answers that request alone.

```ts
const asOf = new Date().toISOString();
const { rests } = tournamentEngine.getParticipantsRest({
  requests: [
    { matchUpId, asOf },
    { matchUpId, asOf, scheduledDate: '2026-06-03' },
  ],
});
```

| parameter          | type                                    | notes                                                        |
| ------------------ | --------------------------------------- | ------------------------------------------------------------ |
| `requests`         | `{ matchUpId, asOf, scheduledDate? }[]` | **required**; each request carries its own instant and day   |
| `timeZone`         | IANA zone                               | defaults to the tournament's `localTimeZone`; DST-correct    |
| `utcOffsetMinutes` | number                                  | fixed-offset fallback when no zone is available              |
| `matchUps`         | HydratedMatchUp[]                       | optional; resolved from the record once per call when absent |

Returns `{ rests }`, one `RestResult` per request, in request order. Results are aligned with the
requests rather than keyed by matchUpId, so one matchUp asked about on two days gets two answers. A
request with no `matchUpId` refuses the whole call with `MISSING_MATCHUP_ID` and
`context.requestIndex`. There is no implicit "every matchUp": the caller names what it wants, because
different cards need different days and instants (a past day is measured as of that day, today as of now).

Why a batch: everything that does not depend on which matchUp is asked about is built once per call.
Each matchUp's times are normalized once (rather than once per answer), the timing rules and daily
limits are read once, and the day's begun matchUps are grouped by individual once per distinct
`(scheduledDate, asOf)`. Asking about every matchUp of a 63-matchUp draw costs 189 zoned conversions
batched against 6,048 asked one by one; the gap grows with the size of the draw.

Rest counts up, so a result describes its `asOf` and nothing later: a caller repainting rest on a timer
asks again with the new instant rather than keeping an earlier answer.

## Event playing days

An event plays on a calendar day when the day lies in the tournament's range and in the event's range, is one
of the tournament's `activeDates` (else one of its `weekdays`), and is one of the event's `activeDates` (else one
of its `weekdays`). `setEventDates` writes the event's range, `activeDates` and `weekdays`;
`setTournamentDates` writes the tournament's.

- `activeDates` win over `weekdays` at both levels when both are set.
- An empty array means **unset**, never "no days".
- The weekday is that of the calendar day, read in UTC, so no time zone moves it.
- An event range that does not intersect the tournament range (a stale range, left behind when the tournament
  moved) is **ignored**, and the tournament range applies. `getEventInconsistencies` reports such an event as
  `EVENT_DATES_OUTSIDE_TOURNAMENT` (a warning).

When a day is not a playing day, the first rule that fails is the `reason`:

| reason                     | the day                                            |
| -------------------------- | -------------------------------------------------- |
| `INVALID_DATE`             | is not a `YYYY-MM-DD` calendar day                 |
| `OUTSIDE_TOURNAMENT_DATES` | lies outside the tournament's `startDate..endDate` |
| `OUTSIDE_EVENT_DATES`      | lies outside the event's `startDate..endDate`      |
| `TOURNAMENT_INACTIVE_DATE` | is not one of the tournament's `activeDates`       |
| `TOURNAMENT_WEEKDAY`       | falls on a weekday the tournament does not play    |
| `EVENT_INACTIVE_DATE`      | is not one of the event's `activeDates`            |
| `EVENT_WEEKDAY`            | falls on a weekday the event does not play         |

`getRounds({ scheduleDate })` excludes the rounds of events that do not play on `scheduleDate`, and each round
of an event whose own dates narrow the tournament's carries that event's `playingDates`.
`tournamentInfo.eventInfo` (`getTournamentInfo`), `getEventData`'s `eventInfo` and `getAllEventData` carry
`playingDates` under the same condition, so an unconstrained event adds nothing to a public payload.

### getEventPlayingDates

An event's playing days, enumerated over the tournament range. `constrained` is `true` when the event's own
range, `activeDates` or `weekdays` narrow the days the tournament plays.

```ts
const { playingDates, constrained } = tournamentEngine.getEventPlayingDates({
  eventId, // required
});
// weekdays: ['SAT', 'SUN'] on a Fri 13 .. Mon 16 tournament
// → { playingDates: ['2026-11-14', '2026-11-15'], constrained: true }
```

### getEventDateIssues

The scheduled matchUps whose event does not play on their scheduled day. A matchUp's day is its
`scheduledDate`, else the date part of its `scheduledTime`. It is derived each time it is asked, so a misplaced
matchUp stays reported whoever placed it and whenever the event's dates changed.

```ts
const { eventDateIssues } = competitionEngine.getEventDateIssues({
  scheduledDate: '2026-06-02', // optional - only matchUps scheduled on this day
  matchUpIds: [matchUpId], // optional - only these matchUps
  eventIds: [eventId], // optional - only these events' matchUps
});
// [{ matchUpId, eventId, tournamentId, scheduledDate, reason }]
```

---

## Related Documentation

- **[Scheduling Overview](../concepts/scheduling-overview.mdx)** - Core scheduling concepts
- **[Automated Scheduling](../concepts/automated-scheduling.md)** - Algorithm details and Garman formula
- **[Pro Scheduling](../concepts/pro-scheduling.md)** - Grid scheduling for professional tournaments
- **[Scheduling Profile](../concepts/scheduling-profile.mdx)** - Multi-day scheduling profiles
- **[Scheduling Conflicts](../concepts/scheduling-conflicts.mdx)** - Conflict detection and resolution
- **[Scheduling Policy](../policies/scheduling.md)** - Policy configuration
- **[Venues and Courts](../concepts/venues-courts.md)** - Venue setup and court availability
- **[Time Items](../concepts/timeItems.md)** - How schedules are stored
