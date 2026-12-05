---
title: removeNotes
---

# removeNotes

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. It has no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function removeNotes(params?);
```

## Engine effects

The retired engine call returns its removal error before writing state or emitting notices.

**7.x implementation writes:** conditional: mutates supplied element. **Notices:** none in helper. Source review: deletes params.element.notes; no entity-ID resolution.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `tournamentGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/mutate/base/addRemoveNotes.ts` — `removeNotes`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/mutate/base/addRemoveNotes.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Implementation contract

This candidate had no dedicated governor method section to relocate. Its existing explanations remain at the documentation links below. Consult the linked source for its current signature, state requirements, returns and refusal behavior; this index does not invent a new supported contract.
