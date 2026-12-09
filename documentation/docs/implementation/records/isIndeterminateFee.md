---
title: isIndeterminateFee
---

# isIndeterminateFee

:::warning 8.0.0 engine API transition

This method is **removed from `entriesGovernor` and its engine routes in 8.0.0**. Use `tools.entries.isIndeterminateFee`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/** True when `resolveEntryFee` could not state the fee at a known scale. */
export function isIndeterminateFee(
  resolved: ResolvedEntryFee | IndeterminateEntryFee,
): resolved is IndeterminateEntryFee;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `entriesGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.entries.isIndeterminateFee`.
- **Implementation:** [`src/query/entries/resolveEntryFee.ts` — `isIndeterminateFee`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/resolveEntryFee.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.entries.isIndeterminateFee` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```ts
import { tools } from 'competition-factory';

const fee = { amount: 3000, currencyCode: 'USD', unit: 'MINOR' }; // a stored RegistrationEntryFee
const resolved = tools.entries.resolveEntryFee(fee);
const indeterminate = tools.entries.isIndeterminateFee(resolved);
```

## Related documentation

- [governors/entries-governor.md](/docs/governors/entries-governor)
