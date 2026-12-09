---
title: validateTieFormat
---

# validateTieFormat

:::warning 8.0.0 engine API transition

This method is **removed from the production governors and engines in 8.0.0**. Call `tools.formats.validateTieFormat(params)` with the same params object. Named engine calls return `ERR_METHOD_REMOVED`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function validateTieFormat(params: ValidateTieFormatArgs): ResultType;
```

## Engine effects

The retired engine call returns a removal error without writing tournament state or emitting notices.

## Consumer evidence

The TMX migration test uses tools.formats. An external integrator named the validator in its team-tie workflow without specifying the receiver.

## Availability and ownership

- **Former governor:** `scoreGovernor`.
- **Standalone package API after 8.0.0:** supported as `tools.formats.validateTieFormat`.
- **Implementation:** [`src/validators/validateTieFormat.ts` — `validateTieFormat`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/validateTieFormat.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.formats.validateTieFormat`, the same function (available from 7.50).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Using the public tool

Provides validation for `tieFormat` objects. See [tieFormats](/docs/concepts/tieFormat).

```ts
import { tools } from 'competition-factory';

const tieFormat = {
  winCriteria: { valueGoal: 2 },
  collectionDefinitions: [
    {
      collectionId: 'singles',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpFormat: 'SET3-S:6/TB7',
      matchUpCount: 3,
      matchUpValue: 1,
      gender: 'MALE',
    },
  ],
};

const { valid, error } = tools.formats.validateTieFormat({
  checkCollectionIds: true, // ensure collectionId is present on all collections
  enforceValues: true, // optional - refuse negative values and an unreachable valueGoal (save-time rules)
  enforceGender: true,
  tieFormat,
  gender: 'MALE',
});
```

`enforceValues` applies the rules a tieFormat must meet when it is **saved**: no negative `matchUpValue`,
`collectionValue`, `setValue`, `scoreValue` or line value in `collectionValueProfiles`, and a
`winCriteria.valueGoal` no greater than the total the tie's matchUps are worth (skipped when a collection is
valued by sets or games, whose total is unpredictable). Every path that saves a tieFormat enforces them:
adding it to an event or draw, `modifyTieFormat`, and the collection and collection-group mutations. Scoring
and line-up generation read a stored tieFormat without them, so a record saved before these rules still scores.

---

## Related documentation

- [governors/score-governor.md](/docs/governors/score-governor)
- [governors/tie-format-governor.md](/docs/governors/tie-format-governor)
- [migration-7.0.0.md](/docs/migration-7.0.0)
- [tools/tools-overview.md](/docs/tools/tools-overview)
