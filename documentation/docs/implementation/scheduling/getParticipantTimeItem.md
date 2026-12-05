---
title: getParticipantTimeItem
---

# getParticipantTimeItem

:::warning 8.0.0 engine API transition

This method is **removed from `participantGovernor` and its engine routes in 8.0.0**. The implementation remains internal to Factory. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getParticipantTimeItem({
  returnPreviousValues,
  tournamentRecord,
  participantId,
  itemSubTypes,
  itemType,
});
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `participantGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory, with no public replacement.
- **Implementation:** [`src/query/base/timeItems.ts` — `getParticipantTimeItem`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/base/timeItems.ts). Source paths and aliases are not package import paths.
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/participant-governor.md

Returns time items attached to a participant.

```text
const { timeItem } = engine.getParticipantTimeItem({
  participantId, // required
  itemType, // required - time item type
  tournamentRecord, // required
});
```

**Purpose:** Query time-based metadata for participants.

---

## Related documentation

- [governors/participant-governor.md](/docs/governors/participant-governor)
