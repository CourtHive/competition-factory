---
title: applyDerivedRankings
---

# applyDerivedRankings

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Use `tools.rankings.deriveRankingList(params)` with the same params object. The retired engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function applyDerivedRankings(params?: Partial<ApplyDerivedRankingsArgs>): RankingListEntry[] | ResultType;
```

That is the implementation signature. The public overload is
`applyDerivedRankings(params: ApplyDerivedRankingsArgs): RankingListEntry[]`; without an `entries` array or a
`filter` object the call refuses with `MISSING_VALUE` or `INVALID_VALUES` rather than throwing.

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Availability and ownership

- **Former governor declarations:** `rankingGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.rankings.deriveRankingList`.
- **Implementation:** [`src/query/scales/applyDerivedRankings.ts` — `applyDerivedRankings`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/query/scales/applyDerivedRankings.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.rankings.deriveRankingList`, the same function under the name of what it does.

## Related documentation

- [governors/ranking-governor.md](/docs/governors/ranking-governor)
