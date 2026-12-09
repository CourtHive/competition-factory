---
title: resolveEntryFee
---

# resolveEntryFee

:::warning 8.0.0 engine API transition

This method is **removed from `entriesGovernor` and its engine routes in 8.0.0**. Use `tools.entries.resolveEntryFee`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Read a stored entry fee, refusing to guess its scale.
 *
 * `unit` is required on {@link RegistrationEntryFee} by construction, but records written before it
 * existed still arrive over the wire without one, and a stored record is not a compile-time object.
 * This is the read-side counterpart to that requirement: writes are strict, reads are tolerant, and
 * the tolerance takes the shape of an explicit "cannot tell" rather than an assumption.
 *
 * **The unit is never inferred from magnitude.** "6000 is obviously minor units" is wrong on a real
 * ¥6000 entry and on a genuine $6,000 pro-am, and both exist. A consumer that receives
 * `indeterminate` should render "fee on request" or similar — anything but a figure that might be
 * out by 100×.
 *
 * The same reasoning as `sumAgainstBound` in `comparePrizeMoney`: a reader that cannot evaluate must
 * say so, because a confident wrong number is worse than an admitted gap.
 */
export function resolveEntryFee(fee?: RegistrationEntryFee | null): ResolvedEntryFee | IndeterminateEntryFee;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `entriesGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.entries.resolveEntryFee`.
- **Implementation:** [`src/query/entries/resolveEntryFee.ts` — `resolveEntryFee`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/resolveEntryFee.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.entries.resolveEntryFee` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```ts
import { tools } from 'competition-factory';

const fee = { amount: 3000, currencyCode: 'USD', unit: 'MINOR' }; // a stored RegistrationEntryFee
const resolved = tools.entries.resolveEntryFee(fee);
```

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/entries-governor.md

These examples use the 7.x governor. Its fee-range helper takes the array directly.

Read a stored entry fee, refusing to guess its scale.

```text
const resolved = entriesGovernor.resolveEntryFee(fee);
// { amount, currencyCode, unit }
// or { indeterminate: true, reason: 'no unit — scale unknown' }

if (entriesGovernor.isIndeterminateFee(resolved)) renderFeeOnRequest(resolved.reason);
```

`unit` is required on `RegistrationEntryFee` by construction, but records written before it existed still arrive over the wire without one, and a stored record is not a compile-time object. This is the read-side counterpart to that requirement: **writes are strict, reads are tolerant, and the tolerance takes the shape of an explicit "cannot tell" rather than an assumption.**

**The unit is never inferred from magnitude.** "6000 is obviously minor units" is wrong on a real ¥6000 entry and on a genuine $6,000 pro-am, and both exist. A consumer receiving `indeterminate` should render "fee on request" or similar — anything but a figure that might be out by 100×. An absent `currencyCode` is likewise unknown, not the reader's own; defaulting it invents data.

`isIndeterminateFee` is the type guard that narrows the union.

---

## Related documentation

- [concepts/registration-profile.md](/docs/concepts/registration-profile)
- [governors/entries-governor.md](/docs/governors/entries-governor)
