---
title: getTournamentTimeItem
---

# getTournamentTimeItem

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. It has no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getTournamentTimeItem({
  returnPreviousValues,
  tournamentRecord,
  itemSubTypes,
  itemType,
}: GetTournamentTimeItemArgs);
```

## Engine effects

The retired call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `queryGovernor`, `tournamentGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/query/base/timeItems.ts` — `getTournamentTimeItem`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/base/timeItems.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/tournament-governor.md

Returns time items attached to tournament.

The [7.x reference](https://github.com/CourtHive/competition-factory/blob/300152d875cdc87309d3398d74f953e705c78929/documentation/docs/implementation/scheduling/getTournamentTimeItem.md) preserves the historical engine example.

**Purpose:** Query time-based tournament metadata.

---

## Related documentation

- [governors/tournament-governor.md](/docs/governors/tournament-governor)
- [tmx/tmx-api-surface.md](/docs/tmx/tmx-api-surface)
