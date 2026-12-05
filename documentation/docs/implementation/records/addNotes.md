---
title: addNotes
---

# addNotes

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. It has no public replacement.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function addNotes(params?);
```

## Engine effects

The retired engine call returns its removal error before writing state or emitting notices.

```js
const element = { notes: 'Original note' };
const result = tournamentEngine.execute({ method: 'addNotes', params: { element, notes: 'Revised note' } });
// result.error.code is 'ERR_METHOD_REMOVED'. element.notes is still 'Original note'.
```

**7.x implementation writes:** conditional: mutates supplied element. **Notices:** none in helper. Source review: `Object.assign(params.element, { notes })`; engine ownership depends on supplied object.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `tournamentGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory.
- **Implementation:** [`src/mutate/base/addRemoveNotes.ts` — `addNotes`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/mutate/base/addRemoveNotes.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/tournament-governor.md

In 7.x, `tournamentGovernor.addNotes({ element, notes })` added notes directly to the supplied element. It did not resolve participant, event or draw IDs.

`element` must be an object; `notes` must be a non-empty string (the implementation also admits its testing sentinel). The operation mutates `element.notes`, returns success, and refuses missing notes or invalid elements/values. Entity-ID targeting previously shown here was incorrect.

## Related documentation

- [governors/tournament-governor.md](/docs/governors/tournament-governor)
