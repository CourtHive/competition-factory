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

## Using the tools export

Resolves a position value object into numeric points. The `accessor` is derived from [`finishingPositionRange`](/docs/concepts/finishing-positions#accessor).

```ts
import { tools } from 'competition-factory';

// a policy's finishingPositionRanges[accessor] entry: points keyed by level
const valueObj = { level: { 1: 1000, 2: 500, 3: 250 } };

const { awardPoints, awardDefined, requireWin } = tools.rankings.getAwardPoints({
  valueObj,
  level: 3,
  drawSize: 32,
  flightNumber: 1,
});
```

**Purpose:** Handles level-keyed values (`{ level: { 1: 1000, 2: 500 } }`), draw size thresholds (`[{ threshold: 16, value: 800 }]`), flight lookups, and `won`/`lost` accessors. `awardDefined` tells an explicit `0` (no points) from a value object that sets no award for the level, draw size or flight. An award written as numeric text (`'40'`, `{ value: '40' }`) is returned as the number it names. A value object holding an award written as any other text (`'abc'`, `''`) is refused: the result carries `error: INVALID_VALUES` and `info: { param, path, value }`, with `awardPoints: 0`.

---

## Related documentation

- [governors/ranking-governor.md](/docs/governors/ranking-governor)
- [scale-engine/scale-engine-api.md](/docs/scale-engine/scale-engine-api)
