---
title: Ranking Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`getAwardPoints`](/docs/implementation/records/getAwardPoints), [`getParticipantPoints`](/docs/implementation/records/getParticipantPoints) and [`getQualityWinPoints`](/docs/implementation/records/getQualityWinPoints). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0).

:::

```ts
import { rankingGovernor } from 'competition-factory';
```

:::info Also on tools

These rankingGovernor queries read no tournament state, so each is also on `tools`, the same function, called with the same params object: `tools.rankings.generateRankingList`, `tools.rankings.getAwardProfile`. The former rankingGovernor queries `tools.rankings.getAwardPoints` and `tools.rankings.getParticipantPoints` were removed in 8.0.0 and are on `tools` only; an engine call returns `METHOD_REMOVED`. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject). `applyDerivedRankings` is `tools.rankings.deriveRankingList`. All five refuse a missing or malformed required input (`pointAwards`, `awardProfiles`, or `entries` and `filter`) with `MISSING_VALUE` or `INVALID_VALUES` instead of throwing, called directly as through an engine.

:::

The **rankingGovernor** provides ranking points computation, quality win calculation, multi-tournament aggregation, and write-back functions. It groups all ranking-related operations and is composed into the [Scale Engine](/docs/scale-engine/scale-engine-overview) alongside the ratings governor.

:::info
Most applications use the **[Scale Engine](/docs/scale-engine/scale-engine-overview)** for convenience. The rankingGovernor is useful for stateless processing, custom engines, or when you need to pass `tournamentRecord` explicitly.
:::

---

## Query Methods

### getTournamentPoints

Computes ranking points for all participants in a tournament based on a [ranking policy](/docs/policies/rankingPolicy).

```ts
const rankingPolicy = POLICY_RANKING_POINTS_BASIC; // a ranking points policy
const result = rankingGovernor.getTournamentPoints({
  tournamentRecord,
  policyDefinitions: rankingPolicy,
  level: 3,
});

// result.personPoints: Record<personId, PointAward[]>
// result.pairPoints: Record<participantId, PointAward[]>
// result.teamPoints: Record<participantId, PointAward[]>
```

**Purpose:** Core computation function. Iterates participants with outcomes, selects award profiles via specificity scoring, resolves position points, per-win points, bonus points, quality win points, and doubles attribution.

See [Ranking Points Pipeline](/docs/scale-engine/ranking-points-pipeline) for detailed documentation.

---

### getEventRankingPoints

Returns ranking points scoped to a single event as a flat array of participant awards, sorted by points descending.

```ts
const result = rankingGovernor.getEventRankingPoints({
  tournamentRecord,
  policyDefinitions: POLICY_RANKING_POINTS_BASIC,
  eventId,
  level: 3,
});

// result.eventAwards: sorted array of enriched PointAward objects
// result.eventName: string
// result.eventType: 'SINGLES' | 'DOUBLES' | 'TEAM'
// result.isDoubles: boolean
```

**Purpose:** Convenience wrapper around `getTournamentPoints` oriented toward event-level display. Filters awards to only those from draws in the specified event, enriches each award with `participantId` and `participantName`, and returns a flat sorted array ready for table rendering. Handles SINGLES person points, DOUBLES pair points (with attribution), and TEAM points.

| Parameter           | Type                | Description                                                                                             |
| ------------------- | ------------------- | ------------------------------------------------------------------------------------------------------- |
| `tournamentRecord`  | `Tournament`        | Tournament record                                                                                       |
| `policyDefinitions` | `PolicyDefinitions` | Optional ranking policy; without one, the policy attached to the event, else to the tournament, is used |
| `eventId`           | `string`            | Event to scope results to                                                                               |
| `level`             | `number`            | Optional tournament level for level-keyed point values                                                  |

**Returns:**

| Property      | Type           | Description                                                                                                                                                                                           |
| ------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eventAwards` | `EventAward[]` | Sorted array of awards with `participantId`, `participantName`, `personId`, `points`, `positionPoints`, `perWinPoints`, `bonusPoints`, `winCount`, `rangeAccessor`, `drawId`, `drawType`, `eventType` |
| `eventName`   | `string`       | Name of the event                                                                                                                                                                                     |
| `eventType`   | `string`       | Event type (`SINGLES`, `DOUBLES`, `TEAM`)                                                                                                                                                             |
| `isDoubles`   | `boolean`      | Whether event is doubles                                                                                                                                                                              |

Also available on `tournamentEngine` and `scaleEngine`.

---

### getApplicableAwardProfileLevels

Returns the tournament levels from a ranking policy that can produce points for a given draw/event context. Useful for populating level selectors in UI — levels whose profiles cannot match the current draw type, event type, or category are excluded.

```ts
import { TEMPLATE_RANKING_POINTS_ATP as atpPolicy } from '@courthive/competition-catalogue';

