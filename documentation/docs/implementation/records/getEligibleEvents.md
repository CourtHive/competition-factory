---
title: getEligibleEvents
---

# getEligibleEvents

:::info 8.0.0 engine API transition

This method is **retained on its governors and engine routes in 8.0.0**, and is also a supported tool, `tools.entries.getEligibleEvents`. See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * The same question across many events — "which of these can I enter".
 *
 * The bulk form exists because that is the shape callers actually need; asking per event means a
 * caller re-resolves the participant and the tournament for every one of them.
 *
 * Events that cannot be evaluated at all (no resolvable date range, for instance) are returned as
 * `indeterminate`, never dropped. A silently shortened list is indistinguishable from a list where
 * those events were checked and found ineligible.
 */
export function getEligibleEvents(params: {
  participant: Participant;
  events: Event[];
  tournamentRecord?: Tournament;
}): ResultType & { eventEligibility?: EventEligibility[] };
```

## Engine effects

**State writes:** none. **Notices:** none. It reads only the params it is given; called as a tool it leaves them unchanged (`callerHeldReadRoutes.test.ts` compares them with a clone taken before the call).

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions.

## Availability and ownership

- **Governor declarations:** `eventGovernor` (query), `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.entries.getEligibleEvents`, the same function.
- **Implementation:** [`src/query/entries/getParticipantEligibility.ts` — `getEligibleEvents`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/getParticipantEligibility.ts). Source paths and aliases are not package import paths.

## Reference

Which of a set of events a participant may enter: the bulk form of `getParticipantEligibility`, so a caller does not re-resolve the participant and the tournament for each event.

```js
const { events } = engine.getEvents();
const { eventEligibility } = engine.getEligibleEvents({ participant, events });
// eventEligibility: [{ eventId, eligible, indeterminate, rejectionReasons }]
```

On a participant, events and tournament record the caller holds:

```js
import { tools } from 'competition-factory';

const { eventEligibility } = tools.entries.getEligibleEvents({ participant, events, tournamentRecord });
```

Events that cannot be evaluated at all — no resolvable date range, for instance — are returned as `indeterminate`, **never dropped**. A silently shortened list is indistinguishable from one where those events were checked and found ineligible.

See [Entry Eligibility](/docs/concepts/events/entry-eligibility).

## Related documentation

- [concepts/events/entry-eligibility.md](/docs/concepts/events/entry-eligibility)
- [governors/event-governor.md](/docs/governors/event-governor)
- [tools/tools-api.md](/docs/tools/tools-api)
