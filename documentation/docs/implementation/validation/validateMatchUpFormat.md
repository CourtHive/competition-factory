---
title: validateMatchUpFormat
---

# validateMatchUpFormat

:::warning 8.0.0 engine API transition

This route is **removed from `matchUpFormatGovernor` in 8.0.0**. Use `tools.formats.validateMatchUpFormat`. The former engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function validateMatchUpFormat({ matchUpFormat }: { matchUpFormat: string }):;
```

## Engine effects

The retired engine call returns a removal error before writing state or emitting notices.

## Availability and ownership

- **Former governor placements:** `matchUpFormatGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.formats.validateMatchUpFormat`.
- **Implementation:** [`src/validators/isValidMatchUpFormat.ts` — `validateMatchUpFormat`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/validators/isValidMatchUpFormat.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.formats.validateMatchUpFormat`, the same function (available from 7.49).

## Related documentation

- [governors/matchup-format-governor.md](/docs/governors/matchup-format-governor)
