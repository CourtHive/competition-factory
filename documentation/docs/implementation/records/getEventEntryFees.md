---
title: getEventEntryFees
---

# getEventEntryFees

:::info 8.0.0 engine API transition

This method is **retained on its governors and engine routes in 8.0.0**, and is also a supported tool, `tools.entries.getEventEntryFees`. See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Entry fees that apply to an event, narrowed by the fee's own selectors.
 *
 * A tournament-grain fee list can carry entries for several events, so "the fees on this record" is
 * not the same question as "the fees for this event". Selectors are matched most-specific first:
 * `eventId` > `category` > `eventType`. A fee with NO selector applies to every event — that is how
 * a single tournament-wide price is stated.
 *
 * Returns only the most specific tier that matched, rather than everything that matched: a fee
 * keyed to this exact `eventId` supersedes a blanket "all doubles" price, and returning both would
 * leave the caller to re-derive precedence and get it wrong.
 */
export function getEventEntryFees(params: { event?: Event; tournamentRecord?: Tournament });
```

## Engine effects

**State writes:** none. **Notices:** none. It reads only the params it is given; called as a tool it leaves them unchanged (`callerHeldReadRoutes.test.ts` compares them with a clone taken before the call).

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions.

## Availability and ownership

- **Governor declarations:** `entriesGovernor` (query), `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.entries.getEventEntryFees`, the same function.
- **Implementation:** [`src/query/entries/getEffectiveRegistrationProfile.ts` — `getEventEntryFees`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/getEffectiveRegistrationProfile.ts). Source paths and aliases are not package import paths.

## Reference

The entry fees that apply to an event, narrowed by each fee's own selectors. It returns an array of fees.

```js
const fees = engine.getEventEntryFees({ eventId });
```

On an event and tournament record the caller holds:

```js
import { tools } from 'competition-factory';

const fees = tools.entries.getEventEntryFees({ event, tournamentRecord });
```

A tournament-grain fee list can carry entries for several events, so "the fees on this record" is not the same question as "the fees for this event". Selectors are matched **most-specific first**: `eventId` > `category` > `eventType`. A fee with **no** selector applies to every event — that is how a single tournament-wide price is stated.

Only the most specific tier that matched is returned, rather than everything that matched: a fee keyed to this exact `eventId` supersedes a blanket "all doubles" price, and returning both would leave the caller to re-derive precedence and get it wrong. Fees selecting a _different_ event are excluded rather than returned as a fallback.

## Related documentation

- [concepts/registration-profile.md](/docs/concepts/registration-profile)
- [governors/entries-governor.md](/docs/governors/entries-governor)
- [tools/tools-api.md](/docs/tools/tools-api)
