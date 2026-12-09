---
title: Scale Items
---

## Overview

**Scale Items** capture participant competitive metrics: rankings, ratings, and seedings. These values help determine participant placement in draws, seeding positions, and competitive levels. Scale items are implemented as [Time Items](./timeItems.md), allowing participants to maintain historical values with effective dates.

### Key Concepts

**Scale Types**: RANKING, RATING, SEEDING
**Scale Names**: Organization-specific identifiers (WTN, UTR, NTRP, etc.)
**Event Types**: SINGLES, DOUBLES, TEAM
**Scale Dates**: Effective date for the scale value
**Time Items**: Scale items are stored as time items with temporal validity
**Accessors**: Path notation for accessing nested scale values

:::tip
The [Scale Engine](/docs/scale-engine/scale-engine-overview) can automatically compute and persist ranking point scale items from tournament results using [ranking policies](/docs/policies/rankingPolicy). See [applyTournamentRankingPoints](/docs/scale-engine/scale-engine-api#applytournamentrankingpoints).
:::

## Scale Types

### RANKING

Ordinal position in a competitive hierarchy (lower numbers = better):

```ts
const rankingItem = {
  scaleType: 'RANKING',
  scaleValue: 42, // 42nd in the ranking
  scaleName: 'ATP',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};

tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: rankingItem,
});
```

**Common Ranking Systems:**

- ATP / WTA Singles/Doubles Rankings
- ITF Junior Rankings
- National Rankings
- Regional Rankings

### RATING

Numerical assessment of playing ability (can be any numeric range):

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

```ts
const ratingItem = {
  scaleType: 'RATING',
  scaleValue: 8.3, // WTN rating (1.0-16.0 scale)
  scaleName: 'WTN',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};

tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: ratingItem,
});
```

**Common Rating Systems:**

- WTN (World Tennis Number): 1.0-16.0
- UTR (Universal Tennis Rating): 1.0-16.0
- NTRP (National Tennis Rating Program): 1.5-7.0
- LTA Rating: Various scales

### SEEDING

Tournament-specific competitive ordering:

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

```ts
const seedingItem = {
  scaleType: 'SEEDING',
  scaleValue: 1, // Seed number (1 = top seed)
  scaleName: 'Tournament Seeding',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};

tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: seedingItem,
});
```

Seeding values determine draw placement and are typically generated from rankings or ratings.

## Scale Item Structure

### Basic Structure

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

```typescript
type ScaleItem = {
  scaleType: 'RANKING' | 'RATING' | 'SEEDING';
  scaleValue: number | object; // Numeric value or complex object
  scaleName: string; // Identifier for the scale system
  eventType: 'SINGLES' | 'DOUBLES' | 'TEAM';
  scaleDate: string; // ISO date (YYYY-MM-DD)

  // Optional attributes
  scaleAttributes?: {
    accessor?: string; // Path to nested value
    [key: string]: any; // Additional metadata
  };
};
```

### Simple Numeric Values

Most scale items use simple numeric values:

```ts
// ATP Ranking
const atpRanking = {
  scaleType: 'RANKING',
  scaleValue: 7,
  scaleName: 'ATP',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};

// UTR Rating
const utrRating = {
  scaleType: 'RATING',
  scaleValue: 12.5,
  scaleName: 'UTR',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};
```

### Complex Object Values

Scale values can be objects with multiple attributes:

```ts
// NTRP with additional metadata
const complexScaleItem = {
  scaleType: 'RATING',
  scaleValue: {
    ntrpRating: 4.5,
    ratingYear: '2024',
    ustaRatingType: 'C', // Computer-generated
    district: 'SoCal',
  },
  scaleName: 'NTRP',
  eventType: 'DOUBLES',
  scaleDate: '2024-01-01',
};

// Use accessor to specify which attribute is the primary value
const scaleAttributes = {
  scaleType: 'RATING',
  scaleName: 'NTRP',
  eventType: 'DOUBLES',
  accessor: 'ntrpRating', // Points to the numeric rating value
};
```

**See:** [Accessors](./accessors.mdx) for detailed accessor documentation.

## Setting Scale Items

### Single Scale Item

Set one scale item for a participant:

<!-- docs-fences:setup -->

```ts
tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: 8.3,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
});
```

### Multiple Scale Items

Set multiple scale items at once. `setParticipantScaleItems` takes `scaleItemsWithParticipantIds`, a list of
`{ participantId, scaleItems }`; a bare `participantId` and `scaleItems` are ignored and nothing is written.

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

```ts
tournamentEngine.setParticipantScaleItems({
  scaleItemsWithParticipantIds: [
    {
      participantId,
      scaleItems: [
        {
          scaleType: 'RATING',
          scaleValue: 8.3,
          scaleName: 'WTN',
          eventType: 'SINGLES',
          scaleDate: '2024-06-15',
        },
        {
          scaleType: 'RATING',
          scaleValue: 7.8,
          scaleName: 'WTN',
          eventType: 'DOUBLES',
          scaleDate: '2024-06-15',
        },
        {
          scaleType: 'RANKING',
          scaleValue: 142,
          scaleName: 'ATP',
          eventType: 'SINGLES',
          scaleDate: '2024-06-15',
        },
      ],
    },
  ],
});
```

### Bulk Setting for Multiple Participants

Set scale items for many participants efficiently:

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

```ts
const participantScaleItems = [
  {
    participantId: participantIds[0],
    scaleItems: [
      { scaleType: 'RATING', scaleValue: 10.2, scaleName: 'WTN', eventType: 'SINGLES', scaleDate: '2024-06-15' },
    ],
  },
  {
    participantId: participantIds[1],
    scaleItems: [
      { scaleType: 'RATING', scaleValue: 9.8, scaleName: 'WTN', eventType: 'SINGLES', scaleDate: '2024-06-15' },
    ],
  },
];

// one call for every participant
tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds: participantScaleItems });
```

## Retrieving Scale Items

### Get Specific Scale Item

Retrieve the most recent scale item matching specific criteria:

**API Reference:** [getParticipantScaleItem](/docs/governors/query-governor#getparticipantscaleitem)

```ts
const { scaleItem } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});

// Returns the most recently set scale item
console.log(scaleItem.scaleValue); // 8.3
console.log(scaleItem.scaleDate); // '2024-06-15'
```

**Important:** When multiple scale items match the criteria, the one **set most recently** (latest `createdAt`) is
returned — not the one with the latest `scaleDate`. `scaleDate` is stored as the time item's `itemDate` and is not used
to choose between values.

### Get All Scale Items

Retrieve all scale items for a participant:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const {
  participants: [participant],
} = tournamentEngine.getParticipants({
  participantFilters: { participantIds: [participantId] },
});

// Scale items are stored as time items whose itemType is 'SCALE.{scaleType}.{eventType}.{scaleName}'
participant.timeItems?.forEach((timeItem) => {
  if (timeItem.itemType.startsWith('SCALE.')) {
    console.log(`${timeItem.itemType}: ${timeItem.itemValue}`);
  }
});
```

### Filter by Scale Type

Get all ratings, rankings, or seedings:

```ts
const {
  participants: [participant],
} = tournamentEngine.getParticipants({
  participantFilters: { participantIds: [participantId] },
});

const ratings = participant.timeItems?.filter((item) => item.itemType.startsWith('SCALE.RATING.'));

const rankings = participant.timeItems?.filter((item) => item.itemType.startsWith('SCALE.RANKING.'));
```

## Time Items Integration

Scale items are stored as [Time Items](./timeItems.md), providing temporal validity:

```ts
// Scale item as time item: itemType is 'SCALE.{scaleType}.{eventType}.{scaleName}'
const storedTimeItem = {
  itemType: 'SCALE.RATING.SINGLES.WTN',
  itemValue: 8.3,
  itemDate: '2024-06-15',
  createdAt: '2024-06-15T10:30:00Z',
};
```

### Historical Values

Maintain history of participant ratings/rankings:

```ts
// Set the January rating first
tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: 7.8,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-01-15',
  },
});

