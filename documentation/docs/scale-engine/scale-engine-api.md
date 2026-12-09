---
title: Core API Reference
---

Complete method reference for the `ScaleEngine`. The ScaleEngine exposes all methods from the [Ranking Governor](/docs/governors/ranking-governor) plus rating functions, accessible through the stateful engine pattern.

:::info
The ScaleEngine shares the `syncEngine` singleton. Call `scaleEngine.setState(tournamentRecord)` before invoking methods, or pass `policyDefinitions` explicitly when tournament policies aren't attached.
:::

The examples on this page use these names:

<!-- docs-fences:setup -->

```ts
import { scaleEngine, fixtures } from 'competition-factory';

const rankingPolicy = fixtures.policies.POLICY_RANKING_POINTS_BASIC; // or your organisation's ranking policy
const allAwards = []; // PointAward[] collected from getTournamentPoints calls, see Multi-Tournament Aggregation
```

## Ranking Points Methods

### getTournamentPoints

```ts
getTournamentPoints(params?: {
  policyDefinitions?: PolicyDefinitions;
  participantFilters?: ParticipantFilters;
  policyName?: string;
  level?: number;
}): {
  success: boolean;
  personPoints: Record<string, PointAward[]>;
  pairPoints: Record<string, PointAward[]>;
  teamPoints: Record<string, PointAward[]>;
  participantsWithOutcomes: Participant[];
}
```

Computes ranking points for all participants in the loaded tournament. This is the core computation method.

```ts
scaleEngine.setState(tournamentRecord);
const result = scaleEngine.getTournamentPoints({
  policyDefinitions: rankingPolicy,
  level: 3,
});

// Iterate personPoints
for (const [personId, awards] of Object.entries(result.personPoints)) {
  const total = awards.reduce((sum, a) => sum + (a.points || 0) + (a.qualityWinPoints || 0), 0);
  console.log(`${personId}: ${total} points`);
}
```

**Parameters:**

| Parameter            | Type                 | Description                                                                                                                                                                             |
| -------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `policyDefinitions`  | `PolicyDefinitions`  | Ranking policy. Falls back to tournament-attached policy if not provided.                                                                                                               |
| `policyName`         | `string`             | Resolved via `policyRegistry.lookup` as a last-resort fallback when neither `policyDefinitions` nor a tournament-attached policy is available. Used for CFS-served federation policies. |
| `participantFilters` | `ParticipantFilters` | Filter which participants to process                                                                                                                                                    |
| `level`              | `number`             | Tournament level (used for level-keyed point values). Required for policies that use level-keyed profiles (ATP, WTA, ITF WTT, ITF Junior). Not needed for the Basic policy.             |

**Returns:** `personPoints` keyed by `personId`, `pairPoints` keyed by pair `participantId`, `teamPoints` keyed by team `participantId`. Each value is an array of `PointAward` objects.

