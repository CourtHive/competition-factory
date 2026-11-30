<!-- part: matchUpFormatGovernor -->

#### matchUpFormatGovernor

| Old call                                          | Replacement                               | Notes                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `matchUpFormatGovernor.aggregateDeciderSetNumber` | `tools.formats.aggregateDeciderSetNumber` | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.finalSetGoverns`           | `tools.formats.finalSetGoverns`           | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.isAggregateFormat`         | `tools.formats.isAggregateFormat`         | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.isValid`                   | `tools.formats.isValidMatchUpFormat`      | The same params object. Renamed. The governor is retired.                                                                      |
| `matchUpFormatGovernor.isValidMatchUpFormat`      | `tools.formats.isValidMatchUpFormat`      | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. The governor is retired. |
| `matchUpFormatGovernor.parse`                     | `tools.formats.parse`                     | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.stringify`                 | `tools.formats.stringify`                 | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.validateMatchUpFormat`     | `tools.formats.validateMatchUpFormat`     | The same params object. The governor is retired.                                                                               |

<!-- end generated governor table -->

<!-- part: scoreGovernor -->

#### scoreGovernor

| Old call                                 | Replacement                              | Notes                                                                                                 |
| ---------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `scoreGovernor.addPoint`                 | `tools.scoring.addPoint`                 | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.analyzeSequence`          | `tools.scoring.analyzeSequence`          | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.calculateMatchStatistics` | `tools.scoring.calculateMatchStatistics` | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.calculatePointsTo`        | `tools.scoring.calculatePointsTo`        | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.createMatchUp`            | None                                     | See [its reference](/docs/implementation/scoring/createMatchUp).                                      |
| `scoreGovernor.deduceMatchUpFormat`      | `tools.scoring.deduceMatchUpFormat`      | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.enrichPointHistory`       | `tools.scoring.enrichPointHistory`       | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.exportMatchUpJSON`        | `tools.scoring.exportMatchUpJSON`        | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getEpisodes`              | `tools.scoring.getEpisodes`              | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getQuickStats`            | `tools.scoring.getQuickStats`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getScore`                 | `tools.scoring.getScore`                 | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getScoreboard`            | `tools.scoring.getScoreboard`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getSetScoreString`        | `tools.scoring.getSetScoreString`        | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getWinner`                | `tools.scoring.getWinner`                | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.groupByMatch`             | `tools.scoring.groupByMatch`             | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.inferServeSide`           | `tools.scoring.inferServeSide`           | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.isComplete`               | `tools.scoring.isComplete`               | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.isValidMatchUpFormat`     | `tools.formats.isValidMatchUpFormat`     | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. |
| `scoreGovernor.mcpValidator`             | `tools.scoring.mcpValidator`             | The same params object.                                                                               |
| `scoreGovernor.parseCSV`                 | `tools.scoring.parseCSV`                 | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.parseMatchUpFormat`       | `tools.formats.parse`                    | Positional arguments: call it directly, not through an engine. Renamed.                               |
| `scoreGovernor.parseMCPPoint`            | `tools.scoring.parseMCPPoint`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.pbpValidator`             | `tools.scoring.pbpValidator`             | The same params object.                                                                               |
| `scoreGovernor.pointParser`              | `tools.scoring.pointParser`              | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.resolvePointValue`        | `tools.scoring.resolvePointValue`        | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.shotParser`               | `tools.scoring.shotParser`               | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.shotSplitter`             | `tools.scoring.shotSplitter`             | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.stringifyMatchUpFormat`   | `tools.formats.stringify`                | Positional arguments: call it directly, not through an engine. Renamed.                               |
| `scoreGovernor.toStatObjects`            | `tools.scoring.toStatObjects`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.validateMatchUp`          | None                                     | See [its reference](/docs/implementation/scoring/validateMatchUp).                                    |
| `scoreGovernor.validateMatchUpScore`     | `tools.scoring.validateMatchUpScore`     | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.validateMCPMatch`         | `tools.scoring.validateMCPMatch`         | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.validateSetScore`         | `tools.scoring.validateSetScore`         | Positional arguments: call it directly, not through an engine.                                        |

<!-- end generated governor table -->
