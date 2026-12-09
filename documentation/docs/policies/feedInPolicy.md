# Feed-In Policy

## Overview

The **Feed-In Policy** controls how losers from a main draw structure feed into a consolation structure in feed-in draw types. This policy determines the direction (TOP_DOWN or BOTTOM_UP) and grouping order for feeding players from one structure to another, critical for maintaining competitive balance in consolation draws.

Feed-in policies are used in draw types like:

- **FEED_IN_CHAMPIONSHIP** - Full feed-in consolation (all rounds except final)
- **FIRST_MATCH_LOSER_CONSOLATION** - Players who lose their first MATCH (could be round 1 or 2 if they had a BYE)
- **FIRST_ROUND_LOSER_CONSOLATION** - Players who lose in round 1 only (regardless of BYEs)
- **MODIFIED_FEED_IN_CHAMPIONSHIP** - Modified feed-in pattern
- **FEED_IN_CHAMPIONSHIP_TO_SF/QF/R16** - Feed-in to specific round

---

## Policy Structure

```typescript
{
  feedIn: {
    feedFromMainFinal?: boolean;
    roundGroupedOrder?: number[][];
    roundFeedProfiles?: ('TOP_DOWN' | 'BOTTOM_UP')[];
  }
}
```

---

## Attributes

### `feedFromMainFinal`

**Type:** `boolean` (optional)  
**Default:** `false`  
**Purpose:** Controls whether the loser of the main draw final feeds into the consolation of a draw of 4 positions or
fewer

It is read only when the drawSize is 4 or less. In larger draws it has no effect: whether the main final feeds is
decided by the draw type (a `FEED_IN_CHAMPIONSHIP` of 8 or more links its final to the consolation; a
`FIRST_MATCH_LOSER_CONSOLATION` links rounds 1 and 2 only).

When `true` (drawSize 4 or less):

- Loser of main draw final feeds into consolation structure
- Creates link from final round of main to consolation (for FIRST_MATCH_LOSER_CONSOLATION, with the `FIRST_MATCHUP`
  condition)

When `false` (default, drawSize 4 or less):

- Main draw final loser does NOT feed to consolation
- Only round 1 losers feed to consolation

**Examples:**

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_FEED_IN } = policyConstants;

// Standard feed-in (default) - works for all draw sizes
const standardFeedIn = {
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: false,
  },
};
```

**Visual Comparison:**

```text
FEED_IN_CHAMPIONSHIP (32):
Main Draw                    Consolation Draw
Round 1 losers ───────────→  Consolation Round 1
Round 2 losers ───────────→  Consolation Round 2
Round 3 losers ───────────→  Consolation Round 4
Semifinal losers ─────────→  Consolation Round 6
Final loser ──────────────→  Consolation Round 8

FIRST_MATCH_LOSER_CONSOLATION (FMLC):
Main Draw                    Consolation Draw
Round 1 losers ──────────→   Consolation
Round 2 losers (had R1 BYE)→ Consolation (FIRST_MATCHUP condition)
Round 2 losers (played R1)   (Eliminated, no consolation)
Round 3+ winners         →   Continue in MAIN
Final loser      (2nd place, no consolation)

CRITICAL: If player had BYE in R1, their first MATCH is R2
         → R2 loss counts as first match loss → feeds to consolation
         If player played in R1 and wins, then loses R2
         → R2 loss is NOT first match → eliminated, no consolation

FIRST_ROUND_LOSER_CONSOLATION (FRLC):
Main Draw                    Consolation Draw
Round 1 losers ──────────→   Consolation
Round 2+ losers              (Eliminated, no consolation)

CRITICAL: ONLY round 1 losers go to consolation
         Even if player had R1 BYE, they don't feed until they actually LOSE

16-Player FMLC with 2 BYEs:
Round 1: 7 matches (14 players) → 7 losers to consolation
         2 BYEs (players advance without playing)
Round 2: BYE holders play their FIRST MATCH
         → If they lose: consolation (first match loser)
         → If they win: continue in main
Round 2: R1 winners play their SECOND MATCH
         → If they lose: eliminated (NOT first match loser)

4-Player FEED_IN_CHAMPIONSHIP with feedFromMainFinal: false (skipRounds = 1):
Players A, B, C, D
├─ MAIN:
│   ├─ Semi 1: A vs B (winner to final)
│   ├─ Semi 2: C vs D (winner to final)
│   └─ Final: Winner of Semi1 vs Winner of Semi2
└─ CONSOLATION (1 matchUp):
    └─ Loser of Semi1 vs Loser of Semi2

4-Player FEED_IN_CHAMPIONSHIP with feedFromMainFinal: true (skipRounds = 0):
Players A, B, C, D
├─ MAIN: the same two semifinals and final
└─ CONSOLATION (2 matchUps):
    ├─ Round 1: Loser of Semi1 vs Loser of Semi2
    └─ Round 2: Consolation round 1 winner vs the main final's loser (fed)
