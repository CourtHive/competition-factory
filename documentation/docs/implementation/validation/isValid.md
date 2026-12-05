---
title: isValid
---

# isValid

:::warning 8.0.0 engine API transition

This route is **removed from `matchUpFormatGovernor` in 8.0.0**. Use `tools.formats.isValidMatchUpFormat`. The former engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function isValidMatchUpFormat({ matchUpFormat }: { matchUpFormat: string }): boolean;
```

## Engine effects

The retired engine call returns a removal error before writing state or emitting notices.

## Availability and ownership

- **Former governor placements:** `matchUpFormatGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.formats.isValidMatchUpFormat`.
- **Implementation:** [`src/validators/isValidMatchUpFormat.ts` — `isValidMatchUpFormat`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/validators/isValidMatchUpFormat.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.formats.isValidMatchUpFormat`, the function this aliases (available from 7.49). The alias is not carried over.

## Related documentation

- [governors/matchup-format-governor.md](/docs/governors/matchup-format-governor)
