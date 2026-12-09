---
title: snapIsoToGranularity
---

# snapIsoToGranularity

:::warning 8.0.0 engine API transition

This method is **removed from the availability governor and engine routes in 8.0.0**. Use `availability.snapIsoToGranularity` from the package root.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Snap an ISO datetime's time component to the nearest granularity boundary.
 * Returns a new ISO datetime string with the snapped time.
 *
 * @param iso - ISO datetime string (e.g. '2026-06-15T10:07:00')
 * @param granularity - Granularity in minutes
 * @param mode - Rounding mode
 */
export function snapIsoToGranularity(
  iso: string,
  granularity: number,
  mode: 'floor' | 'ceil' | 'round' = 'round',
): string;
```

## Engine effects

The retired call returns `ERR_METHOD_REMOVED` before any record write or notice.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `availabilityGovernor` (8.0 exports no `availabilityGovernor`; these functions ship as `availability.*`).
- **Standalone package API after 8.0.0:** supported through `availability.snapIsoToGranularity`.
- **Implementation:** [`src/assemblies/governors/availabilityGovernor/timeGranularity.ts` — `snapIsoToGranularity`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/assemblies/governors/availabilityGovernor/timeGranularity.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `availability.snapIsoToGranularity` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.

## Related documentation

- [availability-engine/block-types-and-algorithms.md](/docs/availability-engine/block-types-and-algorithms)
