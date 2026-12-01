<!-- part: publishingGovernor -->

#### publishingGovernor

| Old call                                     | Replacement                                | Notes                                                                                                           |
| -------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `publishingGovernor.getRoundVisibilityState` | `tools.publishing.getRoundVisibilityState` | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `publishingGovernor.isEmbargoed`             | `tools.publishing.isEmbargoed`             | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |

<!-- end generated governor table -->

In 8.0.0 ([#6759](https://github.com/CourtHive/competition-factory/pull/6759/commits/a028120ff47f111ce6bf4ba8a81f0a6d181a088b)), replace the publishing and query governor aliases of `isVisiblyPublished` with `tools.publishing.isVisiblyPublished(detail, asOf)`. Pass the read instant as the second argument. For `isTournamentPublished(record)`, use `getPublishState` and read `publishState.tournament.status.published`. The `isTournamentVisible` governor and engine routes retire without a public replacement.
