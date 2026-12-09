---
title: generateCapacityCurve
---

# generateCapacityCurve

:::warning 8.0.0 engine API transition

This method is **removed from the availability governor and engine routes in 8.0.0**. Use `availability.generateCapacityCurve` from the package root.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Generate capacity points from facility day timelines.
 * Creates a time-series showing court counts by status.
 *
 * Algorithm:
 * 1. Collect all unique time points from segments across all courts
 * 2. For each time point, count courts by status
 * 3. Return sorted capacity points
 */
export function generateCapacityCurve(day: DayId, timelines: VenueDayTimeline[]): CapacityCurve;
```

## Engine effects

The retired call returns `ERR_METHOD_REMOVED` before any record write or notice.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `availabilityGovernor` (8.0 exports no `availabilityGovernor`; these functions ship as `availability.*`).
- **Standalone package API after 8.0.0:** supported through `availability.generateCapacityCurve`.
- **Implementation:** [`src/assemblies/governors/availabilityGovernor/capacityCurve.ts` — `generateCapacityCurve`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/assemblies/governors/availabilityGovernor/capacityCurve.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `availability.generateCapacityCurve` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.
