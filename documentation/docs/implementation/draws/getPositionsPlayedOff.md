---
title: getPositionsPlayedOff
---

# getPositionsPlayedOff

:::warning 8.0.0 engine API transition

This route is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. There is no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getPositionsPlayedOff({ drawDefinition, structureIds, matchUpsMap }: GetPositionsPlayedOff);
```

## Engine effects

The retired engine call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `drawsGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/query/drawDefinition/getPositionsPlayedOff.ts` — `getPositionsPlayedOff`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/drawDefinition/getPositionsPlayedOff.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** not yet established; no supported replacement is promised.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Corrected 7.x reference

These examples describe the 7.x engine route.

Determines finishing positions resolved by the draw, optionally restricted by the `structureIds` array. Returns `positionsPlayedOff` and `positionsNotPlayedOff`, not a `positions` property. The latter may not be accurate when restricting by structure IDs, as noted in the source.

The [7.x reference](https://github.com/CourtHive/competition-factory/blob/91f34039a7a0bb53bda69b7a22f25f14bf6e79ba/documentation/docs/implementation/draws/getPositionsPlayedOff.md) shows the historical engine call.

## Related documentation

- [governors/draws-governor.md](/docs/governors/draws-governor)
- [governors/query-governor.md](/docs/governors/query-governor)
