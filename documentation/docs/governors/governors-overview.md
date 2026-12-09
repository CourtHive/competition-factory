---
title: Governors Overview
---

:::info[Engine routes removed in 8.0.0]

Methods removed from the production engines and governors in 8.0.0 keep their full references in [Implementation reference](/docs/implementation/engine-api-transition-8), which names each one's replacement; affected governor pages keep links at their original anchors. See [Migration to 8.0.0](/docs/migration-8.0.0).

:::

## What Are Governors?

**Governors** are functional modules that organize the Competition Factory's operations into logical domains of responsibility. Each governor provides a collection of related methods for working with tournament data - from generating draws and scheduling matchUps to querying results and publishing information.

### Why Governors Exist

The governor architecture provides:

**Separation of Concerns**: Related functionality grouped together (e.g., all scheduling methods in Schedule Governor)

**Modular Imports**: Import only the governors needed for specific use cases

**Clear API Organization**: Easy discovery of methods by functional area

**Custom Engine Construction**: Build engines with only required governors ([Custom Engines](/docs/engines/custom-engines))

**Maintainability**: Isolated functional areas simplify testing and updates

### Governors vs Engines

**Governors** are collections of methods organized by domain (scheduling, publishing, scoring, etc.).

**[Engines](/docs/engines/state-engines)** are stateful wrappers around governors that:

- Manage tournament record state
- Handle subscriptions and notifications
- Provide middleware hooks
- Execute governor methods against managed state

```ts
import { tournamentEngine } from 'competition-factory';
import { scheduleGovernor, publishingGovernor } from 'competition-factory';

const scheduleDate = '2026-06-01';
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1).map((m) => m.matchUpId);

// Engine approach (stateful, convenient)
tournamentEngine.setState(tournamentRecord);
tournamentEngine.scheduleMatchUps({ scheduleDate, matchUpIds });

// Governor approach (stateless, functional): the caller passes what the engine would supply,
// here the competition-level tournamentRecords
scheduleGovernor.scheduleMatchUps({
  tournamentRecords: { [tournamentRecord.tournamentId]: structuredClone(tournamentRecord) },
  scheduleDate,
  matchUpIds,
});
```

**Most applications use engines** for convenience. Governors are used for custom engines or specialized processing.

---

## Governor Categories

The Competition Factory's governors are organized into functional areas:

### Tournament Operations

**[Tournament Governor](./tournament-governor.md)** - Tournament-level operations

- Create, modify, and delete tournaments
- Tournament metadata and properties
- Tournament-level extensions and time items
- Tournament validation

**[Competition Governor](./competition-governor.md)** - Multi-tournament operations

- Work across multiple tournaments
- Competition-wide participant management
- Cross-tournament queries and reports
- Aggregate statistics

### Draw Management

**[Generation Governor](./generation-governor.md)** - Draw and structure generation

- Create elimination, round robin, and compass draws
- Generate playoff structures
- Feed-in consolation structures
- Automated structure configuration

**[Draws Governor](./draws-governor.md)** - Draw manipulation and modification

- Modify existing draw structures
- Add/remove participants from draws
- Position swaps and manual adjustments
- Draw validation and integrity checks

### Event Management

**[Event Governor](./event-governor.md)** - Event lifecycle and draw definitions

- Create and configure events
- Add/remove draw definitions
- Event extensions and display settings
- Event deletion and archival

**[Entries Governor](./entries-governor.md)** - Entry management

- Add/remove event entries
- Entry status management (direct acceptance, qualifier, wildcard)
- Alternate and lucky loser handling
- Entry validation

### Participant Operations

**[Participant Governor](./participant-governor.md)** - Participant lifecycle

- Add individual participants, pairs, teams
- Modify participant information
- Scale items (rankings, ratings, seeding)
- Participant extensions and representatives

### Rankings & Ratings

**[Ranking Governor](./ranking-governor.md)** - Ranking points and aggregation

- Compute tournament ranking points from [ranking policies](/docs/policies/rankingPolicy)
- Quality win bonus calculation
- Multi-tournament ranking list generation
- Persist ranking points to participant records
- Per-participant point breakdowns
- Composed into the [Scale Engine](/docs/scale-engine/scale-engine-overview)

### Seasons & Leagues

**[Season Governor](./season-governor.md)** - Seasons across tournament records