```

**Notes:**

- FMLC uses special `linkCondition: FIRST_MATCHUP` for round 2 links
- Round 2 links with FIRST_MATCHUP condition only feed players who had a BYE in round 1
- This ensures only FIRST match losers feed, not second match losers
- FRLC is simpler - only feeds from round 1, no special conditions
- For 4-player draws, `feedFromMainFinal: true` adds a link from the main final (for FMLC, with the `FIRST_MATCHUP`
  condition); without it only round 1 losers feed

---

### `roundGroupedOrder`

**Type:** `number[][]` (optional)  
**Default:** Standard sequential order  
**Purpose:** Controls the order in which losers from the same round are distributed into consolation matchUps

Each inner array represents how losers from a main draw round are grouped when feeding into consolation.

**Structure:**

```typescript
roundGroupedOrder: [
  [1], // Round 1: All losers as single group
  [1], // Round 2: All losers as single group
  [1, 2], // Round 3: Split into 2 groups (first half, second half)
  [3, 4, 1, 2], // Round 4: Split into 4 groups with specific order
  // ... more rounds
];
```

**Understanding the Numbers:**

The numbers represent which "segment" of losers feed into which part of the consolation:

- `[1]` - All losers from this round feed sequentially
- `[1, 2]` - Split into 2 groups: first half (1), second half (2)
- `[1, 2, 3, 4]` - Split into 4 groups/quarters
- `[2, 1, 4, 3]` - Split into 4 groups but reordered

**Examples:**

```ts
// Simple 32-draw feed-in
const simpleFeedPolicy = {
  roundGroupedOrder: [
    [1], // Round 1: 16 losers feed sequentially
    [1], // Round 2: 8 losers feed sequentially
    [1, 2], // Round 3: 4 losers split into 2 groups
    [1, 2], // Round 4: 2 losers split into 2 groups
  ],
};

// Complex 128-draw feed-in
const complexFeedPolicy = {
  roundGroupedOrder: [
    [1], // Round 1: All losers together
    [1], // Round 2: All losers together
    [1, 2], // Round 3: Split into halves
    [3, 4, 1, 2], // Round 4: Quarters with specific order
    [2, 1, 4, 3, 6, 5, 8, 7], // Round 5: Eighths with alternating order
    [1], // Round 6: All losers together
  ],
};
```

**How Grouping Works:**

```ts
// Example: Round 3 with [1, 2]
// Main draw round 3 has 4 matchUps (8 players, 4 losers)
// Losers: L1, L2, L3, L4

// With roundGroupedOrder: [1, 2]
// Group 1: L1, L2 → Feed to first consolation matchUps (TOP_DOWN or BOTTOM_UP)
// Group 2: L3, L4 → Feed to second consolation matchUps

// Example: Round 4 with [3, 4, 1, 2]
// Main draw round 4 has 8 matchUps (16 players, 8 losers)
// Losers: L1, L2, L3, L4, L5, L6, L7, L8

// With roundGroupedOrder: [3, 4, 1, 2]
// Group 3 (positions 5-6): L5, L6 → Feed first
// Group 4 (positions 7-8): L7, L8 → Feed second
// Group 1 (positions 1-2): L1, L2 → Feed third
// Group 2 (positions 3-4): L3, L4 → Feed fourth
```

**Detailed Example (64-draw):**

In a MAIN structure with 64 participants in the first round, 32 participants will be fed into the CONSOLATION structure.

```ts
// Round 1: roundGroupedOrder: [1]
// Specifies that all 32 participants should be treated as one group

// Round 3: roundGroupedOrder: [1, 2]
// 16 participants being fed
// Split into two groups: first half and second half

// With feedProfile BOTTOM_UP:
// [1, 2] means first group feeds first
// First half (8 players): [8, 7, 6, 5, 4, 3, 2, 1]
// Second half (8 players): [16, 15, 14, 13, 12, 11, 10, 9]
// Result: [8, 7, 6, 5, 4, 3, 2, 1, 16, 15, 14, 13, 12, 11, 10, 9]

// Round 4: roundGroupedOrder: [3, 4, 1, 2]
// 8 players being fed
// Start with 3rd division: [5, 6]
// BOTTOM_UP reverses to: [6, 5]
// Full order: [6, 5, 8, 7, 2, 1, 4, 3]
```

**128-Draw Example (From Original Documentation):**

This example is sufficient to cover MAIN draw sizes up to 128. This is because the fifth element of the roundGroupedOrder array corresponds to the eighth round of a CONSOLATION structure. With a 128 MAIN structure, fed rounds contain 64, 32, 16, 8, 4 and 2 participants.

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

const feedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: false, // Optional - defaults to false; drawSize: 4 will not feed from main final unless true
    roundGroupedOrder: [
      [1], // Complete round TOP_DOWN
      [1], // Complete round BOTTOM_UP
      [1, 2], // 1st half BOTTOM_UP, 2nd half BOTTOM_UP
      [3, 4, 1, 2], // 3rd Qtr BOTTOM_UP, 4th Qtr BOTTOM_UP, 1st Qtr BOTTOM_UP, 2nd Qtr BOTTOM_UP
      [2, 1, 4, 3, 6, 5, 8, 7], // 1st Qtr BOTTOM_UP, 2nd Qtr BOTTOM_UP, 3rd Qtr BOTTOM_UP, 4th Qtr BOTTOM_UP
      [1], // Complete round BOTTOM_UP
    ],
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};
```

