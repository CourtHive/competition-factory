---
title: Ranking Points Pipeline
---

The ranking points pipeline transforms tournament results into granular point awards. This page documents how `getTournamentPoints` processes each participant's tournament performance.

## Pipeline Overview

```text
Tournament Record
       |
       v
  1. Policy Resolution      Find POLICY_TYPE_RANKING_POINTS
       |
       v
  2. Participant Hydration   getParticipants({ withRankingProfile: true })
       |                     -> structureParticipation per draw
       v
  3. Per-Draw Processing     For each draw a participant entered:
       |
       +-> 3a. Profile Selection   getAwardProfile (specificity scoring)
       +-> 3b. Position Points     finishingPositionRanges[accessor]
       +-> 3c. Per-Win Points      pointsPerWin or perWinPoints (level-keyed)
       +-> 3d. Bonus Points        champion/finalist bonusPoints
       +-> 3e. Quality Wins        getQualityWinPoints (ranked opponent bonus)
       +-> 3f. Doubles Attribution pair -> individual point distribution
       |
       v
  4. Output                  personPoints, pairPoints, teamPoints
```

## Profile Selection

When a participant has a `structureParticipation` entry, `getAwardProfile` finds the best matching `awardProfile` from the policy.

### Specificity Scoring

Profiles are scored by counting their populated scope fields. A profile that specifies `drawTypes`, `levels`, and `maxDrawSize` (score 3) beats a catch-all profile with no scope constraints (score 0).

**Scored fields** (1 point each):

| Field                | Matches Against                                  |
| -------------------- | ------------------------------------------------ |
| `eventTypes`         | `event.eventType`                                |
| `drawTypes`          | `drawDefinition.drawType`                        |
| `drawSizes`          | `drawDefinition.drawSize`                        |
| `drawSize`           | `drawDefinition.drawSize` (exact)                |
| `maxDrawSize`        | `drawDefinition.drawSize <= maxDrawSize`         |
| `stages`             | `structureParticipation.rankingStage`            |
| `stageSequences`     | scored, but **not** currently matched — see note |
| `levels`             | `level` parameter                                |
| `maxLevel`           | `level <= maxLevel`                              |
| `flights`            | `structureParticipation.flightNumber`            |
| `maxFlightNumber`    | `flightNumber <= maxFlightNumber`                |
| `participationOrder` | `structureParticipation.participationOrder`      |
| `dateRanges`         | `startDate`/`endDate` within range               |
| `category.*`         | Each populated CategoryScope field               |

`dateRanges` are matched against the draw's `startDate` and `endDate` where the draw has them, else the event's,
else the tournament's, so an event or draw shorter than the tournament is dated by its own days.

**Priority override:** If any matching profile has an explicit `priority` number, the highest priority wins regardless of specificity score.

**An absent value never matches.** A profile that declares a filter does **not** match an event lacking that field at all — a profile scoped to `ratingTypes: ['WTN']` does not match an event with no `ratingType`, rather than matching it vacuously. This applies to every array-valued scope field above, and is long-standing behaviour rather than a new rule.

:::note

`matchesProfile` reads a singular `profile.drawSize` as well as `drawSizes`. Nothing in the factory's own fixtures sets it, but ranking policies are runtime data loaded from a policy service, so an external policy can set it and have it honoured — it is declared on `AwardProfileScope` for that reason. Both spellings score one point of specificity; see [`drawSize` vs `drawSizes`](/docs/policies/rankingPolicy#full-profile).

:::

:::caution

`stageSequences` is the mirror case, and it is **not** resolved. It is scored — a profile declaring it
gains a point and wins ties — but `matchesProfile` never reads it, so it narrows nothing: such a profile
applies to every stage sequence while outranking a catch-all. `stages` is matched; `stageSequences` is
not. Prefer `stages` until this is settled, and do not rely on `stageSequences` to restrict a profile.

:::

### CategoryScope Matching

The `category` field on an `awardProfile` uses `CategoryScope` to match against the event's competitive context:

```ts
category: {
  ageCategoryCodes: ['U18'],        // event.category.ageCategoryCode
  genders: ['MALE'],                // event.gender
  categoryNames: ['Junior'],        // event.category.categoryName
  categoryTypes: ['AGE'],           // event.category.type
  ratingTypes: ['WTN'],             // event.category.ratingType
  ballTypes: ['GREEN'],             // event.category.ballType
  wheelchairClasses: ['QUAD'],      // event.wheelchairClass
  subTypes: ['ADVANCED'],           // event.category.subType
}
```

