---
title: getAwardPoints
---

# getAwardPoints

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Use `tools.rankings.getAwardPoints(params)` with the same params object. The retired engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getAwardPoints({
  participantWon,
  flightNumber,
  valueObj,
  drawSize,
  flights,
  level,
}: GetAwardPointsArgs);
```

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

The consumer inventory found no direct call to the retired route.

## Availability and ownership

- **Former governor declarations:** `rankingGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.rankings.getAwardPoints`.
- **Implementation:** [`src/query/scales/getAwardPoints.ts` — `getAwardPoints`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/scales/getAwardPoints.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.rankings.getAwardPoints`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/ranking-governor.md

Resolves a position value object into numeric points. The `accessor` is derived from [`finishingPositionRange`](/docs/concepts/finishing-positions#accessor).

```js
const { awardPoints, requireWin } = rankingGovernor.getAwardPoints({
  valueObj: finishingPositionRanges[accessor],
  level: 3,
  drawSize: 32,
  flightNumber: 1,
});
```

**Purpose:** Handles level-keyed values (`{ level: { 1: 1000, 2: 500 } }`), draw size thresholds (`[{ threshold: 16, value: 800 }]`), flight lookups, and `won`/`lost` accessors.

---

## Related documentation

- [governors/ranking-governor.md](/docs/governors/ranking-governor)
- [scale-engine/scale-engine-api.md](/docs/scale-engine/scale-engine-api)