- Validate a CODES `Season` (tiers, periods, placements, advancements)
- Season standings per tier, from the results of the competitions a season references
- Who advances out of a period, and who moves between tiers when a period closes
- Plan the next period's placements from accepted movement

**[Ladder Governor](./ladder-governor.md)** - Challenge ladders (`LADDER` draws)

- Seat and remove participants; issue, accept and decline challenges
- Report, confirm and dispute results; move the standing on an attested result
- Standing by rank or by rating, challenge state, lapses and the ladder policy

### MatchUp Management

**[MatchUp Governor](./matchup-governor.md)** - MatchUp operations

- Advance participants through draws
- Set matchUp outcomes and scores
- MatchUp status management
- Walkover, retirement, default handling

**[Score Governor](./score-governor.md)** - Score validation and manipulation

- Parse and validate score strings
- Generate score strings from score objects
- Check set completion
- Score analysis and statistics

**[matchUpFormat Tools](./matchup-format-governor.md)** - Format handling on `tools.formats` (the matchUpFormat
governor is retired in 8.0.0)

- Parse matchUp format codes
- Stringify matchUp format objects
- Validate format configurations
- Format comparison and analysis

**[tieFormat Governor](./tie-format-governor.md)** - Team matchUp format management

- Define and modify tieFormat structures (collections, groups, win criteria)
- Centralised storage and deduplication of tieFormats
- Gender and category validation for collection definitions
- tieFormat comparison and hierarchical resolution

### Scheduling

**[Schedule Governor](./schedule-governor.md)** - Scheduling operations

- Manual schedule assignment (date, time, venue, court)
- Automated scheduling (Garman formula, grid scheduling)
- Bulk scheduling operations
- Schedule clearing and modifications

**[Venue Governor](./venue-governor.md)** - Venue and court management

- Create and modify venues
- Add/remove courts
- Court availability and bookings
- Venue extensions and metadata

**[Availability Tools](./availability-governor.md)** - Court availability utilities on the standalone `availability`
export (the availability governor is retired in 8.0.0)

- The pure layer under the Availability Engine: rail derivation, capacity curves, collision detection
- Conflict evaluators, time granularity and the scheduling-plan validation pipeline
- The bridge between availability blocks and CODES `dateAvailability`

### Publishing & Queries

**[Publishing Governor](./publishing-governor.md)** - Publish state management

- Publish/unpublish events and draws
- Publish order of play
- Publish seeding and participants
- Granular visibility control (stages, structures, rounds)

**[Query Governor](./query-governor.md)** - Data retrieval

- Get tournament matchUps
- Competition schedule queries
- Event data for visualization
- Participant queries with filtering

**[Report Governor](./report-governor.md)** - Reporting and analytics

- Unified report API: `getAvailableReports`, `generateReport`, `buildReportContext`
- 16 registered reports across 6 categories (Entries, Draws, MatchUps, Participants, Scheduling, Audit)
- Consistent `{ reportId, columns, rows, summary }` output shape for all reports
- Entry status, draw structure, venue utilization, match results, competitiveness, participant results, seeding performance, team statistics

### Configuration

**[Policy Governor](./policy-governor.md)** - Policy management

- Attach policies to tournaments, events, draws
- Remove policies
- Policy validation
- Policy inheritance

### Sanctioning & Officiating

**[Sanctioning Governor](./sanctioning-governor.md)** - Tournament sanctioning records

- Create a sanctioning record and edit its proposal and event proposals
- Move it through submission, review, endorsement, approval (or conditions, modification, rejection) and amendments
- Post-event compliance items, and queries for completeness, eligible tiers, calendar conflicts and status history

**[Officiating Governor](./officiating-governor.md)** - Official records

- Create official records with certifications, evaluations, assignments and suspensions
- Query certifications, evaluation summaries, eligibility, assignments and assignment conflicts

### Simulation, Testing & Utilities

**[Simulation Governor](./simulation-governor.md)** - Play a draw out or set one up

- Complete a draw's matchUps (all, by structure, stage or round, or up to a goal)
- Build outcome objects for `setMatchUpStatus`, at random or from a score string

**[Mocks Governor](./mocks-governor.md)** - Test data generation

- Generate complete tournament records
- Create participants with realistic data
- Generate matchUp outcomes
- Modify existing tournaments for testing

