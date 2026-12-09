---
title: Time Items
---

## Overview

**Time Items** are temporal records that capture attributes which change over time on any [CODES](/docs/data-standards#codes) document element. They provide a complete audit trail of changes, enabling historical reconstruction and duration calculations.

### Key Concepts

**Temporal Data**: Values that change over time with timestamps  
**Audit Trail**: Complete history of value changes  
**Hierarchical Types**: Dot-notation for organized categorization  
**Item Values**: Any JSON-serializable data  
**Date Tracking**: Both item date and creation timestamp

### Primary Use Cases

**Participant Data**:

- Rankings and ratings (with effective dates)
- Registration status changes
- Sign-in timestamps
- Payment status tracking
- Penalties and warnings

**MatchUp Play**:

- Start/stop/resume/end times

(A matchUp's court, venue, date, time and official are its first-class `schedule`, not time items: see
[MatchUp Time Items](#matchup-time-items).)

**Event Management**:

- External data retrieval timestamps
- Configuration changes
- Status transitions

## Time Item Structure

### Complete Type Definition

```typescript
type TimeItem = {
  itemType: string; // Hierarchical type using dot notation
  itemValue: any; // The actual data value
  itemDate: string; // ISO 8601 date when value is effective
  createdAt: string; // ISO 8601 timestamp when item was created
  itemSubTypes?: string[]; // Optional array of type fragments
};
```

### Property Descriptions

**itemType** (required)  
Hierarchical string using dot notation to categorize the time item. Enables matching on type fragments for internal operations.

Format: `CATEGORY.SUBCATEGORY.DETAIL`

Examples:

- `'SCALE.RANKING.SINGLES.WTN'` - WTN singles ranking
- `'SCHEDULE.TIME.START'` - Match start time
- `'RETRIEVAL.RANKING.SINGLES.U18'` - External data fetch timestamp

**itemValue** (required)  
The actual data being tracked. Can be any JSON-serializable value: number, string, boolean, object, array.

Examples:

- `13.20` - Rating value
- `'2024-06-15T14:30:00Z'` - Timestamp
- `{ courtId: 'court-5', venueName: 'Stadium' }` - Complex object

**itemDate** (required)  
ISO 8601 date string (`YYYY-MM-DD`) or datetime string indicating when the value becomes effective. For rankings/ratings, this is the effective date. For events, this is when the event occurred.

**createdAt** (required)  
ISO 8601 datetime string (`YYYY-MM-DDTHH:mm:ssZ`) indicating when the time item was created in the system. Auto-generated during creation.

**itemSubTypes** (optional)  
Array of strings providing additional type categorization. Used for organizing related items or adding metadata.

### Dot Notation Hierarchy

The factory uses dot notation in `itemType` to create a hierarchical structure that enables flexible querying and type matching:

#### Example itemTypes

**Scheduling** (the lifecycle of play, written as matchUp time items):

```ts
'SCHEDULE.DATE.END'; // Calendar day the match ended, written only when it crossed midnight (sparse)
'SCHEDULE.TIME.START'; // Actual start time
'SCHEDULE.TIME.STOP'; // Stop/interruption time
'SCHEDULE.TIME.RESUME'; // Resume after interruption
'SCHEDULE.TIME.END'; // Match completion time
```

A matchUp's placement is not a time item in 8.0: it is the first-class `matchUp.schedule` (`venueId`, `courtId`,
`courtOrder`, `scheduledDate`, `scheduledTime`, `allocatedCourts`, `official`, …). The placement types below are
read only from records written before 8.0, and a write of the attribute removes them:

```ts
'SCHEDULE.ASSIGNMENT.VENUE'; // now schedule.venueId
'SCHEDULE.ASSIGNMENT.COURT'; // now schedule.courtId
'SCHEDULE.ALLOCATION.COURTS'; // now schedule.allocatedCourts (team event court allocation)
'SCHEDULE.ASSIGNMENT.OFFICIAL'; // now schedule.official
'SCHEDULE.COURT.ORDER'; // now schedule.courtOrder
'SCHEDULE.DATE'; // now schedule.scheduledDate
'SCHEDULE.TIME.SCHEDULED'; // now schedule.scheduledTime
```

**Scale Items** (Rankings/Ratings):

```ts
'SCALE.RANKING.SINGLES.ATP'; // ATP singles ranking
'SCALE.RATING.SINGLES.WTN'; // WTN singles rating
'SCALE.SEEDING.SINGLES'; // Tournament seeding
```

**Data Retrieval**:

```ts
'RETRIEVAL.RANKING.SINGLES.U18'; // External ranking fetch timestamp
'RETRIEVAL.RATING.DOUBLES.WTA'; // External rating fetch timestamp
```

**Participant Status**:

```ts
'REGISTRATION.STATUS'; // Registration status change
'SIGNIN.TIMESTAMP'; // Check-in timestamp
'PAYMENT.STATUS'; // Payment status change
'PENALTY.ASSESSMENT'; // Penalty applied
```

## Factory Internal Usage

In most cases, time items are created and managed automatically by the Competition Factory engines. Understanding these patterns helps when integrating with the factory or debugging temporal data.

### Participant Time Items

Time items on participants track temporal attributes throughout the tournament lifecycle:

**Scale Items** - Rankings, ratings, and seedings:

```ts
// Automatically created when setting participant scale items
const scaleTimeItem = {
  itemType: 'SCALE.RATING.SINGLES.WTN',
  itemValue: 8.3,
  itemDate: '2024-06-15', // Effective date
  createdAt: '2024-06-10T09:00:00Z',
};
```

**See:** [Scale Items](./scaleItems.md) for complete scale item documentation.

**Registration & Status**:

```ts
// Registration status changes
const registrationTimeItem = {
  itemType: 'REGISTRATION.STATUS',
  itemValue: 'CONFIRMED',
  itemDate: '2024-06-01',
  createdAt: '2024-06-01T10:30:00Z',
};

// Check-in timestamp
const signInTimeItem = {
  itemType: 'SIGNIN.TIMESTAMP',
  itemValue: '2024-06-15T08:45:00Z',
  itemDate: '2024-06-15',
  createdAt: '2024-06-15T08:45:00Z',
};
```

### MatchUp Time Items

Time items on matchUps capture the lifecycle of play: start, stops, resumes and end.

**Court and Venue Assignments** are not time items: they are the matchUp's first-class `schedule`, and each write
replaces the previous value. No history of earlier courts is kept on the matchUp:

```ts
const [firstCourt, secondCourt] = venue.courts.map((court) => court.courtId);
const courtDayDate = startDate;

// Initial court assignment
tournamentEngine.assignMatchUpCourt({ drawId, matchUpId, courtId: firstCourt, courtDayDate });

// Court reassignment (e.g., due to rain)
tournamentEngine.assignMatchUpCourt({ drawId, matchUpId, courtId: secondCourt, courtDayDate });

const { matchUp: stored } = tournamentEngine.findMatchUp({ drawId, matchUpId });
expect(stored.schedule.courtId).toBe(secondCourt); // the last court only
expect(stored.timeItems ?? []).toEqual([]); // no assignment time items
```

**Match Timing**:

```ts
const lifecycleTimeItems = [
  // Actual start (may differ from the scheduled time, schedule.scheduledTime)
  {
    itemType: 'SCHEDULE.TIME.START',
    itemValue: '2024-06-15T14:05:00Z',
    itemDate: '2024-06-15',
    createdAt: '2024-06-15T14:05:00Z',
  },

  // Interruption (rain delay)
  {
    itemType: 'SCHEDULE.TIME.STOP',
    itemValue: '2024-06-15T14:45:00Z',
    itemDate: '2024-06-15',
    createdAt: '2024-06-15T14:45:00Z',
  },

  // Resume after delay
  {
    itemType: 'SCHEDULE.TIME.RESUME',
    itemValue: '2024-06-15T15:30:00Z',
    itemDate: '2024-06-15',
    createdAt: '2024-06-15T15:30:00Z',
  },

  // Match completion
  {
    itemType: 'SCHEDULE.TIME.END',
    itemValue: '2024-06-15T16:15:00Z',
    itemDate: '2024-06-15',
    createdAt: '2024-06-15T16:15:00Z',
  },
];
```

They are written by `addMatchUpStartTime`, `addMatchUpStopTime`, `addMatchUpResumeTime` and `addMatchUpEndTime`.

#### Matches that cross midnight

`START_TIME` / `STOP_TIME` / `RESUME_TIME` / `END_TIME` values are wall-clock times anchored to the matchUp's `scheduledDate`. When a match runs past midnight, its `END_TIME` (e.g. `'00:23'`) would otherwise sort _before_ the evening start on the same calendar day. Rather than encode a full timestamp in the time field, `addMatchUpEndTime` records the end's calendar day in a **sparse `SCHEDULE.DATE.END` time item** (`scheduledDate + 1`) and keeps `END_TIME` a bare `HH:MM` value:

```ts
// scheduledDate '2026-07-11', match started 21:00, ended 00:23 the next day
const crossMidnight = [
  { itemType: 'SCHEDULE.TIME.END', itemValue: '00:23', itemDate: '2026-07-11' },
  { itemType: 'SCHEDULE.DATE.END', itemValue: '2026-07-12', itemDate: '2026-07-11' },
];
```

`SCHEDULE.DATE.END` is **sparse** — absent when the match ended on `scheduledDate`, in which case the end day is simply the scheduledDate. It surfaces on the hydrated `matchUp.schedule.endDate`, and `matchUpDuration` uses it to anchor the end time to the correct day so cross-midnight durations compute as a positive span. `addMatchUpEndTime` only rolls the end forward when the resulting span is within a sanity cap (12 hours); a larger gap is treated as a genuine end-before-start error and rejected. `scheduledDate`/`scheduledTime` stay separate date/time attributes — no timestamp is fused into the time field.

**Duration Calculation Example**:

```ts
// Calculate match duration from time items
const startItem = matchUp.timeItems?.find((ti) => ti.itemType === 'SCHEDULE.TIME.START');
const stopItems = matchUp.timeItems?.filter((ti) => ti.itemType === 'SCHEDULE.TIME.STOP');
const resumeItems = matchUp.timeItems?.filter((ti) => ti.itemType === 'SCHEDULE.TIME.RESUME');
const endItem = matchUp.timeItems?.find((ti) => ti.itemType === 'SCHEDULE.TIME.END');

// Calculate total playing time excluding interruptions
let totalMinutes = 0;
// ... duration calculation logic
```

**Schedule Context Extraction**:

When matchUps are retrieved with context (`inContext: true`), the hydrated `matchUp.schedule` joins the first-class
placement with what is read from the lifecycle time items:

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  inContext: true,
});

