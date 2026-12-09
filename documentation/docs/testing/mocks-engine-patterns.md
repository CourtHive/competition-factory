---
title: Advanced Patterns & Best Practices
---

# Advanced Patterns & Best Practices

This guide covers common testing patterns, best practices, and advanced techniques for using the mocksEngine effectively.

## Test Organization

### Shared Tournament Setup

Create reusable tournament setups:

```ts
import { mocksEngine } from 'competition-factory';
import { describe, beforeEach, it, expect } from 'vitest';

describe('Tournament Scheduling', () => {
  beforeEach(() => {
    // Use setState: true for convenience - no need to call setState in each test
    mocksEngine.generateTournamentRecord({
      drawProfiles: [{ drawSize: 16 }],
      venueProfiles: [{ courtsCount: 4 }],
      setState: true, // Auto-loads into tournamentEngine
    });
  });

  it('can schedule matches', () => {
    // Tournament already loaded - can use engine methods directly
    const { matchUps } = tournamentEngine.allCompetitionMatchUps({
      inContext: true, // Fully hydrated matchUps for scheduling
      nextMatchUps: true,
    });
    // Test scheduling logic...
  });

  it('detects scheduling conflicts', () => {
    // Tournament already loaded
    const { matchUps } = tournamentEngine.allCompetitionMatchUps({
      inContext: true, // Required for conflict detection
      nextMatchUps: true,
    });
    const { rowIssues } = tournamentEngine.proConflicts({ matchUps });
    // Test conflict detection...
  });
});
```

### Factory Functions

Create factory functions for common scenarios:

<!-- doc-mock-examples:ignore — two files: a helper module and the test that imports it; docs-fences:partial — two files: a helper module and a test that imports it by relative path -->

```ts
// test/helpers/tournamentFactory.js
export function createTournamentWithScheduling(options = {}) {
  const defaults = {
    drawProfiles: [{ drawSize: 16 }],
    venueProfiles: [{ courtsCount: 4 }],
    startDate: '2024-06-01',
  };

  return mocksEngine.generateTournamentRecord({
    ...defaults,
    ...options,
  });
}

export function createDoublesAndSinglesTournament() {
  return mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 64 },
    drawProfiles: [
      { drawSize: 32, eventType: 'SINGLES' },
      { drawSize: 16, eventType: 'DOUBLES' },
    ],
  });
}

// In tests:
import { createTournamentWithScheduling } from './helpers/tournamentFactory';

test('scheduling test', () => {
  const { tournamentRecord } = createTournamentWithScheduling({
    drawProfiles: [{ drawSize: 32 }],
  });
  // ...
});
```

## Testing Draw Structures

### Complete Draw Generation

Test a complete draw with qualifying structure. Note that qualifying is a stage within the draw, not a separate draw:

```ts
test('generates complete championship draw with qualifying', () => {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    participantsProfile: {
      participantsCount: 128,
      sex: 'FEMALE',
      category: { categoryName: 'Open', ratingType: 'WTN' },
      scaleAllParticipants: true,
    },
    drawProfiles: [
      {
        drawSize: 64,
        drawName: "Women's Singles Championship",
        seedsCount: 16,
        qualifyingProfiles: [
          {
            roundTarget: 1, // Qualifiers enter round 1 of main draw
            structureProfiles: [
              {
                stageSequence: 1,
                drawSize: 16, // 16 players compete for 8 spots
                qualifyingPositions: 8, // 8 positions for qualifiers
                seedsCount: 4,
              },
            ],
          },
        ],
        completionGoal: 40, // Complete 40 matchUps total
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);

  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const qualifyingMatches = matchUps.filter((m) => m.stage === 'QUALIFYING');
  const mainDrawMatches = matchUps.filter((m) => m.stage === 'MAIN');

  expect(qualifyingMatches.length).toBe(8); // 16 players = 8 matches
  expect(mainDrawMatches.length).toBe(63); // 64-draw = 63 matches
  expect(drawIds.length).toBe(1); // Single draw with qualifying stage
});
```

### Testing Playoff Structures

