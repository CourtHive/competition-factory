<!-- part: mocksGovernor -->

<!-- end generated governor table -->

#### mocksGovernor

- Move `generateOutcome`, `generateOutcomeFromScoreString` and `completeDrawMatchUps` to `simulationGovernor`, keeping seeded calls on `mocksEngine`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Expect a `leagueProfiles` entry with an `idPrefix` to name its TEAM participants `${idPrefix}-T-${index}` (a teamProfile `teamId` still wins); 7.x ignored the prefix and generated uuids. [#6889](https://github.com/CourtHive/competition-factory/pull/6889)
- Expect a mock `category.rankingRange` to include both of its bounds, as the top-level `rankingRange` does (7.x generated rankings up to one below its last), and a category range that is not a pair of numbers to be refused with `INVALID_VALUES`. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`0df4828a1`)
- Read a mock `eventProfile.ballType` from the generated event's `category.ballType`, where an event keeps its ball type (7.x wrote an undeclared `event.ballType`); a `ballType` that is not a ball type, or that differs from the profile category's own, is refused with `INVALID_VALUES`. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`dd7ad9c2e`)
- Expect `mocksEngine.generateEventWithDraw` called without a `drawIndex` to prefix its participant ids `D-${n}-${idPrefix}`, `n` the first index from the record's event count that no participant of the record carries (7.x wrote `D-undefined-${idPrefix}`, so a second event generated into the same record entered the first one's participants). [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`fde2154cf`)
