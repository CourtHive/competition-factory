---
title: getMatchUpType
---

# getMatchUpType

:::warning 8.0.0 engine API transition

This method is **removed from `matchUpGovernor` and its engine routes in 8.0.0**. Use `tools.matchUps.getMatchUpType`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getMatchUpType(params: {
  matchUp: {
    sides?: { participant?: { participantType?: string } }[];
    matchUpType?: string;
  };
}): ResultType & { matchUpType?: string };
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.matchUps.getMatchUpType`.
- **Implementation:** [`src/query/matchUp/getMatchUpType.ts` — `getMatchUpType`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/matchUp/getMatchUpType.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.matchUps.getMatchUpType`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```js
import { tools } from 'tods-competition-factory';

const result = tools.matchUps.getMatchUpType({ matchUp });
```

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/matchup-governor.md

Returns the matchUp type (SINGLES, DOUBLES, TEAM).

```text
const { matchUpType } = engine.getMatchUpType({
  matchUp, // required
});
```

---

## Related documentation

- [governors/matchup-governor.md](/docs/governors/matchup-governor)