```ts
test('generates playoffs for positions', () => {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 16,
        withPlayoffs: {
          roundProfiles: [{ 3: 1 }], // Playoff for the losers of round 3 (the semifinals): 3rd/4th place
          playoffAttributes: {
            '0-3': { name: 'Bronze Medal Match', abbreviation: 'BM' },
          },
        },
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: drawIds[0] });

  const playoffStructures = drawDefinition.structures.filter((s) => s.stage === 'PLAY_OFF');

  expect(playoffStructures.length).toBeGreaterThan(0);
});
```

### Recursive Playoff Structures (COMPASS-like Topologies)

The `withPlayoffs` parameter supports recursive nesting via `roundPlayoffs`. This enables building multi-level playoff trees — such as a full COMPASS draw — in a single `generateTournamentRecord` call:

```ts
test('generates full COMPASS topology via recursive withPlayoffs', () => {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 32,
        drawName: 'East',
        withPlayoffs: {
          roundProfiles: [{ 1: 1 }, { 2: 1 }, { 3: 1 }],
          playoffAttributes: {
            '0-1': { name: 'West', abbreviation: 'W' },
            '0-2': { name: 'North', abbreviation: 'N' },
            '0-3': { name: 'Northeast', abbreviation: 'NE' },
          },
          roundPlayoffs: {
            1: {
              // Sub-playoffs from West's losers
              roundProfiles: [{ 1: 1 }, { 2: 1 }],
              playoffAttributes: {
                '0-1': { name: 'South', abbreviation: 'S' },
                '0-2': { name: 'Southwest', abbreviation: 'SW' },
              },
              roundPlayoffs: {
                1: {
                  // Sub-playoffs from South's losers
                  roundProfiles: [{ 1: 1 }],
                  playoffAttributes: {
                    '0-1': { name: 'Southeast', abbreviation: 'SE' },
                  },
                },
              },
            },
            2: {
              // Sub-playoffs from North's losers
              roundProfiles: [{ 1: 1 }],
              playoffAttributes: {
                '0-1': { name: 'Northwest', abbreviation: 'NW' },
              },
            },
          },
        },
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);
  const { drawDefinition } = tournamentEngine.getEvent({ drawId: drawIds[0] });

  // Full COMPASS: 8 structures, 7 LOSER links, 72 matchUps
  expect(drawDefinition.structures.length).toBe(8);
  expect(drawDefinition.links.length).toBe(7);

  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  expect(matchUps.length).toBe(72);
});
```

