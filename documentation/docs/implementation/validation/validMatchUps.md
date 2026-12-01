---
title: validMatchUps
---

# validMatchUps

:::warning 8.0.0 engine API transition

This method is **removed from `matchUpGovernor` and its engine routes in 8.0.0**. Use `tools.matchUps.validMatchUps`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function validMatchUps(matchUps);
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.matchUps.validMatchUps`.
- **Implementation:** [`src/validators/validMatchUp.ts` — `validMatchUps`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/validMatchUp.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.matchUps.validMatchUps` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

Import `tools` from `tods-competition-factory` and pass the matchUp array directly.

```js
const valid = tools.matchUps.validMatchUps(matchUps);
```

## Corrected 7.x reference

Checks that the supplied value is an array and every member passes `validMatchUp`. Returns a boolean, not `{ valid, errors }`. An empty array passes this shape check.

```text
// Pass the array directly to the 7.x governor function.
const valid = matchUpGovernor.validMatchUps(matchUps);
```

The raw array signature should not be replaced by an engine-shaped `{ matchUps }` object.

## Related documentation

- [governors/matchup-governor.md](/docs/governors/matchup-governor)
