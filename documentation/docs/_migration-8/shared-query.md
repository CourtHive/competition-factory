<!-- part: queryGovernor -->

<!-- end generated governor table -->

#### queryGovernor

Four positional predicates left `queryGovernor` with the governors that held them in 8.0.0: the publishing predicates
([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/333a3c147fa21f8e476fb04fa445e5be2942274c)) and the draw-type predicates ([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/4d8148e85460f61c4f7f3052f5f5372a72f90f1f)). Call them on `tools` with the same positional arguments. An
engine call to any of these names returns `ERR_METHOD_REMOVED`.

| Former call                             | Replacement                                                |
| --------------------------------------- | ---------------------------------------------------------- |
| `queryGovernor.getRoundVisibilityState` | `tools.publishing.getRoundVisibilityState`, passing `asOf` |
| `queryGovernor.isAdHocType`             | `tools.draws.isAdHocType`                                  |
| `queryGovernor.isEmbargoed`             | `tools.publishing.isEmbargoed`, passing `asOf`             |
| `queryGovernor.isLadder`                | `tools.draws.isLadder`                                     |
