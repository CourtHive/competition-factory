---
title: addFinishingRounds
---

# addFinishingRounds

:::info 8.0.0 engine API transition

This method was **removed from the production governor and engine routes in 8.0.0**. Import `addFinishingRounds` from `competition-factory/finishing-rounds` and call `addFinishingRounds({ matchUps })` on the match-ups of one structure. The tool updates the supplied match-ups in place and returns the same array. An invalid match-up list returns `MISSING_MATCHUPS`, and a `finishingPositionLimit` below a round's lowest position
returns `INVALID_VALUES` (`info: 'finishingPositionLimit is below a round lowest position'`) before anything is
stamped.

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function addFinishingRounds({
  finishingPositionOffset = 0,
  finishingPositionLimit,
  positionsFed,
  roundsCount,
  roundLimit,
  matchUps,
  lucky,
  fmlc,
}: AddFinishingRoundsArgs): MatchUp[] | ResultType;
```

## Engine effects

The removed engine route returns `ERR_METHOD_REMOVED` before changing the record. The standalone tool stamps finishing fields on caller-owned match-ups.

## Availability and ownership

- **Former governor:** `drawsGovernor`.
- **Standalone package API after 8.0.0:** supported as the named `addFinishingRounds` export of `competition-factory/finishing-rounds`.
- **Implementation:** [`src/query/structure/addFinishingRounds.ts` — `addFinishingRounds`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/query/structure/addFinishingRounds.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** supply a structure’s match-ups directly. A third-place playoff can supply `finishingPositionOffset: 2` to assign overall positions three and four.

## Related documentation

- [governors/draws-governor.md](/docs/governors/draws-governor)
- [apis/draw-engine-api.md](/docs/apis/draw-engine-api)