// matchUps[0].schedule, e.g.:
// {
//   scheduledDate: '2024-06-15', // first-class placement
//   scheduledTime: '14:00',
//   courtId: 'court-5',
//   venueId: 'venue-1',
//   startTime: '2024-06-15T14:05:00Z', // from the lifecycle time items
//   endTime: '2024-06-15T16:15:00Z',
// }
```

### Event Time Items

Time items on events track data retrieval and configuration:

**External Data Retrieval Timestamps**:

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
{
  itemType: 'RETRIEVAL.RANKING.SINGLES.U18',
  itemValue: '2024-06-10T09:00:00Z',  // When data was fetched
  itemDate: '2024-06-10',
  createdAt: '2024-06-10T09:00:00Z'
}
```

This allows queries like "when were rankings last updated?" for display in client applications.

## Custom Use Cases

### Adding Time Items

Add time items to tournament elements for custom tracking:

**Add to Event**:

```ts
const timeItem = {
  itemType: 'RETRIEVAL.RANKING.SINGLES.U18',
  itemValue: new Date().toISOString(),
  itemDate: new Date().toISOString().split('T')[0],
  createdAt: new Date().toISOString(),
};

tournamentEngine.addTimeItem({
  eventId,
  timeItem,
});
```

**Add to Participant**:

