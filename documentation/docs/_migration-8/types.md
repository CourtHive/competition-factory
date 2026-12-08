<!-- part: schema -->

### Types and schema

#### Draws and links

- Represent a pending qualifying feed as a `POSITION` link with `source.roundNumber: 0`, a non-negative integer `source.qualifyingPositions` and `target.feedProfile: 'DRAW'`. [#6800](https://github.com/CourtHive/competition-factory/pull/6800)
- Inspect `buildFromSources` reports for `inferredLinks` marked `incomplete: true` and review their issues for omitted links. [#6800](https://github.com/CourtHive/competition-factory/pull/6800)
- Normalize historical records with `migrateTournamentRecord({ tournamentRecord, scope: 'drawShape' })` and resolve `DRAW_SHAPE_CONFLICT` warnings before saving. [#6808](https://github.com/CourtHive/competition-factory/pull/6808)
- Store children in container `structures`, matches on their children, positive source rounds on round links and at least one place on finishing-position feeds. [#6808](https://github.com/CourtHive/competition-factory/pull/6808)
- Narrow `Structure` on `structureType` or use `matchUpsOf`, `structuresOf` and `positionAssignmentsOf` before accessing variant fields. [#6803](https://github.com/CourtHive/competition-factory/pull/6803)
- Check for `finishingPositions` on a `DrawLink` source before reading it, including on round-robin `WINNER` links. [#6803](https://github.com/CourtHive/competition-factory/pull/6803)
- Read `conflictsCount` and `conflictType` from `generateDrawDefinition`’s `conflicts` and `qualifyingConflicts` entries. [#6788](https://github.com/CourtHive/competition-factory/pull/6788)
- Read `TallyResultType.report` as `TallyReportEntry[]` and `automatedPositioning` conflicts as counts by kind. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Pass `LineUp[]` to `applyLineUps` with a `TeamCompetitor[]` for each side. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)

#### Engine calls and results

- Guard optional `getTournament` and `getState` records and narrow `executionQueue`’s `unknown[]` results. [#6692](https://github.com/CourtHive/competition-factory/pull/6692)
- Pass `setPositionAssignments` structures with a string `structureId` and a numeric `drawPosition` on each position assignment. [#6735](https://github.com/CourtHive/competition-factory/pull/6735)
- Use `findMatchUp` with the ID to read a matchUp after a format check or outcome change. [#6736](https://github.com/CourtHive/competition-factory/pull/6736)
- Annotate queue arrays as `Directives` (or `Directives<'myMethod'>` for a registered method) to check each literal method’s params. [#6705](https://github.com/CourtHive/competition-factory/pull/6705)
- Guard optional `eventData` and `seedAssignments` and narrow `context` before reading typed notice payloads. [#6705](https://github.com/CourtHive/competition-factory/pull/6705)
- Narrow `result.info` and each value in `result.context` before accessing their fields. [#6693](https://github.com/CourtHive/competition-factory/pull/6693)
- Check `result.error` before reading a method’s payload, including mocks results when fixture options can be refused. [#6697](https://github.com/CourtHive/competition-factory/pull/6697)
- Type score-entry requests with `MatchUpOutcome` and `MatchUpScheduleRequest` to preserve literal status values. [#6712](https://github.com/CourtHive/competition-factory/pull/6712)
- Pass declared ID, flag and profile types to engine methods, including a stage-keyed `seedingScaleNames` for `publishEventSeeding`. [#6713](https://github.com/CourtHive/competition-factory/pull/6713)
- Match validating inputs to their request types, including numeric `orderMap` values and `HydratedMatchUp[]` for `getMatchUpsToSchedule`. [#6714](https://github.com/CourtHive/competition-factory/pull/6714)
- Read a category age refusal from `result.error.code`, including when `modifyEvent` rejects the category. [#6730](https://github.com/CourtHive/competition-factory/pull/6730)
- Read `MappedParticipant.potentialMatchUps` as a map keyed by `matchUpId`, which it always was at runtime; 7.x declared an array. `getParticipants` still returns each participant's `potentialMatchUps` as an array. [#6942](https://github.com/CourtHive/competition-factory/pull/6942)
- Narrow `NamedPointAward` before reading its position breakdown: it is `(PointAward | LinePointAward) & { participantName? }`, because a team line award carries `linePoints` and no `points`, `positionPoints`, `perWinPoints` or `winCount`, which 7.x declared on every award. Test `'points' in award`, or read `linePoints` for a line award. [#6948](https://github.com/CourtHive/competition-factory/pull/6948)
- Treat `GroupInfo[participantId].participantId` as optional: the participant privacy policy can strip it, though 7.x declared it required. The entry's key is the participantId. [#6948](https://github.com/CourtHive/competition-factory/pull/6948)
- Pass `structureId` and `drawPosition` to `luckyLoserDrawPositionAssignment`, which 7.x declared optional: a placement names the seat it fills. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`dccd5cbfb`)
- Narrow each value of `analyzeMatchUp`'s `sideGameScores` and `sideTiebreakScores` (`(number | undefined)[]`) and `sidePointScores` (`(number | string | undefined)[]`, a point score such as `'AD'` is a string) before arithmetic; 7.x declared them `number[]`. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`008d74667`)
- Guard `rankingStage` and `stageSequence` on `StructureParticipation` (a participant's `draws[].structureParticipation`): both are copied from the matchUps, which may be without them, though 7.x declared them required. [#6983](https://github.com/CourtHive/competition-factory/pull/6983)

#### Records and policies

- Narrow `PointsAuthority` to `KnownPointsAuthority` before indexing a table that only covers built-in authorities. [#6689](https://github.com/CourtHive/competition-factory/pull/6689)
- Check values of `CertificationFamily`, `CertificationLevel`, `AuthorityRoleUnion` and `ComplianceItemType` before using them as closed enum keys. [#6695](https://github.com/CourtHive/competition-factory/pull/6695)
- Type custom matchUp context explicitly and narrow extension values when reading `HydratedMatchUp` or `HydratedSide`. [#6694](https://github.com/CourtHive/competition-factory/pull/6694)
- Pass hydrated participants, courts and venues where required, guarding optional query lists such as `participant.draws`. [#6700](https://github.com/CourtHive/competition-factory/pull/6700)
- Narrow `Extension.value`, `TimeItem.itemValue` and `ScaleItem.scaleValue` before reading their contents. [#6699](https://github.com/CourtHive/competition-factory/pull/6699)
- Read derived schedule fields from a hydrated matchUp and type scheduling writes as `MatchUpScheduleItems`. [#6699](https://github.com/CourtHive/competition-factory/pull/6699)
- Define policy objects with `satisfies PolicyDefinitions` or the specific policy body type to preserve literal values. [#6701](https://github.com/CourtHive/competition-factory/pull/6701)
- Key draw and stage policy maps by `DrawTypeUnion` and `StageTypeUnion` and narrow custom compliance values before use. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)

#### Tools, scoring and ratings

- Use `SetFormat` for `setFormat` and `finalSetFormat`, including a numeric `tiebreakAt`. [#6731](https://github.com/CourtHive/competition-factory/pull/6731)
- Narrow tool and availability results before use, including `false` from `nextPowerOf2` and `undefined` from `randomPop`. [#6703](https://github.com/CourtHive/competition-factory/pull/6703)
- Read a predictive accuracy error from `accuracy.error.code` and its detail from `accuracy.error.info`. [#6788](https://github.com/CourtHive/competition-factory/pull/6788)
- Read `generateDynamicRatings` values through `ScaleItem.scaleValue` and narrow DrawMatic values to a number or `ScaleItem`. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Guard optional fields from `tools.attributeFilter` and handle `false` from `tools.flattenJSON` before indexing its result. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Annotate `generateOutcomeFromScoreString` options as `GenerateOutcomeFromScoreStringArgs` and quality-win statuses as `MatchUpStatusUnion`. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Pass `BulkOutcome[]` for bulk scoring and `number[]` for swaps, and guard optional `validActions` or `participantResults` in returned reports. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Narrow inconsistency details by `issueType` when consuming typed draw, positioning and scoring reports. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)

#### Scheduling, publishing and reports

- Read `result.error.code` on typed refusals, narrowing `generateReport` errors first because they may also be strings. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Narrow `courtGridRows` cells to `ScheduleGridCell` before reading `isBlocked` or `booking`. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Use `DailyLimits` and `ScheduleProfileDate[]` for scheduling queries and guard missing `getScheduledRoundsDetails` entries. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Narrow `ScheduleItemsWarning` by its code and read `getMatchUpScheduleDetails` as a `HydratedMatchUpSchedule`. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Supply date-keyed `dateEmbargoes` or `null` and guard `getEventPublishStatus` before reading `seeding`. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Narrow `getPublishState().publishState` to the requested tournament, event or draw shape before reading its status. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Pass `deleteEvents` a string array of `eventIds` and check `createTournamentRecord` for an error before using its record. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Supply `PersonData[]` in mock participant profiles and narrow unknown `ReportResult` summaries and ranking award components. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Narrow custom `findPolicy` results and guard `copyTournamentRecord().tournamentRecord` before reading it. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Treat records returned by `tools.buildTournamentRecord` and `tools.buildFromSources` as `Partial<Tournament>` and guard `events` before indexing. [#6784](https://github.com/CourtHive/competition-factory/pull/6784)
- Read `getParticipantMembership` as lists of grouping participants keyed by participant type (new `ParticipantMembership`) and `getLinkedTournamentIds`' `linkedTournamentIds` as a map (new `LinkedTournamentIds`), as both always returned; Garman's `includeBookingTypes` is `string[]`. [#6963](https://github.com/CourtHive/competition-factory/pull/6963)
- Widen narrow uses of published types loosened to what the engine returns: `getDrawTypeCoercion` (`boolean | number`), `getRoundRobinGroupMatchUps` (`number[][]`), `eventIdPublishedDrawIdsMap`, and the point statistics hand-breakdown entries. [#6964](https://github.com/CourtHive/competition-factory/pull/6964)
- Read point statistics' new `forehandShots` and `backhandShots` (every recorded rally shot, by hand); points may carry `shots: RallyShot[]`. [#6965](https://github.com/CourtHive/competition-factory/pull/6965)
- Read the matchUp getters by the context they return: `inContext: true` gives `HydratedMatchUp`, `inContext: false` the stored `MatchUp`, and an omitted `inContext` the getter's default. `allCompetitionMatchUps`, `getCompetitionMatchUps`, `allTournamentMatchUps`, `tournamentMatchUps` and `findMatchUp` hydrate by default; `allDrawMatchUps`, `allEventMatchUps`, `drawMatchUps`, `eventMatchUps`, `getAllDrawMatchUps` and `getAllStructureMatchUps` return stored matchUps by default, and were declared hydrated. An `inContext` that is a `boolean` variable types the result as stored. [#6968](https://github.com/CourtHive/competition-factory/pull/6968) (`7cc19f25e`)
- Use the new optional `Category.ageReference` to choose how age is reckoned: `DATE` (the default: on the considered date), `YEAR` (the age reached during that calendar year, as the ITF junior rules) or `MONTH` (on the last day of the considered month, as USTA junior divisions). [#6967](https://github.com/CourtHive/competition-factory/pull/6967)
- Read `getMatchUpDependencies`' `matchUps` as `GroupedMatchUp[]`: they are hydrated when read from the records or with `includeParticipantDependencies`, but a draw named by `drawId` (or passed as `drawDefinition`) is otherwise read stored, with no parent ids. It was declared `HydratedMatchUp[]`. [#6974](https://github.com/CourtHive/competition-factory/pull/6974) (`67344b4ca`)
