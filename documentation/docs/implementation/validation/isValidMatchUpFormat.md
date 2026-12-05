---
title: isValidMatchUpFormat
---

# isValidMatchUpFormat

:::warning 8.0.0 engine API transition

This route is **removed from `matchUpFormatGovernor` and `scoreGovernor` in 8.0.0**; `matchUpFormatGovernor` and its `matchUpFormatCode` alias are retired whole. Use `tools.formats.isValidMatchUpFormat`. The name stays on `matchUpGovernor` and `queryGovernor`, so the engine method stays too, on the tournament, competition and async engines and on the standalone `matchUpEngine`. [Migration guide](/docs/migration-8.0.0#by-governor)

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function isValidMatchUpFormat({ matchUpFormat }: { matchUpFormat: string }): boolean;
```

## Engine effects

**State writes:** not yet assessed. **Notices:** not yet assessed. Governor query/mutate placement is not proof of purity; review the implementation and engine path before deciding exposure.

## Availability and ownership

- **Former governor placements:** `matchUpFormatGovernor`, `scoreGovernor`.
- **Production governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.formats.isValidMatchUpFormat`.
- **Implementation:** [`src/validators/isValidMatchUpFormat.ts` — `isValidMatchUpFormat`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/validators/isValidMatchUpFormat.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.formats.isValidMatchUpFormat`, the same function (available from 7.49).

## Related documentation

- [governors/matchup-format-governor.md](/docs/governors/matchup-format-governor)
- [governors/score-governor.md](/docs/governors/score-governor)
- [governors/matchup-governor.md](/docs/governors/matchup-governor)
- [governors/query-governor.md](/docs/governors/query-governor)
