---
title: calculateMatchUpMargin
---

# calculateMatchUpMargin

:::warning 8.0.0 engine API transition

This method is **removed from `matchUpGovernor` and its engine routes in 8.0.0**. Use `tools.matchUps.calculateMatchUpMargin`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Calculate the margin of defeat for a completed matchUp.
 *
 * Returns a unified `margin` value between 0 and 1 where:
 * - Values approaching 1 = most competitive (closest match)
 * - Values approaching 0 = most one-sided
 * - NaN = no meaningful score (walkover, default, etc.)
 *
 * The margin is derived from whichever score layer has the most data:
 * - `pointRatio` — from `side1PointScore`/`side2PointScore` (timed/points-based sets)
 * - `gameRatio`  — from `side1Score`/`side2Score` (standard game-based sets)
 * - `setRatio`   — from set win counts (fallback when neither games nor points are available)
 *
 * For lucky draw advancement, higher `margin` means the loser lost by the
 * narrowest margin and should be favored for advancement.
 */
export function calculateMatchUpMargin({ matchUp }: CalculateMatchUpMarginArgs): CalculateMatchUpMarginResult;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.matchUps.calculateMatchUpMargin`.
- **Implementation:** [`src/query/matchUp/calculateMatchUpMargin.ts` — `calculateMatchUpMargin`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/matchUp/calculateMatchUpMargin.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.matchUps.calculateMatchUpMargin`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```ts
import { tools } from 'competition-factory';

// a matchUp with a result: the margin is read from its score
const { completedMatchUps } = tournamentEngine.tournamentMatchUps();
const result = tools.matchUps.calculateMatchUpMargin({ matchUp: completedMatchUps[0] });
```

## Related documentation

- [concepts/draw-types/lucky-draw.mdx](/docs/concepts/draw-types/lucky-draw)
- [migration-3.0.0.md](/docs/migration-3.0.0)
