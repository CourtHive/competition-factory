---
title: Participant Generation
---

import BrowserOnly from '@docusaurus/BrowserOnly';
import MockParticipantsDemo from '../components/MockParticipantsDemo';

# Participant Generation

The mocksEngine generates individual, pair and team participants with demographics, rankings, and ratings. Participants can be created standalone or as part of tournament generation.

<BrowserOnly>{() => <MockParticipantsDemo />}</BrowserOnly>

:::note Sex vs Gender
In the [CODES](/docs/data-standards#codes) data model:

- **Persons have `sex`** - A biological attribute (MALE/FEMALE) stored in the `person` object
- **Events have `gender`** - A competition category attribute (MALE/FEMALE/MIXED/etc.) stored in the event object

When generating participants, use the `sex` parameter to specify the sex of the person objects. When creating events, use the `gender` parameter to specify the event category.
:::

## generateParticipants

Generate participants independently of tournaments:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  participantType: 'INDIVIDUAL',
});
```

## Participant Types

### Individual Participants

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  participantType: 'INDIVIDUAL', // Default
});
```

Each participant includes:

- **participantId**: Unique identifier
- **participantName**: Full name
- **person**: Person object with sex and location detail
- **participantType**: 'INDIVIDUAL'

### Pair Participants (Doubles)

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16, // Creates 16 pairs, returned with their 32 individuals
  participantType: 'PAIR',
  matchUpType: 'DOUBLES', // Forces PAIR generation
});
```

Or let matchUpType determine type:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16,
  matchUpType: 'DOUBLES', // Automatically creates PAIRs
});
```

### Team Participants

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 8, // Creates 8 teams, returned with their individual members
  participantType: 'TEAM',
});
```

### In-Context Expansion

Expand pair and team participants to include full individual participant objects:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16,
  participantType: 'PAIR',
  inContext: true, // Includes individualParticipants array with full objects
});

// Each PAIR now includes:
participants[0].individualParticipantIds; // ['id1', 'id2']
participants[0].individualParticipants; // [{ full participant object }, { full participant object }]
```

## Demographics

### Sex

Generate participants with a specific sex. The `sex` parameter sets the `person.sex` property for individual participants:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  sex: 'FEMALE', // Sets person.sex = 'FEMALE' for all participants
});

// Result:
participants[0].person.sex; // 'FEMALE'
```

Mixed sex (default):

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 100,
  // sex not specified - generates mixed MALE/FEMALE participants
});
```

Note: For pairs (doubles), all individuals within a pair will have the same sex:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16,
  participantType: 'PAIR',
  sex: 'MALE', // Creates male-male pairs (not mixed pairs)
});
```

For PAIR participants:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16,
  participantType: 'PAIR',
  sex: 'MALE', // Creates male-male pairs
});
```

### Names

Participants are generated with realistic first and last names from a built-in database.

#### Custom Person Data

Provide custom person data:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 10,
  personData: [
    { firstName: 'Serena', lastName: 'Williams', sex: 'FEMALE' },
    { firstName: 'Roger', lastName: 'Federer', sex: 'MALE' },
    // ... more persons
  ],
});
```

Participants will use provided names first, then generate additional names as needed.

### Nationality

#### Random Nationalities

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  nationalityCodesCount: 20, // Randomly select 20 different countries
  nationalityCodeType: 'ISO', // or 'IOC'
});
```

#### Specific Nationalities

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  nationalityCodes: ['USA', 'CAN', 'MEX', 'GBR', 'FRA'],
});
```

### Addresses

All participants are generated with addresses (city, state, postalCode) by default using random mock data. Use `addressProps` to control the distribution:

```ts
// Control count of unique address values
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  addressProps: {
    citiesCount: 20, // Number of unique cities
    statesCount: 10, // Number of unique states
    postalCodesCount: 30, // Number of unique postal codes
  },
});