// Then set the updated June rating
tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: 8.3,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
});

// getParticipantScaleItem returns the June value because it was set last
// (setting January after June would return the January value: scaleDate does not decide)
const { scaleItem } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});

console.log(scaleItem.scaleValue); // 8.3 (most recently set)
```

## Generating Seeding Scale Items

Seeding determines participant placement within draw structures. The Competition Factory provides three approaches for generating seeding scale items:

1. **Client-Implemented Seeding** - Full control over seed order determination
2. **Factory getScaledEntries()** - Helper method for sorting entries by scale values
3. **Factory autoSeeding()** - Automatic seeding generation (saving it is a separate call)

### Client-Implemented Seeding

Organizations often have proprietary methods for determining seed order, especially for:

- **Doubles/Team events** - Combining individual ratings
- **Multiple rating systems** - Prioritizing which scale to use
- **Confidence bands** - Grouping participants by rating confidence
- **Custom rules** - Organization-specific seeding policies

**Pattern:**

1. Retrieve entries and determine seeds count
2. Implement custom logic to sort/order participants
3. Generate seeding scale items from sorted list
4. Save scale items to participants

**Example (from TMX):**

**API Reference:** [getParticipantScaleItem](/docs/governors/query-governor#getparticipantscaleitem)

```ts
import { fixtures, tournamentEngine } from 'competition-factory';