```ts
const timeItem = {
  itemType: 'CUSTOM.CHECK_IN',
  itemValue: { location: 'Gate A', verified: true },
  itemDate: '2024-06-15',
  createdAt: new Date().toISOString(),
};

tournamentEngine.addTimeItem({
  participantId,
  timeItem,
});
```

**Add to Draw**:

`addTimeItem` writes to the element its params name: a participant (`participantId`), else a draw (`drawId`), else an
event (`eventId`), else the tournament. It takes no `matchUpId`: a call that passes one with a `drawId` writes to the
draw. No engine method attaches a custom time item to a single matchUp; a matchUp's time items are the lifecycle items
above.

```ts
const timeItem = {
  itemType: 'CUSTOM.BROADCAST',
  itemValue: { channel: 'ESPN', startTime: '14:00', matchUpId }, // the matchUp it concerns, in the value
  itemDate: '2024-06-15',
  createdAt: new Date().toISOString(),
};

tournamentEngine.addTimeItem({
  drawId,
  timeItem,
});
```

### Retrieving Time Items

Query time items from tournament elements:

**Get Specific Time Item Type**:

```ts
tournamentEngine.addTimeItem({
  eventId,
  timeItem: { itemType: 'RETRIEVAL.RANKING.SINGLES.U18', itemValue: '2024-06-10T09:00:00Z' },
});

const { timeItem } = tournamentEngine.getTimeItem({
  itemType: 'RETRIEVAL.RANKING.SINGLES.U18',
  eventId,
});

if (timeItem) {
  console.log(`Last ranking update: ${timeItem.itemValue}`);
}
```

