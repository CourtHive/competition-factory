<!-- part: queryGovernor -->

#### queryGovernor

| Old call                                | Replacement                                | Notes                                                                                                           |
| --------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `queryGovernor.getRoundVisibilityState` | `tools.publishing.getRoundVisibilityState` | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `queryGovernor.isAdHocType`             | `tools.draws.isAdHocType`                  | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.isEmbargoed`             | `tools.publishing.isEmbargoed`             | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `queryGovernor.isLadder`                | `tools.draws.isLadder`                     | Positional arguments: call it directly, not through an engine.                                                  |

<!-- end generated governor table -->
