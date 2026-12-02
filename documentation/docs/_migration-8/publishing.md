<!-- part: publishingGovernor -->

<!-- end generated governor table -->

#### publishingGovernor

`publishingGovernor.isEmbargoed` and `publishingGovernor.getRoundVisibilityState` left the publishing governor, its
`query` namespace and `queryGovernor` in 8.0.0 ([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/333a3c147fa21f8e476fb04fa445e5be2942274c)). Call `tools.publishing.isEmbargoed(detail, asOf)` and
`tools.publishing.getRoundVisibilityState(structureDetail, matchUps, asOf)` with the same positional arguments, and pass
the read instant as `asOf`. An engine call to either name returns `ERR_METHOD_REMOVED`.

| Former call                                  | Replacement                                |
| -------------------------------------------- | ------------------------------------------ |
| `publishingGovernor.getRoundVisibilityState` | `tools.publishing.getRoundVisibilityState` |
| `publishingGovernor.isEmbargoed`             | `tools.publishing.isEmbargoed`             |

In 8.0.0 ([#6759](https://github.com/CourtHive/competition-factory/pull/6759/commits/a028120ff47f111ce6bf4ba8a81f0a6d181a088b)), replace the publishing and query governor aliases of `isVisiblyPublished` with `tools.publishing.isVisiblyPublished(detail, asOf)`. Pass the read instant as the second argument. For `isTournamentPublished(record)`, use `getPublishState` and read `publishState.tournament.status.published`. The `isTournamentVisible` governor and engine routes retire without a public replacement.
