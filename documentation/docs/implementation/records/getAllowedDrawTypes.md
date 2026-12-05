---
title: getAllowedDrawTypes
---

# getAllowedDrawTypes

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. It has no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getAllowedDrawTypes({ tournamentRecord, categoryName, categoryType });
```

## Engine effects

The retired call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `queryGovernor`, `tournamentGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/query/tournaments/allowedTypes.ts` — `getAllowedDrawTypes`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/tournaments/allowedTypes.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Corrected 7.x reference

Returns the allowed draw-type entries from the tournament's applied draw policy, with optional category selectors. The success result is an array directly, not `{ drawTypes }`; a missing tournament record returns an error. `eventId` is not a required selector for this function.

The [7.x reference](https://github.com/CourtHive/competition-factory/blob/300152d875cdc87309d3398d74f953e705c78929/documentation/docs/implementation/records/getAllowedDrawTypes.md) preserves the historical engine example.

## Related documentation

- [governors/query-governor.md](/docs/governors/query-governor)
- [governors/tournament-governor.md](/docs/governors/tournament-governor)
