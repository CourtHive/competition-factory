---
title: validateCollectionDefinition
---

# validateCollectionDefinition

:::warning Removed engine route

This method was **removed from the public governors in 8.0.0**. Calling `validateCollectionDefinition` on a tournament engine returns `ERR_METHOD_REMOVED`. `addCollectionDefinition` and tie-format validation still check the collection definition as part of their normal operation.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function validateCollectionDefinition({
  checkCategory = true,
  collectionDefinition,
  checkCollectionIds,
  checkGender = true,
  referenceCategory,
  referenceGender,
  event,
}: ValidateCollectionDefinitionArgs);
```

The current source also takes `enforceValues` (the tieFormat is being saved: refuse negative values), `newUse` (the
collection is being added, so its `matchUpFormat` must be valid for new use) and `allowResolvedMatchUpTypeOptions`.

## Engine effects

The retired engine call returns the removal error before writing to the tournament record.

## Availability and ownership

- **Former governor exports:** `queryGovernor` and `tieFormatGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory; there is no supported import. `addCollectionDefinition` runs this validation.
- **Implementation:** [`src/validators/validateCollectionDefinition.ts` — `validateCollectionDefinition`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/validateCollectionDefinition.ts). Source paths and aliases are not package import paths.
- `addCollectionDefinition` and tie-format validation still check the collection definition as part of their normal operation.

## Preserved 7.x reference

The following examples describe the 7.x API.

### From governors/tie-format-governor.md

Validates that a collectionDefinition is properly formed and compatible with event/category constraints.

In 7.x the engine accepted a collection definition and options for checking its IDs, gender and category.

**Returns:**

```ts
{
  valid: boolean;
  error?: ErrorType;
}
```

**Validation checks:**

- Collection structure is valid (has required fields)
- CollectionIds are present (if `checkCollectionIds: true`)
- Gender compatibility with event/category (if `checkGender: true`)
- Category compatibility (if `checkCategory: true`)
- MatchUp formats are valid
- Scoring values are properly configured

## Related documentation

- [governors/tie-format-governor.md](/docs/governors/tie-format-governor)
