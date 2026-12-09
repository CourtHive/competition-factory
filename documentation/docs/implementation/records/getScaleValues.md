---
title: getScaleValues
---

# getScaleValues

:::warning 8.0.0 engine API transition

This method is **removed from `participantGovernor` and its engine routes in 8.0.0**. Use `tools.rankings.getScaleValues`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getScaleValues(params): ResultType & {
  seedings?: ScalesType;
  rankings?: ScalesType;
  ratings?: ScalesType;
};
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `participantGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.rankings.getScaleValues`.
- **Implementation:** [`src/query/participant/getScaleValues.ts` — `getScaleValues`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/participant/getScaleValues.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.rankings.getScaleValues`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```ts
import { tools } from 'competition-factory';

const { participant } = tournamentEngine.findParticipant({ participantId });
const { ratings, rankings, seedings } = tools.rankings.getScaleValues({ participant });
```

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/participant-governor.md

Resolves one participant's scale timeItems into ratings, rankings and seedings.

```text
const { ratings, rankings, seedings } = engine.getScaleValues({
  participant, // required
});
```

Each of `ratings` / `rankings` / `seedings` is keyed by event type
(`SINGLES`, `DOUBLES`, `TEAM`), and **each event type holds an ARRAY** with one
entry per distinct `scaleName` — a participant may hold WTN and UTR at once:

```ts
const { ratings } = tools.rankings.getScaleValues({ participant: participants[0] });

// { scaleName, scaleDate, scaleValue }
const wtn = ratings.SINGLES?.find(({ scaleName }) => scaleName === 'WTN');
const rating = wtn?.scaleValue?.wtnRating;
```

Within a single `scaleName` the entry is the **latest** value, so "current" is
resolved for you. Across scale names nothing is: the set of rating and ranking
scales is open — any number of scales, from any number of bodies, including ones
not yet invented — so the array has no canonical order and never will.

:::warning
**Address entries by `scaleName`, never by index.** `ratings.SINGLES[0]` is the
scale you want only for as long as it is the only one present; the day a second
appears, `[0]` returns a different rating system's number in the same shape and
nothing throws.
:::

**Purpose:** Read a participant's current value for a given scale, with the date
it was recorded.

---

## Related documentation

- [governors/participant-governor.md](/docs/governors/participant-governor)
- [policies/participantPolicy.md](/docs/policies/participantPolicy)
- [tools/tools-overview.md](/docs/tools/tools-overview)