**256-Draw Example (Professional Tournament):**

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

const pro256FeedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: 128 losers, single group
      [1], // R2: 64 losers, single group
      [1, 2], // R3: 32 losers, split into halves
      [3, 4, 1, 2], // R4: 16 losers, quarters reordered
      [2, 1, 4, 3, 6, 5, 8, 7], // R5: 8 losers, eighths alternating
      [1], // R6: 4 losers, single group
    ],
    roundFeedProfiles: [
      TOP_DOWN, // R1 feeds top-down
      BOTTOM_UP, // R2 feeds bottom-up
      BOTTOM_UP, // R3 feeds bottom-up
      BOTTOM_UP, // R4 feeds bottom-up
      BOTTOM_UP, // R5 feeds bottom-up
      BOTTOM_UP, // R6 feeds bottom-up
      BOTTOM_UP, // R7 feeds bottom-up
      BOTTOM_UP, // R8 feeds bottom-up
    ],
  },
};
```

**Notes:**

- More complex draws require more sophisticated grouping
- Order affects competitive balance in consolation
- Wrong grouping can create unfair matchups
- Testing recommended when customizing
- An empty array `[]` is the same as no entry: the round still feeds, in its feed profile's order
- **Internal optimization:** The factory uses an internal method `reduceGroupOrder` to ensure the number of array elements is never greater than the number of participants being fed (handles varying draw sizes automatically)

---

### `roundFeedProfiles`

**Type:** `('TOP_DOWN' | 'BOTTOM_UP')[]` (optional)  
**Default:** Alternates TOP_DOWN (odd rounds) and BOTTOM_UP (even rounds)  
**Purpose:** Controls the direction losers feed into consolation matchUp positions

Each element corresponds to a round in the main draw and specifies how losers from that round are fed into consolation positions.

**Feed Profiles:**

- **`TOP_DOWN`:** Losers feed from top positions downward
  - First loser goes to position 1, second to position 2, etc.
  - Used for first round in many feed-in draws
- **`BOTTOM_UP`:** Losers feed from bottom positions upward
  - First loser goes to last position, second to second-last, etc.
  - Used for most subsequent rounds

**Default Behavior (no policy specified):**

```text
// Automatic alternation
Round 1: TOP_DOWN    (odd)
Round 2: BOTTOM_UP   (even)
Round 3: TOP_DOWN    (odd)
Round 4: BOTTOM_UP   (even)
// Pattern continues...
```

**Examples:**

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

// Simple 32-draw
const feedPolicy32 = {
  [POLICY_TYPE_FEED_IN]: {
    roundFeedProfiles: [
      TOP_DOWN, // Round 1 losers
      BOTTOM_UP, // Round 2 losers
      BOTTOM_UP, // Round 3 losers
      BOTTOM_UP, // Round 4 losers
    ],
  },
};

// 64-draw with custom pattern
const feedPolicy64 = {
  [POLICY_TYPE_FEED_IN]: {
    roundFeedProfiles: [
      TOP_DOWN, // Round 1
      BOTTOM_UP, // Round 2
      BOTTOM_UP, // Round 3
      TOP_DOWN, // Round 4 (break pattern)
      BOTTOM_UP, // Round 5
    ],
  },
};

// All BOTTOM_UP (conservative)
const conservativeFeed = {
  [POLICY_TYPE_FEED_IN]: {
    roundFeedProfiles: [BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};
```

**Visual Explanation:**

```text
Consolation Positions: 1, 2, 3, 4, 5, 6, 7, 8

TOP_DOWN feeding:
Loser A → Position 1
Loser B → Position 2
Loser C → Position 3
Loser D → Position 4
...

BOTTOM_UP feeding:
Loser A → Position 8
Loser B → Position 7
Loser C → Position 6
Loser D → Position 5
...
```

**Practical Example:**

```ts
// 32-draw FEED_IN_CHAMPIONSHIP

// Main Draw Round 1: 16 matchUps → 16 losers
// With TOP_DOWN:
// Loser from matchUp 1 → Consolation position 1
// Loser from matchUp 2 → Consolation position 2
// ... → ...
// Loser from matchUp 16 → Consolation position 16

// Main Draw Round 2: 8 matchUps → 8 losers
// With BOTTOM_UP:
// Loser from matchUp 1 → Consolation position 8 (last)
// Loser from matchUp 2 → Consolation position 7
// ... → ...
// Loser from matchUp 8 → Consolation position 1 (first)
```