**Get All Time Items**:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const {
  participants: [participant],
} = tournamentEngine.getParticipants({
  participantFilters: { participantIds: [participantId] },
});

// Access all time items
participant.timeItems?.forEach((item) => {
  console.log(`${item.itemType}: ${item.itemValue} (${item.itemDate})`);
});
```

**Filter Time Items by Type Pattern**:

```ts
const {
  participants: [participant],
} = tournamentEngine.getParticipants({
  participantFilters: { participantIds: [participantId] },
});

// Get all scale-related time items
const scaleItems = participant.timeItems?.filter((item) => item.itemType.startsWith('SCALE.'));

// Get all schedule-related time items (on a matchUp, the lifecycle items)
const scheduleItems = matchUp.timeItems?.filter((item) => item.itemType.startsWith('SCHEDULE.'));
```

## Practical Examples

### External Ranking Integration

Track when rankings were last fetched from external service:

```ts
// your ranking service
async function fetchFromExternalAPI() {
  return [{ participantId, ranking: 12 }];
}

// Fetch rankings from external API
async function updateRankings(eventId) {
  const rankings = await fetchFromExternalAPI();

  // Update participant rankings
  rankings.forEach(({ participantId, ranking }) => {
    tournamentEngine.setParticipantScaleItem({
      participantId,
      scaleItem: {
        scaleType: 'RANKING',
        scaleValue: ranking,
        scaleName: 'ATP',
        eventType: 'SINGLES',
        scaleDate: new Date().toISOString().split('T')[0],
      },
    });
  });

  // Record retrieval timestamp
  tournamentEngine.addTimeItem({
    eventId,
    timeItem: {
      itemType: 'RETRIEVAL.RANKING.SINGLES.ATP',
      itemValue: new Date().toISOString(),
      itemDate: new Date().toISOString().split('T')[0],
      createdAt: new Date().toISOString(),
    },
  });
}

// Check if rankings need update
const { timeItem } = tournamentEngine.getTimeItem({
  eventId,
  itemType: 'RETRIEVAL.RANKING.SINGLES.ATP',
}); // result.error -> MISSING_TIME_ITEMS before the first retrieval is recorded

