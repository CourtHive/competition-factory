---
title: getDrawCompleteness
---

# getDrawCompleteness

:::warning 8.0.0 engine API transition

This route is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. There is no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getDrawCompleteness(
  params: GetDrawCompletenessArgs,
): ResultType & { complete?: boolean; completeness?: DrawCompleteness };
```

## Engine effects

The retired engine call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `drawsGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/query/drawDefinition/getDrawCompleteness.ts` — `getDrawCompleteness`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/drawDefinition/getDrawCompleteness.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** not yet established; no supported replacement is promised.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/query-governor.md

The **draw** layer of the completeness roll-up. `getStructureCompleteness` already aggregates every
structure of the draw, so this stamps `drawId` for provenance and is the composition point the event
layer rolls up.

The [7.x reference](https://github.com/CourtHive/competition-factory/blob/91f34039a7a0bb53bda69b7a22f25f14bf6e79ba/documentation/docs/implementation/draws/getDrawCompleteness.md) contains the historical example.

## Related documentation

- [governors/query-governor.md](/docs/governors/query-governor)
- [whats-new-6.0.0.md](/docs/whats-new-6.0.0)
