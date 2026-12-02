<!-- part: matchUpFormatGovernor -->

<!-- end generated governor table -->

#### matchUpFormatGovernor

`matchUpFormatGovernor` and its root alias `matchUpFormatCode` are retired in 8.0.0: replace `matchUpFormatGovernor.` and `matchUpFormatCode.` with `tools.formats.`. Engine calls to the positional functions `aggregateDeciderSetNumber`, `finalSetGoverns`, `parse` and `stringify` return `ERR_METHOD_REMOVED`. `isValidMatchUpFormat` stays an engine method. [#6778](https://github.com/CourtHive/competition-factory/pull/6778/commits/07c067159c087493e2b9f9fc88894fc6fec89267).

| Old call                                          | Replacement                               | Notes                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `matchUpFormatGovernor.aggregateDeciderSetNumber` | `tools.formats.aggregateDeciderSetNumber` | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.finalSetGoverns`           | `tools.formats.finalSetGoverns`           | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.isValidMatchUpFormat`      | `tools.formats.isValidMatchUpFormat`      | The same params object. The engine method stays: `matchUpGovernor` and `queryGovernor` keep the name. The governor is retired. |
| `matchUpFormatGovernor.parse`                     | `tools.formats.parse`                     | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |
| `matchUpFormatGovernor.stringify`                 | `tools.formats.stringify`                 | Positional arguments: call it directly, not through an engine. The governor is retired.                                        |

In [#6768](https://github.com/CourtHive/competition-factory/pull/6768/commits/94b8df8ddcd2ab321e960fbc04be53894e087786) the format governor's `isAggregateFormat`, `isValid` and `validateMatchUpFormat` placements have retired. Use the matching `tools.formats` functions, spelling the former `isValid` alias as `isValidMatchUpFormat`. Callers using the `matchUpFormatCode.isValidMatchUpFormat` alias can switch to `tools.formats.isValidMatchUpFormat` with the same arguments.

<!-- part: scoreGovernor -->

<!-- end generated governor table -->

#### scoreGovernor

The score governor's positional functions left the governor, and so every engine, in 8.0.0 ([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/58fe7dfad7c1b3e16acb6fca8a9533eabbfa2e2c)). Call each on
its `tools` home with the same positional arguments; `parseMatchUpFormat` and `stringifyMatchUpFormat` are the
renamed `tools.formats.parse` and `tools.formats.stringify`. An engine call to any of these names (direct,
`executionQueue`, `execute`, or on the standalone `matchUpEngine`) returns `ERR_METHOD_REMOVED` instead of answering,
so an engine can no longer report a score valid from a params object it cannot read.

| Former call                              | Replacement                              |
| ---------------------------------------- | ---------------------------------------- |
| `scoreGovernor.addPoint`                 | `tools.scoring.addPoint`                 |
| `scoreGovernor.calculateMatchStatistics` | `tools.scoring.calculateMatchStatistics` |
| `scoreGovernor.calculatePointsTo`        | `tools.scoring.calculatePointsTo`        |
| `scoreGovernor.getEpisodes`              | `tools.scoring.getEpisodes`              |
| `scoreGovernor.getScore`                 | `tools.scoring.getScore`                 |
| `scoreGovernor.getScoreboard`            | `tools.scoring.getScoreboard`            |
| `scoreGovernor.getWinner`                | `tools.scoring.getWinner`                |
| `scoreGovernor.isComplete`               | `tools.scoring.isComplete`               |
| `scoreGovernor.parseMatchUpFormat`       | `tools.formats.parse`                    |
| `scoreGovernor.pointParser`              | `tools.scoring.pointParser`              |
| `scoreGovernor.stringifyMatchUpFormat`   | `tools.formats.stringify`                |
| `scoreGovernor.toStatObjects`            | `tools.scoring.toStatObjects`            |
| `scoreGovernor.validateMatchUpScore`     | `tools.scoring.validateMatchUpScore`     |
| `scoreGovernor.validateSetScore`         | `tools.scoring.validateSetScore`         |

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
