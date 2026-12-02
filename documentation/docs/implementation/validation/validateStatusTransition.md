---
title: validateStatusTransition
---

# validateStatusTransition

:::warning 8.0.0 engine API transition

The method is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. Use `tools.sanctioning.validateStatusTransition` with the same arguments.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function validateStatusTransition({ fromStatus, toStatus }: ValidateStatusTransitionArgs);
```

## Engine effects

The retired call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `sanctioningGovernor`.
- **Standalone package API after 8.0.0:** supported at `tools.sanctioning.validateStatusTransition`.
- **Implementation:** [`src/validators/sanctioning/validateStatusTransition.ts` — `validateStatusTransition`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/validators/sanctioning/validateStatusTransition.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.sanctioning.validateStatusTransition`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Preserved 7.x reference

The passages below preserve the existing governor documentation. **Engine examples describe 7.x availability, not an 8.x replacement.** Source contracts take precedence where an explicitly noted correction applies.

### From governors/sanctioning-governor.md

Validates whether a status transition is allowed.

```ts
{
  fromStatus: SanctioningStatus;
  toStatus: SanctioningStatus;
}
```

**Returns:** `{ success, valid }` or `{ error }` with valid targets in context.

## Related documentation

- [engines/sanctioning-engine-design.md](/docs/engines/sanctioning-engine-design)
- [governors/sanctioning-governor.md](/docs/governors/sanctioning-governor)
- [migration-3.0.0.md](/docs/migration-3.0.0)
