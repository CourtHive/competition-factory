---
title: participantScheduledMatchUps
---

# participantScheduledMatchUps

:::warning 8.0.0 engine API transition

This method is **removed from `matchUpGovernor` and its engine routes in 8.0.0**. Use `tools.matchUps.participantScheduledMatchUps`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function participantScheduledMatchUps({
  scheduleAttributes = ['scheduledDate', 'scheduledTime'],
  matchUps = [],
}: ParticiapntScheduledMatchUps);
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.matchUps.participantScheduledMatchUps`.
- **Implementation:** [`src/query/matchUps/participantScheduledMatchUps.ts` — `participantScheduledMatchUps`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/matchUps/participantScheduledMatchUps.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.matchUps.participantScheduledMatchUps`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

Import `tools` from `competition-factory` and pass the participant's matchUps.

```ts
const scheduledResult = tools.matchUps.participantScheduledMatchUps({
  matchUps,
  scheduleAttributes: ['scheduledDate', 'scheduledTime'],
});
```

## Corrected 7.x reference

The following example uses the 7.x engine.

Groups the supplied matchUps by scheduled date and sorts each group by scheduled time. The caller supplies the relevant participant's matchUps; this helper does not resolve a `participantId` or filter by `scheduleDate`. A matchUp is selected when it carries any one of the `scheduleAttributes`, and within a date untimed matchUps follow the timed ones. The result is `{ success, scheduledMatchUps, undatedMatchUps }`: `scheduledMatchUps` is keyed by date, and a matchUp with no `scheduledDate` whose `scheduledTime` is a bare `HH:MM` has no date to be filed under, so it is returned, sorted by time, in `undatedMatchUps`. Read both, or those matchUps are lost.

```text
const scheduledResult = engine.participantScheduledMatchUps({
  matchUps,
  scheduleAttributes: ['scheduledDate', 'scheduledTime'],
});
```

Invalid matchUps return `MISSING_MATCHUPS`; invalid schedule attributes return `INVALID_VALUES`.

## Related documentation

- [governors/matchup-governor.md](/docs/governors/matchup-governor)
