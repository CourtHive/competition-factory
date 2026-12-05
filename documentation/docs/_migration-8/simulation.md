<!-- part: mocksGovernor -->

<!-- end generated governor table -->

#### mocksGovernor

- Move `generateOutcome`, `generateOutcomeFromScoreString` and `completeDrawMatchUps` to `simulationGovernor`, keeping seeded calls on `mocksEngine`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Expect a `leagueProfiles` entry with an `idPrefix` to name its TEAM participants `${idPrefix}-T-${index}` (a teamProfile `teamId` still wins); 7.x ignored the prefix and generated uuids. [#6889](https://github.com/CourtHive/competition-factory/pull/6889)