// Step 1: Get entries and seeds count
const { seedsCount, stageEntries } = tournamentEngine.getEntriesAndSeedsCount({
  policyDefinitions: fixtures.policies.POLICY_SEEDING_DEFAULT,
  eventId,
  stage: 'MAIN',
});

// each entered participant's WTN singles rating: { wtnRating, confidence }
const { participants: entered } = tournamentEngine.getParticipants({
  participantFilters: { participantIds: stageEntries.map((entry) => entry.participantId) },
  withScaleValues: true,
});
const wtnOf = (participant) => participant.ratings?.SINGLES?.find(({ scaleName }) => scaleName === 'WTN')?.scaleValue;

// Step 2: Implement custom sorting logic
// Group participants by rating confidence bands (high, medium, low)
const getConfidenceBand = (confidence) => (confidence >= 80 ? 'high' : confidence >= 50 ? 'medium' : 'low');
const bandedParticipants = { high: [], medium: [], low: [] };
for (const participant of entered) {
  const confidence = wtnOf(participant)?.confidence ?? 0;
  bandedParticipants[getConfidenceBand(confidence)].push(participant);
}

// Sort within each confidence band (a lower WTN is stronger), then concatenate
const byRating = (a, b) => (wtnOf(a)?.wtnRating ?? 99) - (wtnOf(b)?.wtnRating ?? 99);
const scaledEntries = [
  ...bandedParticipants.high.sort(byRating),
  ...bandedParticipants.medium.sort(byRating),
  ...bandedParticipants.low.sort(byRating),
].slice(0, seedsCount);

// Step 3: Generate seeding scale items
const scaleAttributes = {
  scaleType: 'SEEDING',
  scaleName: eventId,
  eventType: 'SINGLES',
};

const { scaleItemsWithParticipantIds } = tournamentEngine.generateSeedingScaleItems({
  scaleAttributes,
  scaledEntries, // Pre-sorted by client
  stageEntries,
  seedsCount,
  scaleName: eventId,
});

// Step 4: Save to participants
tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
```

**Key Points:**

- **Seed order determination is client responsibility** - The factory doesn't know how to interpret proprietary rating systems
- **generateSeedingScaleItems() assigns seed numbers** - Based on the order of participants in `scaledEntries`
- **First participant in array = Seed 1** - The array order determines seeding

### Using Factory getScaledEntries()

For simpler cases where standard sorting by a scale value is sufficient, use `getScaledEntries()`:

**API Reference:** [generateSeedingScaleItems](/docs/governors/generation-governor#generateseedingscaleitems)

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

```ts
// Step 1: Get scaled entries sorted by scale value
const stage = 'MAIN';
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId,
  stage,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
    accessor: 'wtnRating',
  },
  sortDescending: true, // highest rating first
});

// Step 2: Get seeds count, and the stage's entries (every entry receives a SEEDING item: unseeded ones none)
const { seedsCount, stageEntries } = tournamentEngine.getEntriesAndSeedsCount({
  policyDefinitions: POLICY_SEEDING_DEFAULT,
  eventId,
  stage,
});

// Step 3: Take top N entries and generate seeding
const topEntries = scaledEntries.slice(0, seedsCount);

