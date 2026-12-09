---
title: getDrawTypeCoercion
---

# getDrawTypeCoercion

:::warning 8.0.0 engine API transition

This route is **removed from the production governors in 8.0.0**. Its former engine call returns `ERR_METHOD_REMOVED`. Use `tools.draws.getDrawTypeCoercion`.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function getDrawTypeCoercion({ policyDefinitions, appliedPolicies, drawType }: getDrawTypeCoercionArgs);
```

## Engine effects

The retired engine call returns a removal error before writing tournament state or emitting notices.

## Consumer evidence

The refreshed source-name scan found no name mentions in the scanned product source files. This does not establish external-integrator non-use. The manifest records repository revisions and scan exclusions. External-integrator review (2026-10-28) found no use, and the removal list was closed on 2026-11-22.

## Availability and ownership

- **Former governor placements:** `drawsGovernor`, `queryGovernor`.
- **Standalone package API after 8.0.0:** supported through `tools.draws.getDrawTypeCoercion`.
- **Implementation:** [`src/assemblies/generators/drawDefinitions/getDrawTypeCoercion.ts` — `getDrawTypeCoercion`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/assemblies/generators/drawDefinitions/getDrawTypeCoercion.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tools.draws.getDrawTypeCoercion`, the same function (available from 7.49).
- **Test-only adapters:** may exercise this implementation independently of production engine exports; this is not evidence of product use.

## Supported tool

Import `tools` from `competition-factory`.

Resolves the draw-type coercion policy. Explicit policy definitions take precedence over applied policies, followed by the default `true`. Returns the policy value directly; it does not return `{ valid, targetDrawType }` and does not accept `drawSize`. The result is always `true`, `false` or a number (a draw type's minimum size): a per-draw-type policy that does not name the `drawType`, or an empty or omitted `drawType`, falls through to the next source.

```ts
const drawTypeCoercion = tools.draws.getDrawTypeCoercion({
  policyDefinitions: { draws: { drawTypeCoercion: { ROUND_ROBIN: 6 } } }, // a per-draw-type minimum size
  appliedPolicies: { draws: { drawTypeCoercion: false } },
  drawType: 'ROUND_ROBIN',
}); // 6
```

## Related documentation

- [governors/draws-governor.md](/docs/governors/draws-governor)
