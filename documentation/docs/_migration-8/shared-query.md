<!-- part: queryGovernor -->

#### queryGovernor

| Old call                                        | Replacement                                   | Notes                                                                                                           |
| ----------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `queryGovernor.addGoesTo`                       | Several routes                                | See [the supported routes](/docs/implementation/records/addGoesTo#supported-migration-routes).                  |
| `queryGovernor.calculateMatchUpMargin`          | `tools.matchUps.calculateMatchUpMargin`       | The same params object.                                                                                         |
| `queryGovernor.getAllowedDrawTypes`             | None                                          | See [its reference](/docs/implementation/records/getAllowedDrawTypes).                                          |
| `queryGovernor.getDrawCompleteness`             | None                                          | See [its reference](/docs/implementation/draws/getDrawCompleteness).                                            |
| `queryGovernor.getDrawDefinitionTimeItem`       | None                                          | See [its reference](/docs/implementation/scheduling/getDrawDefinitionTimeItem).                                 |
| `queryGovernor.getDrawStructures`               | None                                          | See [its reference](/docs/implementation/records/getDrawStructures).                                            |
| `queryGovernor.getDrawTypeCoercion`             | `tools.draws.getDrawTypeCoercion`             | The same params object.                                                                                         |
| `queryGovernor.getEffectiveRegistrationProfile` | None                                          | See [its reference](/docs/implementation/records/getEffectiveRegistrationProfile).                              |
| `queryGovernor.getEligibleEvents`               | None                                          | See [its reference](/docs/implementation/records/getEligibleEvents).                                            |
| `queryGovernor.getEntryFeeRange`                | `tools.entries.getEntryFeeRange`              | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.getEventCompleteness`            | None                                          | See [its reference](/docs/implementation/records/getEventCompleteness).                                         |
| `queryGovernor.getEventEntryFees`               | None                                          | See [its reference](/docs/implementation/records/getEventEntryFees).                                            |
| `queryGovernor.getMatchUpRatingDelta`           | None                                          | See [its reference](/docs/implementation/records/getMatchUpRatingDelta).                                        |
| `queryGovernor.getMatchUpType`                  | `tools.matchUps.getMatchUpType`               | The same params object.                                                                                         |
| `queryGovernor.getParticipantTimeItem`          | None                                          | See [its reference](/docs/implementation/scheduling/getParticipantTimeItem).                                    |
| `queryGovernor.getPositionsPlayedOff`           | None                                          | See [its reference](/docs/implementation/draws/getPositionsPlayedOff).                                          |
| `queryGovernor.getPresenceExpectation`          | None                                          | See [its reference](/docs/implementation/records/getPresenceExpectation).                                       |
| `queryGovernor.getPresenceRules`                | None                                          | See [its reference](/docs/implementation/records/getPresenceRules).                                             |
| `queryGovernor.getRoundVisibilityState`         | `tools.publishing.getRoundVisibilityState`    | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `queryGovernor.getScaleValues`                  | `tools.rankings.getScaleValues`               | The same params object.                                                                                         |
| `queryGovernor.getTournamentTimeItem`           | None                                          | See [its reference](/docs/implementation/scheduling/getTournamentTimeItem).                                     |
| `queryGovernor.hasLuckyRounds`                  | None                                          | See [its reference](/docs/implementation/draws/hasLuckyRounds).                                                 |
| `queryGovernor.isAdHocType`                     | `tools.draws.isAdHocType`                     | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.isEmbargoed`                     | `tools.publishing.isEmbargoed`                | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `queryGovernor.isIndeterminateFee`              | `tools.entries.isIndeterminateFee`            | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.isLadder`                        | `tools.draws.isLadder`                        | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.isTournamentPublished`           | the `getPublishState` query                   | It takes a whole record.                                                                                        |
| `queryGovernor.isTournamentVisible`             | None                                          | See [its reference](/docs/implementation/records/isTournamentVisible).                                          |
| `queryGovernor.isVisiblyPublished`              | `tools.publishing.isVisiblyPublished`         | Positional arguments: call it directly, not through an engine. Pass `asOf`: optional in 7.x, required in 8.0.0. |
| `queryGovernor.participantScheduledMatchUps`    | `tools.matchUps.participantScheduledMatchUps` | The same params object.                                                                                         |
| `queryGovernor.predictDrawCompetitiveBands`     | None                                          | See [its reference](/docs/implementation/draws/predictDrawCompetitiveBands).                                    |
| `queryGovernor.predictMatchUpCompetitiveBands`  | None                                          | See [its reference](/docs/implementation/records/predictMatchUpCompetitiveBands).                               |
| `queryGovernor.publicFindVenue`                 | None                                          | See [its reference](/docs/implementation/scheduling/publicFindVenue).                                           |
| `queryGovernor.resolveEntryFee`                 | `tools.entries.resolveEntryFee`               | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.validateLineUp`                  | None                                          | See [its reference](/docs/implementation/validation/validateLineUp).                                            |
| `queryGovernor.validatePlayoffGroups`           | `tools.draws.validatePlayoffGroups`           | The same params object.                                                                                         |
| `queryGovernor.validatePresenceAttribution`     | None                                          | See [its reference](/docs/implementation/records/validatePresenceAttribution).                                  |
| `queryGovernor.validMatchUp`                    | `tools.matchUps.validMatchUp`                 | Positional arguments: call it directly, not through an engine.                                                  |
| `queryGovernor.validMatchUps`                   | `tools.matchUps.validMatchUps`                | Positional arguments: call it directly, not through an engine.                                                  |

<!-- end generated governor table -->
