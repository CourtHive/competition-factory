---
title: getParticipantPoints
---

# getParticipantPoints

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Call `tools.rankings.getParticipantPoints(params)` with the same params object. Named engine calls return `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getParticipantPoints({ pointAwards, personId, aggregationRules = {} }: GetParticipantPointsArgs): {
  buckets: RankingListBucketBreakdown[];
  totalPoints: number;
};
```

The current source declares this as overloads. Without `pointAwards` as an array the call does not throw: it
refuses with `MISSING_VALUE` (absent) or `INVALID_VALUES` (not an array), with `info.param` `'pointAwards'`.

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

An external integrator reported the ranking governor call in 7.x. Its supported 8.0 route takes the same params object.

## Availability and ownership

- **Former governor:** `rankingGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.rankings.getParticipantPoints`.
- **Implementation:** [`src/query/scales/getParticipantPoints.ts` — `getParticipantPoints`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/scales/getParticipantPoints.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.rankings.getParticipantPoints` (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Using the public tool

Returns a per-participant breakdown of counting and dropped results.

```ts
import { tools } from 'competition-factory';

const allAwards = [
  { participantId: 'p-abc', personId: 'player-abc', drawId: 'draw-1', eventType: 'SINGLES', points: 300 },
  { participantId: 'p-abc', personId: 'player-abc', drawId: 'draw-2', eventType: 'SINGLES', points: 120 },
];
const aggregationRules = { bestOfCount: 6 };

const { buckets, totalPoints } = tools.rankings.getParticipantPoints({
  pointAwards: allAwards,
  personId: 'player-abc',
  aggregationRules,
});
```

**Purpose:** Inspect which results count toward a participant's ranking and which are dropped.

---

## Related documentation

- [governors/ranking-governor.md](/docs/governors/ranking-governor)
- [migration-3.0.0.md](/docs/migration-3.0.0)
- [scale-engine/aggregation.md](/docs/scale-engine/aggregation)
- [scale-engine/scale-engine-api.md](/docs/scale-engine/scale-engine-api)
