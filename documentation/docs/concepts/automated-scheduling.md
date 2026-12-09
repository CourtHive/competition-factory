---
title: Automated Scheduling
---

## Overview

Automated scheduling uses the Garman formula to efficiently assign match start times while respecting court availability, player recovery requirements, and daily match limits. The system processes matches in intelligent blocks to maximize court utilization and minimize scheduling conflicts.

## Basic Usage

Once the `schedulingProfile`, `matchUpFormatTiming` and `dailyLimits` have been defined, automated assignment of **scheduleTimes** to `matchUps` is straightforward.

```ts
engine.scheduleProfileRounds({
  scheduleDates: [startDate], // optional array of dates to be scheduled
  periodLength: 30, // optional - scheduling block size in minutes (default: 30)
});
```

## Period Length: Scheduling Block Size

The `periodLength` parameter (default: 30 minutes) defines the granularity of time blocks used by the Garman scheduling algorithm. This is a critical parameter that affects how matches are grouped and scheduled.

### What Period Length Does

**Time Block Granularity**: Divides the available court time into uniform blocks. For example:

- `periodLength: 30` creates blocks at 9:00, 9:30, 10:00, 10:30, etc.
- `periodLength: 15` creates blocks at 9:00, 9:15, 9:30, 9:45, 10:00, etc.

**Match Grouping**: Matches are grouped by their duration relative to period length:

- Matches with similar durations (when divided by periodLength) are scheduled together in blocks
- Example: With `periodLength: 30`, a 90-minute match (90/30 = 3 blocks) and an 85-minute match (rounded to 3 blocks) can be scheduled in the same time slot across different courts

**Resource Optimization**:

- Smaller period lengths (15 minutes) provide finer control but more complexity
- Larger period lengths (60 minutes) are simpler but may waste court time
- Standard 30 minutes balances efficiency and precision

### Choosing the Right Period Length

**Use 15-minute blocks when:**

- Short format matches (fast4, no-ad, match tiebreaks)
- Very limited court availability requiring maximum efficiency
- Professional tournaments with tight TV scheduling windows

**Use 30-minute blocks when (RECOMMENDED):**

- Standard tournament formats (best of 3 sets)
- Typical club or regional tournaments
- Good balance of scheduling precision and algorithm performance

**Use 60-minute blocks when:**

- Long format matches (best of 5 sets)
- Championship events with extended match durations
- Fewer courts and matches, less need for fine-grained optimization

### Where the period comes from

A call's `periodLength` always wins. Without one, the scheduling policy's `defaultPeriodLength` is used
([Scheduling policy](../policies/scheduling.md#defaultperiodlength)), and in a scheduling profile a round may state its own
`periodLength`, which beats the policy's. `scheduleProfileRounds` plans rounds of different periods in stages, each on its
own grid ([The scheduling pipeline § 4](./scheduling-pipeline.md#4-the-timed-pipeline-scheduleprofilerounds)). With nothing
stated, the defaults are as before.

### Examples

```ts
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1).map((m) => m.matchUpId);

// Fast4 tournament - use 15-minute blocks for short matches
engine.scheduleMatchUps({
  scheduleDate: startDate,
  matchUpIds,
  periodLength: 15, // Finer granularity for 30-40 minute matches
  averageMatchUpMinutes: 35,
});

// Standard club tournament - use default 30-minute blocks
engine.scheduleProfileRounds({
  periodLength: 30, // Most common - good for 60-90 minute matches
});

// Championship event - use 60-minute blocks
engine.scheduleMatchUps({
  scheduleDate: startDate,
  matchUpIds,
  periodLength: 60, // Coarser blocks for 2-3 hour matches
  averageMatchUpMinutes: 150,
});
```

### Impact on Scheduling Results

**Efficiency**: Smaller period lengths can achieve ~5-10% better court utilization in tournaments with mixed match durations

**Performance**: Larger period lengths reduce algorithm complexity:

- 15 minutes: More computational work, detailed optimization
- 30 minutes: Optimal balance for most scenarios
- 60 minutes: Faster processing, acceptable for homogeneous schedules

**Precision**: Period length affects start time precision:

- 15 minutes: Matches can start at :00, :15, :30, :45
- 30 minutes: Matches can start at :00, :30
- 60 minutes: Matches can start at :00 only

### Pseudocode

The highest level auto-scheduling method is `engine.scheduleProfileRounds`.

1. Validate and filter `schedulingProfile` dates by specified `scheduleDates`
2. Construct [`matchUpDependencies`](../governors/query-governor.md#getmatchupdependencies) to ensure matchUps are scheduled before their dependents
3. Get an array of **inContext** `matchUps` for all relevant `tournamentRecords`
4. Retrieve `matchUpDailyLimits` and `personRequests`
5. Sort `scheduleDates` and for each iterate through all venues
6. Construct hash tables of `matchUpNotBeforeTimes` and `matchUpPotentialParticipantIds`
7. Ensure `rounds` specified for `scheduleDate` are sorted as specified
8. Generate ordered array of `matchUpIds` derived from specified `rounds`
9. Build up a mapping of `matchUpIds` to `recoveryMinutes` so that `matchUps` with equivalent `averageMatchUpMinutes`

   can be block scheduled while still considering varying `recoveryMinutes`

10. Group ordered `matchUpIds` by **averageMatchUpMinutes|periodLength**
11. Loop through groups of `matchUpIds` ...
12. Calculate available scheduleTimes, considering court availability, already scheduled matchUps, and `remainingScheduleTimes` from previous iteration
13. Construct per-participant hash tables of `matchUps` played and `timeAfterRecovery`
    - A participant already placed in a `matchUp`'s sides is booked into it; a participant placed in a `matchUp` that
      feeds it directly (on this date or an earlier one) is only a potential booking, because a winner path and a loser
      path cannot both be taken. Potential bookings are checked against `matchUps` in other draws
    - Each booking keeps both its recovery end and its type-change recovery end (`SINGLES_DOUBLES` /
      `DOUBLES_SINGLES`); a `matchUp` of the other `matchUpType` must clear the type-change end, in either order
    - A recovery that would end after midnight ends the participant's day: nothing else is scheduled for them on
      that date
14. Filter out `matchUps` which are not appropriate for scheduling
15. Filter out `matchUps` which include participants who have reached daily limits (see
    [Daily Limits](../policies/scheduling.md#daily-limits) for how potential matchUps are counted)
16. Loop through available `scheduleTimes` and build up mapping of `matchUpIds` to `scheduleTimes`
    - Defer scheduling of matchUps where `timeAfterRecovery` has not been reached
    - Defer scheduling of matchUps where `personRequests` include `{ requestType: DO_NOT_SCHEDULE }` conflicts: a
      request conflicts when its window overlaps the `matchUp`'s projected window at all
17. Group `matchUpIds` by **eventId|drawId|structureId** and assign `scheduleTimes` to `matchUps`
18. Return array of `remainingScheduleTimes` from current iteration to seed next iteration of virtualCourtBookings
