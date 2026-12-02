<!-- part: matchUpFormatGovernor -->

#### matchUpFormatGovernor

| Old call                                          | Replacement                               | Notes                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `matchUpFormatGovernor.aggregateDeciderSetNumber` | `tools.formats.aggregateDeciderSetNumber` | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.finalSetGoverns`           | `tools.formats.finalSetGoverns`           | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.isValidMatchUpFormat`      | `tools.formats.isValidMatchUpFormat`      | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. The governor is retired. |
| `matchUpFormatGovernor.parse`                     | `tools.formats.parse`                     | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.stringify`                 | `tools.formats.stringify`                 | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |

<!-- end generated governor table -->

#### matchUpFormatGovernor

`matchUpFormatGovernor` and its root alias `matchUpFormatCode` are retired in 8.0.0: replace `matchUpFormatGovernor.` and `matchUpFormatCode.` with `tools.formats.`. Engine calls to the positional functions `aggregateDeciderSetNumber`, `finalSetGoverns`, `parse` and `stringify` return `ERR_METHOD_REMOVED`. `isValidMatchUpFormat` stays an engine method.

| Old call                                          | Replacement                               | Notes                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `matchUpFormatGovernor.aggregateDeciderSetNumber` | `tools.formats.aggregateDeciderSetNumber` | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.finalSetGoverns`           | `tools.formats.finalSetGoverns`           | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.isValidMatchUpFormat`      | `tools.formats.isValidMatchUpFormat`      | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. The governor is retired. |
| `matchUpFormatGovernor.parse`                     | `tools.formats.parse`                     | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.stringify`                 | `tools.formats.stringify`                 | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |

In [#6768](https://github.com/CourtHive/competition-factory/pull/6768/commits/94b8df8ddcd2ab321e960fbc04be53894e087786) the format governor's `isAggregateFormat`, `isValid` and `validateMatchUpFormat` placements have retired. Use the matching `tools.formats` functions, spelling the former `isValid` alias as `isValidMatchUpFormat`. Callers using the `matchUpFormatCode.isValidMatchUpFormat` alias can switch to `tools.formats.isValidMatchUpFormat` with the same arguments.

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

`scoreGovernor.isValidMatchUpFormat` is retired in 8.0.0. Use `tools.formats.isValidMatchUpFormat` with the same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name, and the standalone `matchUpEngine` keeps it too.

The following score-governor routes ([#6768](https://github.com/CourtHive/competition-factory/pull/6768/commits/fcf9bbab3d28fb45ec05a646242b673da63470e0)) are retired in 8.0.0. Their former engine calls return `ERR_METHOD_REMOVED`.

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
