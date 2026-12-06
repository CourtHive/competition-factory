<!-- part: matchUpFormatGovernor -->

<!-- end generated governor table -->

#### matchUpFormatGovernor

- Replace `matchUpFormatGovernor` and `matchUpFormatCode` imports with `tools.formats` for parsing, stringifying and format predicates. [#6778](https://github.com/CourtHive/competition-factory/pull/6778)
- Replace the `isValid` alias with `tools.formats.isValidMatchUpFormat` and call `isAggregateFormat` and `validateMatchUpFormat` on `tools.formats`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)

<!-- part: scoreGovernor -->

<!-- end generated governor table -->

#### scoreGovernor

- Move positional score validators, statistics readers and point helpers to `tools.scoring` with their existing arguments. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Replace `parseMatchUpFormat` and `stringifyMatchUpFormat` with `tools.formats.parse` and `tools.formats.stringify`. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Move score analysis, parsing and format inference helpers to the same names on `tools.scoring`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Remove `scoreGovernor.createMatchUp` and `scoreGovernor.validateMatchUp` calls. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Replace `scoreGovernor.isValidMatchUpFormat` with `tools.formats.isValidMatchUpFormat` using the same params object. [#6778](https://github.com/CourtHive/competition-factory/pull/6778)
- Replace `scoreGovernor.validateTieFormat(params)` with `tools.formats.validateTieFormat(params)`. [#6755](https://github.com/CourtHive/competition-factory/pull/6755)
- Use the matchUp returned by `addPoint` for subsequent scoring. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Remove uses of `ScoringEngine.markHardBoundary`, `SetScore.hardBoundaries` and `Point.hardBoundary`. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Set `scoring.stage.MAIN.stageSequence[1].requireAllPositionsAssigned` to `false` if scoring must be available before all MAIN positions are filled. [#6717](https://github.com/CourtHive/competition-factory/pull/6717)
- Expect `matchUpStatus: IN_PROGRESS` from `keyValueScore` and `keyValueMatchUpScore` for the interrupt key `i`, which produced `INTERRUPTED`, a status `setMatchUpStatus` refuses. The `INT` marker in the score string is unchanged, and `s` still produces `SUSPENDED`. [#6934](https://github.com/CourtHive/competition-factory/pull/6934)
- Drop `NoAD` from `getSetComplement` arguments; it was never read, and no-advantage games do not change a set's complement. [#6902](https://github.com/CourtHive/competition-factory/pull/6902)
- Drop `NoAD` from `getMaxSetScore` arguments; it was never read, and no-advantage games do not change a set's ceiling. A TypeScript caller passing it in an object literal no longer type-checks. [#6889](https://github.com/CourtHive/competition-factory/pull/6889)
