---
title: createMatchUp
---

# createMatchUp

:::warning 8.0.0 engine API transition

This method is **removed from the score governor in 8.0.0**. Its former engine route returns `ERR_METHOD_REMOVED`. There is no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Create a new matchUp
 *
 * @param options - Creation options
 * @returns New matchUp object
 */
export function createMatchUp(options: CreateMatchUpOptions): MatchUp;
```

## Engine effects

The retired engine call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declaration:** `scoreGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** `src/scoring/v1/createMatchUp.ts` — `createMatchUp` ([as of `8c2aaca`, at its earlier path](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/mutate/scoring/createMatchUp.ts)). Source paths and aliases are not package import paths.
- **Replacement workflow:** not yet established; no supported replacement is promised.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.

## Related documentation

- [concepts/caller-supplied-identity.md](/docs/concepts/caller-supplied-identity)
