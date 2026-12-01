---
title: getEligibleEvents
---

# getEligibleEvents

:::warning 8.0.0 engine API transition

This method is **removed from `eventGovernor` and its engine routes in 8.0.0**. The implementation remains internal to Factory. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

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

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `eventGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory, with no public replacement.
- **Implementation:** [`src/query/entries/getParticipantEligibility.ts` — `getEligibleEvents`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/getParticipantEligibility.ts). Source paths and aliases are not package import paths.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/event-governor.md

Which of a set of events a participant may enter. The bulk form of `getParticipantEligibility` — asking per event means re-resolving the participant and the tournament for each one.

```text
const { eventEligibility } = engine.getEligibleEvents({
  participant,
  events, // Event[]
  tournamentRecord, // optional
});
// eventEligibility: [{ eventId, eligible, indeterminate, rejectionReasons }]
```

Events that cannot be evaluated at all — no resolvable date range, for instance — are returned as `indeterminate`, **never dropped**. A silently shortened list is indistinguishable from one where those events were checked and found ineligible.

See [Entry Eligibility](/docs/concepts/events/entry-eligibility).

---

## Related documentation

- [concepts/events/entry-eligibility.md](/docs/concepts/events/entry-eligibility)
- [governors/event-governor.md](/docs/governors/event-governor)
