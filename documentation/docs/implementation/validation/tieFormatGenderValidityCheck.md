---
title: tieFormatGenderValidityCheck
---

# tieFormatGenderValidityCheck

:::warning 8.0.0 engine API transition

This method is **retained on its production governors and engine exports at 8.0.0**: an external integrator confirmed on 2026-10-28 that it calls this method. See the [transition index](/docs/implementation/engine-api-transition-8).

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function tieFormatGenderValidityCheck(params: GenderValidityCheckArgs): ResultType;
```

## Engine effects

**State writes:** not yet assessed. **Notices:** not yet assessed. Governor query/mutate placement is not proof of purity; review the implementation and engine path before deciding exposure.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. An external integrator confirmed use on 2026-10-28, so the method stays on its governors.

## Availability and ownership

- **Production governor declarations:** `queryGovernor`, `tieFormatGovernor`.
- **Standalone package API after 8.0.0:** decision pending; this page does not establish a supported import. It is also reachable as `tools.formats.tieFormatGenderValidityCheck`, the same function.
- **Implementation:** [`src/validators/tieFormatGenderValidityCheck.ts` — `tieFormatGenderValidityCheck`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/tieFormatGenderValidityCheck.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** none needed; the engine route is retained. The same function is also `tools.formats.tieFormatGenderValidityCheck` (from 7.50).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. The engine route is retained in 8.0, so the engine examples are current usage. Source contracts take precedence where an explicitly noted correction applies.

### From governors/tie-format-governor.md

Validates that a collection's gender specification is compatible with the reference gender (event or category gender).

```ts
const { valid, error, info } = engine.tieFormatGenderValidityCheck({
  referenceGender: 'MALE', // gender of event or category (e.g., 'MALE', 'FEMALE', 'MIXED', 'ANY')
  matchUpType: 'SINGLES', // 'SINGLES' or 'DOUBLES'
  gender: 'MALE', // gender of the collection being validated
});

if (!valid) {
  console.error(error, info);
}
```

**Returns:**

```ts
{
  valid: boolean;
  error?: ErrorType;  // INVALID_GENDER if validation fails
  info?: string;      // Explanation of validation failure
}
```

**Validation rules:**

1. **Gendered events (MALE/FEMALE):** Collection gender must match reference gender
2. **MIXED events:** Cannot contain MIXED singles (only MIXED doubles); cannot contain `gender: ANY`
3. **ANY gender events:** Cannot contain MIXED singles (only MIXED doubles)

---

## Related documentation

- [governors/tie-format-governor.md](/docs/governors/tie-format-governor)
- [migration.md](/docs/migration)
- [tools/tools-overview.md](/docs/tools/tools-overview)
