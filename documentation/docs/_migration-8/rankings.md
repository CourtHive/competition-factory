<!-- part: rankingGovernor -->

<!-- end generated governor table -->

#### rankingGovernor

In 8.0.0 ([#6758](https://github.com/CourtHive/competition-factory/pull/6758/commits/a7de1144bc876a2c2645a808fa4671a1950f945a)), replace `scaleEngine.applyDerivedRankings(params)` and `rankingGovernor.applyDerivedRankings(params)` with `tools.rankings.deriveRankingList(params)`. Replace `rankingGovernor.getAwardPoints(params)` and the corresponding engine call with `tools.rankings.getAwardPoints(params)`. The tools accept the same inputs.
