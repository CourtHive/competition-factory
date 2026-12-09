---
title: getEntryFeeRange
---

# getEntryFeeRange

:::warning 8.0.0 engine API transition

This method is **removed from `entriesGovernor` and its engine routes in 8.0.0**. Use `tools.entries.getEntryFeeRange`. On an engine assembled with this governor, the former method returns `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * The lowest and highest of a set of fees — or nothing, when they cannot honestly be compared.
 *
 * A displayed price range ("$30–$155") is only meaningful if every contributing fee is denominated
 * identically. Comparing across currencies picks the smaller NUMBER rather than the smaller VALUE:
 * 40 EUR "beats" 45 USD on arithmetic that means nothing. So the range is computed only over the
 * single most common `currencyCode`/`unit` pair, and everything else is REPORTED rather than folded
 * in or dropped.
 *
 * Returns `undefined` when no fee can be resolved at all, so the caller renders nothing rather than
 * a zero.
 */
export function getEntryFeeRange(fees?: RegistrationEntryFee[] | null): EntryFeeRange | undefined;
```

## Engine effects

The retired engine call returns its removal error without writing tournament state.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor declarations:** `entriesGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.entries.getEntryFeeRange`.
- **Implementation:** [`src/query/entries/resolveEntryFee.ts` — `getEntryFeeRange`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/query/entries/resolveEntryFee.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.entries.getEntryFeeRange` (available since 7.33).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Factory 8.0.0 example

```ts
import { tools } from 'competition-factory';

const fees = [
  { amount: 30, currencyCode: 'USD', unit: 'MAJOR' },
  { amount: 155, currencyCode: 'USD', unit: 'MAJOR' },
];
const range = tools.entries.getEntryFeeRange(fees);
```

## Preserved 7.x reference

These examples show the former 7.x governor routes.

### From governors/entries-governor.md

These examples use the 7.x governor. Its fee-range helper takes the array directly.

The lowest and highest of a set of fees — or nothing, when they cannot be compared.

```text
const range = entriesGovernor.getEntryFeeRange(fees);
// { min: { amount, currencyCode, unit }, max: { ... }, indeterminate: [], incomparable: [] }
```

A displayed price range ("$30–$155") is only meaningful if every contributing fee is denominated identically. Comparing across currencies picks the smaller **number** rather than the smaller **value**: 40 EUR "beats" 45 USD on arithmetic that means nothing.

So the range is computed only over the single most common `currencyCode`/`unit` pair — the largest group, so one stray currency does not suppress an otherwise usable range — and everything else is **reported rather than folded in or dropped**:

- `indeterminate` — fees that could not be resolved at all, present so a caller can disclose rather than hide them.
- `incomparable` — the distinct `currencyCode`/`unit` pairs found beyond the one the range is denominated in.

Returns `undefined` when no fee can be resolved at all, so the caller renders nothing rather than a zero.

---

## Related documentation

- [concepts/tournament-discovery.md](/docs/concepts/tournament-discovery)
- [governors/entries-governor.md](/docs/governors/entries-governor)
