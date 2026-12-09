---
title: deriveRailSegments
---

# deriveRailSegments

:::warning 8.0.0 engine API transition

This method is **removed from the availability governor and engine routes in 8.0.0**. Use `availability.deriveRailSegments` from the package root.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Core rail derivation algorithm using sweep-line approach.
 *
 * Algorithm:
 * 1. Clamp all blocks to day range
 * 2. Extract and sort edges (START/END)
 * 3. Sweep through edges maintaining active block set
 * 4. Between consecutive edges, create segment with resolved status
 * 5. Merge adjacent segments with identical status
 *
 * @param blocks - All blocks for a court/day
 * @param dayRange - Time bounds for the day
 * @param config - Engine configuration (for type precedence)
 * @returns Non-overlapping rail segments
 */
export function deriveRailSegments(blocks: Block[], dayRange: TimeRange, config: EngineConfig): RailSegment[];
```

## Engine effects

The retired call returns `ERR_METHOD_REMOVED` before any record write or notice.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `availabilityGovernor` (8.0 exports no `availabilityGovernor`; these functions ship as `availability.*`).
- **Standalone package API after 8.0.0:** supported through `availability.deriveRailSegments`.
- **Implementation:** [`src/assemblies/governors/availabilityGovernor/railDerivation.ts` — `deriveRailSegments`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/assemblies/governors/availabilityGovernor/railDerivation.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `availability.deriveRailSegments` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.

## Related documentation

- [availability-engine/block-types-and-algorithms.md](/docs/availability-engine/block-types-and-algorithms)
