<!-- part: rankingGovernor -->

#### rankingGovernor

| Old call                               | Replacement                        | Notes                            |
| -------------------------------------- | ---------------------------------- | -------------------------------- |
| `rankingGovernor.applyDerivedRankings` | `tools.rankings.deriveRankingList` | The same params object. Renamed. |
| `rankingGovernor.getAwardPoints`       | `tools.rankings.getAwardPoints`    | The same params object.          |

<!-- end generated governor table -->

In 8.0.0, replace `scaleEngine.applyDerivedRankings(params)` and `rankingGovernor.applyDerivedRankings(params)` with `tools.rankings.deriveRankingList(params)`. Replace `rankingGovernor.getAwardPoints(params)` and the corresponding engine call with `tools.rankings.getAwardPoints(params)`. The tools accept the same inputs.
