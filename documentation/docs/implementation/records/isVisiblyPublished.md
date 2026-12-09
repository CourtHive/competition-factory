---
title: isVisiblyPublished
---

# isVisiblyPublished

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Use `tools.publishing.isVisiblyPublished(detail, asOf)` with an explicit read instant. The retired engine call returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function isVisiblyPublished(detail: PublishingDetail | undefined, asOf: Date | string): boolean;
```

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

An external publishing integration uses this predicate with a fixed instant.

## Availability and ownership

- **Former governor declarations:** `publishingGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.publishing.isVisiblyPublished`.
- **Implementation:** [`src/query/publishing/isEmbargoed.ts` — `isVisiblyPublished`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/publishing/isEmbargoed.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.publishing.isVisiblyPublished` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Using the tools export

Returns `true` if a publishing detail is both published **and** not currently embargoed. Combines the `published` flag check with the embargo expiry check.

```ts
import { tools } from 'competition-factory';

const { publishState } = tournamentEngine.getPublishState({ eventId });
const drawDetail = publishState?.status?.drawDetails?.[drawId]?.publishingDetail;

const asOf = tools.competitionNow();
if (tools.publishing.isVisiblyPublished(drawDetail, asOf)) {
  // Draw is published and any embargo has expired — show to public
}
```

**Parameters:**

| Parameter | Type                            | Description                                                                                                                                        |
| --------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `detail`  | `PublishingDetail \| undefined` | Any publishing detail object with `published` and optional `embargo` fields.                                                                       |
| `asOf`    | `Date \| string`                | Required. Read instant used to evaluate the embargo. Missing or unreadable: an embargo counts as still in force (`false` when the detail has one). |

**Returns:** `boolean` — `true` when `detail.published === true` and `isEmbargoed(detail, asOf)` is `false`.

**Purpose:** Determine if content should be visible to end users, respecting both the publish flag and any active embargo.

---

## Related documentation

- [governors/publishing-governor.md](/docs/governors/publishing-governor)
- [migration-3.0.0.md](/docs/migration-3.0.0)
- [migration-7.0.0.md](/docs/migration-7.0.0)
