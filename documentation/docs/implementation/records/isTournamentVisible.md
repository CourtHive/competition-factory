---
title: isTournamentVisible
---

# isTournamentVisible

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. The visibility predicate remains an internal implementation. There is no public replacement. The retired engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/** May a public listing show this tournament at `asOf`? Intent AND the clock. */
export function isTournamentVisible({ tournamentRecord, asOf }: VisibilityArgs): boolean;
```

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

The consumer inventory found no direct call to the retired route.

## Availability and ownership

- **Former governor declarations:** `publishingGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal.
- **Implementation:** [`src/query/publishing/tournamentVisibility.ts` — `isTournamentVisible`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/publishing/tournamentVisibility.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** not yet established; no supported replacement is promised.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.

## Related documentation

- [governors/publishing-governor.md](/docs/governors/publishing-governor)