**Advanced Usage with groupedOrder:**

```ts
const advancedFeedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: Single group
      [1], // R2: Single group
      [1, 2], // R3: Two groups
      [3, 4, 1, 2], // R4: Four groups, reordered
    ],
    roundFeedProfiles: [
      TOP_DOWN, // R1: Top-down for single group
      BOTTOM_UP, // R2: Bottom-up for single group
      BOTTOM_UP, // R3: Bottom-up for both groups
      BOTTOM_UP, // R4: Bottom-up for all four groups
    ],
  },
};

// Round 3 behavior:
// Group 1 (first half) feeds BOTTOM_UP to their positions
// Group 2 (second half) feeds BOTTOM_UP to their positions
```

**Notes:**

- Array length should match number of feeding rounds
- First round typically uses TOP_DOWN
- Subsequent rounds typically use BOTTOM_UP
- Affects draw balance and potential matchups
- Must coordinate with `roundGroupedOrder` for complex draws

---

## Default Behavior (No Policy Specified)

When no feed-in policy is provided, the engine uses automatic defaults:

```ts
// Automatic behavior
const automaticDefaults = {
  feedFromMainFinal: false,
  roundGroupedOrder: [], // Standard sequential grouping
  roundFeedProfiles: [
    // Alternates based on round number:
    // roundNumber % 2 === 1 ? TOP_DOWN : BOTTOM_UP
  ],
};
```

**Default Feed Profile Calculation:**

```ts
// From source code: feedInLinks.ts
const feedProfileOf = (roundNumber: number, roundFeedProfiles?: string[]) =>
  roundFeedProfiles?.[roundNumber - 1]
    ? roundFeedProfiles[roundNumber - 1]
    : (roundNumber % 2 && TOP_DOWN) || BOTTOM_UP;

// Meaning:
// Round 1 (odd): TOP_DOWN
// Round 2 (even): BOTTOM_UP
// Round 3 (odd): TOP_DOWN
// Round 4 (even): BOTTOM_UP
// ...continues alternating
```

**When to Override Defaults:**

Override when:

- Tournament rules specify different feed patterns
- Creating custom draw types
- Optimizing for specific competitive requirements
- Large draws (128+) need sophisticated grouping

Use defaults when:

- Standard feed-in championship
- Small draws (≤64)
- No special federation requirements

---

## Usage Examples

### Basic Usage - Standard Feed-In Championship

```ts
import { tournamentEngine } from 'competition-factory';
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

// Create feed-in policy
const feedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: false,
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

// Generate draw
tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: feedPolicy,
  drawSize: 32,
  eventId, // the draw is generated from the event's entries
});
```

### FMLC (First Match Loser Consolation)

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { FIRST_MATCH_LOSER_CONSOLATION } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

// FMLC policy (feedFromMainFinal is read only when drawSize <= 4)
const fmlcPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: true,
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FIRST_MATCH_LOSER_CONSOLATION,
  policyDefinitions: fmlcPolicy,
  drawSize: 16,
  // ...
});

// Result:
// - Main structure: 16 positions
// - Consolation structure: round 1 losers, and round 2 losers who had a round 1 BYE (FIRST_MATCHUP condition)
// - feedFromMainFinal has no effect at drawSize 16: the main final does not feed
```

### 64-Draw with Custom Grouping

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

const custom64FeedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: false,
    roundGroupedOrder: [
      [1], // R1: 32 losers, single group
      [1], // R2: 16 losers, single group
      [1, 2], // R3: 8 losers, split into 2
      [1, 2, 3, 4], // R4: 4 losers, split into 4
      [1, 2], // R5: 2 losers, split into 2
    ],
    roundFeedProfiles: [
      TOP_DOWN, // R1
      BOTTOM_UP, // R2
      BOTTOM_UP, // R3
      BOTTOM_UP, // R4
      BOTTOM_UP, // R5
    ],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: custom64FeedPolicy,
  drawSize: 64,
  // ...
});
```

### 128-Draw Professional Tournament

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

const pro128FeedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: 64 losers
      [1], // R2: 32 losers
      [1, 2], // R3: 16 losers, halves
      [3, 4, 1, 2], // R4: 8 losers, quarters reordered
      [2, 1, 4, 3, 6, 5, 8, 7], // R5: 4 losers, eighths alternating
      [1], // R6: 2 losers, single group
    ],
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: pro128FeedPolicy,
  drawSize: 128,
  seedsCount: 32,
  // ...
});
```

### 256-Draw with Complex Grouping

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

const pro256FeedPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: 128 losers
      [1], // R2: 64 losers
      [1, 2], // R3: 32 losers
      [3, 4, 1, 2], // R4: 16 losers
      [2, 1, 4, 3, 6, 5, 8, 7], // R5: 8 losers
      [1], // R6: 4 losers
    ],
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: pro256FeedPolicy,
  drawSize: 256,
  seedsCount: 64,
  // ...
});
```

