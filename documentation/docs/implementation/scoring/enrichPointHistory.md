---
title: enrichPointHistory
---

# enrichPointHistory

:::warning 8.0.0 engine API transition

This method is **removed from the score governor in 8.0.0**. Its former engine route returns `ERR_METHOD_REMOVED`. Use `tools.scoring.enrichPointHistory`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

````text
/**
 * Enrich raw point data with match context
 *
 * Takes an array of raw points (e.g., from hive-eye logger) and enriches
 * them with derived fields (server, index, set, game) based on match progression.
 *
 * @param rawPoints - Raw point data
 * @param matchUp - Initial matchUp state
 * @returns Enriched points ready for statistics
 *
 * @example
 * ```typescript
 * const enrichedPoints = enrichPointHistory(
 *   rawPointsFromLogger,
 *   initialMatchUp
 * );
 *
 * const stats = calculateMatchStatistics(
 *   currentMatchUp,
 *   enrichedPoints
 * );
 * ```
 */
export function enrichPointHistory(rawPoints: any[]): PointWithMetadata[];
````

The copied comment's `@param matchUp` and its two-argument example are stale: the function takes one parameter,
`rawPoints`, and a second argument is ignored.

## Engine effects

The retired engine call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declaration:** `scoreGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.scoring.enrichPointHistory`.
- **Implementation:** [`src/scoring/statistics/standalone.ts` — `enrichPointHistory`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/scoring/statistics/standalone.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.scoring.enrichPointHistory` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.
