<!-- part: queryGovernor -->

<!-- end generated governor table -->

#### queryGovernor

For a retired `queryGovernor` alias, use the replacement under its domain governor in [By governor](#by-governor).

- Call `cleanExpiredMutationLocks` through `tournamentGovernor` (or `tournamentGovernor.mutate`): it writes, so `queryGovernor` no longer exports it, and an engine assembled from `queryGovernor` alone has no `cleanExpiredMutationLocks` method. [#6886](https://github.com/CourtHive/competition-factory/pull/6886)
