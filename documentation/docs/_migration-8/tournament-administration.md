<!-- part: team -->

### Pass `tieFormat` for TEAM draws only

- Send tie-format fields only for TEAM events and draws, using `matchUpFormat` for singles, doubles and hybrid draws. [#6672](https://github.com/CourtHive/competition-factory/pull/6672)
- Clean non-TEAM events, draws and structures with `tools.removeNonTeamTieFormats({ tournamentRecord })` and load the returned record before generating again. [#6672](https://github.com/CourtHive/competition-factory/pull/6672)

<!-- part: ladderGovernor -->

<!-- end generated governor table -->

#### ladderGovernor

- Remove calls to `getLadderMovement` and `refreshLadderRatings`. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Expect a `RATING`-ordered ladder whose ladder policy does not set `dynamicRating` to run Dynamic ratings: `applyLadderMovement` on a validated result writes `<ratingType>.DYNAMIC` and returns `ratingsUpdated: true`, and `getLadderStanding` and `BY_RATING` placement in `addLadderParticipant` prefer the `DYNAMIC` value. Pass `dynamicRating: false` in the ladder policy to keep 7.x behaviour, where results never change ratings. [#6996](https://github.com/CourtHive/competition-factory/pull/6996) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

<!-- part: scheduleGovernor -->

<!-- end generated governor table -->

#### scheduleGovernor

- Read the event’s `scheduleTiming` when a draw has no entry in `drawScheduleTimings`. [#6831](https://github.com/CourtHive/competition-factory/pull/6831)
- Remove `validateScheduleScenario` calls. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Name `categoryNames` or `categoryTypes` on every `averageTimes` and `recoveryTimes` entry passed to `modifyMatchUpFormatTiming`: an entry naming neither (an empty list counts as neither) is refused with `INVALID_VALUES`, the entry in `context`, and nothing is written, where 7.x dropped it and succeeded. The method has no all-categories form; set a timing for every category with a catch-all entry (no `categoryNames` or `categoryTypes`) in the scheduling policy's `defaultTimes` or `matchUpAverageTimes` / `matchUpRecoveryTimes`. [#7011](https://github.com/CourtHive/competition-factory/pull/7011) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
- Omit `scheduleCompletedMatchUps` from profile schedulers and mock tournament generation, and omit `pro` and `useGarman` from `scheduleProfileRounds`. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Expect no `schedule` key, rather than `schedule: {}`, on a matchUp whose schedule a call leaves with no attribute: 8.0 does not store `schedule: {}`. This covers a matchUp whose last schedule attribute was withdrawn (a `scoredTime` cleared with its result, a `calledAt` or `lock` withdrawn, or a court assignment removed), and one that held no schedule attribute, such as a DOUBLE_ELIMINATION decider made a DEAD_RUBBER or left TO_BE_PLAYED, where 7.x left `schedule: {}`. [#6848](https://github.com/CourtHive/competition-factory/pull/6848)

<!-- part: tieFormatGovernor -->

<!-- end generated governor table -->

#### tieFormatGovernor

- Remove `removeOrphanedTieFormats` calls. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Rely on collection creation or tie-format validation for checks previously run through `validateCollectionDefinition`. [#6741](https://github.com/CourtHive/competition-factory/pull/6741)
- Replace `mintCollectionIds` by setting `collectionId` on each collection yourself, for example from `tools.UUIDS(count)`; an engine call returns `ERR_METHOD_REMOVED`. `generateDrawDefinition` and `addEvent` still mint the ids of a published fixture. [#6903](https://github.com/CourtHive/competition-factory/pull/6903)

<!-- part: tournamentGovernor -->

<!-- end generated governor table -->

#### tournamentGovernor

- Remove `addNotes`, `removeNotes`, `getAllowedDrawTypes` and `getTournamentTimeItem` calls. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Move `tournamentGovernor.query.cleanExpiredMutationLocks` to `tournamentGovernor.mutate.cleanExpiredMutationLocks`. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)

<!-- part: venueGovernor -->

<!-- end generated governor table -->

#### venueGovernor

- Remove `publicFindVenue` calls. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Pass `venueAbbreviationRoot: true` to `addCourts`: `AddCourtsArgs.venueAbbreviationRoot` is typed `boolean`, and a string no longer compiles. The court names come from the venue's own `venueAbbreviation`. [#7009](https://github.com/CourtHive/competition-factory/pull/7009) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
