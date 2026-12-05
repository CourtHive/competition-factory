---
title: cleanExpiredMutationLocks
---

# cleanExpiredMutationLocks

:::warning 8.0.0 engine API transition

The query aliases are **removed from `tournamentGovernor.query` and `queryGovernor` in 8.0.0**. Use `tournamentGovernor.mutate.cleanExpiredMutationLocks` for the write. The flat `tournamentGovernor.cleanExpiredMutationLocks` and the engine method of an engine assembled with `tournamentGovernor` remain available. A fresh engine that imports only `tournamentGovernor.query` or `queryGovernor` has no `cleanExpiredMutationLocks` method.

:::

## Source-local contract

The declaration below is copied from the source revision `c27dd7649e`; referenced types are defined there. It is an implementation signature, not a package import example.

```text
export function cleanExpiredMutationLocks(params: CleanExpiredArgs):;
```

## Engine effects

**State writes:** yes. **Notices:** not yet assessed. Governor query/mutate placement is not proof of purity; review the implementation and engine path before deciding exposure.

## Availability and ownership

- **Former governor placements:** `tournamentGovernor` (the `query` placement only) and `queryGovernor`.
- **Standalone package API after 8.0.0:** supported at `tournamentGovernor.mutate.cleanExpiredMutationLocks`.
- **Implementation:** [`src/mutate/tournaments/mutationLocks/cleanExpiredMutationLocks.ts` — `cleanExpiredMutationLocks`](https://github.com/CourtHive/competition-factory/blob/c27dd7649e/packages/competition-factory/src/mutate/tournaments/mutationLocks/cleanExpiredMutationLocks.ts). Source paths and aliases are not package import paths.
- **Replacement workflow:** use `tournamentGovernor.mutate.cleanExpiredMutationLocks` (or `tournamentGovernor.cleanExpiredMutationLocks`); the function writes, so its `query` placements go. The engine method stays on any engine assembled with `tournamentGovernor`.

## Related documentation

- [governors/tournament-governor.md](/docs/governors/tournament-governor)
- [concepts/mutation-locks.md](/docs/concepts/mutation-locks)
