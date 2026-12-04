---
name: scheduling-and-conflicts
description: Schedule competition-factory matchUps by hand (addMatchUpScheduleItems) or automatically (scheduleMatchUps), then check the result for player conflicts with getParticipants scheduleAnalysis and scheduleItems, and for rest with getParticipantRest. Use when assigning dates, times and courts, building an order of play, explaining why a schedule write was refused (ANACHRONISM), or showing which players are scheduled too close together or have not rested enough.
---

# Scheduling and conflict checks

A matchUp's schedule is a set of items (`scheduledDate`, `scheduledTime`, `courtId`, `venueId`, `courtOrder`,
`startTime`, `endTime` …) written with `addMatchUpScheduleItems`. The automatic schedulers write the same items. Conflict
and rest checks are queries over what is written: nothing is checked unless you ask.

## Write a schedule by hand

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
  venueIds: [venueId],
  tournamentRecord,
} = mocksEngine.generateTournamentRecord({
  startDate: '2026-06-01',
  endDate: '2026-06-03',
  drawProfiles: [{ drawSize: 8, idPrefix: 'm' }],
  venueProfiles: [{ courtsCount: 4 }],
  setState: true,
});
const courtId = tournamentRecord.venues?.[0]?.courts?.[0]?.courtId ?? '';

const written = tournamentEngine.addMatchUpScheduleItems({
  schedule: { scheduledDate: '2026-06-01', scheduledTime: '09:00', venueId, courtId },
  matchUpId: 'm-1-1',
  drawId,
});
assert.ok(written.success);

// a matchUp is never placed at or before a matchUp it depends on: the final cannot precede its semifinal
tournamentEngine.addMatchUpScheduleItems({
  schedule: { scheduledDate: '2026-06-01', scheduledTime: '13:00' },
  matchUpId: 'm-2-1',
  drawId,
});
const early = tournamentEngine.addMatchUpScheduleItems({
  schedule: { scheduledDate: '2026-06-01', scheduledTime: '08:30' },
  matchUpId: 'm-2-1',
  drawId,
});
assert.equal(early.error?.code, 'ANACHRONISM'); // refused, and the 13:00 time stands
```

A date the event does not play on is written with an `EVENT_DATE_INACTIVE` warning, never refused. A schedule-locked
matchUp is skipped by the schedulers. Times are local wall-clock times of the tournament's `localTimeZone`.

## Schedule automatically

`scheduleMatchUps` places a list of matchUps on one date across the venues' courts, using average match times and
recovery from the scheduling policy (or the call). It reports what it placed and what found no time:

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({
  startDate: '2026-06-01',
  endDate: '2026-06-03',
  drawProfiles: [{ drawSize: 16 }],
  venueProfiles: [{ courtsCount: 4, startTime: '08:00', endTime: '20:00' }],
  setState: true,
});

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1, 2] } });
const result = tournamentEngine.scheduleMatchUps({
  matchUpIds: matchUps.map((matchUp) => matchUp.matchUpId),
  scheduleDate: '2026-06-01',
});
assert.ok(result.success && 'scheduledMatchUpIds' in result);
assert.equal(result.scheduledMatchUpIds?.length, 12); // eight first-round matchUps, then four second-round
assert.deepEqual(result.noTimeMatchUpIds ?? [], []);
```

For whole-tournament plans (rounds mapped to dates and venues) use a
[scheduling profile](https://courthive.github.io/competition-factory/docs/concepts/scheduling-profile) with
`scheduleProfileRounds`; for a grid of fixed court slots use
[pro scheduling](https://courthive.github.io/competition-factory/docs/concepts/pro-scheduling) (`proAutoSchedule`,
`proConflicts`).

## Check players for conflicts

`getParticipants({ withMatchUps: true, scheduleAnalysis: true })` compares each player's scheduled matchUps,
including the ones they will play only if they win (`potential: true`), against the average and recovery minutes
for each format. Add `withScheduleItems: true` to get each player's timeline.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  startDate: '2026-06-01',
  drawProfiles: [{ drawSize: 8, idPrefix: 'm' }],
  setState: true,
});
const at = (matchUpId: string, scheduledTime: string) =>
  tournamentEngine.addMatchUpScheduleItems({
    drawId,
    matchUpId,
    schedule: { scheduledDate: '2026-06-01', scheduledTime },
  });