Each field uses contains semantics: if the scope field is present, the event value must be in the array. Absent fields match everything.

## Position Points

Position points are determined by the participant's [`finishingPositionRange`](/docs/concepts/finishing-positions) — a numeric range representing where they finished in the draw structure.

### The Accessor

For **main draw** and **consolation** stages:

<!-- docs-fences:partial — the pipeline's internal accessor rule, shown for illustration; not a call a reader makes -->

```ts
const accessor = Math.max(...finishingPositionRange);
```

The accessor is used to look up points in the profile's `finishingPositionRanges`:

| Finish                     | finishingPositionRange | accessor | Policy key |
| -------------------------- | ---------------------- | -------- | ---------- |
| Champion                   | `[1, 1]`               | `1`      | `1`        |
| Runner-up                  | `[2, 2]`               | `2`      | `2`        |
| SF losers (no 3-4 playoff) | `[3, 4]`               | `4`      | `4`        |
| 3rd place (with playoff)   | `[3, 3]`               | `3`      | `3`        |
| QF losers                  | `[5, 8]`               | `8`      | `8`        |
| R16 losers                 | `[9, 16]`              | `16`     | `16`       |

:::tip
In draws without a 3rd-place playoff (standard single elimination), both semifinal losers get `finishingPositionRange: [3, 4]` and accessor `4`. Set the key `4` value to your intended "semifinal loser" points.
:::

### Qualifying Position Normalization

For **QUALIFYING** stages, the raw `finishingPositionRange` from the factory is relative to the qualifying draw size (e.g., `[4, 4]` for a qualifier in an 8→4 qualifying draw). However, ranking policies use a normalized convention where positions map to qualifying outcomes rather than draw positions:

| Qualifying outcome                   | Normalized accessor | Policy key |
| ------------------------------------ | ------------------- | ---------- |
| Qualifier (won through to main draw) | `1`                 | `1`        |
| Final round loser (FRQ)              | `2`                 | `2`        |
| 2nd round loser                      | `4`                 | `4`        |
| 1st round loser                      | `8`                 | `8`        |

The pipeline automatically normalizes qualifying accessors using the participant's `finishingRound`:

<!-- docs-fences:partial — the pipeline's internal normalization, shown for illustration; not a call a reader makes -->

```ts
if (rankingStage === QUALIFYING) {
  if (participantWon) {
    accessor = 1; // Qualifier
  } else {
    accessor = Math.pow(2, finishingRound); // 1→2, 2→4, 3→8, etc.
  }
}
```

This means qualifying profiles only need to define keys `1`, `2`, `4`, `8`, etc. — regardless of the actual qualifying draw size.

:::tip
All built-in policies (ATP, WTA, ITF WTT) use this normalized convention. When writing custom qualifying profiles, use position `1` for qualifiers, `2` for final-round losers, etc.
:::

### Position Value Resolution

The value at each policy key can be:

- **Simple number**: `{ 1: 1000 }` — 1000 points regardless of level
- **Level-keyed**: `{ 1: { level: { 1: 1000, 2: 500, 3: 300 } } }` — varies by tournament level
- **Draw size threshold**: `{ 1: [{ threshold: 16, value: 800 }, { threshold: 32, value: 1000 }] }` — varies by draw size
- **Flight-specific**: `{ 1: { flights: { 1: 1000, 2: 500 } } }` — varies by flight number

### Multi-Structure Draws