const { scaleItemsWithParticipantIds } = tournamentEngine.generateSeedingScaleItems({
  scaleAttributes: {
    scaleType: 'SEEDING',
    scaleName: eventId,
    eventType: 'SINGLES',
  },
  scaledEntries: topEntries,
  stageEntries, // required: the entries that receive a SEEDING item
  seedsCount,
  scaleName: eventId,
});

// Step 4: Save to participants
tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
```

**See:** [queryGovernor.getScaledEntries](/docs/governors/query-governor#getscaledentries) for complete documentation.

### Using Factory autoSeeding()

For automated seeding generation. `autoSeeding` returns the seeding as `scaleItemsWithParticipantIds` and writes
nothing; save it with `setParticipantScaleItems`. A seeding policy and a draw size decide how many seeds there are:

**API Reference:** [getScaledEntries](/docs/governors/query-governor#getscaledentries)

**API Reference:** [getEntriesAndSeedsCount](/docs/governors/query-governor#getentriesandseedscount)

**API Reference:** [generateSeedingScaleItems](/docs/governors/generation-governor#generateseedingscaleitems)

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

```ts
import { fixtures, tournamentEngine } from 'competition-factory';

// Generate seeding from WTN ratings
const { scaleItemsWithParticipantIds, error } = tournamentEngine.autoSeeding({
  eventId,
  drawSize: 32,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
  policyDefinitions: fixtures.policies.POLICY_SEEDING_DEFAULT, // seeds count by draw size
});

// Save it: until this call no participant has a seeding
if (!error) tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
```

**Limitations:**

- Sorts ascending by default, whatever the scaleType (lowest value seeded first); pass `sortDescending: true` (or
  `scaleAttributes.ascending: false`) to seed the highest value first
- A custom comparator can be passed as `scaleSortMethod`; logic that combines several scales or bands (confidence
  bands, multiple scales, etc.) is better done client-side, as above
- Best for simple single-scale seeding scenarios

**See:** [Auto Seeding](/docs/governors/draws-governor#autoseeding) for complete documentation.

## Scale Attributes

**Scale attributes** define criteria for retrieving or matching scale items:

**API Reference:** [autoSeeding](/docs/governors/draws-governor#autoseeding)

```typescript
type ScaleAttributes = {
  scaleType: 'RANKING' | 'RATING' | 'SEEDING';
  scaleName: string;
  eventType: 'SINGLES' | 'DOUBLES' | 'TEAM';
  accessor?: string; // For complex scaleValue objects
};
```

### Basic Matching

```ts
const scaleAttributes = {
  scaleType: 'RATING',
  scaleName: 'WTN',
  eventType: 'SINGLES',
};

// Finds the most recent WTN singles rating
const { scaleItem } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes,
});
```

### With Accessor

When scale values are objects, use accessor to specify the value location:

**API Reference:** [getParticipantScaleItem](/docs/governors/query-governor#getparticipantscaleitem)

```ts
const scaleAttributes = {
  scaleType: 'RATING',
  scaleName: 'NTRP',
  eventType: 'DOUBLES',
  accessor: 'ntrpRating', // Extract this property from scaleValue object
};

tournamentEngine.setParticipantScaleItem({
  participantId,
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: { ntrpRating: 4.5, ratingYear: '2024' },
    scaleName: 'NTRP',
    eventType: 'DOUBLES',
    scaleDate: '2024-01-01',
  },
});

const { scaleItem } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes,
});

// With the accessor, scaleValue is the extracted value and rawValue the stored object
expect(scaleItem.scaleValue).toBe(4.5);
expect(scaleItem.rawValue).toEqual({ ntrpRating: 4.5, ratingYear: '2024' });
```

**See:** [Accessors](./accessors.mdx) for comprehensive accessor documentation.

## Practical Examples

### Tournament Entry with Ratings

**API Reference:** [getParticipantScaleItem](/docs/governors/query-governor#getparticipantscaleitem)

```ts
// Add participants with ratings
const participants = [
  {
    participantId: 'player-1',
    participantType: 'INDIVIDUAL',
    participantRole: 'COMPETITOR',
    person: {
      standardGivenName: 'Roger',
      standardFamilyName: 'Federer',
    },
  },
  {
    participantId: 'player-2',
    participantType: 'INDIVIDUAL',
    participantRole: 'COMPETITOR',
    person: {
      standardGivenName: 'Rafael',
      standardFamilyName: 'Nadal',
    },
  },
];

