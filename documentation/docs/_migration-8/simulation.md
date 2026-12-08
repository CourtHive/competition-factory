<!-- part: mocksGovernor -->

<!-- end generated governor table -->

#### mocksGovernor

- Move `generateOutcome`, `generateOutcomeFromScoreString` and `completeDrawMatchUps` to `simulationGovernor`, keeping seeded calls on `mocksEngine`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Expect a `leagueProfiles` entry with an `idPrefix` to name its TEAM participants `${idPrefix}-T-${index}` (a teamProfile `teamId` still wins); 7.x ignored the prefix and generated uuids. [#6889](https://github.com/CourtHive/competition-factory/pull/6889)
- Expect a mock `category.rankingRange` to include both of its bounds, as the top-level `rankingRange` does (7.x generated rankings up to one below its last), and a category range that is not a pair of numbers to be refused with `INVALID_VALUES`. #B68