### Feed-In to Specific Round

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP_TO_SF, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN } = policyConstants;

// Feed-in only up to semifinals
const feedToSFPolicy = {
  [POLICY_TYPE_FEED_IN]: {
    roundFeedProfiles: [
      TOP_DOWN,
      BOTTOM_UP,
      BOTTOM_UP,
      // round 4 (the semifinal) is not listed: it takes the default, BOTTOM_UP
    ],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP_TO_SF,
  policyDefinitions: feedToSFPolicy,
  drawSize: 32,
  // ...
});

// Result:
// - Rounds 1-4 losers feed to consolation, the semifinal losers included
// - The final's loser does NOT feed
// - Consolation ends at specific round
```

### Using with Other Policies

```ts
import { TEMPLATE_SEEDING_ITF } from '@courthive/competition-catalogue';
import { drawDefinitionConstants, fixtures, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN, POLICY_TYPE_SEEDING } = policyConstants;

// Combine feed-in with seeding policy
const combinedPolicies = {
  ...TEMPLATE_SEEDING_ITF, // ITF seeding
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [[1], [1], [1, 2], [1, 2, 3, 4]],
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: combinedPolicies,
  drawSize: 64,
  seedsCount: 16,
  // ...
});
```

---

## Real-World Scenarios

### Scenario 1: Professional 64-Draw Feed-In Championship

```ts
import { tournamentEngine } from 'competition-factory';
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, SEPARATE, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN, POLICY_TYPE_SEEDING } = policyConstants;

// Setup: Professional tournament with 64 players
// (16 of them ranked in the OPEN category)
const { participants: players } = mocksEngine.generateParticipants({
  category: { categoryName: 'OPEN' },
  scaledParticipantsCount: 16,
  participantsCount: 64,
});

// Create comprehensive policy
const proTournamentPolicy = {
  [POLICY_TYPE_SEEDING]: {
    seedingProfile: { positioning: SEPARATE },
    validSeedPositions: { ignore: true },
    duplicateSeedNumbers: false, // Pro tournament - unique seeds
    drawSizeProgression: true,
    seedsCountThresholds: [{ drawSize: 64, minimumParticipantCount: 48, seedsCount: 16 }],
  },
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: 32 losers, all together
      [1], // R2: 16 losers, all together
      [1, 2], // R3: 8 losers, split into halves
      [1, 2, 3, 4], // R4: 4 losers, split into quarters
      [1, 2], // R5: 2 losers, split into halves
    ],
    roundFeedProfiles: [
      TOP_DOWN, // R1 feeds from top
      BOTTOM_UP, // R2 feeds from bottom
      BOTTOM_UP, // R3 feeds from bottom
      BOTTOM_UP, // R4 feeds from bottom
      BOTTOM_UP, // R5 feeds from bottom
    ],
  },
};

// Create tournament
tournamentEngine.newTournamentRecord({
  tournamentName: 'Professional Open',
});
tournamentEngine.addParticipants({ participants: players });

const { event } = tournamentEngine.addEvent({
  event: { eventName: 'Men Singles', category: { categoryName: 'OPEN' } },
});
const { eventId } = event;

// Add entries
tournamentEngine.addEventEntries({
  eventId,
  participantIds: players.map((p) => p.participantId),
});

// Generate draw, and add it to the event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId,
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: proTournamentPolicy,
  seedByRanking: true, // seeded by the OPEN ranking
  drawSize: 64,
  seedsCount: 16,
});
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });

// Result:
// - Main structure: 64 players, 16 seeds (SEPARATE positioning)
// - Consolation structure: every loser, the losing finalist included (all six MAIN rounds feed)
// - Round 1: 32 losers feed TOP_DOWN
// - Rounds 2-6: Losers feed BOTTOM_UP (round 6 by default) with grouping
// - Consolation champion determined (3rd place equivalent)
```

---

### Scenario 2: Club Tournament FMLC (First MATCH Losers Get Second Chance)

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { CLUSTER, FIRST_MATCH_LOSER_CONSOLATION } = drawDefinitionConstants;
const { POLICY_TYPE_SEEDING } = policyConstants;

// 14 club players (16 draw with 2 BYEs)
// (4 of them ranked in the OPEN category)
const { participants: clubPlayers } = mocksEngine.generateParticipants({
  category: { categoryName: 'OPEN' },
  scaledParticipantsCount: 4,
  participantsCount: 14,
});

// Club FMLC policy
const clubFMLCPolicy = {
  [POLICY_TYPE_SEEDING]: {
    seedingProfile: { positioning: CLUSTER },
    validSeedPositions: { ignore: true },
    duplicateSeedNumbers: false,
    drawSizeProgression: true,
    seedsCountThresholds: [{ drawSize: 16, minimumParticipantCount: 12, seedsCount: 4 }],
  },
};

// Create tournament
tournamentEngine.newTournamentRecord({
  tournamentName: 'Club Championships',
});
tournamentEngine.addParticipants({ participants: clubPlayers });

const { event } = tournamentEngine.addEvent({
  event: { eventName: 'Singles', category: { categoryName: 'OPEN' } },
});
const { eventId } = event;

tournamentEngine.addEventEntries({
  eventId,
  participantIds: clubPlayers.map((p) => p.participantId),
});

// Generate FMLC draw, and add it to the event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId,
  drawType: FIRST_MATCH_LOSER_CONSOLATION,
  policyDefinitions: clubFMLCPolicy,
  seedByRanking: true,
  drawSize: 16,
  seedsCount: 4,
});
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });

// Result:
// - Main structure: 16 positions, 14 players, 2 BYEs
// - Consolation structure: First MATCH losers
//
// What happens:
// Round 1: 7 matches (14 players) → 7 losers feed to consolation
//          2 BYEs → 2 players advance to round 2 without playing
//
// Round 2:
//   - 7 R1 winners play matches (second match for them)
//     → If they lose: ELIMINATED (not first match loser)
//   - 2 BYE holders play their FIRST MATCH
//     → If they lose: CONSOLATION (first match loser)
//     → Special linkCondition: FIRST_MATCHUP ensures this
//
// Key Insight:
// - Total consolation players: 7 (R1) + up to 2 (R2 BYE holders who lose)
// - Maximum 9 players can be in consolation (if both BYE holders lose)
// - Players who played R1 and lose R2 do NOT go to consolation
// - FMLC distinguishes between "first MATCH" and "first ROUND"
```