const lastUpdate = timeItem ? new Date(timeItem.itemValue) : null;
const hoursSinceUpdate = lastUpdate ? (Date.now() - lastUpdate.getTime()) / (1000 * 60 * 60) : Infinity;

if (hoursSinceUpdate > 24) {
  await updateRankings(eventId);
}
```

### Match Duration Tracking

Calculate match duration including interruptions:

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

**API Reference:** [getTimeItem](/docs/governors/query-governor#gettimeitem)

```ts
function getMatchDuration(matchUp) {
  const timeItems = matchUp.timeItems || [];

  const start = timeItems.find((ti) => ti.itemType === 'SCHEDULE.TIME.START');
  const end = timeItems.find((ti) => ti.itemType === 'SCHEDULE.TIME.END');

  if (!start || !end) return null;

  const stops = timeItems.filter((ti) => ti.itemType === 'SCHEDULE.TIME.STOP');
  const resumes = timeItems.filter((ti) => ti.itemType === 'SCHEDULE.TIME.RESUME');

  // Calculate total elapsed time
  let totalMs = new Date(end.itemValue) - new Date(start.itemValue);

  // Subtract interruption periods
  stops.forEach((stop, index) => {
    const resume = resumes[index];
    if (resume) {
      const interruptionMs = new Date(resume.itemValue) - new Date(stop.itemValue);
      totalMs -= interruptionMs;
    }
  });

  return {
    totalMinutes: Math.round(totalMs / (1000 * 60)),
    interruptions: stops.length,
    startTime: start.itemValue,
    endTime: end.itemValue,
  };
}
```

### Placement History

A matchUp keeps no history of its placement: a court, venue, date or time reassignment replaces the previous value on
`matchUp.schedule`. An application that needs an audit trail of reassignments records them itself, for example from
the mutation notices its [subscriptions](/docs/engines/subscriptions) receive.

## Best Practices

### Date Format Consistency

**CRITICAL**: Always use ISO 8601 format for `itemDate` and `createdAt`:

```ts
// ✓ CORRECT
const timeItem = {
  itemType: 'CUSTOM.EVENT',
  itemValue: 'value',
  itemDate: '2024-06-15', // YYYY-MM-DD
  createdAt: '2024-06-15T10:30:00Z', // ISO 8601 datetime
};

// ✗ WRONG
const badTimeItem = {
  itemDate: '06/15/2024', // Invalid format
  createdAt: new Date().toString(), // Non-ISO format
};
```

### Hierarchical Type Naming

Use consistent dot-notation hierarchy for custom types:

```ts
// ✓ GOOD - Clear hierarchy
'CUSTOM.BROADCAST.ASSIGNMENT';
'CUSTOM.MEDIA.REQUEST';
'CUSTOM.FACILITY.ACCESS';

// ✗ AVOID - Flat or inconsistent
'CUSTOM_BROADCAST_ASSIGNMENT';
'broadcast.custom';
'CustomBroadcast';
```

### Value Consistency

Keep `itemValue` types consistent for the same `itemType`:

```ts
// ✓ GOOD - Consistent value type
const consistent = [
  { itemType: 'SCHEDULE.TIME.START', itemValue: '2024-06-15T14:00:00Z' },
  { itemType: 'SCHEDULE.TIME.START', itemValue: '2024-06-15T15:00:00Z' },
];

// ✗ AVOID - Inconsistent value types
const inconsistent = [
  { itemType: 'SCHEDULE.TIME.START', itemValue: '2024-06-15T14:00:00Z' },
  { itemType: 'SCHEDULE.TIME.START', itemValue: 1718463600000 }, // Unix timestamp
];
```

## Related Documentation

- **[Scale Items](./scaleItems.md)** - Rankings, ratings, and seedings (stored as time items)
- **[Extensions](./extensions.md)** - Alternative for non-temporal custom data
- **[MatchUp Overview](./matchup-overview.md)** - MatchUp scheduling and timing
- **[Participants](./participants.md)** - Participant data management