The `roundPlayoffs` field maps a source round number to a child `WithPlayoffsArgs` object. Each child can itself contain `roundPlayoffs`, enabling arbitrarily deep trees. See [Custom Playoff Topologies](/docs/concepts/draw-links#custom-playoff-topologies) and the [withPlayoffs API reference](/docs/governors/generation-governor#withplayoffs) for the full type definition and more examples.

## Testing Scheduling Scenarios

### Auto-Scheduling with Conflict Detection

```ts
test('detects participant conflicts in scheduling', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 32 },
    drawProfiles: [
      { drawSize: 16, eventType: 'SINGLES', idPrefix: 'singles' },
      { drawSize: 8, eventType: 'DOUBLES', idPrefix: 'doubles' },
    ],
    venueProfiles: [{ courtsCount: 5 }],
  });

  tournamentEngine.setState(tournamentRecord);

  // Schedule all matches
  let { matchUps } = tournamentEngine.allCompetitionMatchUps({
    inContext: true,
    nextMatchUps: true,
  });

  const scheduledDate = tournamentRecord.startDate; // a date within the mock's dates

  const result = tournamentEngine.proAutoSchedule({
    scheduledDate,
    matchUps,
  });

  expect(result.success).toBe(true);

  // Verify no conflicts
  ({ matchUps } = tournamentEngine.allCompetitionMatchUps({
    inContext: true,
    nextMatchUps: true,
    matchUpFilters: { scheduledDate },
  }));

  const { rowIssues } = tournamentEngine.proConflicts({ matchUps });
  const conflicts = Object.values(rowIssues)
    .flat()
    .filter((issue) => issue.issue === 'CONFLICT');

  expect(conflicts.length).toBe(0);
});
```

### Time-based Scheduling

```ts
test('schedules matches with time slots', () => {
  const { tournamentRecord, venueIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16 }],
    venueProfiles: [
      {
        courtsCount: 4,
        startTime: '08:00',
        endTime: '20:00',
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);

  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const scheduledDate = tournamentRecord.startDate; // a date within the mock's dates

  matchUps.slice(0, 4).forEach((matchUp, index) => {
    const scheduledTime = `${8 + index * 2}:00`;

    tournamentEngine.addMatchUpScheduleItems({
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
      schedule: {
        scheduledDate,
        scheduledTime,
      },
    });
  });

  const { dateMatchUps } = tournamentEngine.competitionScheduleMatchUps({
    matchUpFilters: { scheduledDate },
  });

  expect(dateMatchUps.length).toBe(4);
  expect(dateMatchUps[0].schedule.scheduledTime).toBeDefined();
});
```

## Testing Match Completion

### Progressive Completion with Stage/Round Filters

Use `completeDrawMatchUps` with `stage` and `roundNumber` filters to declaratively complete specific portions of a draw:

```ts
test('completes FMLC draw stage by stage', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, drawType: 'FIRST_MATCH_LOSER_CONSOLATION' }],
  });

  const event = tournamentRecord.events[0];
  const drawDefinition = event.drawDefinitions.find((d) => d.drawId === drawId);

  // Step 1: Complete only MAIN round 1
  mocksEngine.completeDrawMatchUps({
    tournamentRecord,
    drawDefinition,
    event,
    stage: 'MAIN',
    roundNumber: 1,
    completeAllMatchUps: '6-3 6-4',
  });

  // Step 2: Complete remaining MAIN rounds
  mocksEngine.completeDrawMatchUps({
    tournamentRecord,
    drawDefinition,
    event,
    completeAllMatchUps: '6-1 6-1',
    stage: 'MAIN',
  });

  // Step 3: Complete CONSOLATION
  mocksEngine.completeDrawMatchUps({
    tournamentRecord,
    drawDefinition,
    event,
    completeAllMatchUps: '6-2 6-2',
    stage: 'CONSOLATION',
  });

  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  const completed = matchUps.filter((m) => m.matchUpStatus === 'COMPLETED');
  expect(completed.length).toBeGreaterThan(0);
});
```

### Score Removal and Reversal Testing

Use `removeMatchUpOutcome` to test score removal paths, consolation cleanup, and participant redirection:

```ts
test('removes outcomes and tests cleanup paths', () => {
  const {
    drawIds: [drawId],
    tournamentRecord,
  } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 4 }],
    completeAllMatchUps: true,
  });

  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();

  // Must remove from latest round backward
  const final = matchUps.find((m) => m.roundNumber === 2);
  mocksEngine.removeMatchUpOutcome({ tournamentRecord, drawId, matchUpId: final.matchUpId });

  const semi = matchUps.find((m) => m.roundNumber === 1);
  mocksEngine.removeMatchUpOutcome({ tournamentRecord, drawId, matchUpId: semi.matchUpId });

  tournamentEngine.setState(tournamentRecord);
  const { matchUps: updated } = tournamentEngine.allTournamentMatchUps();
  const reset = updated.find((m) => m.matchUpId === semi.matchUpId);
  expect(reset.matchUpStatus).toBe('TO_BE_PLAYED');
});
```

### Progressive Completion (Manual)

Test draw advancement through rounds with manual outcome application:

```ts
test('advances draw through rounds', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8, idPrefix: 'match' }],
  });

  tournamentEngine.setState(tournamentRecord);

  // Complete first round
  let { matchUps } = tournamentEngine.allTournamentMatchUps();
  const firstRoundMatches = matchUps.filter((m) => m.roundNumber === 1);

  firstRoundMatches.forEach((matchUp) => {
    const { outcome } = mocksEngine.generateOutcome({
      matchUpFormat: matchUp.matchUpFormat,
      winningSide: 1,
    });

    tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
      outcome,
    });
  });

  // Verify second round is ready
  ({ matchUps } = tournamentEngine.allTournamentMatchUps());
  const secondRoundMatches = matchUps.filter((m) => m.roundNumber === 2);

  expect(secondRoundMatches.every((m) => m.sides.every((s) => s.participantId))).toBe(true);
});
```

### Different Match Outcomes

Test various outcome scenarios:

```ts
test('handles various match outcomes', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 8,
        outcomes: [
          { roundNumber: 1, roundPosition: 1, matchUpStatus: 'COMPLETED', scoreString: '6-4 6-2', winningSide: 1 },
          { roundNumber: 1, roundPosition: 2, matchUpStatus: 'RETIRED', winningSide: 1 },
          { roundNumber: 1, roundPosition: 3, matchUpStatus: 'WALKOVER', winningSide: 2 },
          { roundNumber: 1, roundPosition: 4, matchUpStatus: 'DEFAULTED', winningSide: 1 },
        ],
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);
  const { completedMatchUps } = tournamentEngine.tournamentMatchUps();

  expect(completedMatchUps.length).toBe(4);
  expect(completedMatchUps.map((m) => m.matchUpStatus).sort()).toEqual([
    'COMPLETED',
    'DEFAULTED',
    'RETIRED',
    'WALKOVER',
  ]);
});
```

## Testing Participant Scenarios

### Entry Status Testing

```ts
test('manages alternates and direct acceptances', () => {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    participantsProfile: { participantsCount: 50 },
    drawProfiles: [
      {
        drawSize: 32,
        // 32 get DIRECT_ACCEPTANCE, 18 remain as potential alternates
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);

  const { participants } = tournamentEngine.getParticipants();
  const { event } = tournamentEngine.getEvent({ drawId: drawIds[0] });
  const { entries } = event;

  const directAcceptance = entries.filter((e) => e.entryStatus === 'DIRECT_ACCEPTANCE');
  const remaining = participants.length - directAcceptance.length;

  expect(directAcceptance.length).toBe(32);
  expect(remaining).toBe(18);
});
```

### Seeding Tests

```ts
test('seeds participants by rating', () => {
  const { tournamentRecord, drawIds } = mocksEngine.generateTournamentRecord({
    participantsProfile: {
      participantsCount: 64,
      category: { categoryName: 'Open', ratingType: 'WTN' },
      scaleAllParticipants: true,
    },
    drawProfiles: [
      {
        drawSize: 32,
        seedsCount: 8,
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);

  const drawId = drawIds[0];
  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const { structureId, seedAssignments } = drawDefinition.structures[0]; // seedAssignments live on the structure
  expect(seedAssignments.length).toBe(8);

  // Verify top seeds are in expected positions
  const { positionAssignments } = tournamentEngine.getPositionAssignments({ drawId, structureId });
  const topSeed = seedAssignments.find((sa) => sa.seedNumber === 1);
  const topSeedPosition = positionAssignments.find((pa) => pa.participantId === topSeed.participantId);

  expect(topSeedPosition.drawPosition).toBe(1);
});
```

## Testing Team Events

### Team Creation from Attributes

```ts
test('creates teams from participant attributes', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: {
      participantsCount: 64,
      teamKey: { accessor: 'person.addresses.state' }, // Group by state
      addressProps: {
        statesProfile: {
          CA: 16,
          TX: 16,
          NY: 16,
          FL: 16,
        },
      },
    },
  });

  tournamentEngine.setState(tournamentRecord);

  const { participants } = tournamentEngine.getParticipants({
    participantFilters: { participantTypes: ['TEAM'] },
  });

  expect(participants.length).toBe(4);
  participants.forEach((team) => {
    expect(team.individualParticipantIds.length).toBeGreaterThan(0);
  });
});
```

## Understanding inContext: Hydrated vs Basic MatchUps

A critical concept when working with matchUps is the difference between basic and fully hydrated matchUps.
`allTournamentMatchUps` and `allCompetitionMatchUps` hydrate by default (`inContext` defaults to `true`); only
`inContext: false` returns the matchUps as they are stored.

### Basic MatchUps (inContext: false)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: false });
```

A basic matchUp contains:

```ts
{
  matchUpId: 'abc-123',
  roundNumber: 1,
  roundPosition: 1,
  drawPositions: [1, 2], // positions, not participants
  winnerMatchUpId: 'def-456',
  // Missing: sides, event details, participant details, venue info, etc.
}
```

### Fully Hydrated MatchUps (inContext: true, the default)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  inContext: true, // Fully hydrate with contextual data (the default)
});
```

A hydrated matchUp contains everything from basic, PLUS:

```ts
{
  // ... basic fields ...

  // Event context
  eventName: 'Singles Championship',
  eventType: 'SINGLES',
  gender: 'FEMALE',
  category: { categoryName: 'U18' },

  // Draw context
  drawName: 'Main Draw',
  drawType: 'SINGLE_ELIMINATION',
  stage: 'MAIN',
  structureName: 'Main',
  roundName: 'Round of 16',

  // Full participant details
  sides: [
    {
      participantId: 'player-1',
      participant: {
        participantName: 'Jane Doe',
        person: {
          standardGivenName: 'Jane',
          standardFamilyName: 'Doe',
          nationalityCode: 'USA',
          // ... full person details
        },
        // ... rankings, ratings, etc.
      }
    },
    // ... side 2 with full details
  ],

  // Scheduling context (if scheduled)
  schedule: {
    venueId: 'venue-1',
    venueName: 'Main Stadium',
    venueAbbreviation: 'MS',
    courtId: 'court-1',
    courtName: 'Center Court',
    scheduledDate: '2024-06-01',
    scheduledTime: '10:00',
  },

  // Only with nextMatchUps: true —
  // potential participants for future rounds
  potentialParticipants: [[/* side 1 candidates */], [/* side 2 candidates */]],
  // dependency information
  winnerTo: { /* next matchUp info */ },
  loserTo: { /* consolation matchUp info */ },
}
```

### When inContext is REQUIRED

Certain operations require hydrated matchUps. The default call provides them; stored matchUps
(`inContext: false`) are refused:

#### 1. Scheduling Operations

```ts
// ❌ WRONG: stored matchUps are refused
const { matchUps: storedMatchUps } = tournamentEngine.allCompetitionMatchUps({ inContext: false });
tournamentEngine.proAutoSchedule({ matchUps: storedMatchUps, scheduledDate: '2024-06-01' }); // result.error -> MISSING_CONTEXT

// ✅ CORRECT: Scheduling needs participant context
const { matchUps } = tournamentEngine.allCompetitionMatchUps({
  inContext: true,
  nextMatchUps: true, // Also adds dependency info
});
tournamentEngine.proAutoSchedule({ matchUps, scheduledDate: '2024-06-01' });
```

#### 2. Conflict Detection

```ts
// ❌ WRONG: stored matchUps are refused
const { matchUps: storedMatchUps } = tournamentEngine.allCompetitionMatchUps({ inContext: false });
tournamentEngine.proConflicts({ matchUps: storedMatchUps }); // result.error -> MISSING_CONTEXT

// ✅ CORRECT: Needs participant details to detect conflicts
const { matchUps } = tournamentEngine.allCompetitionMatchUps({
  inContext: true,
  nextMatchUps: true,
});
const { rowIssues } = tournamentEngine.proConflicts({ matchUps });
```

#### 3. Display/Reporting

```ts
// ❌ WRONG: stored matchUps have no sides, only drawPositions
const { matchUps: storedMatchUps } = tournamentEngine.allTournamentMatchUps({ inContext: false });
console.log(storedMatchUps[0].drawPositions); // e.g. [1, 2]

// ✅ CORRECT: Has full names and details for display
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  inContext: true,
});
console.log(matchUps[0].sides[0].participant.participantName); // "Jane Doe"
```

### Performance Considerations

```ts
// For large datasets, consider performance tradeoff
test('performance-critical operation', () => {
  // ❌ SLOW: Hydrating 1000+ matchUps is expensive (inContext defaults to true)
  const { matchUps } = tournamentEngine.allTournamentMatchUps({
    inContext: true,
  });

  // Just checking IDs
  const hydratedIds = matchUps.map((m) => m.matchUpId);

  // ✅ FASTER: Only get what you need
  const { matchUps: basicMatchUps } = tournamentEngine.allTournamentMatchUps({ inContext: false });
  const matchUpIds = basicMatchUps.map((m) => m.matchUpId);

  // ✅ BEST: Get full context only when needed
  const matchUpId = basicMatchUps[0].matchUpId;
  const { matchUp } = tournamentEngine.findMatchUp({
    matchUpId,
    inContext: true, // Hydrate just this one
  });
});
```

### Best Practice Pattern

```ts
test('efficient matchUp operations', () => {
  mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 32 }],
    setState: true,
  });

  // Phase 1: Find what you need (fast, no hydration)
  const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: false });
  const firstRoundMatches = matchUps.filter((m) => m.roundNumber === 1);

  // Phase 2: Get full details only for what you're using
  const { matchUps: hydratedMatches } = tournamentEngine.allTournamentMatchUps({
    inContext: true,
    matchUpFilters: {
      roundNumbers: [1], // Only hydrate first round
    },
  });

  // Now work with fully hydrated matchUps
  hydratedMatches.forEach((matchUp) => {
    console.log(`${matchUp.sides[0].participant.participantName} vs ${matchUp.sides[1].participant.participantName}`);
  });
});
```

## Debugging Patterns

### Use ID Prefixes

Make debugging easier with meaningful prefixes:

```ts
test('debug with prefixes', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    participantsProfile: {
      participantsCount: 32,
      idPrefix: 'player',
    },
    drawProfiles: [
      {
        drawSize: 16,
        idPrefix: 'match',
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();

  // Console output will show: match-1-1, match-1-2, etc.
  console.log(matchUps[0].matchUpId);
  // And: player-I-0, player-I-1, etc.
  console.log(matchUps[0].sides[0].participantId);
});
```

### DevContext for Detailed Errors

```ts
test('with devContext for debugging', () => {
  mocksEngine.devContext(true);

  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16 }],
  });

  tournamentEngine.devContext(true).setState(tournamentRecord);

  // Now get detailed error messages for any issues
  const result = tournamentEngine.setMatchUpStatus({
    matchUpId: 'invalid-id',
    outcome: {},
  });

  // Detailed error information available
  expect(result.error).toBeDefined();
});
```

## Integration Testing

### Full Tournament Lifecycle

```ts
test('complete tournament lifecycle', () => {
  // 1. Generate tournament
  const { tournamentRecord, eventIds, venueIds } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 8 }],
    venueProfiles: [{ courtsCount: 3 }],
  });

  // 2. Load into engine
  tournamentEngine.setState(tournamentRecord);

  // 3. Schedule matches
  const { matchUps } = tournamentEngine.allCompetitionMatchUps({
    inContext: true,
    nextMatchUps: true,
  });

  const scheduleResult = tournamentEngine.proAutoSchedule({
    scheduledDate: '2024-06-01',
    matchUps,
  });
  expect(scheduleResult.success).toBe(true);

  // 4. Complete first round
  const { matchUps: scheduled } = tournamentEngine.allTournamentMatchUps();
  const firstRound = scheduled.filter((m) => m.roundNumber === 1);

  // an empty matchUpStatusProfile completes every matchUp: the default profile includes double walkovers and
  // double defaults, which send nobody on, so a random first round can leave no second-round matchUp ready
  firstRound.forEach((matchUp) => {
    const { outcome } = mocksEngine.generateOutcome({ matchUpStatusProfile: {} });
    tournamentEngine.setMatchUpStatus({
      matchUpId: matchUp.matchUpId,
      drawId: matchUp.drawId,
      outcome,
    });
  });

  // 5. Verify progression
  const { upcomingMatchUps } = tournamentEngine.tournamentMatchUps();
  const secondRoundReady = upcomingMatchUps.filter((m) => m.roundNumber === 2 && m.sides.every((s) => s.participantId));

  expect(secondRoundReady.length).toEqual(2);

  // 6. Export and verify
  const { tournamentRecord: final } = tournamentEngine.getTournament();
  expect(final.events[0].drawDefinitions[0].structures[0].matchUps).toBeDefined();
});
```

## Deterministic Snapshot Testing

The `nonRandom` parameter enables fully reproducible tournament generation, which is valuable for several testing patterns.

### Snapshot / Regression Testing

Generate the same tournament every time to detect unintended changes:

<!-- doc-mock-examples:ignore — a snapshot needs a vitest test context; docs-fences:partial — toMatchSnapshot needs a vitest test context and its snapshot file -->

```ts
test('tournament structure matches snapshot', () => {
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 42,
    drawProfiles: [{ drawSize: 16, seedsCount: 4 }],
    completeAllMatchUps: true,
  });

  tournamentEngine.setState(tournamentRecord);
  const { matchUps } = tournamentEngine.allTournamentMatchUps();

  const summary = matchUps.map((m) => ({
    roundNumber: m.roundNumber,
    winningSide: m.winningSide,
    score: m.score?.scoreStringSide1,
  }));

  expect(summary).toMatchSnapshot();
});
```

### Reproducing Bugs

When a test fails intermittently, pin the seed to reproduce the exact state:

```ts
test('reproduce specific draw configuration', () => {
  // Seed discovered from failing CI run
  const { tournamentRecord } = mocksEngine.generateTournamentRecord({
    nonRandom: 8675309,
    drawProfiles: [{ drawSize: 32, drawType: 'ROUND_ROBIN' }],
  });

  tournamentEngine.setState(tournamentRecord);
  // Debug the exact participant arrangement and draw positions
  const { matchUps } = tournamentEngine.allTournamentMatchUps();
  // ...
});
```

### Comparing Algorithm Changes

Use the same seed to compare output before and after a code change:

```ts
import { TEMPLATE_SEEDING_ITF } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';
const { POLICY_SEEDING_DEFAULT } = fixtures.policies;

test('new seeding algorithm preserves draw fairness', () => {
  const seed = 42;

  // Generate with both old and new policy
  const { tournamentRecord: oldResult } = mocksEngine.generateTournamentRecord({
    nonRandom: seed,
    drawProfiles: [{ drawSize: 32, seedsCount: 8 }],
    policyDefinitions: POLICY_SEEDING_DEFAULT,
  });

  const { tournamentRecord: newResult } = mocksEngine.generateTournamentRecord({
    nonRandom: seed,
    drawProfiles: [{ drawSize: 32, seedsCount: 8 }],
    policyDefinitions: TEMPLATE_SEEDING_ITF,
  });

  // Same participants, different seeding placement
  expect(oldResult.participants.map((p) => p.participantId)).toEqual(
    newResult.participants.map((p) => p.participantId),
  );
  // Compare draw position assignments...
});
```

:::note
Without `nonRandom`, each call to `generateTournamentRecord` uses `Math.random` and produces different results. Adding `nonRandom` does not change the shape of the output — only makes it repeatable.
:::

## Best Practices Summary

1. **Use setState: true**: Auto-load tournaments into engine for convenience
2. **Use inContext: true**: When you need full participant details, scheduling, or conflict detection
3. **Understand Performance**: Use `inContext: false` for large datasets, true only when needed
4. **Reuse Tournament Structures**: Generate once, test multiple scenarios
5. **Use Factory Functions**: Create helper functions for common setups
6. **Add ID Prefixes**: Make debugging easier with meaningful IDs
7. **Enable DevContext**: Get detailed errors during development
8. **Test Edge Cases**: Use matchUpStatusProfile for various outcomes
9. **Minimize Generation**: Don't regenerate unnecessarily in loops
10. **Fixed Values for Snapshots**: Use fixed dates/IDs for snapshot testing
11. **Test Complete Flows**: Integrate generation with engine operations
12. **Organize Tests Logically**: Group related tests, use shared setup
13. **Document Complex Scenarios**: Add comments explaining non-obvious test setups
14. **Phase Your Operations**: Get basic data first, hydrate only what you need

## Next Steps

- **[Tournament Generation](./mocks-engine-tournament-generation.md)** - Complete tournament generation options
- **[Participant Generation](./mocks-engine-participants.md)** - Types and demographics
- **[Outcome Generation](./mocks-engine-outcomes.md)** - Match results and scores
