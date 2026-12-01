---
title: getMatchUpRatingDelta
---

# getMatchUpRatingDelta

:::warning 8.0.0 engine API transition

This method is **removed from `matchUpGovernor` and its engine routes in 8.0.0**. The implementation remains internal to Factory. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * The signed rating delta of a matchUp from one side's perspective — positive
 * means the opponent was stronger (playing up).
 *
 * A matchUp whose sides are not hydrated with participants, or where either
 * side has no value on `scaleName`, yields no `signedDelta` and NO error: an
 * absent rating is missing data, not a caller mistake. A caller that asked for
 * the signed axis against a scale of unknown orientation DOES get an error.
 */
export function getMatchUpRatingDelta({
  singlesForDoubles,
  scaleAccessor,
  participantId,
  sideNumber,
  ascending,
  scaleName,
  matchUp,
}: GetMatchUpRatingDeltaArgs): MatchUpRatingDelta;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `matchUpGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory, with no public replacement.
- **Implementation:** [`src/query/matchUp/getMatchUpRatingDelta.ts` — `getMatchUpRatingDelta`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/matchUp/getMatchUpRatingDelta.ts). Source paths and aliases are not package import paths.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.