**[Practice Governor](./practice-governor.md)** - Practice court registrations

- Register participants for time windows inside PRACTICE court bookings
- Capacity per window, with conflict detection

---

## Common Use Cases by Governor

### Create a Tournament

**Use**: [Tournament Governor](./tournament-governor.md) + [Generation Governor](./generation-governor.md)

```ts
// Create tournament
tournamentEngine.newTournamentRecord({
  tournamentName: 'Club Championship',
  startDate: '2026-06-01',
  endDate: '2026-06-07',
});

// Add participants
const { participants } = mocksEngine.generateParticipants({ participantsCount: 32 });
tournamentEngine.addParticipants({ participants });

// Add an event with its entries
const participantIds = participants.map((p) => p.participantId);
const { event } = tournamentEngine.addEvent({ event: { eventName: 'Singles' } });
tournamentEngine.addEventEntries({ eventId: event.eventId, participantIds });

// Generate draw, then add it to the event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId: event.eventId,
  drawSize: 32,
  seedsCount: 8,
});
tournamentEngine.addDrawDefinition({ eventId: event.eventId, drawDefinition });
```

#### Schedule MatchUps

**Use**: [Venue Governor](./venue-governor.md) + [Schedule Governor](./schedule-governor.md)

```ts
// Setup venues
const { venue } = tournamentEngine.addVenue({ venue: { venueName: 'Riverside Club' } });
const { court } = tournamentEngine.addCourt({ venueId: venue.venueId, court: { courtName: 'Court 1' } });

// Define availability
tournamentEngine.modifyCourt({
  courtId: court.courtId,
  modifications: { dateAvailability: [{ startTime: '08:00', endTime: '20:00' }] },
});

// Schedule
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1).map((m) => m.matchUpId);
tournamentEngine.scheduleMatchUps({
  scheduleDate: '2026-06-01',
  matchUpIds,
});
```

#### Record Scores and Advance Participants

**Use**: [MatchUp Governor](./matchup-governor.md) + [Score Governor](./score-governor.md)

```ts
// Set outcome
tournamentEngine.setMatchUpStatus({
  matchUpId,
  drawId,
  outcome: {
    winningSide: 1,
    score: {
      sets: [
        { side1Score: 6, side2Score: 4, winningSide: 1 },
        { side1Score: 6, side2Score: 2, winningSide: 1 },
      ],
    },
  },
});
```

#### Publish Draws and Schedules

**Use**: [Publishing Governor](./publishing-governor.md)

```ts
// Publish event
tournamentEngine.publishEvent({ eventId });

// Publish order of play
tournamentEngine.publishOrderOfPlay({
  scheduledDates: ['2024-06-15'],
});

// Publish seeding
tournamentEngine.publishEventSeeding({ eventId });
```

#### Query Tournament Data

**Use**: [Query Governor](./query-governor.md)

```ts
// Get event data for display
const { eventData } = tournamentEngine.getEventData({
  eventId,
  usePublishState: true,
});

// Get competition schedule
const { dateMatchUps } = tournamentEngine.competitionScheduleMatchUps({
  usePublishState: true,
});

// Get all matchUps
const { matchUps } = tournamentEngine.allTournamentMatchUps();
```

#### Apply Policies

**Use**: [Policy Governor](./policy-governor.md)

```ts
import { TEMPLATE_SEEDING_ITF } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';

const { POLICY_SCHEDULING_DEFAULT } = fixtures.policies;

// policyDefinitions is keyed by policy type, e.g. { scheduling: { ... } }

// Attach scheduling policy
tournamentEngine.attachPolicies({
  policyDefinitions: POLICY_SCHEDULING_DEFAULT,
});

// Attach seeding policy
tournamentEngine.attachPolicies({
  eventId,
  policyDefinitions: TEMPLATE_SEEDING_ITF,
});
```

---

## Governor Method Patterns

### Common Parameters

Most governor methods accept:

**Identifiers**:

- `tournamentId` - Tournament identifier
- `eventId` - Event identifier
- `drawId` - Draw definition identifier
- `matchUpId` - MatchUp identifier
- `structureId` - Structure identifier
- `participantId` - Participant identifier

**Flags**:

- `inContext` - Add contextual information to results
- `usePublishState` - Filter by publish state
- `disableNotice` - Suppress notifications
- `dryRun` - Preview without making changes