tournamentEngine.addParticipants({ participants });

// Set ratings
tournamentEngine.setParticipantScaleItem({
  participantId: 'player-1',
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: 10.5,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
});

tournamentEngine.setParticipantScaleItem({
  participantId: 'player-2',
  scaleItem: {
    scaleType: 'RATING',
    scaleValue: 10.3,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
});
```

### Seeding from Rankings

**API Reference:** [addParticipants](/docs/governors/participant-governor#addparticipants)

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

```ts
// Set ATP rankings
const rankings = [
  { participantId: participantIds[0], ranking: 1 },
  { participantId: participantIds[1], ranking: 2 },
  { participantId: participantIds[2], ranking: 5 },
  { participantId: participantIds[3], ranking: 8 },
];

rankings.forEach(({ participantId, ranking }) => {
  tournamentEngine.setParticipantScaleItem({
    participantId,
    scaleItem: {
      scaleType: 'RANKING',
      scaleValue: ranking,
      scaleName: 'ATP',
      eventType: 'SINGLES',
      scaleDate: '2024-06-15',
    },
  });
});

// Seed from rankings, then save the seeding
const { scaleItemsWithParticipantIds } = tournamentEngine.autoSeeding({
  eventId,
  drawSize: 32,
  scaleAttributes: { scaleType: 'RANKING', scaleName: 'ATP', eventType: 'SINGLES' },
  policyDefinitions: fixtures.policies.POLICY_SEEDING_DEFAULT,
});
tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
```

### Multiple Rating Systems

Maintain ratings in different systems:

**API Reference:** [setParticipantScaleItem](/docs/governors/participant-governor#setparticipantscaleitem)

**API Reference:** [autoSeeding](/docs/governors/draws-governor#autoseeding)

```ts
const multipleRatings = [
  {
    scaleType: 'RATING',
    scaleValue: 10.2,
    scaleName: 'WTN',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
  {
    scaleType: 'RATING',
    scaleValue: 11.5,
    scaleName: 'UTR',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
  {
    scaleType: 'RATING',
    scaleValue: 5.0,
    scaleName: 'NTRP',
    eventType: 'SINGLES',
    scaleDate: '2024-06-15',
  },
];

tournamentEngine.setParticipantScaleItems({
  scaleItemsWithParticipantIds: [{ participantId, scaleItems: multipleRatings }],
});

// Retrieve specific rating
const { scaleItem: wtn } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});

const { scaleItem: utr } = tournamentEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'UTR',
    eventType: 'SINGLES',
  },
});
```

### Singles and Doubles Ratings

Participants can have different ratings for each event type:

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

**API Reference:** [getParticipantScaleItem](/docs/governors/query-governor#getparticipantscaleitem)

```ts
tournamentEngine.setParticipantScaleItems({
  scaleItemsWithParticipantIds: [
    {
      participantId,
      scaleItems: [
        {
          scaleType: 'RATING',
          scaleValue: 9.2,
          scaleName: 'WTN',
          eventType: 'SINGLES',
          scaleDate: '2024-06-15',
        },
        {
          scaleType: 'RATING',
          scaleValue: 8.7, // Different rating for doubles
          scaleName: 'WTN',
          eventType: 'DOUBLES',
          scaleDate: '2024-06-15',
        },
      ],
    },
  ],
});
```

## Best Practices

### Date Format Requirements

**CRITICAL:** Scale dates **MUST** use ISO 8601 date format (`YYYY-MM-DD`). The factory will not function correctly with other date formats:

**API Reference:** [setParticipantScaleItems](/docs/governors/participant-governor#setparticipantscaleitems)

```ts
// ✓ CORRECT - ISO 8601 format (YYYY-MM-DD)
const scaleDate = '2024-06-15';

// ✗ WRONG - These formats will cause errors
const badDate1 = '06/15/2024'; // US format - not supported
const badDate2 = '15-06-2024'; // European format - not supported
const badDate3 = '15/06/2024'; // Slash format - not supported
const badDate4 = '2024.06.15'; // Dot format - not supported
```

**Date Format Specification:**

- **Required format**: `YYYY-MM-DD`
- **Year**: 4 digits (e.g., `2024`)
- **Month**: 2 digits, zero-padded (e.g., `01` for January, `12` for December)
- **Day**: 2 digits, zero-padded (e.g., `01`, `15`, `31`)
- **Separator**: hyphen (`-`) only

### Scale Name Consistency

Use consistent scale names across your tournament:

```ts
// Define constants for scale names
const SCALE_NAMES = {
  WTN: 'WTN',
  UTR: 'UTR',
  NTRP: 'NTRP',
  ATP: 'ATP',
  WTA: 'WTA',
};