For draws with multiple structures (FIC, Curtis Consolation, Compass), participants may have `structureParticipation` entries in multiple structures. The pipeline iterates all entries and takes the **maximum position points** across structures (see [Multi-Structure Draws](/docs/concepts/finishing-positions#multi-structure-draws)):

```text
Main draw R2 loser:      accessor 24 -> 75 pts
Consolation SF finisher:  accessor 12 -> 150 pts
Final position points:    150 pts (consolation finish is better)
```

This happens automatically — no special policy configuration is needed for multi-structure draws.

## Per-Win Points

Per-win points are awarded when a participation has no position points (the accessor doesn't match any `finishingPositionRanges` key) or through a dedicated per-win config.

### Simple Per-Win

```ts
awardProfile: {
  pointsPerWin: 60, // flat value per match won
}
```

### Level-Keyed Per-Win

```ts
awardProfile: {
  perWinPoints: {
    level: { 1: 300, 2: 225, 3: 150 }
  }
}
```

### maxCountableMatches

Caps the number of wins counted for per-win points per participant per draw:

```ts
awardProfile: {
  maxCountableMatches: 5,
  // or level-keyed:
  maxCountableMatches: { level: { 3: 5, 4: 4 } },
}
```

When a participant has wins across multiple structures (e.g., qualifying + main draw), the cap applies cumulatively across all participations sharing the same award profile.

## Bonus Points

Champion and finalist bonuses based on the participant's best finishing position across all structures in a draw:

```ts
awardProfile: {
  bonusPoints: [
    { finishingPositions: [1], value: { level: { 6: 50, 7: 25 } } },
    { finishingPositions: [2], value: { level: { 6: 30, 7: 15 } } },
  ],
}
```

The `bestFinishingPosition` is `Math.min(finishingPositionRange)` — the best position the participant could have achieved.

## Doubles Attribution

Declares the **ranking entity** for doubles events — whether each
individual owns the award (and the pair is bookkeeping for who played
together) or the pair owns the award (and individual rankings ignore
the doubles result). The output maps `personPoints` and `pairPoints`
are mutually exclusive for any given doubles draw: exactly one of them
holds the award.

```ts
rankingPolicy: {
  doublesAttribution: 'fullToEach', // 'splitEven' | 'teamOnly'
}
```

| Mode           | `personPoints` (per individual) | `pairPoints` (per pair) |
| -------------- | ------------------------------- | ----------------------- |
| `'fullToEach'` | full value                      | empty                   |
| `'splitEven'`  | half value (rounded)            | empty                   |
| `'teamOnly'`   | empty                           | one entry               |
| _Not set_      | empty                           | one entry               |

Every shipped pro-tennis policy (ATP, WTA, ITF Junior, ITF WTT, BASIC)
declares `'fullToEach'` — the dominant convention is that each
doubles partner's individual ranking gets the full team result.
`'splitEven'` is the half-share alternative, used by federations that
treat a team result as a single pot shared between partners.
`'teamOnly'` (and the legacy default, _Not set_) is for pair-tour /
club-team formats where the pair itself is the ranking entity.

See [Ranking Policy → Doubles Attribution](/docs/policies/rankingPolicy#doubles-attribution)
for examples and the per-mode output shape.

## PointAward Output

Each award in `personPoints` contains a granular breakdown:

```ts
{
  positionPoints: 500,       // from finishingPositionRanges
  perWinPoints: 225,         // from per-win config
  bonusPoints: 50,           // from bonusPoints config
  points: 775,               // total: position + perWin + bonus
  winCount: 3,               // total wins in this draw
  rangeAccessor: 4,          // finishingPositionRange accessor used
  eventType: 'SINGLES',
  drawId: 'draw-abc',
  drawType: 'SINGLE_ELIMINATION',
  category: { ageCategoryCode: 'U18' },
  level: 3,
  startDate: '2025-06-01',
  endDate: '2025-06-07',
  pointsAuthority: 'ATP',    // copied from policy.pointsAuthority (optional)
}
```

The `pointsAuthority` field is copied from the source policy at award time
(see [Ranking Policy → Points Authority](/docs/policies/rankingPolicy#points-authority)).
It rides through every emitted award shape — main awards, doubles-split
individual awards, quality-win awards, and team line-points awards — so
federated ranking generators can scope and weight by source authority without
re-joining to policy metadata. The field is `undefined` when the source policy
did not declare a `pointsAuthority`.

## Related Documentation

- **[Scale Engine Overview](./scale-engine-overview.md)** — Introduction and architecture
- **[Core API Reference](./scale-engine-api.md)** — Complete method reference
- **[Quality Win Points](./quality-win-points.md)** — Quality win bonus system
- **[Ranking Policy](/docs/policies/rankingPolicy)** — Full policy structure reference
- **[Ranking Governor](/docs/governors/ranking-governor)** — Stateless function reference