// Without addressProps, random addresses are still generated
const { participants: defaultAddresses } = mocksEngine.generateParticipants({
  participantsCount: 50,
  // No addressProps - addresses automatically included
});
```

#### Address Profiles

Control specific address distributions:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 100,
  addressProps: {
    citiesProfile: {
      'New York': 30, // 30 participants from New York
      'Los Angeles': 25,
      Chicago: 15,
      Miami: 10,
    },
    statesProfile: {
      CA: 40, // 40 participants from California
      NY: 30,
      FL: 20,
    },
    postalCodesProfile: {
      10001: 15, // 15 participants with this postal code
      90210: 10,
    },
  },
});
```

## Rankings and Ratings

### Single Category with Rankings

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  category: {
    categoryName: 'U18',
    ageCategoryCode: 'U18',
  },
  consideredDate: '2024-06-01', // For age calculation
  rankingRange: [1, 500], // Assign rankings between 1-500
});
```

### Multiple Categories

Assign multiple rankings/ratings per participant:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  categories: [
    {
      categoryName: 'U18',
      ageCategoryCode: 'U18',
      ratingType: 'WTN',
    },
    {
      categoryName: 'U16',
      ageCategoryCode: 'U16',
      ratingType: 'UTR',
    },
  ],
});
```

### Rating Scales

Generate participants with specific rating types:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  category: {
    categoryName: 'Open',
    ratingType: 'WTN', // World Tennis Number
  },
  scaleAllParticipants: true, // Give all participants a rating
});
```

Without `scaleAllParticipants` (or `scaledParticipantsCount`), a random 20 to 30 participants are rated, whatever `participantsCount` is.

#### Control Scaled Participant Count

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 100,
  category: { categoryName: 'Open' },
  scaledParticipantsCount: 50, // Exactly 50 participants get ratings
});
```

## IDs and Prefixes

### Custom Participant IDs

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  idPrefix: 'player',
});

// Results in IDs like: player-I-0, player-I-1, etc.
// (I = Individual, P = Pair, T = Team)
```

### Pre-defined UUIDs

Use specific UUIDs for participants:

```ts
import { tools } from 'competition-factory';

const participantIds = tools.UUIDS(10); // Generate array of 10 UUIDs

const { participants } = mocksEngine.generateParticipants({
  participantsCount: 10,
  uuids: participantIds, // Use these specific IDs
});
```

The ids are used in order, one per generated participant. For `PAIR` and `TEAM` participants, each group's members take their ids before the group itself: two pairs from `['a', 'b', 'c', 'd', 'e', 'f']` are `c` (members `a`, `b`) and `f` (members `d`, `e`). The caller's array is not modified, and participants beyond the end of the list get generated ids.

### Pre-defined Person IDs

```ts
import { tools } from 'competition-factory';

const personIds = [tools.UUID(), tools.UUID(), tools.UUID()];

const { participants } = mocksEngine.generateParticipants({
  participantsCount: 10,
  personIds, // First 3 persons get these IDs
});
```

## Extensions

Add custom extensions to every generated person (they are stored on `person.extensions`, in place of the default
`regionCode` person extension):

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  personExtensions: [
    {
      name: 'customRating',
      value: { source: 'internal', version: '2.0' },
    },
  ],
});
```

## Advanced Options

### Values Instance Limit

Control uniqueness of generated values:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 100,
  valuesInstanceLimit: 5, // Max 5 participants can share any value
});
```

The limit takes precedence over `nationalityCodesCount`: with `participantsCount: 100`, `valuesInstanceLimit: 5` and `nationalityCodesCount: 2`, the participants are spread across 20 nationality codes (`participantsCount / valuesInstanceLimit`, rounded up), so no code is shared by more than 5.

## Integration with Tournaments

### Within Tournament Generation

```ts
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  participantsProfile: {
    participantsCount: 128,
    sex: 'FEMALE',
    category: {
      categoryName: 'U18',
      ageCategoryCode: 'U18',
    },
    addressProps: {
      citiesCount: 30,
    },
    nationalityCodesCount: 20,
  },
  drawProfiles: [{ drawSize: 64 }],
});
```

### Adding to Existing Tournament

```ts
import { tournamentEngine } from 'competition-factory';

