---
title: Extensions
---

## Overview

**Extensions** capture configuration parameters, calculated results, and custom data that are not part of the core [CODES](/docs/data-standards#codes) specification. They further extend the tournament "time capsule" - ensuring what happened during a tournament can be accurately reconstructed.

### Key Concepts

**Non-Temporal Data**: Unlike [Time Items](./timeItems.md), extensions don't track changes over time  
**Name-Value Pairs**: Each extension has `{ name, value }` structure  
**Uniqueness**: Only one extension with a given name per `.extensions` array  
**Hierarchical Scope**: Extensions can exist on any CODES document element  
**Factory Constants**: Pre-defined extension names recognized by the factory  
**Custom Extensions**: User-defined extensions for application-specific data

### Extension Structure

```typescript
type Extension = {
  name: string; // Unique identifier within the extensions array
  value: any; // Any JSON-serializable data
};

// On any CODES element
type WithExtensions = {
  extensions?: Extension[];
};
```

### Location in CODES

Extensions can be attached to any element in a tournament record:

- Tournament Record (top level)
- Events
- Draw Definitions
- Structures
- MatchUps
- Participants
- Venues/Courts

## Factory-Recognized Extensions

The factory recognizes the extension names below (exported as `extensionConstants`).

### First-class attributes that were extensions

Many of these names are, in CODES and in 8.0, **first-class attributes**: the factory writes the attribute and
removes a legacy extension of the same name from the element when it does. Readers take the attribute and fall
back to the legacy extension, so older records that still carry the extension read the same.

| Legacy extension name  | First-class attribute                                                              |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `appliedPolicies`      | `appliedPolicies` on the tournamentRecord, events, drawDefinitions and structures  |
| `schedulingProfile`    | `tournamentRecord.scheduling.profile`                                              |
| `scheduleLimits`       | `tournamentRecord.scheduling.dailyLimits`                                          |
| `scheduleTiming`       | `tournamentRecord.scheduling.timing` (an event's own timing stays an extension)    |
| `flightProfile`        | `event.flightProfile`                                                              |
| `disableLinks`         | `positionAssignment.disableLinks`                                                  |
| `roundTarget`          | `roundTarget` on event entries and on qualifying-routing elements (a round number) |
| `lineUps`              | `drawDefinition.lineUps`                                                           |
| `disableAutoCalc`      | `matchUp.disableAutoCalc` (TEAM matchUps)                                          |
| `delegatedOutcome`     | `matchUp.delegatedOutcome`                                                         |
| `tally`, `subOrder`    | `positionAssignment.tally`, `positionAssignment.subOrder`                          |
| `disabled`             | `court.disabled`, `venue.disabled`                                                 |
| `linkedTournamentsIds` | `tournamentRecord.linkedTournamentIds` (a flat array of tournamentIds)             |
| `factory`              | `tournamentRecord.factory` (see [`factory`](#auditing--system-extensions) below)   |

### Configuration & Policy Extensions

**`appliedPolicies`** - Policies applied to tournament element

Stored as: the first-class `appliedPolicies` attribute of the tournamentRecord, events, drawDefinitions and
structures

Purpose: Captures which policies are "in scope" within the object hierarchy. Policies can be attached programmatically or automatically during draw generation.

```ts
const appliedPolicies = {
  avoidance: { roundsToSeparate: 3, policyAttributes: [{ key: 'person.nationalityCode' }] },
  seeding: { policyName: 'USTA SEEDING' },
};
```

**`schedulingProfile`** - Auto scheduler configuration

Stored as: `tournamentRecord.scheduling.profile`

Purpose: Stores iteratively-edited scheduling profile before running the auto scheduler.

```ts
const scheduling = {
  profile: [
    {
      scheduleDate: '2024-06-15',
      venues: [{ venueId: 'venue-1', rounds: [{ eventId: 'event-1', drawId: 'draw-1', roundNumber: 1 }] }],
    },
  ],
};
```

**`scheduleLimits`** - Daily matchUp limits

Stored as: `tournamentRecord.scheduling.dailyLimits`, as `setMatchUpDailyLimits` writes it (the limits under a
`dailyLimits` key)

Purpose: Overrides the scheduling policy's daily limits: how many matchUps of each type a participant may be
scheduled for in one day.

```ts
const scheduling = {
  dailyLimits: { dailyLimits: { SINGLES: 2, DOUBLES: 1, total: 3 } },
};
```

**`scheduleTiming`** - Match format timing override

Stored as: `tournamentRecord.scheduling.timing` for the tournament; an event's own timing is still a
`scheduleTiming` extension on the event

Purpose: Overrides policy-defined timing for specific matchUp formats, as `modifyMatchUpFormatTiming` writes it
(the scheduling policy's shapes; a call with an entry naming no `categoryNames` / `categoryTypes` is refused with
`INVALID_VALUES` and writes nothing).

```ts
const scheduling = {
  timing: {
    matchUpAverageTimes: [
      { matchUpFormatCodes: ['SET3-S:6/TB7'], averageTimes: [{ categoryNames: ['U18'], minutes: { default: 90 } }] },
    ],
    matchUpRecoveryTimes: [
      { matchUpFormatCodes: ['SET3-S:6/TB7'], recoveryTimes: [{ categoryNames: ['U18'], minutes: { default: 30 } }] },
    ],
  },
};
```

### Draw Generation & Structure Extensions

**`entryProfile`** is not an extension: `event.entryProfile` is a first-class attribute with fields such as
`entriesLimit`, `targetDrawSize`, `qualifyingDrawSize`, `qualifiersCount`, `wildcardCount` and
`qualifyingProfiles`.

**`flightProfile`** - Flight names and entries

Stored as: `event.flightProfile`

Purpose: Captures flight configuration when event entries are split into multiple flights before draw generation.

```ts
const flightProfile = {
  flights: [
    { flightNumber: 1, drawId: 'draw-1', drawName: 'Flight 1', drawEntries: [] },
    { flightNumber: 2, drawId: 'draw-2', drawName: 'Flight 2', drawEntries: [] },
  ],
};
```

**`disableLinks`** - Link disabling for position swaps

Stored as: `positionAssignment.disableLinks: true` on the position assignments involved

Purpose: When positioning policies allow draw position swaps in structures other than a first-stage MAIN or
QUALIFYING structure, normal progression logic breaks, so the swapped positions' links are disabled to avoid data
corruption.

**`roundTarget`** - Qualifying feed-in rounds

Stored as: a first-class `roundTarget` number on event entries and on the elements that route qualifying into MAIN

Purpose: Supports qualifying structures feeding into different rounds of MAIN structures; also annotates entries for "staggered entry" structures.

```ts
const entry = { participantId: 'player-1', entryStatus: 'DIRECT_ACCEPTANCE', roundTarget: 2 }; // enters at round 2
```

### Team Event Extensions

**`groupingAttribute`** - Team generation attribute

Attached to: `participants` (TEAM type)

Purpose: Stores the person/participant attribute used to generate TEAM participants.

```ts
const extension = {
  name: 'groupingAttribute',
  value: 'club', // Teams generated by club affiliation
};
```

**`lineUps`** - Team lineup defaults

Stored as: `drawDefinition.lineUps`, keyed by team participantId

Purpose: Stores most recent lineup for each TEAM progressing through the draw. Enables default assignments in hydrated SINGLES/DOUBLES tie matchUps before actual lineups are saved.

```ts
const lineUps = {
  'team-1': [
    { participantId: 'player-1', collectionAssignments: [{ collectionId: 'singles', collectionPosition: 1 }] },
    { participantId: 'player-2', collectionAssignments: [{ collectionId: 'singles', collectionPosition: 2 }] },
  ],
};
```

**`disableAutoCalc`** - Manual TEAM scoring

Stored as: `matchUp.disableAutoCalc` (TEAM matchUps)

Purpose: When manual scoring is enabled for TEAM matchUps, disables automatic calculation of team results.

Set manual mode through `setMatchUpStatus` or `disableTieAutoCalc`, and resume explicitly with
`enableTieAutoCalc`; do not patch the attribute or a legacy extension directly. See
[Manual TEAM results](./manual-team-results.md).

### Scoring & Results Extensions

**`delegatedOutcome`** - Unofficial results

Stored as: `matchUp.delegatedOutcome`

Purpose: Captures matchUp outcomes sourced from third-party applications for display purposes prior to official result entry.

```ts
const delegatedOutcome = {
  score: {
    sets: [
      { side1Score: 6, side2Score: 4, winningSide: 1 },
      { side1Score: 6, side2Score: 2, winningSide: 1 },
    ],
  },
  winningSide: 1,
  source: 'external-app',
};
```

**`tally`** - Round robin results

Stored as: `positionAssignment.tally`

Purpose: Stores calculated participant results for structure positions. Used to determine group order in round robin structures. The stored tally carries more counters than shown here (among them `allDefaults`, `defaults`, `defeats`, `matchUpsCancelled`, `matchUpsDrawn`, `pointsWon`, `pointsLost` and `pressureScores`).

```ts
const tally = {
  matchUpsWon: 2,
  matchUpsLost: 1,
  setsWon: 5,
  setsLost: 3,
  gamesWon: 34,
  gamesLost: 26,
};
```

**`subOrder`** - Tie-breaking order

Stored as: `positionAssignment.subOrder`

Purpose: When ties occur in round robin group order calculation, captures manual determination of order for tied positions (a number: `2` is second place among the tied participants).

### Scheduling & Venue Extensions

**`disabled`** - Resource disabling

Stored as: `court.disabled`, `venue.disabled` (`true`, or `{ dates }` for particular dates)

Purpose: Indicates resource has been disabled and scheduling methods cannot use it.

**`linkedTournamentsIds`** - Multi-tournament scheduling

Stored as: `tournamentRecord.linkedTournamentIds`, a flat array of tournamentIds

Purpose: When multiple tournaments share venues, captures the association so client applications know to load all tournament records for scheduling.

```ts
const linkedTournamentIds = ['tournament-1', 'tournament-2', 'tournament-3'];
```

**`personRequests`** - Scheduling requests

Attached to: `tournamentRecords`

Purpose: Captures scheduling requests from participants. Consumed by scheduler to accommodate requests or simply display them. Each entry groups one person's requests.

```ts
const extension = {
  name: 'personRequests',
  value: [
    {
      personId: 'person-1',
      requests: [
        {
          requestId: 'request-1',
          requestType: 'DO_NOT_SCHEDULE',
          date: '2024-06-15',
          startTime: '09:00',
          endTime: '11:00',
        },
      ],
    },
  ],
};
```

### Participant & Registration Extensions

**`registration`** - Registration data

Attached to: `participants`

Purpose: Captures registration-related information and metadata.

```ts
{
  name: 'registration',
  value: {
    registrationDate: '2024-05-01',
    registrationId: 'REG-12345',
    paymentStatus: 'PAID'
  }
}
```

**`participantRepresentatives`** - Draw witnesses

Attached to: `drawDefinitions`

Purpose: Records participant representatives present as witnesses during manual draw creation (traditional "hat draw"). The value is the representatives' participantIds, each of which must be entered in the draw (`setDrawParticipantRepresentativeIds`).

```ts
const extension = {
  name: 'participantRepresentatives',
  value: ['player-1', 'player-2'],
};
```

**`statusDetail`** - Entry status annotation

Attached to: `event.entries`

Purpose: Third-party extension (not used by factory) for annotating entry status of participants.

```ts
{
  name: 'statusDetail',
  value: {
    status: 'CONFIRMED',
    notes: 'Paid in full, medical clearance received'
  }
}
```

**`eventWithdrawalRequests`** - Withdrawal tracking

Attached to: `events`

Purpose: Tracks participant withdrawal requests from events.

```ts
{
  name: 'eventWithdrawalRequests',
  value: [
    {
      participantId: 'player-1',
      requestDate: '2024-06-10',
      reason: 'Injury'
    }
  ]
}
```

**`activeSuspension`** - Participant suspension

Attached to: `participants`

Purpose: Indicates participant has active suspension affecting eligibility.

```ts
{
  name: 'activeSuspension',
  value: {
    startDate: '2024-05-01',
    endDate: '2024-08-31',
    reason: 'Code violation'
  }
}
```

### Concurrency & Access Control Extensions

**`mutationLocks`** - Mutation lock enforcement

Attached to: `tournamentRecords`, `events`, `drawDefinitions`, `venues`

Purpose: Controls concurrent access to scoped mutations. The tournament-level extension includes an `enabled` flag that acts as a feature gate; element-level extensions store the locks themselves. See [Mutation Locks](./mutation-locks.md) for full details.

```ts
// Tournament-level (feature gate + tournament locks)
const tournamentLevel = {
  name: 'mutationLocks',
  value: {
    enabled: true,
    locks: [
      {
        lockId: 'uuid-1',
        lockToken: 'opaque-token',
        scope: 'SCHEDULING',
        expiresAt: '2026-03-01T12:00:00.000Z',
        createdAt: '2026-02-27T10:00:00.000Z',
      },
    ],
  },
};

// Element-level (draw, event, or venue)
const elementLevel = {
  name: 'mutationLocks',
  value: {
    locks: [
      {
        lockId: 'uuid-2',
        lockToken: 'scorer-token',
        scope: 'SCORING',
        expiresAt: null,
        createdAt: '2026-02-27T10:00:00.000Z',
      },
    ],
  },
};
```

### Auditing & System Extensions

**`factory`** - Factory version tracking

Attached to: `tournamentRecords`

Purpose: Captures version of factory (and other CODES processors) that created/mutated the tournament record.

The stamp is a first-class `tournamentRecord.factory` attribute (records written by the retired
`LEGACY` write mode carry the extension form), and it carries three fields: `createdVersion` (the factory that created
the record), `version` (the factory that last wrote it) and `timeStamp` (the engine clock at that write).
`createTournamentRecord` stamps all three; every later write refreshes `version` and `timeStamp` and keeps
`createdVersion`. A record created before 7.7.0 has no `createdVersion`, and nothing backfills one: the
first factory to touch an old record did not create it. The internal readers accept either form.

```ts
// first-class
tournamentRecord.factory = { createdVersion: '7.7.0', version: '7.7.0', timeStamp: 1759795200000 };

// extension form, as records written before 7.7.0 (or by the retired LEGACY write mode) carry it
const extension = {
  name: 'factory',
  value: {
    version: '2.2.49',
    lastModified: '2024-06-15T10:30:00Z',
  },
};
```

**`drawDeletions`** - Deleted draw audit

Attached to: `events`

Purpose: When no external auditing service is available, stores deleted draw definitions for audit purposes. Written only when saving draw deletions is turned on (it is off by default) and the server is not the audit authority; with an `AUDIT` subscription the event instead gets a `DRAW_DELETIONS` timeItem counting deletions. An `audit` policy with `drawDeletions: false` turns the extension off.

```ts
{
  name: 'drawDeletions',
  value: [
    {
      drawId: 'draw-123',
      drawName: 'Main Draw',
      deletedAt: '2024-06-14T15:00:00Z',
      deletedBy: 'user-456'
    }
  ]
}
```

**`positionActions`** - Position action telemetry

Attached to: `drawDefinitions`

Purpose: When no external auditing service is available, stores position action telemetry: on by default, off with an `audit` policy of `positionActions: false`. The first entry records the MAIN structure's initial assignments; each later entry names the method and the position it acted on.

```ts
const extension = {
  name: 'positionActions',
  value: [
    { name: 'initialMainAssignments', initialAssignments: [{ drawPosition: 1, participantId: 'player-1' }] },
    { name: 'assignDrawPositionBye', drawPosition: 2, structureId: 'structure-1', removedParticipantId: 'player-2' },
  ],
};
```

**`tieFormatModification`** - Tie format audit

Attached to: `drawDefinitions`

Purpose: When no external auditing service is available, captures modifications to tie formats during the course of an event. Written only when the applied `audit` policy sets `tieFormatModification`; each entry is the modification's audit data.

```ts
const extension = {
  name: 'tieFormatModification',
  value: [{ action: 'addCollectionDefinition', drawId: 'draw-1', collectionId: 'doubles' }],
};
```

**`context`** - Creation context

Attached to: `venues`, `courts`, and other elements

Purpose: Captures context in which a resource was added (metadata about creation).

```ts
{
  name: 'context',
  value: {
    createdBy: 'user-123',
    createdAt: '2024-06-01T10:00:00Z',
    source: 'mobile-app'
  }
}
```

### Display & UI Extensions

**`display`** - Display preferences

Attached to: `events`, `drawDefinitions`, `structures`

Purpose: Client application-specific storage for display preferences.

```ts
{
  name: 'display',
  value: {
    viewMode: 'bracket',
    showSeeds: true,
    highlightedParticipants: ['player-1', 'player-2']
  }
}
```

## Custom Extensions

Applications can define custom extensions for application-specific data not covered by factory constants.

### Naming Conventions

Use descriptive, unique names that won't conflict with factory extensions:

```ts
// ✓ GOOD - Clear, specific names
const goodNames = ['broadcastSchedule', 'sponsorData', 'mediaRequirements', 'facilityAccess'];

// ✗ AVOID - Generic or conflicting names
const genericNames = ['data', 'info', 'config'];
```

### Custom Extension Examples

**Broadcast Information**:

No engine method attaches an extension to a single matchUp (`addExtension` needs the `element` object itself, and
returns `ERR_MISSING_VALUE` when given only ids). Keep matchUp-specific data in an extension on its draw, keyed by
`matchUpId`:

```ts
tournamentEngine.addDrawDefinitionExtension({
  drawId,
  extension: {
    name: 'broadcastSchedule',
    value: {
      [matchUpId]: {
        channel: 'ESPN',
        broadcastTime: '14:00',
        commentators: ['John Smith', 'Jane Doe'],
      },
    },
  },
});
```

**Facility Requirements**:

```ts
tournamentEngine.addEventExtension({
  eventId,
  extension: {
    name: 'facilityRequirements',
    value: {
      courtSurface: 'HARD',
      lighting: 'REQUIRED',
      spectatorCapacity: 500,
    },
  },
});
```

**Sponsor Data**:

```ts
tournamentEngine.addTournamentExtension({
  extension: {
    name: 'sponsorData',
    value: {
      titleSponsor: 'Acme Corp',
      courtSponsors: {
        'court-1': 'Beta LLC',
        'court-2': 'Gamma Inc',
      },
    },
  },
});
```

## Working with Extensions

### Adding Extensions

```ts
// Add to tournament
tournamentEngine.addTournamentExtension({
  extension: { name: 'customData', value: { level: 'regional' } },
});

// Add to event
tournamentEngine.addEventExtension({
  eventId,
  extension: { name: 'eventCustomData', value: { sponsor: 'Acme Corp' } },
});

// Add to draw
tournamentEngine.addDrawDefinitionExtension({
  drawId,
  extension: { name: 'drawCustomData', value: { printed: true } },
});

// matchUp-specific data: no engine method targets a single matchUp,
// so key it by matchUpId in a draw extension
tournamentEngine.addDrawDefinitionExtension({
  drawId,
  extension: { name: 'matchUpCustomData', value: { [matchUpId]: { featured: true } } },
});
```

### Updating Extensions

Extensions are updated by removing the old one and adding the new one (or using update methods):

```ts
const updatedValue = { level: 'national' };

// Remove extension
tournamentEngine.removeTournamentExtension({
  name: 'customData',
});

// Add updated version
tournamentEngine.addTournamentExtension({
  extension: {
    name: 'customData',
    value: updatedValue,
  },
});
```

### Extension Hydration

When retrieving data with `inContext: true`, extensions are automatically converted to underscore-prefixed attributes, and the hydrated copy no longer has an `extensions` array:

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
// a loaded record whose matchUp carries an extension
const storedMatchUp = tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps[0];
storedMatchUp.extensions = [{ name: 'broadcastSchedule', value: { channel: 'ESPN' } }];
tournamentEngine.setState(tournamentRecord);

// When hydrated
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { matchUpIds: [storedMatchUp.matchUpId] },
  inContext: true,
});

console.log(matchUps[0]._broadcastSchedule); // { channel: 'ESPN' }
console.log(matchUps[0].extensions); // undefined: replaced by the underscore-prefixed attributes
expect(matchUps[0]._broadcastSchedule).toEqual({ channel: 'ESPN' });
expect(matchUps[0].extensions).toBeUndefined();
```

With `inContext: false` the stored matchUp is returned, with its `extensions` array and no underscore attributes.

**See:** [MatchUp Context](./matchup-context.mdx#extensions-handling) for details on extension hydration.

## Extensions vs Time Items

Choose the appropriate mechanism for your data:

| Feature        | Extensions                                     | Time Items                                              |
| -------------- | ---------------------------------------------- | ------------------------------------------------------- |
| **Purpose**    | Configuration, calculated results, custom data | Temporal data with effective dates                      |
| **History**    | Single value (current state)                   | Multiple values over time                               |
| **Timestamps** | No timestamps                                  | itemDate and createdAt                                  |
| **Use Cases**  | Policies, profiles, preferences, metadata      | Rankings, ratings, schedule changes, status transitions |
| **Hydration**  | Underscore-prefixed attributes                 | Extracted to `.schedule` for matchUps                   |

**Example Decision**:

- **Use Extension**: Store broadcast channel assignment (doesn't change over time)
- **Use Time Item**: Track court assignments (may change, need history)

## Best Practices

### Uniqueness

Only one extension with a given name per element:

```ts
// ✓ CORRECT - One extension per name
const correct = {
  extensions: [{ name: 'customData', value: { field1: 'value1', field2: 'value2' } }],
};

// ✗ WRONG - Duplicate names
const wrong = {
  extensions: [
    { name: 'customData', value: { field1: 'value1' } },
    { name: 'customData', value: { field2: 'value2' } }, // Duplicate!
  ],
};
```

### Value Types

Use appropriate JSON-serializable types:

```ts
// ✓ GOOD - JSON-serializable
const good = [
  { name: 'config', value: { enabled: true, count: 5, items: ['a', 'b'] } },
  { name: 'timestamp', value: '2024-06-15T10:00:00Z' },
];

// ✗ AVOID - Non-serializable
const avoid = [
  { name: 'config', value: new Date() }, // Date object
  { name: 'callback', value: function () {} }, // Function
];
```

### Factory Constant Names

Avoid using factory-recognized extension names for custom extensions:

```ts
// ✗ AVOID - Conflicts with factory constants
const conflicting = ['appliedPolicies', 'schedulingProfile'];

// ✓ GOOD - Unique custom names
const unique = ['myApp_policies', 'myApp_schedule'];
```

## Related Documentation

- **[Time Items](./timeItems.md)** - Temporal data with effective dates
- **[MatchUp Context](./matchup-context.mdx#extensions-handling)** - Extension hydration
- **[Participant Context](./participant-context.md)** - Participant extensions
- **[Policies Overview](/docs/policies/avoidance)** - Applied policies (the first-class `appliedPolicies` attribute; an extension on older records)
