---
title: getEventInconsistencies
---

# getEventInconsistencies

:::warning 8.0.0 engine API transition

This method is **retained on its production governors and engine exports at 8.0.0**: since 2026-11-25 it is kept, because TMX's shipped check for event dates outside the tournament calls it. It belongs with the data-integrity analysis family (`getStructureInconsistencies`, `getDrawInconsistencies`, `getTournamentInconsistencies`). See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getEventInconsistencies(
  params: GetEventInconsistenciesArgs,
): ResultType & { valid?: boolean; inconsistencies?: Inconsistency[] };
```

## Engine effects

**State writes:** not yet assessed. **Notices:** not yet assessed. Governor query/mutate placement is not proof of purity; review the implementation and engine path before deciding exposure.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Production governor declarations:** `eventGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `eventGovernor.getEventInconsistencies` (also on `queryGovernor`); the engine route is retained.
- **Implementation:** [`src/query/event/getEventInconsistencies.ts` — `getEventInconsistencies`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/event/getEventInconsistencies.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** not yet established; no supported replacement is promised.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. The engine route is retained in 8.0, so the engine examples are current usage. Source contracts take precedence where an explicitly noted correction applies.

### From governors/query-governor.md

The **event** layer. Fans out to `getDrawInconsistencies` for every `drawDefinition` (stamping
`eventId`) and adds the check only visible at the event level: whether the participantTypes actually
assigned in the event's draws are consistent with the event's `eventType`.

```ts
const { valid, inconsistencies } = engine.getEventInconsistencies({ eventId });
```

- `EVENT_PARTICIPANT_TYPE_MISMATCH` — a participant whose `participantType` is inconsistent with the
  `eventType` is assigned in one of the event's draws (a `DOUBLES` event carrying an `INDIVIDUAL`
  participant, a `SINGLES` event carrying a `PAIR`, etc.). `HYBRID` events legitimately carry both
  `INDIVIDUAL` and `PAIR`. Reads stored `positionAssignments` and resolves each participant's type
  via the participant map. (error)

- `EVENT_DATES_OUTSIDE_TOURNAMENT` — the event's `startDate` or `endDate` lies outside the tournament's range
  (checked only when the tournament record is available). Carries the four day-part dates and `disjoint`, true when
  no day of the event range is inside the tournament range. (warning)

> The expected participantType is derived by the shared `expectedParticipantType(eventType)` helper —
> the same single source of truth `checkValidEntries` uses for entry validation. Entries-vs-placed
> drift and gender/category eligibility are deferred to a later sub-phase.

## Related documentation

- [governors/query-governor.md](/docs/governors/query-governor)
- [migration-6.0.0.md](/docs/migration-6.0.0)
- [whats-new-6.0.0.md](/docs/whats-new-6.0.0)