scaleEngine.setState(tournamentRecord);
const { levels } = scaleEngine.getApplicableAwardProfileLevels({
  policyDefinitions: atpPolicy, // or use attached policy
  eventId,
  drawId,
});
// levels: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
// (L2 excluded for SINGLE_ELIMINATION — ATP Finals requires ROUND_ROBIN_WITH_PLAYOFF)
```

| Parameter           | Type               | Description                                            |
| ------------------- | ------------------ | ------------------------------------------------------ |
| `tournamentRecord`  | Tournament         | Tournament record (auto-resolved by engine)            |
| `policyDefinitions` | PolicyDefinitions? | Ranking policy override; falls back to attached policy |
| `eventId`           | string?            | Scope to event (resolves eventType, category, gender)  |
| `drawId`            | string?            | Scope to draw (resolves drawType, drawSize)            |

**Returns:** `{ levels: number[], ...SUCCESS }` — sorted array of applicable level numbers.

When called without `eventId`/`drawId`, returns all levels present in the policy. When scoped, tests each level against the profile matcher across all plausible participation contexts (MAIN/QUALIFYING stages, participation orders 1-2).

Also available on `tournamentEngine` and `scaleEngine`.

---

### getAwardProfile

Selects the best-matching award profile for a participation using specificity scoring.

```ts
const { awardProfiles } = POLICY_RANKING_POINTS_BASIC.rankingPoints;
const { awardProfile } = rankingGovernor.getAwardProfile({
  awardProfiles,
  participation: { participationOrder: 1, rankingStage: 'MAIN' },
  eventType: 'SINGLES',
  drawType: 'SINGLE_ELIMINATION',
  drawSize: 32,
  category: { ageCategoryCode: 'U18' },
  gender: 'MALE',
  level: 3,
});
```

**Purpose:** Deterministic profile selection. Counts populated scope fields to score each profile; highest score wins. Explicit `priority` overrides scoring.

See [Profile Selection](/docs/scale-engine/ranking-points-pipeline#profile-selection) for scoring rules.

---

### getAwardPoints

Use `tools.rankings.getAwardPoints(params)` with the same params object. See [the migration reference](/docs/implementation/records/getAwardPoints).

### getQualityWinPoints

Use [`tools.rankings.getQualityWinPoints`](/docs/implementation/records/getQualityWinPoints) with the same params object in 8.0.0. The former governor export is removed.

### generateRankingList

Aggregates point awards from multiple tournaments into a sorted ranking list.

```ts
// every award, carrying the personId it was earned by (here from one tournament; a list usually spans many)
const { personPoints } = rankingGovernor.getTournamentPoints({
  tournamentRecord,
  policyDefinitions: POLICY_RANKING_POINTS_BASIC,
  level: 3,
});
const allAwards = Object.entries(personPoints).flatMap(([personId, awards]) =>
  awards.map((award) => ({ ...award, personId })),
);

const rankingList = rankingGovernor.generateRankingList({
  pointAwards: allAwards,
  aggregationRules: {
    countingBuckets: [
      {
        bucketName: 'Singles',
        eventTypes: ['SINGLES'],
        pointComponents: ['positionPoints', 'perWinPoints'],
        bestOfCount: 6,
      },
    ],
    rollingPeriodDays: 365,
    tiebreakCriteria: ['highestSingleResult'],
  },
  asOfDate: '2026-12-31', // with rollingPeriodDays, only awards from the 365 days before it count
});

// rankingList[0] = { personId, totalPoints, rank: 1, ... }
```

**Purpose:** Pure aggregation. Filters, groups, applies counting buckets with maxResultsPerLevel and bestOfCount, computes tiebreakers, assigns ranks.

See [Multi-Tournament Aggregation](/docs/scale-engine/aggregation) for detailed documentation.

---

### getParticipantPoints

Use [`tools.rankings.getParticipantPoints`](/docs/implementation/records/getParticipantPoints) with the same params object in 8.0.0. The former governor export is removed.

## Mutation Methods

### applyTournamentRankingPoints

Computes ranking points and persists them as [scale items](/docs/concepts/scaleItems) on participant records.

```ts
const result = rankingGovernor.applyTournamentRankingPoints({
  tournamentRecord,
  policyDefinitions: POLICY_RANKING_POINTS_BASIC,
  scaleName: 'NATIONAL_RANKING',
  level: 2,
  removePriorValues: true,
});

// result.modificationsApplied: number of scaleItems written
```

**Purpose:** Write-back mutation. Calls `getTournamentPoints`, then writes one scale item per participant per eventType. Enables multi-tournament workflows and quality win lookups in subsequent tournaments.

| Parameter           | Type                | Description                                              |
| ------------------- | ------------------- | -------------------------------------------------------- |
| `tournamentRecord`  | `Tournament`        | Tournament to compute and persist points for             |
| `policyDefinitions` | `PolicyDefinitions` | Ranking policy                                           |
| `scaleName`         | `string`            | Scale item name (default: `'RANKING_POINTS'`)            |
| `level`             | `number`            | Tournament level                                         |
| `removePriorValues` | `boolean`           | Remove existing items with same scaleName before writing |

---

## Relationship to Scale Engine

The rankingGovernor is one of two governors composed into the [Scale Engine](/docs/scale-engine/scale-engine-overview):

```text
ScaleEngine = rankingGovernor + ratingsGovernor
```

All rankingGovernor methods are available as engine methods:

```ts
const policyDefinitions = POLICY_RANKING_POINTS_BASIC;

// Governor approach (stateless)
rankingGovernor.getTournamentPoints({ tournamentRecord, policyDefinitions, level: 3 });

// Engine approach (stateful)
scaleEngine.setState(tournamentRecord);
scaleEngine.getTournamentPoints({ policyDefinitions, level: 3 });
```

---

## Related Documentation

- **[Scale Engine Overview](/docs/scale-engine/scale-engine-overview)** — Stateful engine wrapping this governor
- **[Scale Engine API](/docs/scale-engine/scale-engine-api)** — Complete method reference
- **[Ranking Points Pipeline](/docs/scale-engine/ranking-points-pipeline)** — How points are computed
- **[Quality Win Points](/docs/scale-engine/quality-win-points)** — Quality win bonus system
- **[Multi-Tournament Aggregation](/docs/scale-engine/aggregation)** — Counting buckets and ranking lists
- **[Ranking Policy](/docs/policies/rankingPolicy)** — Policy structure reference
- **[Scale Items](/docs/concepts/scaleItems)** — How rankings are stored
- **[Governors Overview](/docs/governors/governors-overview)** — All governors
- **[Participant Governor](/docs/governors/participant-governor)** — setParticipantScaleItem, getParticipantScaleItem
