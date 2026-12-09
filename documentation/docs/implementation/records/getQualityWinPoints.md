---
title: getQualityWinPoints
---

# getQualityWinPoints

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Call `tools.rankings.getQualityWinPoints(params)` with the same params object. Named engine calls return `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getQualityWinPoints({
  qualityWinProfiles,
  wonMatchUpIds,
  mappedMatchUps,
  participantSideMap,
  tournamentParticipants,
  tournamentStartDate,
  level,
}: GetQualityWinPointsArgs);
```

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

An external integrator reported the ranking governor call in 7.x. Its supported 8.0 route takes the same params object.

## Availability and ownership

- **Former governor:** `rankingGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.rankings.getQualityWinPoints`.
- **Implementation:** [`src/query/scales/getQualityWinPoints.ts` — `getQualityWinPoints`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/scales/getQualityWinPoints.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.rankings.getQualityWinPoints` (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Using the public tool

Computes quality win bonus points for a participant's won matchUps.

```ts
import { tools } from 'competition-factory';

// a bonus for beating an opponent ranked 1-10 on the 'WTN' ranking
const qualityWinProfiles = [{ rankingScaleName: 'WTN', rankingRanges: [{ rankRange: [1, 10], value: 100 }] }];

// the participant's won matchUps (in-context), and the side they played on in each
const wonMatchUp = matchUps.find((m) => m.winningSide);
const wonMatchUpIds = [wonMatchUp.matchUpId];
const mappedMatchUps = { [wonMatchUp.matchUpId]: wonMatchUp };
const participantSideMap = { [wonMatchUp.matchUpId]: wonMatchUp.winningSide };
const tournamentParticipants = participants; // carry the opponents' ranking timeItems

const { qualityWinPoints, qualityWins } = tools.rankings.getQualityWinPoints({
  qualityWinProfiles,
  wonMatchUpIds,
  mappedMatchUps,
  participantSideMap,
  tournamentParticipants,
  tournamentStartDate: '2025-06-01',
});
```

**Purpose:** Looks up opponent rankings from scale items, matches against ranking ranges, applies per-tournament caps.

See [Quality Win Points](/docs/scale-engine/quality-win-points) for detailed documentation.

---

## Related documentation

- [governors/ranking-governor.md](/docs/governors/ranking-governor)
- [migration-3.0.0.md](/docs/migration-3.0.0)
- [scale-engine/ranking-points-pipeline.md](/docs/scale-engine/ranking-points-pipeline)
- [scale-engine/scale-engine-api.md](/docs/scale-engine/scale-engine-api)