---

### Scenario 3: College Conference Championship (128 Draw)

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, SEPARATE, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN, POLICY_TYPE_SEEDING } = policyConstants;

// 128 college players from conference
const { participants: collegePlayers } = mocksEngine.generateParticipants({ participantsCount: 128 });

// College conference policy
const collegePolicy = {
  [POLICY_TYPE_SEEDING]: {
    seedingProfile: { positioning: SEPARATE },
    validSeedPositions: { ignore: true },
    duplicateSeedNumbers: true,
    drawSizeProgression: true,
    seedsCountThresholds: [{ drawSize: 128, minimumParticipantCount: 96, seedsCount: 32 }],
  },
  [POLICY_TYPE_FEED_IN]: {
    roundGroupedOrder: [
      [1], // R1: 64 losers
      [1], // R2: 32 losers
      [1, 2], // R3: 16 losers, halves
      [3, 4, 1, 2], // R4: 8 losers, quarters reordered
      [2, 1, 4, 3, 6, 5, 8, 7], // R5: 4 losers, eighths alternating
      [1], // R6: 2 losers
    ],
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

// Create tournament
tournamentEngine.newTournamentRecord({
  tournamentName: 'Conference Championships',
});
tournamentEngine.addParticipants({ participants: collegePlayers });

const { event } = tournamentEngine.addEvent({
  event: { eventName: 'Men Singles' },
});
const { eventId } = event;

// The draw is generated from the event's entries
tournamentEngine.addEventEntries({
  eventId,
  participantIds: collegePlayers.map((p) => p.participantId),
});

// Generate draw, and add it to the event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId,
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: collegePolicy,
  drawSize: 128,
  seedsCount: 32,
});
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });

// Result:
// - Main: 128 players, 32 seeds
// - Consolation: Large structure with sophisticated grouping
// - Complex feed patterns ensure competitive balance
// - Consolation winner receives recognition (All-Conference honors)
```

---

### Scenario 4: Club Tournament Feed-In (32 Draw)

```ts
import { drawDefinitionConstants, policyConstants } from 'competition-factory';
const { BOTTOM_UP, CLUSTER, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;
const { POLICY_TYPE_FEED_IN, POLICY_TYPE_SEEDING } = policyConstants;

// 28 club members
// (8 of them ranked in the OPEN category)
const { participants: clubMembers } = mocksEngine.generateParticipants({
  category: { categoryName: 'OPEN' },
  scaledParticipantsCount: 8,
  participantsCount: 28,
});

// Simple club policy
const clubPolicy = {
  [POLICY_TYPE_SEEDING]: {
    seedingProfile: { positioning: CLUSTER },
    validSeedPositions: { ignore: true },
    duplicateSeedNumbers: false,
    drawSizeProgression: true,
    seedsCountThresholds: [{ drawSize: 32, minimumParticipantCount: 24, seedsCount: 8 }],
  },
  [POLICY_TYPE_FEED_IN]: {
    // Use default grouping (no roundGroupedOrder)
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP, BOTTOM_UP],
  },
};

// Create tournament
tournamentEngine.newTournamentRecord({
  tournamentName: 'Club Championships',
});
tournamentEngine.addParticipants({ participants: clubMembers });

const { event } = tournamentEngine.addEvent({
  event: { eventName: 'Open Singles', category: { categoryName: 'OPEN' } },
});
const { eventId } = event;

tournamentEngine.addEventEntries({
  eventId,
  participantIds: clubMembers.map((p) => p.participantId),
});