// Use consistently
const scaleItem = {
  scaleType: 'RATING',
  scaleValue: 8.3,
  scaleName: SCALE_NAMES.WTN, // ✓ Good
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};
```

### Event Type Alignment

Ensure scale items match the event they're used for:

```ts
// For singles event, use singles ratings
tournamentEngine.autoSeeding({
  eventId,
  drawSize: 32,
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES', // ✓ Matches event type
  },
  policyDefinitions: fixtures.policies.POLICY_SEEDING_DEFAULT,
});
```

### Complex Values with Accessors

When using object scale values, always provide accessor for operations. An object value is read only at its
accessor — the one the call passes (`accessor`, or `scaleAttributes.accessor`), else the scale's declared `accessor`
in `ratingsParameters` (`wtnRating` for WTN). No other property is read in its place, so a custom scale whose values
are objects, with no declared accessor, needs one passed: without it every value is unrated.

**API Reference:** [autoSeeding](/docs/governors/draws-governor#autoseeding)

```ts
// Complex scale value
const scaleItem = {
  scaleType: 'RATING',
  scaleValue: {
    rating: 4.5,
    year: '2024',
    type: 'C',
  },
  scaleName: 'NTRP',
  eventType: 'SINGLES',
  scaleDate: '2024-06-15',
};

// Always provide accessor for retrieval and seeding
const scaleAttributes = {
  scaleType: 'RATING',
  scaleName: 'NTRP',
  eventType: 'SINGLES',
  accessor: 'rating', // ✓ Specifies which property is the numeric value
};
```

## Reading a scale value as a number

Scale values are not consistently numeric across data sources, and getting the
coercion wrong is silent rather than loud. Use the exported helper rather than
writing the extraction by hand:

```ts
import { resolveScaleValueNumber, hasScaleValueNumber } from 'competition-factory';

resolveScaleValueNumber({ utrRating: '12.48' }, { scaleName: 'UTR' }); // 12.48
resolveScaleValueNumber({ utrRating: '' }, { scaleName: 'UTR' }); // undefined
resolveScaleValueNumber(0); // 0
resolveScaleValueNumber({ confidence: 80 }, { scaleName: 'WTN' }); // undefined: WTN is read at wtnRating only
resolveScaleValueNumber({ rating: 4.5 }, { accessor: 'rating' }); // 4.5
resolveScaleValueNumber({ rating: 4.5 }); // undefined: no accessor to read it at
```

Three properties matter, and each corresponds to a defect this helper exists to
prevent:

- **Values may be strings.** Ingested records commonly store `'12.48'` rather
  than `12.48`, so a `typeof value === 'number'` test silently discards every
  real rating while passing every generated fixture.
- **An empty string is not zero.** Records carry `''` for a participant with no
  rating on that scale. `Number('')` is `0`, and `0` on a scale declared
  `[1, 16]` is below the floor — an invented rating rather than a missing one.
  Always coerce with `Number.parseFloat` plus a `NaN` guard.
- **Zero is a legitimate rating.** `PSA`, `SQUASH_LEVELS`, `ITTF` and `BWF` all
  declare `0` inside their valid range. Truthiness tests (`if (value)`,
  `value || fallback`) therefore erase a real competitor — use
  `hasScaleValueNumber` to ask whether a value is present.

The helper returns `undefined` rather than a fallback; choosing a default is the
caller's decision and belongs where its consequences are visible.

## Related Documentation

- **[Accessors](./accessors.mdx)** - Accessing nested scale values
- **[Time Items](./timeItems.md)** - Temporal data storage
- **[Participants](./participants.md)** - Participant data management
- **[Auto Seeding](/docs/governors/draws-governor#autoseeding)** - Automatic seeding generation
- **[Participant Governor](/docs/governors/participant-governor)** - Scale item methods
