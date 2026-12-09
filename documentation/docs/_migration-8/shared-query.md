<!-- part: queryGovernor -->

<!-- end generated governor table -->

#### queryGovernor

For a retired `queryGovernor` alias, use the replacement under its domain governor in [By governor](#by-governor).

- Expect `getTimeItem` to return `{ info: NOT_FOUND }` with no error for an element that has no timeItems, as for one whose items do not match: test `timeItem`, not `error === MISSING_TIME_ITEMS` (still returned for a timeItems that is not a list). Pass `itemType`: a call without one is refused with `MISSING_VALUE`, where 7.x reported `NOT_FOUND`. `matchUpDuration` likewise returns `{ info: NOT_FOUND, relevantTimeItems: [] }`, with no `milliseconds` or `time`, for a matchUp that has no timeItems, where it returned `MISSING_TIME_ITEMS`. [#7011](https://github.com/CourtHive/competition-factory/pull/7011) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
- Call `cleanExpiredMutationLocks` through `tournamentGovernor` (or `tournamentGovernor.mutate`): it writes, so `queryGovernor` no longer exports it, and an engine assembled from `queryGovernor` alone has no `cleanExpiredMutationLocks` method. [#6886](https://github.com/CourtHive/competition-factory/pull/6886)