// Generate draw, and add it to the event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId,
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: clubPolicy,
  seedByRanking: true,
  drawSize: 32,
  seedsCount: 8,
  // 28 participants → 4 BYEs
});
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });

// Result:
// - Main: 32 positions, 28 players, 8 seeds, 4 BYEs
// - Consolation: every loser, the losing finalist included
// - Simple feed pattern appropriate for club level
// - Everyone except the champion plays in consolation
```

---

## Notes

### Feed Direction Impact

**TOP_DOWN vs BOTTOM_UP** affects matchup spacing:

```text
Consolation Bracket (8 positions):

TOP_DOWN:                  BOTTOM_UP:
1 ─┬─ M1                  8 ─┬─ M1
2 ─┘                      7 ─┘
3 ─┬─ M2                  6 ─┬─ M2
4 ─┘                      5 ─┘
5 ─┬─ M3                  4 ─┬─ M3
6 ─┘                      3 ─┘
7 ─┬─ M4                  2 ─┬─ M4
8 ─┘                      1 ─┘

Effect on competitive balance and bracket aesthetics
```

---

### Grouped Order Strategy

**Why use complex groupedOrder?**

1. **Competitive Balance:** Prevents strength clustering
2. **Draw Aesthetics:** Better visual distribution
3. **Fairness:** Equal difficulty paths through consolation
4. **Federation Standards:** ITF/USTA specifications

**Simple vs Complex:**

```ts
// Simple (small draws ≤32)
roundGroupedOrder: [[1], [1], [1, 2]];

// Complex (large draws 128+)
roundGroupedOrder: [[1], [1], [1, 2], [3, 4, 1, 2], [2, 1, 4, 3, 6, 5, 8, 7], [1]];
```

---

### Link Structure

Feed-in draws create **DrawLink** objects:

```typescript
{
  linkType: 'LOSER',
  source: {
    structureId: 'main-structure-id',
    roundNumber: 3
  },
  target: {
    structureId: 'consolation-structure-id',
    roundNumber: 4, // a 32 FEED_IN_CHAMPIONSHIP: main round 3 feeds consolation round 4
    feedProfile: 'TOP_DOWN',
    groupedOrder: [1, 2]
  },
  linkCondition: 'FIRST_MATCHUP' // Optional, for FMLC
}
```

**Special Link Conditions:**

- `FIRST_MATCHUP`: Used in FMLC for round 2 links
- Only feeds players from round 2 if it was their FIRST match (they had a BYE in round 1)
- Distinguishes between "first match losers" and "second match losers" in round 2
- Players who played in round 1 and lose in round 2 do NOT feed (eliminated)

---

### Round Matching

**How rounds map from main to consolation:**

```text
// 32-draw FEED_IN_CHAMPIONSHIP example:
Main Round 1 (16 matchUps) → Consolation Round 1
Main Round 2 (8 matchUps)  → Consolation Round 2
Main Round 3 (4 matchUps)  → Consolation Round 4
Main Round 4 (2 matchUps)  → Consolation Round 6
Main Round 5 (1 matchUp)   → Consolation Round 8 (the final's loser)

// Formula after first two rounds:
targetRound = roundNumber <= 2
  ? roundNumber
  : (roundNumber - 2) * 2 + 2
```

---

### Performance Considerations

**Large Draws (128+):**

- Complex groupedOrder increases calculation time
- Link generation is O(n) where n = number of rounds
- Pre-calculate policies for frequently used draw sizes

**Testing Recommendations:**

- Test feed patterns before tournament
- Verify all losers are correctly placed
- Check consolation structure integrity

---

### Validation Rules

The engine does not validate the feed-in policy: its values are read as given when the links are generated, with no
check and no warning.

1. **roundFeedProfiles:** a round with no entry takes the default (TOP_DOWN for odd rounds, BOTTOM_UP for even)
2. **roundGroupedOrder:** a round with no entry, or an empty array, feeds in its feed profile's order
3. **feedFromMainFinal:** read only when the drawSize is 4 or less
4. **Draw Type Compatibility:** the policy is read only by feed-in draw types; any other draw type ignores it

---

### Common Pitfalls

**1. Wrong Feed Direction:**

```ts
// ❌ All TOP_DOWN (not recommended)
roundFeedProfiles: [TOP_DOWN, TOP_DOWN, TOP_DOWN];

// ✅ Typical pattern
roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP];
```

**2. Mismatched Array Lengths:**

```ts
// ❌ Mismatch
const mismatched = {
  roundGroupedOrder: [[1], [1], [1, 2]], // 3 rounds
  roundFeedProfiles: [TOP_DOWN, BOTTOM_UP], // 2 rounds: round 3 falls back to the default, TOP_DOWN
};

// ✅ Matched
const matched = {
  roundGroupedOrder: [[1], [1], [1, 2]],
  roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP],
};
```

**3. Complex Grouping without Testing:**

```ts
// ❌ Complex pattern without validation
roundGroupedOrder: [[2, 1, 4, 3, 6, 5, 8, 7]],