// Generate participants separately
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 32,
  sex: 'MALE',
});

// Add to tournament
tournamentEngine.newTournamentRecord();
tournamentEngine.addParticipants({ participants });
```

## Team Participants Generation

### From Individual Participant Attributes

Create team participants based on attributes of individuals:

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  participantType: 'INDIVIDUAL',
  addressProps: {
    statesProfile: {
      CA: 20,
      TX: 20,
      NY: 24,
    },
  },
});

// Later, create teams from state attribute (setState takes a tournament record, not participants)
const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participants });
tournamentEngine.setState(tournamentRecord);
tournamentEngine.createTeamsFromParticipantAttributes({
  accessor: 'person.addresses.state',
});
```

Or specify `teamKey` in `participantsProfile`:

```ts
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  participantsProfile: {
    participantsCount: 64,
    teamKey: { accessor: 'person.addresses.state' }, // Create teams by state
    // Note: default addresses give nearly every individual its own state; addressProps groups them
  },
  drawProfiles: [
    {
      drawSize: 8,
      eventType: 'TEAM',
    },
  ],
});
```

:::tip Default Address Generation
Participants are automatically generated with addresses (city, state, postalCode) by default, but each individual draws its own state, so the default states are nearly all different and `teamKey: { accessor: 'person.addresses.state' }` makes many teams of one to a few players. Specify `addressProps` (`statesCount`, `statesProfile`) to put participants in fewer states and so into larger teams.
:::

## Common Patterns

### Testing with Specific Demographics

```ts
// All female participants from specific countries
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 64,
  sex: 'FEMALE',
  nationalityCodes: ['USA', 'CAN', 'GBR', 'AUS'],
  addressProps: {
    citiesCount: 20,
  },
});
```

### Testing Seeding with Rankings

```ts
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  participantsProfile: {
    participantsCount: 64,
    category: {
      categoryName: 'Open',
      ratingType: 'WTN',
    },
    scaleAllParticipants: true, // All get ratings for seeding
  },
  drawProfiles: [
    {
      drawSize: 32,
      seedsCount: 8, // Top 8 by rating will be seeded
    },
  ],
});
```

### Singles and Doubles Draws Together

```ts
const { tournamentRecord, eventIds } = mocksEngine.generateTournamentRecord({
  participantsProfile: {
    participantsCount: 64, // with a DOUBLES draw: 64 pairs and their 128 individuals
  },
  drawProfiles: [
    { drawSize: 32, eventType: 'SINGLES' },
    { drawSize: 16, eventType: 'DOUBLES' }, // a DOUBLES event; its pairs are not balanced by sex
  ],
});
```

### Testing with Debuggable IDs

```ts
const { participants } = mocksEngine.generateParticipants({
  participantsCount: 16,
  idPrefix: 'TEST',
  participantType: 'PAIR',
});

// IDs will be: TEST-P-0, TEST-P-1, etc.
// Making console output easier to read during debugging
```

## Participant Structure

### Individual Participant

```ts
{
  participantId: 'abc-123',
  participantRole: 'COMPETITOR',
  participantType: 'INDIVIDUAL',
  participantName: 'John Doe',
  person: {
    personId: 'xyz-789',
    standardGivenName: 'John',
    standardFamilyName: 'Doe',
    sex: 'MALE',
    nationalityCode: 'USA',
    addresses: [{
      city: 'New York',
      state: 'NY',
      postalCode: '10001',
      countryCode: 'USA',
    }],
  },
  timeItems: [{
    itemType: 'SCALE.RATING.SINGLES.WTN',
    itemValue: {
      wtnRating: 14.5,
      confidence: 80,
    },
  }],
}
```

### Pair Participant

```ts
{
  participantId: 'pair-123',
  participantType: 'PAIR',
  participantName: 'Doe/Smith',
  individualParticipantIds: ['abc-123', 'def-456'],
  // With inContext: true
  individualParticipants: [
    { /* full individual participant object */ },
    { /* full individual participant object */ },
  ],
}
```