:::note
For qualifying stages, the pipeline automatically normalizes finishing positions to a standard convention (1=qualifier, 2=final round loser, etc.) regardless of qualifying draw size. See [Qualifying Position Normalization](/docs/scale-engine/ranking-points-pipeline#qualifying-position-normalization).
:::

See [Ranking Points Pipeline](/docs/scale-engine/ranking-points-pipeline) for how points are computed.

---

### getEventRankingPoints

```ts
getEventRankingPoints(params: {
  policyDefinitions?: PolicyDefinitions;
  policyName?: string;
  eventId: string;
  level?: number;
}): {
  success: boolean;
  eventAwards: EventAward[];
  eventName: string;
  eventType: string;
  isDoubles: boolean;
}
```

Returns ranking points scoped to a single event as a flat, sorted array of participant awards. This is a convenience method that wraps `getTournamentPoints` for event-level display.

```ts
scaleEngine.setState(tournamentRecord);
const result = scaleEngine.getEventRankingPoints({
  policyDefinitions: rankingPolicy,
  eventId,
  level: 3,
});

for (const award of result.eventAwards) {
  console.log(
    `${award.participantName}: ${award.points}pts (pos: ${award.positionPoints}, wins: ${award.perWinPoints}, bonus: ${award.bonusPoints})`,
  );
}
```

**Parameters:**

| Parameter           | Type                | Description                                                                                                                                                                   |
| ------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `policyDefinitions` | `PolicyDefinitions` | Optional ranking policy (`POLICY_TYPE_RANKING_POINTS`). Without one, the policy attached to the event, else to the tournament, is used, as `getTournamentPoints` does.        |
| `policyName`        | `string`            | Resolved via `policyRegistry.lookup` as a last-resort fallback when neither `policyDefinitions` nor an attached policy is available. Used for CFS-served federation policies. |
| `eventId`           | `string`            | Event to scope results to                                                                                                                                                     |
| `level`             | `number`            | Tournament level for level-keyed point values. Omit for level-independent policies like Basic.                                                                                |

**Returns:** `eventAwards` is a flat array sorted by points descending, then by participant name. Each award includes `participantId`, `participantName`, `personId`, `points`, `positionPoints`, `perWinPoints`, `bonusPoints`, `winCount`, `rangeAccessor`, `drawId`, `drawType`, and `eventType`. The response also includes `eventName`, `eventType`, and `isDoubles` for display purposes.

**Difference from `getTournamentPoints`:** While `getTournamentPoints` returns points keyed by `personId`/`participantId` across the entire tournament, `getEventRankingPoints` filters to a single event and returns a display-ready flat array with resolved participant names.

:::tip
Qualifying-only policies (like ITF WTT) will return zero awards for events that have no qualifying draw structure. This is expected — see [Tournament Level](/docs/policies/rankingPolicy#tournament-level) for details.
:::

---

### applyTournamentRankingPoints

```ts
applyTournamentRankingPoints(params: {
  policyDefinitions?: PolicyDefinitions;
  participantFilters?: ParticipantFilters;
  scaleName?: string;      // default: 'RANKING_POINTS'
  level?: number;
  removePriorValues?: boolean;
}): {
  success: boolean;
  personPoints: Record<string, PointAward[]>;
  pairPoints: Record<string, PointAward[]>;
  teamPoints: Record<string, PointAward[]>;
  modificationsApplied: number;
}
```

Computes ranking points and persists them as [scale items](/docs/concepts/scaleItems) on participant records. This enables multi-tournament workflows where one tournament's points stay with its participants for later aggregation. The stored value is `{ points, awards }`, a points total rather than a rank, so quality win lookups (which read a numeric rank) do not use it.

```ts
scaleEngine.setState(tournamentRecord);

const result = scaleEngine.applyTournamentRankingPoints({
  policyDefinitions: rankingPolicy,
  scaleName: 'USTA_JUNIOR',
  level: 2,
  removePriorValues: true,
});

// Points are now persisted and retrievable
const { scaleItem } = scaleEngine.getParticipantScaleItem({
  participantId,
  scaleAttributes: {
    scaleType: 'RANKING',
    scaleName: 'USTA_JUNIOR',
    eventType: 'SINGLES',
  },
});
// scaleItem.scaleValue = { points: 500, awards: [...] }
```

**Parameters:**

| Parameter            | Type                 | Description                                                        |
| -------------------- | -------------------- | ------------------------------------------------------------------ |
| `policyDefinitions`  | `PolicyDefinitions`  | Ranking policy                                                     |
| `participantFilters` | `ParticipantFilters` | Filter which participants to process                               |
| `scaleName`          | `string`             | Name for the scale item (default: `'RANKING_POINTS'`)              |
| `level`              | `number`             | Tournament level                                                   |
| `removePriorValues`  | `boolean`            | Remove existing scale items with the same scaleName before writing |

**Scale item structure:** Each participant receives one scale item per `eventType`, with `scaleValue: { points, awards }` where `points` is the total and `awards` is the full `PointAward[]` breakdown.

---

### getAwardProfile

```ts
getAwardProfile(params: {
  awardProfiles: AwardProfile[];
  participation: StructureParticipation;
  eventType?: string;
  drawType?: string;
  drawSize?: number;
  category?: Category;
  gender?: string;
  wheelchairClass?: string;
  level?: number;
  startDate?: string;
  endDate?: string;
}): { awardProfile?: AwardProfile }
```

Selects the best-matching award profile using [specificity scoring](/docs/scale-engine/ranking-points-pipeline#profile-selection). Generally called internally by `getTournamentPoints`, but available for inspection and debugging.

---

### getAwardPoints

Use `tools.rankings.getAwardPoints` with the same params object in 8.0.0.

```ts
getAwardPoints(params: {
  valueObj: PositionValue;
  level?: number;
  drawSize?: number;
  flightNumber?: number;
  flights?: FlightConfig;
  participantWon?: boolean;
}): { awardPoints: number; awardDefined: boolean; requireWin?: boolean }
```

Resolves a position value object into numeric points. Handles level-keyed values, draw size thresholds, flight lookups, and won/lost accessors. Without `drawSize`, only a definition that names no `drawSize` or `drawSizes` applies. A flight number with no matching flight entry falls back to the level or default value. `awardDefined` is `true` when a definition sets the value, including an explicit `0`, and `false` when none applies; `awardPoints` is then `0`.

---

## Aggregation Methods

### generateRankingList

```ts
generateRankingList(params: {
  pointAwards: PointAward[];
  aggregationRules?: AggregationRules;
  categoryFilter?: CategoryFilter;
  asOfDate?: string;
  pointPoolModel?: 'per-category' | 'shared';
  onWarning?: (warning: RankingListWarning) => void; // a rule that could not be applied as written
  participantContext?: { birthDate?: (personId: string) => string | undefined }; // for retentionMonthsAfterAging
  headToHead?: (personIdA: string, personIdB: string) => number; // for the 'headToHead' tiebreak
}): RankingListEntry[]
```

Aggregates point awards from multiple tournaments into a sorted ranking list. This is a pure computation function — it does not access tournament state.

```ts
import { scaleEngine } from 'competition-factory';
const { generateRankingList } = scaleEngine;

const rankingList = generateRankingList({
  pointAwards: allAwards, // collected from multiple getTournamentPoints calls
  aggregationRules: {
    countingBuckets: [
      {
        bucketName: 'Singles',
        eventTypes: ['SINGLES'],
        pointComponents: ['positionPoints', 'perWinPoints', 'bonusPoints'],
        bestOfCount: 6,
      },
      {
        bucketName: 'Doubles',
        eventTypes: ['DOUBLES'],
        pointComponents: ['positionPoints', 'perWinPoints', 'bonusPoints'],
        bestOfCount: 2,
      },
      { bucketName: 'Quality Wins', pointComponents: ['qualityWinPoints'], bestOfCount: 0 },
    ],
    rollingPeriodDays: 365,
    minCountableResults: 3,
    tiebreakCriteria: ['highestSingleResult', 'mostWins'],
  },
  asOfDate: '2025-12-31',
});

for (const entry of rankingList) {
  console.log(`#${entry.rank} ${entry.personId}: ${entry.totalPoints}pts (${entry.countingResults.length} counting)`);
}
```

See [Multi-Tournament Aggregation](/docs/scale-engine/aggregation) for detailed documentation.

---

### getParticipantPoints

```ts
getParticipantPoints(params: {
  pointAwards: PointAward[];
  personId: string;
  aggregationRules?: AggregationRules;
}): {
  buckets: BucketBreakdown[];
  totalPoints: number;
}
```

Returns a per-participant breakdown showing which results count and which are dropped, organized by bucket.

```ts
import { tools } from 'competition-factory';
const { getParticipantPoints } = tools.rankings;

const { buckets, totalPoints } = getParticipantPoints({
  pointAwards: allAwards,
  personId: 'player-abc',
  aggregationRules: {
    countingBuckets: [
      {
        bucketName: 'Singles',
        eventTypes: ['SINGLES'],
        pointComponents: ['positionPoints', 'perWinPoints'],
        bestOfCount: 6,
      },
    ],
  },
});

for (const bucket of buckets) {
  console.log(
    `${bucket.bucketName}: ${bucket.bucketTotal}pts (${bucket.countingResults.length} counting, ${bucket.droppedResults.length} dropped)`,
  );
}
```

---

## Quality Win Methods

### getQualityWinPoints

Call `tools.rankings.getQualityWinPoints(params)` for quality-win bonuses.

```ts
getQualityWinPoints(params: {
  qualityWinProfiles: QualityWinProfile[];
  wonMatchUpIds: string[];
  mappedMatchUps: Record<string, MatchUp>;
  participantSideMap: Record<string, number>;
  tournamentParticipants: Participant[];
  tournamentStartDate?: string;
  participantId?: string;
  level?: number;
}): {
  qualityWinPoints: number;
  qualityWins: QualityWin[];
}
```

Computes quality win bonus points for a participant's won matchUps. Generally called internally by `getTournamentPoints`.

See [Quality Win Points](/docs/scale-engine/quality-win-points) for detailed documentation.

---

## Rating Methods

### generateDynamicRatings

Generates dynamic ELO-style ratings from completed matchUp results. Processes specified matchUps and calculates new rating values for all participants involved. How a rating moves is set by the [Ratings Policy](/docs/policies/ratingsPolicy); without one attached, `POLICY_RATINGS_DEFAULT` (Huang 2014: K = 25 for both players, the actual result by sets played). `considerGames` no longer has an effect.

```ts
const matchUpIds = tournamentEngine
  .allTournamentMatchUps({ matchUpFilters: { matchUpStatuses: ['COMPLETED'] } })
  .matchUps.map(({ matchUpId }) => matchUpId);

const {
  modifiedScaleValues, // { [participantId]: scaleItem } - the new scale item; its scaleValue is the new rating
  processedMatchUpIds, // matchUpIds that were processed
  ratingsPolicyNames, // the policyName of each ratings policy the run rated by
  outputScaleName, // the scaleName used for output
  ratingType, // the rating type used (e.g. 'ELO')
} = scaleEngine.generateDynamicRatings({
  matchUpIds, // required — array of matchUpIds to process
  ratingType: 'ELO', // optional — defaults to 'ELO'; must be a key in ratingsParameters
  updateParticipantRatings: true, // optional boolean — modify tournament participants with new scaleItems
  removePriorValues: true, // optional boolean — defaults to true; remove prior scaleItems for same scaleName
  // refreshDynamic, // optional boolean — ignore previously calculated dynamic values
  // ratingsPolicy, // optional — a ratings policy, ahead of one attached to the event or tournament; see Ratings Policy
  // matchesPlayed, // optional — { [participantId]: career matches played }, required by a MATCHES_PLAYED K
  // asDynamic, // optional boolean — use DYNAMIC scaleName prefix
  // drawDefinition, // optional — scope to a specific draw (used with refreshDynamic)
});
```

### calculateNewRatings

Calculates updated ratings for two participants based on a match outcome: each moves by `K × (actual − expected)`.

```ts
const { newWinnerRating, newLoserRating } = scaleEngine.calculateNewRatings({
  winnerRating: 1600, // optional — an absent rating starts from the scale's defaultInitialization
  loserRating: 1500, // optional — likewise
  ratingType: 'ELO', // optional — defaults to 'ELO'
  winnerKFactor: 25, // optional — defaults to 25
  // loserKFactor, // optional — defaults to winnerKFactor
  // winnerActual, // optional — the winner's actual result, defaults to 1
  // loserActual, // optional — the loser's, defaults to 1 − winnerActual (FIFA scores a shootout loser 0.5)
  // margin, // optional — { rule, marginOfVictory, winnerGameShare }: the K multiplier of a ratings policy's margin rule
  // protectLosses, // optional boolean — a side that falls short of its expectation keeps its rating
  // expectation, // optional — { rule: 'LOGISTIC', base: 10, spread: 400 }
});
```

---

## Related Documentation

- **[Scale Engine Overview](./scale-engine-overview.md)** — Introduction and architecture
- **[Ranking Points Pipeline](./ranking-points-pipeline.md)** — How points are computed
- **[Quality Win Points](./quality-win-points.md)** — Quality win bonus system
- **[Multi-Tournament Aggregation](./aggregation.md)** — Counting buckets and ranking lists
- **[Ranking Governor](/docs/governors/ranking-governor)** — Stateless function reference
- **[Ranking Policy](/docs/policies/rankingPolicy)** — Policy structure guide
- **[Scale Items](/docs/concepts/scaleItems)** — Rankings, ratings, and seedings