at('m-1-1', '09:00');
at('m-2-1', '10:00'); // its winner's next match, an hour later: not enough for a 90-minute match and its recovery

const { participants = [], participantIdsWithConflicts = [] } = tournamentEngine.getParticipants({
  withScheduleItems: true,
  scheduleAnalysis: true,
  withMatchUps: true,
});
assert.equal(participantIdsWithConflicts.length, 2); // both players of m-1-1

const player = participants.find((participant) => participant.participantId === participantIdsWithConflicts[0]);
assert.deepEqual(player?.scheduleConflicts, [{ priorScheduledMatchUpId: 'm-1-1', matchUpIdWithConflict: 'm-2-1' }]);
const next = player?.scheduleItems?.find((item) => item.matchUpId === 'm-2-1');
assert.equal(next?.potential, true); // they play it only if they win m-1-1
assert.equal(next?.scheduleConflict, 'm-1-1');

// a fixed threshold instead of the policy's minutes
const strict = tournamentEngine.getParticipants({
  scheduleAnalysis: { scheduledMinutesDifference: 30 },
  withMatchUps: true,
});
assert.equal(strict.participantIdsWithConflicts?.length, 0);
```

In a TEAM event a player's matchUps are the lines they play; a line with its own date or time is judged at that time,
otherwise at its dual's.

## Check rest before a matchUp

`getParticipantRest({ matchUpId, asOf })` measures how long each player of a matchUp has actually had off, from their
last finished match, against the recovery their formats require. The factory holds no clock: pass the instant.
`getParticipantsRest({ requests })` answers many matchUps in one call.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine, tools } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  startDate: '2026-06-01',
  drawProfiles: [{ drawSize: 4, idPrefix: 'm' }],
  setState: true,
});
const outcome = { score: { sets: tools.scoring.parseScoreString('6-1 6-1') }, winningSide: 1 as const };
tournamentEngine.setMatchUpStatus({
  schedule: { scheduledDate: '2026-06-01', startTime: '09:00', endTime: '10:15' },
  matchUpId: 'm-1-1',
  outcome,
  drawId,
});
tournamentEngine.setMatchUpStatus({ drawId, matchUpId: 'm-1-2', outcome });

const { rest } = tournamentEngine.getParticipantRest({
  asOf: '2026-06-01T11:00:00Z',
  scheduledDate: '2026-06-01', // the day to measure; defaults to the matchUp's own scheduledDate
  matchUpId: 'm-2-1',
  timeZone: 'UTC',
});
assert.ok(rest?.evaluated);
const resting = rest.rows.find((row) => row.fromMatchUpId === 'm-1-1');
assert.equal(resting?.status, 'resting');
assert.equal(resting?.restMinutes, 45); // finished at 10:15, asked at 11:00
assert.equal(resting?.readyAt, '11:15'); // after the 60 minutes of recovery
```

Rows come worst-first; each names where its figure came from (`source`: a recorded `endTime`, or an estimate), so an
inferred time never reads as a measured one.

## Further reading

- [Scheduling overview](https://courthive.github.io/competition-factory/docs/concepts/scheduling-overview)
- [Conflict reporting](https://courthive.github.io/competition-factory/docs/concepts/scheduling-conflicts)
- [Scheduling policy: average and recovery times](https://courthive.github.io/competition-factory/docs/policies/scheduling)
- [Automated scheduling](https://courthive.github.io/competition-factory/docs/concepts/automated-scheduling)
- [Schedule governor](https://courthive.github.io/competition-factory/docs/governors/schedule-governor)