## Pre-built participants (ingest pipelines)

`mocksEngine.generateTournamentRecord` accepts a top-level `participants` array. When supplied, factory uses the caller's participant pool as the entry source instead of synthesizing fresh mocks. This was added for ingest pipelines (e.g. `courthive-ingest`'s federation adapters) where stable provider-issued IDs need to survive through the canonical tournament record that mocksEngine produces.

### When to use

Use preset participants when you already have a Participant[] list with stable IDs from an upstream source and want factory to lay down the canonical draw shape around them:

- Federation HTML / CSV ingest where each player has a provider-issued ID.
- Migrating real tournament data into tournament records where the IDs come from a legacy system.
- Property tests that need named participants for assertion clarity.

For pure test fixtures with arbitrary mock data, use `participantsProfile` as before — synthesis is fine and often preferable.

### Minimal example

```ts
const participants = [
  {
    participantId: 'CZE1045200',
    participantType: 'INDIVIDUAL',
    participantRole: 'COMPETITOR',
    participantName: 'Černovický Jakub',
    person: { personId: 'CZE1045200', sex: 'MALE', nationalityCode: 'CZE' },
  },
  // ...32 total
];

const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
  tournamentName: 'Real Federation Data',
  participants,
  eventProfiles: [
    {
      eventName: 'Singles',
      eventType: 'SINGLES',
      gender: 'MALE',
      drawProfiles: [
        {
          drawSize: 32,
          participantsCount: 32,
          automated: false, // leave positionAssignments empty for manual placement
          idPrefix: 'main', // deterministic matchUpId: 'main-1-1', 'main-2-1', etc.
        },
      ],
    },
  ],
  setState: true,
});
```

### Behavior contract

When `participants` is a non-empty array:

- Factory calls `addParticipants` directly with your list.
- The synthesis path is fully suppressed: `addTournamentParticipants`, `generateEventParticipants`, and per-draw `uniqueDrawParticipants` generation are all skipped.
- `participantsProfile` synthesis fields (`participantsCount`, `participantType`, `sex`, etc.) are ignored — your pool is authoritative.
- Event-level filters still apply when selecting from your pool: `gender`, `eventType` (SINGLES → INDIVIDUAL, DOUBLES → PAIR, etc.), `participantType`. Supply participants that satisfy those filters, or the draw will run short on entries.
- For DOUBLES events, supply pre-formed PAIR participants in the list (see [Participant Types](#participant-types)).
- **Multiple events spanning different genders in one call are supported.** A single `generateTournamentRecord({ participants })` may define, for example, Boys Singles, Girls Singles, Boys Doubles, and Girls Doubles together: each event selects only its matching-gender participants (PAIRs are matched by their constituents), and participants consumed by one event are not reused by another. A gendered event selects by `event.gender`, not pool order, so a Boys event picks the males even if females appear first in the pool.

### End-to-end ingest pattern

The full pattern — generate canonical shape, then infill positions and outcomes from parsed source data:

<!-- doc-mock-examples:ignore — buildParticipantsFromUpstream is the reader's own parser; docs-fences:partial — buildParticipantsFromUpstream and parsedData are the reader's own parser and parsed data -->

```ts
import { mocksEngine, tournamentEngine } from 'competition-factory';

// 1. Build pool from parsed source. Include PAIR participants for DOUBLES.
const participants = buildParticipantsFromUpstream(parsedData);

// 2. Generate skeleton via mocksEngine. `automated: false` leaves
//    positionAssignments empty; factory still creates the matchUp graph,
//    winnerMatchUpId chain, and finishingPositionRange ranges.
tournamentEngine.reset();
const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
  tournamentName: parsedData.name,
  startDate: parsedData.startDate,
  endDate: parsedData.endDate,
  participants,
  eventProfiles: [
    {
      eventName: 'Singles',
      eventType: 'SINGLES',
      gender: 'MALE',
      drawProfiles: [
        {
          drawSize: 32,
          participantsCount: 32,
          automated: false,
          idPrefix: 'main',
        },
      ],
    },
  ],
  setState: true,
});

// 3. Inject R1 positions from parsed bracket.
const drawId = drawIds[0];
const drawDef = tournamentRecord.events[0].drawDefinitions[0];
const structureId = drawDef.structures[0].structureId;
for (const parsedR1 of parsedData.round1Matches) {
  const dp1 = parsedR1.roundPosition * 2 - 1;
  const dp2 = parsedR1.roundPosition * 2;
  tournamentEngine.assignDrawPosition({
    drawId,
    structureId,
    drawPosition: dp1,
    participantId: parsedR1.side1Id,
  });
  if (parsedR1.side2Id) {
    tournamentEngine.assignDrawPosition({
      drawId,
      structureId,
      drawPosition: dp2,
      participantId: parsedR1.side2Id,
    });
  } else {
    // explicit BYE — factory auto-advances the opposing side
    tournamentEngine.assignDrawPosition({ drawId, structureId, drawPosition: dp2, bye: true });
  }
}

// 4. Apply completed-match outcomes in round order so factory's advancement
//    chain is walked correctly (winner of R1Pn → drawPosition of R2P⌈n/2⌉).
const matchUps = tournamentRecord.events[0].drawDefinitions[0].structures[0].matchUps;
const lookup = new Map(matchUps.map((m) => [`${m.roundNumber}-${m.roundPosition}`, m.matchUpId]));
const ordered = parsedData.completedMatches.sort(
  (a, b) => a.roundNumber - b.roundNumber || a.roundPosition - b.roundPosition,
);
for (const m of ordered) {
  const matchUpId = lookup.get(`${m.roundNumber}-${m.roundPosition}`);
  tournamentEngine.setMatchUpStatus({
    drawId,
    matchUpId,
    matchUpStatus: 'COMPLETED',
    outcome: { winningSide: m.winningSide, scoreString: m.scoreString },
  });
}

// 5. Extract the final, populated record.
const finalRecord = tournamentEngine.getState().tournamentRecords[tournamentRecord.tournamentId];
```

### QUALIFYING and play-off structures

mocksEngine doesn't accept `stage: 'QUALIFYING'` on a standalone drawProfile — that flow expects qualifying via `qualifyingProfiles` nested in a MAIN drawProfile (which auto-creates a WINNER link). For ingest pipelines that want QUALIFYING as its own drawDefinition (no auto-link), use a separate drawProfile (factory defaults its `structure.stage` to `MAIN`) and **post-stamp** the stage after generation:

```ts
const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  eventProfiles: [{ drawProfiles: [{ drawSize: 32 }, { drawSize: 16 }] }], // MAIN, then the qualifying draw
});

// After generation, before serialization:
const qualDrawDef = tournamentRecord.events[0].drawDefinitions[1]; // 2nd drawProfile
qualDrawDef.structures[0].stage = 'QUALIFYING';
qualDrawDef.drawName = 'Qualifying';
```

The rankings engine's `stages: [MAIN]` filter then naturally excludes the QUALIFYING-stage participants from MAIN award profiles.

### Reference test

See `src/tests/documentation/presetParticipants.test.ts` for the canonical three-test fixture: SINGLES preset, the assignDrawPosition + setMatchUpStatus chain, and DOUBLES PAIR pre-supply.

## Tips

1. **Match participants to draw requirements** - Generate appropriate counts for your draw sizes
2. **Use sex parameter** when generating participants for gender-specific events (events where `event.gender` is MALE or FEMALE)
3. **Leverage addressProps** for testing geographic-based scenarios
4. **Set scaleAllParticipants: true** when all participants need rankings/ratings
5. **Use idPrefix** during development for easier debugging
6. **Pre-define personIds** when testing specific participant scenarios
7. **Control distributions** with profile objects for realistic scenarios

## Next Steps

- **[Tournament Generation](./mocks-engine-tournament-generation.md)** - Integrate participants into tournaments
- **[Advanced Patterns](./mocks-engine-patterns.md)** - Common testing patterns with participants
