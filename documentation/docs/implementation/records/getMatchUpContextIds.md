---
title: getMatchUpContextIds
---

# getMatchUpContextIds

:::info 8.0.0 engine API transition

This method is **retained on its governors and engine routes in 8.0.0**, and is also a supported tool, `tools.matchUps.getMatchUpContextIds`. See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getMatchUpContextIds({ matchUps, matchUpId });
```

## Engine effects

**State writes:** none. **Notices:** none. It reads only the params it is given; called as a tool it leaves them unchanged (`callerHeldReadRoutes.test.ts` compares them with a clone taken before the call).

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions.

## Availability and ownership

- **Governor declarations:** `matchUpGovernor` (query), `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.matchUps.getMatchUpContextIds`, the same function.
- **Implementation:** [`src/query/matchUp/getMatchUpContextIds.ts` — `getMatchUpContextIds`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/matchUp/getMatchUpContextIds.ts). Source paths and aliases are not package import paths.

## Reference

Extracts the context ids of the matchUp with the supplied `matchUpId` from an array of in-context `matchUps` the caller holds. The ids are returned at the top level, not under `contextIds`. An invalid matchUp array returns `INVALID_VALUES`.

```js
import { tools } from 'competition-factory';

const { drawId, eventId, structureId, tournamentId, error } = tools.matchUps.getMatchUpContextIds({
  matchUpId,
  matchUps,
});
```

The engine route takes the same params object:

```js
const { drawId, eventId, structureId, tournamentId } = engine.getMatchUpContextIds({ matchUpId, matchUps });
```

## Related documentation

- [governors/matchup-governor.md](/docs/governors/matchup-governor)
- [governors/query-governor.md](/docs/governors/query-governor)
- [tools/tools-api.md](/docs/tools/tools-api)
