---
title: getMatchUpsToSchedule
---

# getMatchUpsToSchedule

:::info 8.0.0 engine API transition

This method is **retained on its governors and engine routes in 8.0.0**, and is also a supported tool, `tools.matchUps.getMatchUpsToSchedule`. See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getMatchUpsToSchedule(params: GetMatchUpsToScheduleArgs): {
  matchUpsToSchedule?: any[];
  error?: ErrorType;
  matchUpMap?: any;
};
```

## Engine effects

**State writes:** none. **Notices:** none. It reads only the params it is given; called as a tool it leaves them unchanged (`callerHeldReadRoutes.test.ts` compares them with a clone taken before the call). `matchUpNotBeforeTimes` is read, never updated.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions.

## Availability and ownership

- **Governor declarations:** `scheduleGovernor` (query), `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.matchUps.getMatchUpsToSchedule`, the same function.
- **Implementation:** [`src/mutate/matchUps/schedule/scheduleMatchUps/getMatchUpsToSchedule.ts` — `getMatchUpsToSchedule`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/mutate/matchUps/schedule/scheduleMatchUps/getMatchUpsToSchedule.ts). Source paths and aliases are not package import paths.

## Reference

Selects, in the order of `orderedMatchUpIds`, the matchUps from the supplied in-context `matchUps` that are still to be scheduled. A matchUp is left out when it is complete or has a winner, has a BYE side, is already timed in `matchUpScheduleTimes`, or is timed on the day in `dateScheduledMatchUpIds`. With `clearDate` set, neither of the last two leaves a matchUp out. Event and draw ids alone do not supply the ordered candidate list.

The result is `matchUpsToSchedule`. When `matchUpNotBeforeTimes` is passed, `matchUpMap` groups the selection by `tournamentId` and `drawId`; otherwise it is empty.

```ts
import { tools } from 'competition-factory';

const orderedMatchUpIds = matchUps.map((matchUp) => matchUp.matchUpId); // your scheduling order

const { matchUpsToSchedule, matchUpMap, error } = tools.matchUps.getMatchUpsToSchedule({
  orderedMatchUpIds,
  matchUps,
});
```

The engine route takes the same params object:

```ts
const orderedMatchUpIds = matchUps.map((matchUp) => matchUp.matchUpId); // your scheduling order
const { matchUpsToSchedule } = engine.getMatchUpsToSchedule({ matchUps, orderedMatchUpIds });
```

## Related documentation

- [governors/schedule-governor.md](/docs/governors/schedule-governor)
- [tools/tools-api.md](/docs/tools/tools-api)
