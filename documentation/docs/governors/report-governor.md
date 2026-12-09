---
title: Report Governor
---

```ts
import { reportGovernor } from 'competition-factory';
```

The **reportGovernor** provides analytics and reporting functions that generate statistical summaries of tournaments, participants, structures, and venues. These methods are useful for dashboards, analytics pages, and tournament management reports.

## Unified Reporting API

The reporting engine provides a unified interface for generating reports in a consistent `{ reportId, columns, rows, summary }` shape. This allows consumers to render any report as a table, export to PDF/CSV/JSON, or publish as data without knowing the internal structure of each report.

Three infrastructure methods power the unified API:

- [`getAvailableReports`](#getavailablereports) — discover which reports are computable for a tournament
- [`buildReportContext`](#buildreportcontext) — build the data several reports share, once, for `generateReport`
- [`generateReport`](#generatereport) — generate any registered report by ID

The individual report methods ([`getParticipantStats`](#getparticipantstats), [`getEntryStatusReports`](#getentrystatusreports), [`getStructureReports`](#getstructurereports), [`getVenuesReport`](#getvenuesreport)) continue to work as before and return their original shapes. The unified API wraps them.

---

## getAvailableReports

Returns a list of all registered reports with metadata indicating whether each is computable given the current tournament data.

**Parameters:**

```ts
{
  tournamentRecord: Tournament;
}
```

**Returns:**

```ts
{
  availableReports: Array<{
    reportId: string; // Unique report identifier (e.g., 'entries.entryStatus')
    name: string; // Human-readable name
    description: string; // What the report shows
    category: string; // Grouping: 'Entries' | 'Draws' | 'MatchUps' | 'Participants' | 'Scheduling' | 'Audit'
    source?: 'factory' | 'server'; // Where data comes from (default: 'factory')
    computableNow: boolean; // Whether the tournament has sufficient data
  }>;
}
```

**Examples:**

```ts
const { availableReports } = tournamentEngine.getAvailableReports();

// Show only computable reports
const ready = availableReports.filter((r) => r.computableNow);
console.log(`${ready.length} reports available`);

ready.forEach((r) => {
  console.log(`[${r.category}] ${r.name} — ${r.description}`);
});

// Group by category
const byCategory = Object.groupBy(ready, (r) => r.category);
```

**Registered Reports:**

| Report ID                        | Name                      | Category     | Requires            |
| -------------------------------- | ------------------------- | ------------ | ------------------- |
| `entries.entryStatus`            | Entry Status Report       | Entries      | Events              |
| `structure.drawReport`           | Draw Structure Report     | Draws        | Events              |
| `matchUp.results`                | Match Results             | MatchUps     | Completed draws     |
| `matchUp.statusSummary`          | MatchUp Status Summary    | MatchUps     | Completed draws     |
| `matchUp.competitiveness`        | Match Competitiveness     | MatchUps     | Completed draws     |
| `participant.results`            | Participant Results       | Participants | Completed draws     |
| `participant.seedingPerformance` | Seeding Performance       | Participants | Seeded participants |
| `participant.teamStats`          | Team Statistics           | Participants | Team participants   |
| `venue.utilization`              | Venue Utilization         | Scheduling   | Venues              |
| `scheduling.callTimingVariance`  | Call Timing Variance      | Scheduling   | Venues              |
| `participant.recoveryTime`       | Participant Recovery Time | Scheduling   | Scheduled matchUps  |
| `participant.experience`         | Participant Experience    | Participants | Scheduled matchUps  |
| `audit.mutationLog`              | Mutation Log              | Audit        | Server audit trail  |
| `audit.drawRevisions`            | Draw Revision History     | Audit        | Server audit trail  |
| `audit.schedulingChurn`          | Scheduling Churn          | Audit        | Server audit trail  |
| `audit.positionChanges`          | Position Changes          | Audit        | Server audit trail  |

Reports with `source: 'server'` require data from the server audit trail and cannot be generated from the tournament record alone.

"Scheduled matchUps" means at least one matchUp carries a `scheduledTime`, `startTime`, or `calledAt`. Without one of those anchors every matchUp is undatable and the two timeline reports would return zero rows, so `computableNow` is `false` rather than producing an empty table.

---

## buildReportContext

Builds, once, the data several reports share: the record's participantMap, its hydrated matchUps and its venues. Pass the context to [`generateReport`](#generatereport) when generating several reports in a row (a reports tab, a batch export) so that each report reads it instead of building its own. A report is the same with or without a context.

A context reflects the record **as it was when it was built**. Build a new one after any mutation: a context built before a score was entered still carries the old score. `generateReport` refuses a context built from a different tournament.

**Parameters:**

```ts
{
  tournamentRecord: Tournament;
}
```

**Returns:**

```ts
{
  tournamentRecord: Tournament;
  participantMap: Record<string, any>;  // Hydrated with scales, events, seeding, draws
  matchUps: HydratedMatchUp[];
  venues: Venue[];
}
```

**Examples:**

```ts
const context = tournamentEngine.buildReportContext();

// every report the tab shows, generated from one context
const { availableReports } = tournamentEngine.getAvailableReports();
const reports = availableReports
  .filter(({ computableNow, source }) => computableNow && source !== 'server')
  .map(({ reportId }) => tournamentEngine.generateReport({ reportId, context }));

// after a mutation the context is stale: build a new one before the next batch
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 });
tournamentEngine.setMatchUpStatus({ matchUpId, drawId, outcome });
const freshContext = tournamentEngine.buildReportContext();
```

Which reports read the context, and what from it:

| Report                           | Reads from the context                             |
| -------------------------------- | -------------------------------------------------- |
| `entries.entryStatus`            | `participantMap`, `matchUps` (singles and doubles) |
| `matchUp.results`                | `matchUps`                                         |
| `matchUp.statusSummary`          | `matchUps`                                         |
| `participant.results`            | `participantMap`, `matchUps` (singles and doubles) |
| `participant.seedingPerformance` | `participantMap`                                   |
| `participant.teamStats`          | `matchUps`                                         |
| `scheduling.callTimingVariance`  | `matchUps`                                         |
| `participant.recoveryTime`       | `participantMap`, `matchUps`                       |
| `participant.experience`         | `participantMap`, `matchUps`                       |

`structure.drawReport`, `matchUp.competitiveness` and `venue.utilization` build their own data either way (`venue.utilization` reads matchUps with recovery times, which the context's matchUps do not carry).

---

## generateReport

Generates a report by ID, returning a unified shape with columns and rows suitable for table rendering, PDF export, or data serialization.

**Parameters:**

```ts
{
  tournamentRecord: Tournament;
  reportId: string;               // One of the registered report IDs
  parameters?: Record<string, any>; // Optional report-specific parameters
  context?: ReportContext;        // Optional: from buildReportContext, built since the last mutation
}
```

**Returns:**

```ts
{
  reportId: string;
  generatedAt: string;            // ISO timestamp
  parameters?: Record<string, any>;
  columns: Array<{
    key: string;                  // Field name in row data
    title: string;                // Display header
    type?: 'string' | 'number' | 'boolean' | 'date';
    width?: number;
  }>;
  rows: Record<string, any>[];   // Array of row objects keyed by column.key
  summary?: Record<string, any>; // Optional aggregate data
}
```

**Examples:**

```ts
// Generate a specific report
const result = tournamentEngine.generateReport({
  reportId: 'entries.entryStatus',
});

console.log(result.columns); // [{ key: 'participantName', title: 'Participant', type: 'string' }, ...]
console.log(result.rows.length); // 32

// Render as a table
result.columns.forEach((col) => process.stdout.write(col.title.padEnd(20)));
result.rows.forEach((row) => {
  result.columns.forEach((col) => process.stdout.write(String(row[col.key]).padEnd(20)));
});

// Export as CSV
const header = result.columns.map((c) => c.title).join(',');
const csv = [header, ...result.rows.map((row) => result.columns.map((c) => String(row[c.key] ?? '')).join(','))].join(
  '\n',
);

// Export as JSON
const json = JSON.stringify(result, null, 2);

// Rows may include extra fields (e.g., participantId) not in columns — useful for lookups
// Only column keys should be rendered in UI; extra fields are for CSV/JSON export

// Several reports in a row: build the shared data once (see buildReportContext)
const context = tournamentEngine.buildReportContext();
const results = tournamentEngine.generateReport({ reportId: 'matchUp.results', context });
const entries = tournamentEngine.generateReport({ reportId: 'entries.entryStatus', context });
```

A `context` changes how long a batch of reports takes, never what a report says. It reflects the record when it was built, so build a new one after any mutation; a context whose `tournamentRecord.tournamentId` is not the tournament being reported on is refused with `INVALID_VALUES`.

**Report-specific parameters:**

Most reports take no parameters. The two timeline reports — [Participant Recovery Time](#participant-recovery-time-report) and [Participant Experience](#participant-experience-report) — accept these:

```ts
{
  timeZone?: string;            // IANA zone, e.g. 'America/New_York' — preferred
  utcOffsetMinutes?: number;    // venue offset from UTC (local = UTC + offset); default 0
  policyDefinitions?: PolicyDefinitions;  // evaluate against a policy not attached to the record
  asOfMs?: number;              // ignore matchUps starting after this instant
}
```

:::warning Prefer `timeZone` over `utcOffsetMinutes`
`utcOffsetMinutes` is the offset at **one** moment. Applied to a tournament that spans a daylight-saving transition it is wrong by an hour on the far side of it — silently, in a report whose entire subject is minutes. A participant finishing 22:00 and starting 08:00 across a spring-forward actually rested **nine** hours; a fixed offset reports ten.

Supplying an IANA `timeZone` resolves the offset per instant instead. `utcOffsetMinutes` remains the fallback when no zone is given, so existing callers are unaffected. A zone that is not a valid IANA zone is refused with `INVALID_TIME_ZONE` rather than throwing.
:::

`policyDefinitions` answers "what would this tournament look like under a _different_ scheduling policy" without mutating the record. It follows the usual precedence — a supplied policy wins over the one attached to the tournament.

**Row identifiers not present in `columns`:**

Several reports emit ids that are deliberately absent from `columns`. Consumers hide them, but they are what lets a table resolve the participant behind a displayed name — to open a participant card — or navigate from a row to its matchUp, and they survive to CSV/JSON export.

| Report                          | Identifier fields                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `structure.drawReport`          | `winningParticipantId`                                                                                              |
| `matchUp.results`               | `side1ParticipantId`, `side2ParticipantId`, `winningParticipantId`, `eventId`, `drawId`, `structureId`, `matchUpId` |
| `matchUp.competitiveness`       | `side1ParticipantId`, `side2ParticipantId`, `eventId`, `drawId`, `structureId`, `matchUpId`                         |
| `scheduling.callTimingVariance` | `side1ParticipantId`, `side2ParticipantId`, `eventId`, `drawId`, `structureId`, `matchUpId`                         |
| `participant.teamStats`         | `participantId`                                                                                                     |
| `participant.recoveryTime`      | `participantId`, `eventId`, `drawId`, `structureId`, `matchUpId`                                                    |
| `participant.experience`        | `participantId`                                                                                                     |

A doubles side yields its **PAIR** id; a consumer hydrates individuals from that, so a partner can still be opened individually. `structure.drawReport` is the exception — it resolves to the **individual the row actually names**, because the report is person-oriented throughout and its winner column already shows only the first individual of a pair. An id resolving to the PAIR would disagree with the name displayed beside it.

Where no value can be determined — an undecided structure winner, a side with no participant — the field is an empty string rather than a guess.

**Error handling:**

```ts
// Unknown report ID
const unknown = tournamentEngine.generateReport({ reportId: 'nonexistent' });
// { error: INVALID_VALUES, context: { reportId: 'nonexistent' } }

// Server-sourced report (audit.*)
const serverSourced = tournamentEngine.generateReport({ reportId: 'audit.mutationLog' });
// { error: INVALID_VALUES, context: { reportId: 'audit.mutationLog' } }
// Server-sourced reports must be fetched from the audit worker, not from generateReport

// A context built from another tournament
const otherContext = { ...tournamentEngine.buildReportContext(), tournamentRecord: { tournamentId: 'other-id' } };
const mismatched = tournamentEngine.generateReport({ reportId: 'matchUp.results', context: otherContext });
// { error: INVALID_VALUES, context: { tournamentId: 'current-id', contextTournamentId: 'other-id' } }
```

---

## Call Timing Variance Report

`reportId: 'scheduling.callTimingVariance'` — for every matchUp that carries both a planned `scheduledTime` and an actual `calledAt` (the timestamp stamped when a matchUp is called to court via the schedule "Now" strip), reports the signed variance in minutes.

- **Positive variance** = the match was called **late** (running behind schedule).
- **Negative variance** = the match was called **early**.

Rows are sorted most-recent day first (`scheduledDate` descending), then most-recently called (`calledAt` descending) within each day, so the latest activity surfaces at the top. This quantifies how far behind an event is running — useful for operations that reliably run late and want to measure the drift.

**Parameters:**

```ts
{
  utcOffsetMinutes?: number; // Venue offset from UTC (local = UTC + offset). Default 0.
}
```

`calledAt` is stored as a UTC ISO timestamp while `scheduledTime` is a wall-clock `"HH:mm"`. Supply `utcOffsetMinutes` (e.g. `-300` for US Eastern Standard Time) so absolute variance is accurate; omit it to treat both in the same frame (the relative ordering of variances is unaffected by the offset). TMX passes the operator's browser offset automatically, which matches the venue timezone when the tournament is run on-site.

**Columns:** `eventName`, `drawName`, `roundName`, `matchUp`, `venueName`, `courtName`, `scheduledDate`, `scheduledTime`, `calledAt`, `varianceMinutes`.

`scheduledTime` and `calledAt` display as bare clock times (`HH:mm`); `calledAt` is prefixed with its date only when the call fell on a different calendar day than `scheduledDate`. Each row also carries `calledAtIso` (the full UTC timestamp) for lossless export.

**Summary:**

```ts
{
  matchUpsWithCallData: number; // rows in the report
  scheduledButUncalled: number; // scheduled matchUps that were never called to court
  averageVarianceMinutes: number;
  medianVarianceMinutes: number;
  maxVarianceMinutes: number; // worst late
  minVarianceMinutes: number; // earliest call
  calledLateCount: number;
  calledLatePercentage: number;
  utcOffsetMinutes: number; // echo of the parameter used
}
```

**Example:**

```ts
const result = tournamentEngine.generateReport({
  reportId: 'scheduling.callTimingVariance',
  parameters: { utcOffsetMinutes: -300 }, // US Eastern Standard Time
});

console.log(`${result.summary.calledLatePercentage}% of matches called late`);
console.log(`Worst delay: ${result.summary.maxVarianceMinutes} min`);
result.rows.slice(0, 5).forEach((r) => {
  console.log(`${r.matchUp} on ${r.courtName}: ${r.varianceMinutes >= 0 ? '+' : ''}${r.varianceMinutes} min`);
});
```

The report is listed (`computableNow: true`) whenever the tournament has venues; rows populate once matchUps are called to court. Until then the report is empty and `summary.scheduledButUncalled` reflects scheduled matchUps still awaiting a call.

---

## Participant Recovery Time Report

`reportId: 'participant.recoveryTime'` — one row per **individual participant per matchUp played**, across every day of the tournament.

The live schedule Inspector scopes its rest analysis to a single calendar day by design, which makes overnight turnaround invisible — and the overnight rule carries the largest figure in the rulebook. Spanning days is the point of this report.

**Columns:**

| Key                        | Title          | Meaning                                             |
| -------------------------- | -------------- | --------------------------------------------------- |
| `participantName`          | Participant    | The individual, not the entry                       |
| `scheduledDate`            | Date           | Venue-local date                                    |
| `matchNumber`              | #              | Ordinal within that participant's day               |
| `eventName` / `roundName`  | Event / Round  | Where the matchUp sits                              |
| `startTime` / `finishTime` | Start / Finish | Venue-local wall clock                              |
| `durationMinutes`          | On Court       | Time on court                                       |
| `durationSource`           | Duration From  | Which rung produced `durationMinutes`               |
| `recoveryReceived`         | Recovery       | Minutes since the previous matchUp **the same day** |
| `recoveryRequired`         | Required       | What the policy required after that matchUp         |
| `recoveryDeficit`          | Deficit        | `required - received`, floored at 0                 |
| `overnightReceived`        | Overnight      | Minutes since the **previous day's** last finish    |
| `overnightRequired`        | Overnight Req  | Overnight minimum for the participant's category    |
| `waitMinutes`              | Wait           | Planned `scheduledTime` → actual `calledAt`         |
| `finishSource`             | Finish From    | Which rung produced `finishTime`                    |

**Same-day and cross-day gaps are scoped separately.** A same-day gap is measured against `recoveryMinutes`; a cross-day gap against `overnightMinutes`. Measuring one against the other would manufacture a huge surplus or deficit on every first matchUp of the day.

Recovery is a property of the matchUp just **completed** — the scheduler reads it the same way. When a participant crosses singles ↔ doubles, the previous matchUp's `typeChangeRecoveryMinutes` applies instead, which is generally the larger figure.

**Provenance: an inferred number must never read as a measured one.**

`finishSource`, strongest rung first:

| Value           | Derived from                                       |
| --------------- | -------------------------------------------------- |
| `endTime`       | An explicit end time                               |
| `scoredTime`    | When a score was first entered                     |
| `startTime`     | Start + the policy's `averageMinutes` (projection) |
| `calledAt`      | Call to court + `averageMinutes` (projection)      |
| `scheduledTime` | Planned time + `averageMinutes` (projection)       |

`scoredTime` carries the load in practice rather than `endTime`: clients write an end time only on an explicit operator action, while the factory auto-captures `scoredTime` on the first meaningful score. A late-entered score pushes the anchor _after_ the true finish, so recovery is understated — the conservative direction, reporting a player as less rested rather than more. `scoredTime` is bounded to twelve hours past the start; beyond that it is treated as a later correction rather than a finish, and the ladder falls through to a projection.

`durationSource`:

| Value        | Derived from                                                  |
| ------------ | ------------------------------------------------------------- |
| `measured`   | Start → end                                                   |
| `scoredTime` | Start → score entry                                           |
| `calledAt`   | Call to court → score entry                                   |
| `estimated`  | The policy's `averageMinutes` — **not an observation at all** |

**Which matchUps count.** Walkovers, double walkovers, and cancellations are excluded — charging a participant full recovery and estimated court time for a matchUp they never played would corrupt every figure downstream. A default is included only when it carries a score, because a default with a score was played up to the point of the default and one without is a no-show; nothing else in the record distinguishes them.

Rows are sorted worst experience first — largest deficit, then longest wait — because an operator opening this report is looking for who was treated worst, not for row one.

**Summary:**

```ts
{
  appearances: number;                  // rows, i.e. individual-matchUp pairs
  participants: number;
  shortRecoveryCount: number;           // rows with a deficit above zero
  worstRecoveryDeficit: number;
  estimatedDurationCount: number;
  estimatedDurationPercentage: number;  // how much of this report is prediction
  utcOffsetMinutes: number;
  timeZone?: string;
}
```

`estimatedDurationPercentage` is not decoration. Without it, an average built mostly from estimates reads as a finding.

**Example:**

```ts
// the report reads played matchUps with times: here the played round 1 matchUp is given its times
// (with none, result.error is MISSING_MATCHUPS, and result.info 'No played matchUps with resolvable times')
const [played] = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { drawIds: [drawId], matchUpStatuses: [COMPLETED] },
}).matchUps;
tournamentEngine.addMatchUpScheduleItems({
  drawId,
  matchUpId: played.matchUpId,
  schedule: { scheduledDate: '2026-06-01', scheduledTime: '09:00', startTime: '09:00', endTime: '10:30' },
});

const result = tournamentEngine.generateReport({
  reportId: 'participant.recoveryTime',
  parameters: { timeZone: 'America/New_York' },
});

console.log(`${result.summary.shortRecoveryCount} short rests`);
console.log(`${result.summary.estimatedDurationPercentage}% of durations are estimates`);

result.rows.slice(0, 5).forEach((r) => {
  console.log(`${r.participantName} ${r.scheduledDate}: got ${r.recoveryReceived}, needed ${r.recoveryRequired}`);
});
```

---

## Participant Experience Report

`reportId: 'participant.experience'` — one row per **individual participant**, rolled up across the whole tournament. Built on the same timeline core as the recovery report, so the two can never disagree.

**Columns:**

| Key                    | Title         | Meaning                                                    |
| ---------------------- | ------------- | ---------------------------------------------------------- |
| `participantName`      | Participant   |                                                            |
| `daysPlayed`           | Days          | Distinct days played                                       |
| `matchesPlayed`        | Matches       |                                                            |
| `busiestDayMatches`    | Busiest Day   | Most matchUps in a single day                              |
| `courtMinutes`         | On Court      | Total time on court                                        |
| `estimatedPct`         | Estimated %   | Share of this participant's durations that are projections |
| `shortRecoveryCount`   | Short Rests   | Same-day gaps below requirement                            |
| `worstRecoveryDeficit` | Worst Deficit |                                                            |
| `shortOvernightCount`  | Short Nights  | Nights below the overnight minimum                         |
| `worstOvernight`       | Worst Night   | Shortest overnight turnaround received                     |
| `meanWaitMinutes`      | Mean Wait     | Undefined rather than zero when nothing was called         |
| `maxWaitMinutes`       | Max Wait      |                                                            |
| `longestDayMinutes`    | Longest Day   | First **expected** time → last finish                      |

`longestDayMinutes` is anchored to when the participant was first _expected_, not when they first played. Being told 09:00 and first walking on at 20:00 is eleven hours of the experience that a first-start anchor erases.

Wait is reported as mean and max rather than a standard deviation: a participant consistently called 15 minutes late had a predictable tournament and one swinging −30/+180 had a chaotic one at the same mean, and operators read minutes rather than sigma.

:::info Deliberately not a composite score
There is no weighted "experience index". One would invent an authority the data does not have and launder estimated durations into a single confident number. These are sortable counts; the operator decides what "worst" means. If a band is ever wanted, derive it from `worstRecoveryDeficit` alone — the one quantity with a rulebook behind it.
:::

**Summary:**

```ts
{
  participants: number;
  appearances: number;
  participantsWithShortRecovery: number;
  participantsWithShortOvernight: number;
  estimatedDurationPercentage: number;
  utcOffsetMinutes: number;
  timeZone?: string;
}
```

**Example:**

```ts
// the report reads played matchUps with times: here the played round 1 matchUp is given its times
// (with none, result.error is MISSING_MATCHUPS, and result.info 'No played matchUps with resolvable times')
const [played] = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { drawIds: [drawId], matchUpStatuses: [COMPLETED] },
}).matchUps;
tournamentEngine.addMatchUpScheduleItems({
  drawId,
  matchUpId: played.matchUpId,
  schedule: { scheduledDate: '2026-06-01', scheduledTime: '09:00', startTime: '09:00', endTime: '10:30' },
});

const result = tournamentEngine.generateReport({
  reportId: 'participant.experience',
  parameters: { timeZone: 'America/New_York' },
});

console.log(`${result.summary.participantsWithShortOvernight} participants had a short night`);

// Who had the hardest tournament
const worst = [...result.rows].sort((a, b) => b.worstRecoveryDeficit - a.worstRecoveryDeficit)[0];
console.log(`${worst.participantName}: ${worst.matchesPlayed} matches over ${worst.daysPlayed} days`);
```

:::tip Overnight requires a configured rule
`overnightRequired`, `shortOvernightCount`, and `worstOvernight` depend on `defaultTimes.overnightTimes` in the scheduling policy. Where no rule is configured for a participant's category — adult play carries no equivalent to the junior twelve-hour rule — the requirement is absent and nothing is flagged. Absent means **"no rule configured"**, which a consumer must report rather than substituting a figure of its own. See [Scheduling Policy](/docs/policies/scheduling#overnight-recovery).
:::

---

## getParticipantStats

Generates comprehensive statistics for team participants, including match outcomes, competitive profiles, and win/loss ratios across various scoring dimensions (sets, games, points, tiebreaks).

**Purpose:** Analyze team performance with detailed win/loss statistics and competitive metrics. Particularly useful for team events to understand performance patterns and competitive balance.

**When to Use:**

- Building team statistics dashboards
- Analyzing team performance across tournaments
- Comparing head-to-head team records
- Generating post-tournament analytics reports
- Evaluating competitive balance in team competitions

**Parameters:**

```ts
{
  tournamentRecord: Tournament;           // Required tournament record
  matchUps?: HydratedMatchUp[];          // Optional - filter to specific matchUps
  teamParticipantId?: string;            // Optional - focus on specific team
  opponentParticipantId?: string;        // Optional - head-to-head comparison
  withIndividualStats?: boolean;         // Include individual player stats within teams
  withCompetitiveProfiles?: boolean;     // Include competitive profile analysis
  withScaleValues?: boolean;             // Include rating/ranking scale values
  tallyPolicy?: any;                     // Custom tally calculation policy
}
```

**Returns:**

```ts
{
  success: boolean;
  relevantMatchUps: HydratedMatchUp[];   // MatchUps analyzed
  participatingTeamsCount?: number;      // Total teams in analysis - only when no teamParticipantId is given
  teamStats?: StatCounters;              // Stats for specified team - only when teamParticipantId is given
  opponentStats?: StatCounters;          // Stats for specified opponent - only with teamParticipantId and opponentParticipantId
  allParticipantStats?: StatCounters[];  // Stats for all participants
}

// StatCounters structure
type StatCounters = {
  participantId: string;
  participantName: string;
  competitorIds: string[];               // IDs of competitors in team

  // Win/loss tallies at different levels: [won, lost]
  matchUps: Tally;
  sets: Tally;
  games: Tally;
  points: Tally;
  tiebreaks: Tally;

  // Ratios (won / (won + lost))
  matchUpsRatio?: number;                // Match win percentage
  setsRatio?: number;                    // Set win percentage
  gamesRatio?: number;                   // Game win percentage
  pointsRatio?: number;                  // Point win percentage
  tiebreaksRatio?: number;               // Tiebreak win percentage

  // Competitive profile
  competitiveness?: {
    decisive: Tally;                     // Dominant wins/losses
    routine: Tally;                      // Normal competitive matches
    competitive: Tally;                  // Very close matches
  };                                     // each Tally is [won, lost]
  competitiveRatio?: number;             // % of competitive matches
  decisiveRatio?: number;                // % of decisive matches
  routineRatio?: number;                 // % of routine matches

  // Match status breakdown
  matchUpStatuses: { [status: string]: number }; // Count by status

  // Rankings (if multiple participants)
  matchUpsRank?: number;
  setsRank?: number;
  gamesRank?: number;
  pointsRank?: number;
  tiebreaksRank?: number;
};

type Tally = [number, number];           // [won, lost]
```

**Examples:**

```ts
import { mocksEngine, tournamentEngine } from 'competition-factory';

// a TEAM event of 8 teams, every matchUp completed
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 8, eventType: TEAM }],
  completeAllMatchUps: true,
});
tournamentEngine.setState(tournamentRecord);
const [team1, team2] = tournamentEngine
  .getParticipants({ participantFilters: { participantTypes: [TEAM] } })
  .participants.map(({ participantId }) => participantId);

// Get statistics for all teams
const result = tournamentEngine.getParticipantStats({
  withScaleValues: true,
});

console.log(result.participatingTeamsCount); // 8
console.log(result.allParticipantStats.length); // 8
result.allParticipantStats.forEach((stats) => {
  console.log(`${stats.participantName}: ${stats.matchUps[0]}W-${stats.matchUps[1]}L`);
  console.log(`  Match Win %: ${(stats.matchUpsRatio * 100).toFixed(1)}%`);
  console.log(`  Sets: ${stats.sets[0]}W-${stats.sets[1]}L`);
  console.log(`  Games: ${stats.games[0]}W-${stats.games[1]}L`);
});

// Get statistics for specific team
const teamResult = tournamentEngine.getParticipantStats({
  teamParticipantId: team1,
  withIndividualStats: true,
});

console.log(teamResult.teamStats.participantName);
console.log(teamResult.teamStats.matchUps); // [won, lost], e.g. [5, 2]
console.log(teamResult.teamStats.competitiveness);
// {
//   decisive: [2, 1],
//   routine: [2, 1],
//   competitive: [1, 0]
// }

// Head-to-head comparison
const headToHead = tournamentEngine.getParticipantStats({
  teamParticipantId: team1,
  opponentParticipantId: team2,
});

console.log(headToHead.allParticipantStats.length); // 2
console.log(headToHead.teamStats); // Stats for team1
console.log(headToHead.opponentStats); // Stats for team2
console.log(headToHead.relevantMatchUps); // Only matchUps between these teams

// Filter to specific matchUps (TEAM matchUps are skipped; pass their SINGLES/DOUBLES tieMatchUps)
const tieMatchUps = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { matchUpTypes: ['SINGLES', 'DOUBLES'] },
}).matchUps;

const filtered = tournamentEngine.getParticipantStats({
  matchUps: tieMatchUps.slice(0, 5), // First 5 tieMatchUps only
});
```

**Notes:**

- Primarily designed for team events: TEAM matchUps themselves are skipped, and the tallies come from their SINGLES and DOUBLES tieMatchUps
- Automatically filters to TEAM_PARTICIPANT types if no specific IDs provided
- Competitive profiles categorize matches as decisive, routine, or competitive based on score patterns
- Ratios are calculated as won / (won + lost) (0.0 to 1.0)
- Rankings are calculated when analyzing multiple participants
- Individual stats include player-level statistics within team matchUps
- Requires completed matchUps with scores for accurate statistics
- Returns error if no matchUps are provided or available

---

## getEntryStatusReports

Generates detailed reports about participant entry statuses across all events and draws in a tournament. Shows how participants entered draws (direct acceptance, qualifying, wildcard, etc.) and their current status.

**Purpose:** Track participant entries, withdrawals, and seeding across all tournament events and draws. Essential for tournament administration and entry list management.

**When to Use:**

- Generating entry list reports for tournament staff
- Tracking wildcards, qualifiers, and direct acceptances
- Monitoring withdrawals and their impact
- Auditing draw composition and entry methods
- Analyzing seeding distribution across stages
- Reporting on WTN/UTR ratings at entry time

**Parameters:**

```ts
{
  tournamentRecord: Tournament; // Required tournament record
}
```

**Returns:**

```ts
{
  // one row per event: counts and percentages for each structure-selected entry status
  entryStatusReports: Array<{
    tournamentId: string;
    eventId: string;
    [key: `${string}_count`]: number | undefined; // e.g. DIRECT_ACCEPTANCE_count, WILDCARD_count
    [key: `${string}_pct`]: number | undefined;   // e.g. DIRECT_ACCEPTANCE_pct
    withoutStatus_count?: number;         // only when the event has entries without a status
  }>;

  // one row per participant per draw entry (doubles: one row per individual)
  participantEntryReports: Array<{
    participantId: string;
    participantType?: string;
    tournamentId: string;
    eventId: string;
    eventType?: string;
    drawId: string;
    entryStatus?: string;                 // e.g., DIRECT_ACCEPTANCE, QUALIFIER, WILDCARD
    entryStage?: string;                  // MAIN or QUALIFYING
    mainSeeding?: number | string;        // seedValue, else seedNumber, in the main draw
    qualifyingSeeding?: number | string;  // seedValue, else seedNumber, in qualifying
    ranking?: unknown;                    // Event-specific ranking
    wtnRating?: number | string;          // WTN rating for the event type
    confidence?: number | string;         // WTN confidence
    timeStamp?: string;                   // WTN scaleDate
    personId?: string;
    personOtherId?: UnifiedPersonID;      // first of person.personOtherIds
    tennisId?: string;
  }>;

  // one row per event
  eventReports: Array<{
    tournamentId: string;
    eventId: string;
    entries: Array<{ participantId; entryStatus; entryStage; drawId; mainSeeding?; qualifyingSeeding? }>;
    entryStatuses: {                      // Count and percentage by status
      [status: string]: {
        count: number;
        pct: number;                      // Percentage of the entries that carry a status
      };
    };
    withoutStatusCount: number;           // entries without a status, counted apart
  }>;

  withDrawnParticipantIds: string[];      // participants whose entry status is WITHDRAWN

  tournamentEntryReport: {
    tournamentId: string;
    eventsCount: number;
    drawDefinitionsCount: number;
    individualParticipantsCount: number;
    nonParticipatingEntriesCount: number;
    nonParticipatingParticipantIds: string[]; // individuals in no SINGLES/DOUBLES matchUp
  };
}
```

**Examples:**

```ts
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);

const reports = tournamentEngine.getEntryStatusReports();

// Event-level summary
reports.eventReports.forEach((eventReport) => {
  console.log(`${eventReport.eventId}:`);
  console.log(`  Entries: ${eventReport.entries.length}`);
  console.log(`  Entry Status Breakdown:`);

  Object.entries(eventReport.entryStatuses).forEach(([status, stats]) => {
    console.log(`    ${status}: ${stats.count} (${stats.pct}%)`);
  });
});

// Participant-level detail
const participantEntries = reports.participantEntryReports.filter((entry) => entry.participantId === participantId);

participantEntries.forEach((entry) => {
  console.log(`Event: ${entry.eventType}`);
  console.log(`  Entry Status: ${entry.entryStatus}`);
  console.log(`  Stage: ${entry.entryStage}`);
  console.log(`  Seeding: ${entry.mainSeeding || 'Unseeded'}`);
  console.log(`  WTN: ${entry.wtnRating || 'N/A'}`);
});

// Entry status counts by event
const statusReport = reports.entryStatusReports.find((report) => report.eventId === eventId);
console.log(`Wildcards in event: ${statusReport?.WILDCARD_count || 0}`);

// Check withdrawal impact
console.log(`Total withdrawals across tournament: ${reports.withDrawnParticipantIds.length}`);
```

To export reports as CSV:

```ts
const { entryStatusReports, participantEntryReports } = tournamentEngine.getEntryStatusReports();
const entryStatusCSV = tools.JSON2CSV(entryStatusReports);
const personEntryCSV = tools.JSON2CSV(participantEntryReports);
```

**Notes:**

- Only includes participants who were actually placed in draws (non-team events)
- Entry statuses include: DIRECT_ACCEPTANCE, QUALIFIER, WILDCARD, LUCKY_LOSER, ALTERNATE, WITHDRAWN, etc.
- WTN (World Tennis Number) values included if available on participants
- Seeding reported separately for main draw and qualifying
- Percentages calculated per event, of the entries that carry a status
- Withdrawn participants tracked separately
- Includes event rankings if available
- Confidence levels (LOW, MEDIUM, HIGH) for WTN ratings when present

---

## getStructureReports

Generates comprehensive reports about draw structures including size, format, participant details, seeding basis, and draw manipulations (e.g., position replacements, withdrawals).

**Purpose:** Analyze draw structures for tournament reporting, auditing, and administration. Provides detailed breakdowns of each draw structure including participant composition, seeding, and any manual interventions.

**When to Use:**

- Generating tournament summary reports
- Auditing draw integrity and manipulations
- Analyzing seeding basis and methodology
- Tracking flight assignments in multi-flight events
- Reporting on draw composition by rating bands
- Documenting structure-level extensions and metadata
- Monitoring draw deletions and regenerations

**Parameters:**

```ts
{
  tournamentRecord: Tournament;           // Required tournament record
  extensionProfiles?: Array<{             // Optional custom extension extraction
    name: string;                         // Extension name
    label?: string;                       // Display label
    accessor?: string;                    // Path to nested value
  }>;
  firstFlightOnly?: boolean;              // Only report first flight in multi-flight events
  firstStageSequenceOnly?: boolean;       // Only report first stage sequence (default: true)
}
```

**Returns:**

```ts
{
  // one row per event
  eventStructureReports: Array<{
    eventId: string;
    tournamentId: string;
    seedingBasis?: string; // JSON representation of seeding methodology
    generatedDrawsCount: number; // Number of draws generated
    drawDeletionsCount: number; // Number of times draws were deleted
    totalPositionManipulations: number; // Sum of all manual interventions
    maxPositionManipulations: number; // Highest manipulation count in any draw
  }>;

  // one row per reported structure
  structureReports: Array<{
    // Custom columns (if extensionProfiles provided), read from the tournament's extensions
    [extensionLabel: string]: unknown;

    // Identification
    tournamentId: string;
    eventId: string;
    drawId: string;
    structureId: string;

    // Event and structure details
    eventType?: string; // SINGLES, DOUBLES, TEAM
    category?: string; // the event category's subType
    categoryName?: string;
    ageCategoryCode?: string;
    flightNumber?: number;
    drawType?: string; // SINGLE_ELIMINATION, ROUND_ROBIN, etc.
    stage?: string; // MAIN, QUALIFYING, CONSOLATION, PLAY_OFF
    seedingBasis?: string; // Seeding methodology, as JSON

    // Winner (MAIN and PLAY_OFF structures with a decided final)
    winningPersonId?: string;
    winningPersonOtherId?: UnifiedPersonID;
    winningPersonTennisId?: string;
    winningPersonWTNrating?: number | string;
    winningPersonWTNconfidence?: number | string;
    winningPerson2Id?: string; // second individual of a winning pair
    winningPerson2OtherId?: UnifiedPersonID;
    winningPerson2TennisId?: string;
    winningPerson2WTNrating?: number | string;
    winningPerson2WTNconfidence?: number | string;
    winningTeamId?: string; // team structures

    // Manipulations
    positionManipulations: number; // Count of position actions in this structure

    // Ratings and format
    avgWTN: number; // Average WTN rating of the draw's participants
    avgConfidence: number;
    pctNoRating: number;
    matchUpFormat?: string; // e.g., "SET3-S:6/TB7"
    pctInitialMatchUpFormat: number; // % of the draw's matchUps played in matchUpFormat
    matchUpsCount: number;
    drawTieFormatName?: string; // Team events
    drawTieFormatDesc?: string;
    tieFormatName?: string | false; // the structure's own tieFormat, when it differs from the draw's
    tieFormatDesc?: string | false;
  }>;

  // the position actions taken in each MAIN structure that has any
  flightReports: Array<{
    eventName?: string;
    drawName?: string;
    actions: string[]; // e.g. ["LUCKY_LOSER: 5", "WITHDRAW_PARTICIPANT: 12/14"]
  }>;
}
```

**Examples:**

```ts
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);

// Basic structure report
const reports = tournamentEngine.getStructureReports();

// Event-level summary
reports.eventStructureReports.forEach((eventReport) => {
  console.log(`Event: ${eventReport.eventId}`);
  console.log(`  Generated Draws: ${eventReport.generatedDrawsCount}`);
  console.log(`  Total Manipulations: ${eventReport.totalPositionManipulations}`);
  console.log(`  Draw Deletions: ${eventReport.drawDeletionsCount}`);
});

// Structure-level details
reports.structureReports.forEach((structure) => {
  console.log(`${structure.drawId} - ${structure.stage}:`);
  console.log(`  Draw Type: ${structure.drawType}`);
  console.log(`  MatchUps: ${structure.matchUpsCount}`);
  console.log(`  Avg WTN: ${structure.avgWTN || 'N/A'}`);
  console.log(`  Format: ${structure.matchUpFormat}`);
  console.log(`  Manipulations: ${structure.positionManipulations}`);
});

// With custom extension extraction (tournament extensions, added as columns on every row)
const withExtensions = tournamentEngine.getStructureReports({
  extensionProfiles: [
    { name: 'customMetadata', label: 'metadata', accessor: 'some.nested.path' },
    { name: 'drawProfile', label: 'profile' },
  ],
});

withExtensions.structureReports.forEach((structure) => {
  console.log(structure.metadata); // Custom extension data
  console.log(structure.profile); // Another extension
});

// stageSequence 1 structures only
const firstStageOnly = tournamentEngine.getStructureReports({
  firstStageSequenceOnly: true, // default behavior
});

// Include later stage sequences too
const allStages = tournamentEngine.getStructureReports({
  firstStageSequenceOnly: false,
});

// Multi-flight event reporting
const firstFlights = tournamentEngine.getStructureReports({
  firstFlightOnly: true,
});

firstFlights.flightReports.forEach((flight) => {
  console.log(`${flight.eventName} - ${flight.drawName}: ${flight.actions.join(', ')}`);
});
```

To export report as CSV:

```ts
const { structureReports } = tournamentEngine.getStructureReports();
const csv = tools.JSON2CSV(structureReports);
```

**Notes:**

- `firstStageSequenceOnly: true` (default) keeps only `stageSequence` 1 structures; QUALIFYING, MAIN, CONSOLATION and PLAY_OFF are all reported
- Flight numbers extracted from FLIGHT_PROFILE extension if present
- Seeding basis tracked from ADD_SCALE_ITEMS timeItems
- Position manipulations include: withdrawals, alternates, lucky losers, seeding changes
- WTN ratings averaged across participants when available
- Tie format descriptions generated for team events with collection definitions
- Custom extensions can be extracted using extensionProfiles accessor patterns
- Reports include only structures that have been generated (excludes planned but not created)

**Identifying the winner:**

`structureReports` identifies a winner by `winningPersonId` — a **person** id — alongside `winningTeamId` for team structures. A person id cannot be passed to `getParticipants`, so it does not on its own answer "which participant is this".

The wrapped `structure.drawReport` row therefore also carries `winningParticipantId`, resolved from whichever of the two is present, and it is what a consumer should use to open a participant card:

```ts
const result = tournamentEngine.generateReport({ reportId: 'structure.drawReport' });

const row = result.rows[0];
if (row.winningParticipantId) {
  const { participants } = tournamentEngine.getParticipants({
    participantFilters: { participantIds: [row.winningParticipantId] },
  });
}
```

It resolves to the **individual the row names**, not to the pair — see the identifier table under [`generateReport`](#generatereport) — and is an empty string when no winner has been decided, rather than a guess.

---

## getVenuesReport

Generates utilization reports for venues showing court availability, scheduled matchUps, and percentage utilization across specified dates.

**Purpose:** Analyze venue and court utilization to optimize scheduling, identify capacity issues, and report on facility usage across tournament dates.

**When to Use:**

- Monitoring real-time venue utilization during scheduling
- Generating post-tournament facility usage reports
- Identifying over/under-utilized venues and dates
- Optimizing schedule distribution across venues
- Planning future tournament capacity requirements
- Reporting to venue management on court usage

**Parameters:**

```ts
{
  tournamentRecords: TournamentRecords;   // Required - can be multiple tournaments
  tournamentId?: string;                  // Optional - filter to specific tournament
  venueIds?: string[];                    // Optional - filter to specific venues
  dates?: string[];                       // Optional - filter to specific dates (YYYY-MM-DD)
  ignoreDisabled?: boolean;               // Exclude disabled courts (default: true)
}
```

**Returns:**

```ts
{
  venuesReport: Array<{
    venueId: string;
    venueName: string;
    venueReport: {
      [date: string]: {
        // One entry per date
        availableCourts: number; // Courts with availability on this date
        availableMinutes: number; // Total minutes available across all courts
        scheduledMinutes: number; // Total minutes with scheduled matchUps
        scheduledMatchUpsCount: number; // Number of matchUps scheduled
        percentUtilization: string; // Percentage (scheduledMinutes/availableMinutes)
      };
    };
  }>;
}
```

**Examples:**

```ts
import { competitionEngine } from 'competition-factory';

competitionEngine.setState(tournamentRecord);

// Report for all venues across all dates (tournamentRecords: the engine passes the records in its state)
const result = competitionEngine.getVenuesReport();

result.venuesReport.forEach((venue) => {
  console.log(`${venue.venueName}:`);

  Object.entries(venue.venueReport).forEach(([date, stats]) => {
    console.log(`  ${date}:`);
    console.log(`    Courts Available: ${stats.availableCourts}`);
    console.log(`    Total Available: ${stats.availableMinutes} minutes`);
    console.log(`    Scheduled: ${stats.scheduledMinutes} minutes (${stats.scheduledMatchUpsCount} matches)`);
    console.log(`    Utilization: ${stats.percentUtilization}%`);
  });
});

// Output:
// National Tennis Center:
//   2026-06-15:
//     Courts Available: 8
//     Total Available: 3840 minutes
//     Scheduled: 2400 minutes (32 matches)
//     Utilization: 62.50%
//   2026-06-16:
//     Courts Available: 8
//     Total Available: 3840 minutes
//     Scheduled: 3600 minutes (48 matches)
//     Utilization: 93.75%

// Filter to specific venue
const byVenue = competitionEngine.getVenuesReport({
  venueIds: [venueId],
});

// Filter to specific dates
const byDate = competitionEngine.getVenuesReport({
  dates: ['2026-06-01', '2026-06-02'],
});

// Filter to specific tournament
const byTournament = competitionEngine.getVenuesReport({
  tournamentId,
});

// Include disabled courts
const withDisabled = competitionEngine.getVenuesReport({
  ignoreDisabled: false,
});

// Check for over-utilization (>100%)
result.venuesReport.forEach((venue) => {
  Object.entries(venue.venueReport).forEach(([date, stats]) => {
    const utilization = parseFloat(stats.percentUtilization);
    if (utilization > 100) {
      console.warn(`⚠️  ${venue.venueName} on ${date}: ${utilization}% utilized (OVER-SCHEDULED)`);
    } else if (utilization > 90) {
      console.warn(`⚠️  ${venue.venueName} on ${date}: ${utilization}% utilized (Near capacity)`);
    }
  });
});

// Find under-utilized venues
result.venuesReport.forEach((venue) => {
  Object.entries(venue.venueReport).forEach(([date, stats]) => {
    const utilization = parseFloat(stats.percentUtilization);
    if (utilization < 50 && stats.availableCourts > 0) {
      console.log(
        `💡 ${venue.venueName} on ${date}: Only ${utilization}% utilized (${stats.availableCourts} courts available)`,
      );
    }
  });
});
```

**Notes:**

- Utilization percentage can exceed 100% if matchUps overlap or run past available time slots
- Available minutes calculated from court dateAvailability timeSlots
- Scheduled minutes calculated using averageMinutes from matchUp schedules
- Recovery times are not included: scheduled minutes use each matchUp's `averageMinutes` only, and this is not configurable
- Only courts with availability on specified dates are counted in availableCourts
- Disabled courts excluded by default (set `ignoreDisabled: false` to include)
- Supports multi-tournament reporting (competition-level)
- Dates must be in ISO format (YYYY-MM-DD)
- If no dates specified, reports on all dates found in court availability
- If no venueIds specified, reports on all venues with the tournament(s)
- Useful for identifying scheduling bottlenecks and optimization opportunities

---