// ✅ Test with actual draw
// Use engine's validation or create test draw first
```

**4. Using with Wrong Draw Type:**

```ts
const feedPolicy = { [POLICY_TYPE_FEED_IN]: { roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP] } };

// ❌ Feed policy with elimination
tournamentEngine.generateDrawDefinition({
  drawType: 'SINGLE_ELIMINATION', // No consolation!
  policyDefinitions: feedPolicy, // Policy ignored
  drawSize: 16,
});

// ✅ Feed policy with feed-in draw
tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: feedPolicy,
  drawSize: 16,
});
```

---

## Integration with Other Policies

Feed-in policy works with:

- **Seeding Policy:** Seeds placed in main, affects who feeds when
- **Progression Policy:** Consolation advancement rules
- **Scoring Policy:** Same scoring applies to consolation
- **Position Actions Policy:** Position restrictions apply
- **MatchUp Actions Policy:** MatchUp constraints apply

**Example Integration:**

```ts
import { TEMPLATE_SEEDING_ITF } from '@courthive/competition-catalogue';
import { drawDefinitionConstants, fixtures, policyConstants } from 'competition-factory';
const { BOTTOM_UP, FEED_IN_CHAMPIONSHIP, TOP_DOWN } = drawDefinitionConstants;

const { POLICY_TYPE_FEED_IN } = policyConstants;

const fullPolicies = {
  ...TEMPLATE_SEEDING_ITF,
  [POLICY_TYPE_FEED_IN]: {
    feedFromMainFinal: false,
    roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP],
  },
};

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: fullPolicies,
  drawSize: 32,
});
```

---

## Related Methods

### Query Methods

#### `getStructureLinks()` (internal)

Retrieves links between structures. **Not part of the public surface** — reachable by module path
inside the factory, but exported neither as a root name nor through any governor, so a package
consumer cannot call it. Described here because it explains how feed arms connect; if you need it
from a consumer, that is a request to export it.

<!-- docs-fences:partial — getStructureLinks is internal: the package does not export it -->

```ts
// Shape only — not importable from the package.
const { links } = getStructureLinks({
  drawDefinition,
  structureId: mainStructureId,
});

// Returns array of DrawLink objects showing feed connections
```

#### `getAllStructureMatchUps()`

Gets all matchUps from a structure (main or consolation).

```ts
// a feed-in draw, added to an event
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  drawSize: 16,
  eventId,
});
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });
const consolationStructureId = drawDefinition.structures.find(({ stage }) => stage === CONSOLATION).structureId;

tournamentEngine.getAllStructureMatchUps({
  drawId: drawDefinition.drawId,
  structureId: consolationStructureId,
});
```

---

### Mutation Methods

#### `generateDrawDefinition()`

Primary method for creating feed-in draws.

```ts
const feedPolicy = { roundFeedProfiles: [TOP_DOWN, BOTTOM_UP, BOTTOM_UP] };

tournamentEngine.generateDrawDefinition({
  drawType: FEED_IN_CHAMPIONSHIP,
  policyDefinitions: { [POLICY_TYPE_FEED_IN]: feedPolicy },
  drawSize: 64,
  // ...
});
```

---

## Related Concepts

- **Feed-In Draws** - Draw types where losers feed into consolation structures
- **Draw Structures** - Main and consolation structure organization
- **Draw Links** - How losers connect from main to consolation via links
- **Consolation Draws** - Secondary competition for eliminated players
- **[Seeding Policy](seedingPolicy.md)** - How seeding interacts with feed-in draws

---

## Summary

The **Feed-In Policy** controls how losers transition from main to consolation structures in feed-in draw types:

**Three Key Attributes:**

1. **`feedFromMainFinal`** - Whether the final loser feeds to consolation, in a draw of 4 positions or fewer
2. **`roundGroupedOrder`** - How losers from same round are grouped and ordered
3. **`roundFeedProfiles`** - Direction (TOP_DOWN/BOTTOM_UP) for each round

**Applicable to:**

- FEED_IN_CHAMPIONSHIP (all variants)
- FIRST_MATCH_LOSER_CONSOLATION
- MODIFIED_FEED_IN_CHAMPIONSHIP

**Default Behavior:**

- Alternates TOP_DOWN (odd rounds) and BOTTOM_UP (even rounds)
- Sequential grouping (no complex reordering)
- In a draw of 4 positions or fewer the final loser does NOT feed; above that the draw type decides (a
  `FEED_IN_CHAMPIONSHIP` of 8 or more feeds it)

**Best Practices:**

- Use defaults for draws ≤32
- Customize for larger draws (64+)
- Test complex grouping patterns
- Match array lengths (groupedOrder and feedProfiles)
- Coordinate with seeding policy

The policy ensures fair consolation structures where eliminated players have the opportunity to compete for the consolation title, maintaining competitive balance and player satisfaction throughout the tournament.