**Options**:

- `policyDefinitions` - Apply policy configurations
- `removePriorValues` - Clear previous time items
- `returnParticipants` - Include participant data in results

### Return Value Patterns

Governor methods typically return:

```ts
{
  success?: boolean; // Operation succeeded
  info?: string; // Informational messages
  error?: ErrorType; // Error details if failed: { message, code }
  // ...and the method's own data
}
```

**Error Handling**:

```ts
const result = tournamentEngine.getEvent({ drawId: 'no-such-draw' }); // result.error -> MISSING_EVENT

if (result.error) {
  console.error(result.error.message); // 'Missing event / eventId'
  console.error(result.error.code); // 'ERR_MISSING_EVENT_ID'
}
```

### Notifications and Subscriptions

Many governor methods trigger subscription notifications:

```ts
import { topicConstants } from 'competition-factory';

tournamentEngine.devContext({
  subscriptions: {
    [topicConstants.PUBLISH_EVENT]: (payload) => {
      // React to event publication
    },
    [topicConstants.MODIFY_MATCHUP]: (payload) => {
      // React to matchUp changes
    },
  },
});
```

**See**: [Subscriptions](/docs/engines/subscriptions) for complete topic list.

---

## Importing Governors

### Import All Governors

This reads every governor. Use it for a full engine; anything narrower should import governors by name,
or read them off the `competition-factory/governors` subpath imported with `import * as`
(see [Bundle Size](/docs/engines/custom-engines#bundle-size)).

```ts
import { governors } from 'competition-factory';

const {
  competitionGovernor,
  drawsGovernor,
  entriesGovernor,
  eventGovernor,
  generationGovernor,
  matchUpGovernor,
  mocksGovernor,
  participantGovernor,
  policyGovernor,
  publishingGovernor,
  queryGovernor,
  reportGovernor,
  scheduleGovernor,
  scoreGovernor,
  simulationGovernor,
  tieFormatGovernor,
  tournamentGovernor,
  venueGovernor,
} = governors;
```

### Import Individual Governors

```ts
import { scheduleGovernor, publishingGovernor, matchUpGovernor } from 'competition-factory';
```

### Use in Custom Engines

```ts
import { syncEngine, matchUpGovernor, scheduleGovernor, tournamentGovernor } from 'competition-factory';

// An engine imports the governors it needs; there is no separate engine factory.
syncEngine.importMethods(tournamentGovernor);
syncEngine.importMethods(matchUpGovernor);
syncEngine.importMethods(scheduleGovernor);

syncEngine.setState(tournamentRecord);
const matchUpIds = matchUps.filter((m) => m.drawId === drawId && m.roundNumber === 1).map((m) => m.matchUpId);
syncEngine.scheduleMatchUps({ scheduleDate: '2026-06-01', matchUpIds });
```

**See**: [Custom Engines](/docs/engines/custom-engines) for detailed examples.

---

## Governor Reference

### Competition Management

| Governor                                          | Purpose                            | Key Methods                                                             |
| ------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------- |
| [Tournament Governor](./tournament-governor.md)   | Tournament creation and management | `createTournamentRecord`, `setTournamentName`, `addTournamentExtension` |
| [Competition Governor](./competition-governor.md) | Multi-tournament operations        | `linkTournaments`, `getLinkedTournamentIds`                             |
| [Event Governor](./event-governor.md)             | Event lifecycle                    | `addEvent`, `deleteDrawDefinitions`, `setEventDisplay`                  |
| [Entries Governor](./entries-governor.md)         | Entry management                   | `addEventEntries`, `removeEventEntries`, `modifyEntriesStatus`          |

### Draw Operations

| Governor                                        | Purpose           | Key Methods                                                                                     |
| ----------------------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------- |
| [Generation Governor](./generation-governor.md) | Draw generation   | `generateDrawDefinition`, `generateQualifyingStructure`, `generateAndPopulatePlayoffStructures` |
| [Draws Governor](./draws-governor.md)           | Draw modification | `modifyDrawDefinition`, `assignDrawPosition`, `swapDrawPositionAssignments`                     |

### Participant Management

| Governor                                          | Purpose                | Key Methods                                                       |
| ------------------------------------------------- | ---------------------- | ----------------------------------------------------------------- |
| [Participant Governor](./participant-governor.md) | Participant operations | `addParticipants`, `modifyParticipant`, `setParticipantScaleItem` |

### MatchUp Operations

| Governor                                       | Purpose                | Key Methods                                                         |
| ---------------------------------------------- | ---------------------- | ------------------------------------------------------------------- |
| [MatchUp Governor](./matchup-governor.md)      | MatchUp management     | `setMatchUpStatus`, `bulkMatchUpStatusUpdate`, `findMatchUp`        |
| [Score Governor](./score-governor.md)          | Score handling         | `parseScoreString`, `generateScoreString`, `checkSetIsComplete`     |
| [tieFormat Governor](./tie-format-governor.md) | Team format management | `modifyTieFormat`, `aggregateTieFormats`, `addCollectionDefinition` |

### Scheduling & Venues

| Governor                                    | Purpose               | Key Methods                                                                   |
| ------------------------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| [Schedule Governor](./schedule-governor.md) | Scheduling operations | `scheduleMatchUps`, `scheduleProfileRounds`, `bulkScheduleTournamentMatchUps` |
| [Venue Governor](./venue-governor.md)       | Venue management      | `addVenue`, `addCourt`, `modifyCourt`                                         |

### Publishing & Query Reference

| Governor                                        | Purpose        | Key Methods                                                            |
| ----------------------------------------------- | -------------- | ---------------------------------------------------------------------- |
| [Publishing Governor](./publishing-governor.md) | Publish state  | `publishEvent`, `publishOrderOfPlay`, `publishEventSeeding`            |
| [Query Governor](./query-governor.md)           | Data retrieval | `getEventData`, `competitionScheduleMatchUps`, `allTournamentMatchUps` |
| [Report Governor](./report-governor.md)         | Reporting      | `getAvailableReports`, `generateReport`, `buildReportContext`          |

### Configuration Reference

| Governor                                | Purpose           | Key Methods                                            |
| --------------------------------------- | ----------------- | ------------------------------------------------------ |
| [Policy Governor](./policy-governor.md) | Policy management | `attachPolicies`, `removePolicy`, `getAppliedPolicies` |

### Testing

| Governor                                        | Purpose                       | Key Methods                                                                  |
| ----------------------------------------------- | ----------------------------- | ---------------------------------------------------------------------------- |
| [Simulation Governor](./simulation-governor.md) | Play a draw out or set one up | `completeDrawMatchUps`, `generateOutcome`, `generateOutcomeFromScoreString`  |
| [Mocks Governor](./mocks-governor.md)           | Test data generation          | `generateTournamentRecord`, `generateParticipants`, `modifyTournamentRecord` |

---

## Best Practices

### Use Engines for Application Code

Engines provide state management and subscriptions. Use them unless you need fine-grained control:

```ts
// ✓ GOOD - Use engine for application code
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);
tournamentEngine.publishEvent({ eventId });
```

### Use Governors for Custom Processing

Use governors directly when building custom engines or specialized processors:

```ts
// ✓ GOOD - Use governors for custom processing
import { publishingGovernor, queryGovernor } from 'competition-factory';

function customPublisher(tournamentRecord, eventId) {
  const { eventData } = queryGovernor.getEventData({
    tournamentRecord,
    eventId,
  });

  return publishingGovernor.publishEvent({
    tournamentRecord,
    eventId,
    customParam: 'value',
  });
}
```

### Check Return Values

Always check for errors:

```ts
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-4', winningSide: 1 });
const result = tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });

if (result.error) {
  console.error('Failed:', result.error.message);
} else {
  // Proceed with success case
  console.log('Success:', result.success);
}
```

### Use Subscriptions for Side Effects

React to changes via subscriptions rather than polling:

```ts
tournamentEngine.devContext({
  subscriptions: {
    [topicConstants.MODIFY_MATCHUP]: (payload) => {
      // Update UI, sync to database, etc.
      updateDisplay(payload.matchUp);
    },
  },
});
```

---

## Related Documentation

- **[State Engines](/docs/engines/state-engines)** - Engine architecture and usage
- **[Custom Engines](/docs/engines/custom-engines)** - Building custom engines with governors
- **[Subscriptions](/docs/engines/subscriptions)** - Notification system
- **[Policies](../concepts/policies.md)** - Policy system overview
- **[Publishing](../concepts/publishing/publishing-overview.md)** - Publishing workflows
