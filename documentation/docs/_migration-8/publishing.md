<!-- part: publishingGovernor -->

#### publishingGovernor

| Old call                                     | Replacement                                | Notes                                                                                                           |
| -------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `publishingGovernor.getRoundVisibilityState` | `tools.publishing.getRoundVisibilityState` | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `publishingGovernor.isEmbargoed`             | `tools.publishing.isEmbargoed`             | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `publishingGovernor.isTournamentPublished`   | the `getPublishState` query                | It takes a whole record.                                                                                        |
| `publishingGovernor.isTournamentVisible`     | None                                       | See [its reference](/docs/implementation/records/isTournamentVisible).                                          |
| `publishingGovernor.isVisiblyPublished`      | `tools.publishing.isVisiblyPublished`      | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |

<!-- end generated governor table -->

In 8.0.0, replace the publishing and query governor aliases of `isVisiblyPublished` with `tools.publishing.isVisiblyPublished(detail, asOf)`. Pass the read instant as the second argument. For `isTournamentPublished(record)`, use `getPublishState` and read `publishState.tournament.status.published`. The `isTournamentVisible` governor and engine routes retire without a public replacement.
