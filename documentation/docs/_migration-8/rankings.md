<!-- part: rankingGovernor -->

<!-- end generated governor table -->

#### rankingGovernor

In 8.0.0 (#6758), replace `scaleEngine.applyDerivedRankings(params)` and `rankingGovernor.applyDerivedRankings(params)` with `tools.rankings.deriveRankingList(params)`. Replace `rankingGovernor.getAwardPoints(params)` and the corresponding engine call with `tools.rankings.getAwardPoints(params)`. The tools accept the same inputs.
