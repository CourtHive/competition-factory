<!-- part: overview -->

## Governor and engine route removals

See the [engine API transition manifest and per-method guidance](/docs/implementation/engine-api-transition-8). Selected methods are removal candidates pending symbol-aware consumer review and external-integrator confirmation. Their full references have moved outside the governor API listings, with migration stubs at old anchors.

Engine-route removal, standalone package-export retention and internal implementation status are separate decisions. Test-only conformance-harness access does not require a production governor export. No unsupported deep import is recommended.

### Stateless functions move to tools

Governor functions that read no tournament state and take positional arguments leave the governors and the engines in
8.0.0 ([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/58fe7dfad7c1b3e16acb6fca8a9533eabbfa2e2c), [#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/333a3c147fa21f8e476fb04fa445e5be2942274c), [#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/4d8148e85460f61c4f7f3052f5f5372a72f90f1f), [#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/4824eff5ae83e66f9099b3e0c807478424ff860a)). An engine calls every method with one params object,
so it could never call them correctly; an engine call to one of these names now returns `ERR_METHOD_REMOVED`. Import
them from their domain in `tools`, available from 7.33. From 7.49, import the domain from its own subpath
(`competition-factory/tools/<domain>`), which loads that domain alone; the aggregate `tools` export, which loads
every domain, stays in 7.x:

```js
import { validateMatchUpScore } from 'competition-factory/tools/scoring';
import { parse } from 'competition-factory/tools/formats';
import { tools } from 'competition-factory';

// 7.49 and later: the domain's subpath, recommended
validateMatchUpScore(sets, 'SET3-S:6/TB7');
parse('SET3-S:6/TB7');
// 7.33 and later: the aggregate, which loads every domain
tools.scoring.validateMatchUpScore(sets, 'SET3-S:6/TB7');
```

In 7.x the same call was `scoreGovernor.validateMatchUpScore(sets, 'SET3-S:6/TB7')`; 8.0.0 removes that placement.

- `tools.formats` replaces the matchUpFormat governor's `parse`, `stringify`, `isAggregateFormat`, `finalSetGoverns` and
  `aggregateDeciderSetNumber`, and the score governor's aliases `parseMatchUpFormat` / `stringifyMatchUpFormat`. It
  also holds the format validators `isValidMatchUpFormat` and `validateMatchUpFormat`; the governor's `isValid` alias
  has no `tools.formats` counterpart, so use `isValidMatchUpFormat`.
- `tools.scoring` replaces the score governor's validators, scoring-engine state readers and point and statistics
  parsers.
- The availability helpers stay on the `availability` export and leave the engines.
- `tools.publishing` replaces the publishing governor's `isEmbargoed`, `isVisiblyPublished` and
  `getRoundVisibilityState`. Each takes the instant as `asOf`, which is optional in 7.x (it falls back to the
  competition clock) and required in 8.0.0: with a missing or unreadable `asOf` an embargo counts as still in
  force, so whatever has one is withheld; a detail without an embargo is unaffected.
- `tools.entries`, `tools.draws` and `tools.matchUps` replace the entries governor's fee helpers, the draws governor's
  `isAdHocType` / `isLadder`, and the matchUp governor's `validMatchUp` / `validMatchUps`.
- `tools.rankings.deriveRankingList` replaces the ranking governor's `applyDerivedRankings` (the same function, named
  for what it does). The rolling award window is `tools.rankings.computeAwardWindow`. The ranking governor's
  `getParticipantPoints` and `getQualityWinPoints` are `tools.rankings.getParticipantPoints` and
  `tools.rankings.getQualityWinPoints`.
- `publishingGovernor.isTournamentPublished(tournamentRecord)` is retired. It takes a whole record, so it is neither a
  query nor a tool. Use the `getPublishState` query.
- **Stateless queries that take a params object** (read no tournament state; confirmed by test) are also on `tools`,
  by domain, from 7.49: the same functions, called the same way. If you call one through an engine, move the call to
  its `tools` home, for example `engine.getRoundMatchUps({ matchUps })` to
  `tools.matchUps.getRoundMatchUps({ matchUps })`, and `scaleEngine.generateRankingList({ pointAwards })` to
  `tools.rankings.generateRankingList({ pointAwards })`. The engine routes are unchanged in 7.x; the
  [transition index](/docs/implementation/engine-api-transition-8) records which leave at 8.0.0. The homes:
  `tools.scoring` (score and set readers, `keyValueScore`, `repairScore`, `mcpValidator`, `pbpValidator`),
  `tools.formats` (the tieFormat functions), `tools.matchUps` (matchUp readers, `matchUpScheduleLocked`,
  `courtGridRows`), `tools.draws`, `tools.entries`, `tools.rankings` (ranking lists, award profiles and points, scale
  readers), and three new domains, `tools.seasons`, `tools.sanctioning` and `tools.officiating`. The availability
  engine's `runValidationPipeline` is `availability.runValidationPipeline`.

[By governor](#by-governor) lists every function this moves, governor by governor.

### `utilities` is removed

`utilities` is a deprecated alias of `tools` (`export * as utilities` beside `export * as tools`). It is removed in
8.0.0 ([#6781](https://github.com/CourtHive/competition-factory/pull/6781/commits/28bbc9cf9fd18795ab4df75b439768a0cf5d1da1)), so replace `utilities.` with `tools.`. Nothing else changes.

<!-- part: by-governor -->

### By governor

Every method that leaves a governor at 8.0.0, grouped by the governor that holds it in 7.x, with its replacement. A
method a governor holds is also the method of the same name on each engine that carries the governor, and it leaves
the engines with it. Each old call still works in 7.x, and its published declaration carries a `@deprecated` tag that
names the replacement. A function held by two governors (`drawsGovernor` and `queryGovernor`, for example) is listed
under both. "None" means the engine gains no replacement; the linked reference describes the function and what to use
instead. Methods that stay are not listed.

<!-- part: routes -->

### Engine and governor routes

- **127 governor routes leave the production governors, and 122 of them leave the engines too.** The other five keep their engine method because another governor still holds the name (`isValidMatchUpFormat`, `cleanExpiredMutationLocks` and the three mocks-governor simulation aliases). See the [engine API transition](/docs/implementation/engine-api-transition-8) for the list, the replacement where one exists, and the standalone-export decision for each.
- **`matchUpFormatCode` and `matchUpFormatGovernor` are retired.** `tools.formats` is the single format surface, including the format validators.
- **`applyDerivedRankings`** is available only as `tools.rankings.deriveRankingList`.
- **`rankingGovernor.getParticipantPoints`, `rankingGovernor.getQualityWinPoints` and `scoreGovernor.validateTieFormat`** are removed (#6755). Use `tools.rankings.getParticipantPoints`, `tools.rankings.getQualityWinPoints` and `tools.formats.validateTieFormat`, respectively. Each takes the same params object. Calling a retired name through an engine returns `ERR_METHOD_REMOVED`. [Route retirement](https://github.com/CourtHive/competition-factory/commit/c55108419f9b68135a525ee855fb6daad68dfa1e).
- **`addFinishingRounds`** leaves `drawsGovernor` (#6752). Use `import { addFinishingRounds } from 'competition-factory/finishing-rounds'` and call `addFinishingRounds({ matchUps, finishingPositionOffset })` to stamp the supplied array in place. Engine calls to the retired route return `ERR_METHOD_REMOVED`. [Finishing-rounds implementation](https://github.com/CourtHive/competition-factory/commit/8aa5b4d7bbd096c7d2676545a4b1520714ec5678).
- **`remapDrawDefinitionMatchUpIds` and `validateCollectionDefinition`** are removed from their governors (#6741). Calling either name on an engine returns `ERR_METHOD_REMOVED`. To preserve external matchUp IDs, pass `targetMatchUpIds` to `generateDrawDefinition`. Collection creation and tie-format validation continue to validate collection definitions.
- **`setMatchUpState`** is removed from `matchUpGovernor` and the engine surface: a call through an engine returns `METHOD_REMOVED`. It could refuse a result after writing part of it. Use `setMatchUpStatus`.
- **`tournamentGovernor.query.cleanExpiredMutationLocks`** is removed; the function stays on `tournamentGovernor.mutate`, because it writes.
- **The mocks-governor simulation aliases** (`generateOutcome`, `generateOutcomeFromScoreString`, `completeDrawMatchUps`) are removed from `mocksGovernor`. Use `simulationGovernor`. `mocksEngine` mounts `simulationGovernor`, so `mocksEngine.generateOutcome` and the other two keep working unchanged.
