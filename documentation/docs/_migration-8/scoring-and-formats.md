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
| `scoreGovernor.calculateMatchStatistics` | `tools.scoring.calculateMatchStatistics` | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.calculatePointsTo`        | `tools.scoring.calculatePointsTo`        | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getEpisodes`              | `tools.scoring.getEpisodes`              | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getScore`                 | `tools.scoring.getScore`                 | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getScoreboard`            | `tools.scoring.getScoreboard`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.getWinner`                | `tools.scoring.getWinner`                | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.isComplete`               | `tools.scoring.isComplete`               | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.isValidMatchUpFormat`     | `tools.formats.isValidMatchUpFormat`     | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. |
| `scoreGovernor.parseMatchUpFormat`       | `tools.formats.parse`                    | Positional arguments: call it directly, not through an engine. Renamed.                               |
| `scoreGovernor.pointParser`              | `tools.scoring.pointParser`              | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.stringifyMatchUpFormat`   | `tools.formats.stringify`                | Positional arguments: call it directly, not through an engine. Renamed.                               |
| `scoreGovernor.toStatObjects`            | `tools.scoring.toStatObjects`            | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.validateMatchUpScore`     | `tools.scoring.validateMatchUpScore`     | Positional arguments: call it directly, not through an engine.                                        |
| `scoreGovernor.validateSetScore`         | `tools.scoring.validateSetScore`         | Positional arguments: call it directly, not through an engine.                                        |

<!-- end generated governor table -->

The following score-governor routes are retired in 8.0.0. Their former engine calls return `ERR_METHOD_REMOVED`.

| Former call                         | Supported replacement               |
| ----------------------------------- | ----------------------------------- |
| `scoreGovernor.analyzeSequence`     | `tools.scoring.analyzeSequence`     |
| `scoreGovernor.createMatchUp`       | None                                |
| `scoreGovernor.deduceMatchUpFormat` | `tools.scoring.deduceMatchUpFormat` |
| `scoreGovernor.enrichPointHistory`  | `tools.scoring.enrichPointHistory`  |
| `scoreGovernor.exportMatchUpJSON`   | `tools.scoring.exportMatchUpJSON`   |
| `scoreGovernor.getQuickStats`       | `tools.scoring.getQuickStats`       |
| `scoreGovernor.getSetScoreString`   | `tools.scoring.getSetScoreString`   |
| `scoreGovernor.groupByMatch`        | `tools.scoring.groupByMatch`        |
| `scoreGovernor.inferServeSide`      | `tools.scoring.inferServeSide`      |
| `scoreGovernor.mcpValidator`        | `tools.scoring.mcpValidator`        |
| `scoreGovernor.parseCSV`            | `tools.scoring.parseCSV`            |
| `scoreGovernor.parseMCPPoint`       | `tools.scoring.parseMCPPoint`       |
| `scoreGovernor.pbpValidator`        | `tools.scoring.pbpValidator`        |
| `scoreGovernor.resolvePointValue`   | `tools.scoring.resolvePointValue`   |
| `scoreGovernor.shotParser`          | `tools.scoring.shotParser`          |
| `scoreGovernor.shotSplitter`        | `tools.scoring.shotSplitter`        |
| `scoreGovernor.validateMCPMatch`    | `tools.scoring.validateMCPMatch`    |
| `scoreGovernor.validateMatchUp`     | None                                |
