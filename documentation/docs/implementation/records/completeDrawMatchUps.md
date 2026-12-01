---
title: completeDrawMatchUps
---

# completeDrawMatchUps

:::warning 8.0.0 engine API transition

This alias is **removed from `mocksGovernor` in 8.0.0**. Use `simulationGovernor.completeDrawMatchUps` with the same parameters. Engine callers keep the same method name. [Migration guide](/docs/migration-8.0.0#by-governor)

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function completeDrawMatchUps(params):;
```

## Engine effects

**State writes:** not yet assessed. **Notices:** not yet assessed. Governor query/mutate placement is not proof of purity; review the implementation and engine path before deciding exposure.

## Availability and ownership

- **Production governor declarations:** `simulationGovernor`.
- **Standalone package API after 8.0.0:** supported through `simulationGovernor.completeDrawMatchUps`.
- **Implementation:** [`src/assemblies/generators/simulation/completeDrawMatchUps.ts` — `completeDrawMatchUps`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/assemblies/generators/simulation/completeDrawMatchUps.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `simulationGovernor.completeDrawMatchUps`, the same function. `mocksEngine.completeDrawMatchUps` is unchanged: `mocksEngine` mounts `simulationGovernor`. Keep seeded calls (`nonRandom`) on `mocksEngine`.

## Related documentation

- [governors/mocks-governor.md](/docs/governors/mocks-governor)
- [governors/simulation-governor.md](/docs/governors/simulation-governor)
