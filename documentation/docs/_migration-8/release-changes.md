<!-- part: overview -->

## Other 8.0.0 changes

Each change below is planned for 8.0.0 and announced in 7.x. The 8.0.0 release notes repeat this list with links.

From 7.49.0, the published type declarations carry a `@deprecated` tag, which an editor
shows as a strike-through with its message, on:

- each method leaving the engines and governors, and each positional governor function moving to `tools` or
  `availability`: on the governor member (`drawsGovernor.addGoesTo`, `drawsGovernor.query.addGoesTo`,
  `governors.drawsGovernor.addGoesTo` and the `competition-factory/governors` subpath) and on the
  `tournamentEngine` / `competitionEngine` method where the engine types it;
- `utilities`;
- `getNotices` and the `notices` field of `CallListenerArgs`, `SCHEDULE_METHOD`, the `restrictAdHocRoundParticipants`
  option, `getTournamentInfo`'s `eventInfo` and `EntryFee`.
- from 8.0.0, `tournamentEngineUntyped`, `competitionEngineUntyped` and their `FactoryEngine` type. 8.0.0 keeps them
  (the same engines, every method untyped); the message points at the typed `tournamentEngine` / `competitionEngine`.

The message names the replacement where there is one, and otherwise links this guide. The asynchronous engines and the
untyped `syncEngine` / `askEngine` show no tag, and the other symbols below are not tagged in the declarations; 7.48.0
and earlier carry no tags at all.

<!-- part: behaviour -->

### Behaviour changes

- **A governor method the engine does not carry returns `METHOD_NOT_LOADED`** (code `ERR_METHOD_NOT_LOADED`), not `METHOD_NOT_FOUND`, when it is called by name (`execute`, `executionQueue`, an ask engine) and the bundle has loaded at least one governor. The package is built one module per file, so an engine carries only the governors its bundle imported; in 7.x such a method got the same `ERR_NOT_FOUND_METHOD` as a misspelled name. The result keeps `methodName` and adds `governors`, every governor that provides the method, and a `message` naming them: import one and add it with `importMethods`. A retired name still returns `METHOD_REMOVED`, and a name no governor has still returns `METHOD_NOT_FOUND`. So does every missing method on an engine in a bundle that imports no governor: the governor names are installed by governor registration, so they add nothing to such a bundle. Code that reads `ERR_NOT_FOUND_METHOD` as "this engine cannot run the method" must also handle `ERR_METHOD_NOT_LOADED`. See [What a missing method looks like](/docs/engines/hosting-on-a-server#what-a-missing-method-looks-like). [#6792](https://github.com/CourtHive/competition-factory/pull/6792/commits/80935ae2f431b3a164751a94d4e5691df1711573).
- **The default `stampScope` is `'modified'`** (decided 2026-11-26; [#6779](https://github.com/CourtHive/competition-factory/pull/6779/commits/e50a5958ff), `e50a5958f`). The factory `{ version, timeStamp }` stamp goes on each drawDefinition a call modified, on its `factory` attribute, and on the tournament only when something outside its draws changed (or no draw can be named as the change). A score entry no longer stamps `tournament.factory`. A consumer that reads `tournament.factory` as "last write anywhere" must read the draw stamps too, or restore the 7.x behaviour with `engine.stampScope('tournament')` (process-wide). `engine.stampScope()` with no argument now returns to `'modified'`. Opt in during 7.x with `engine.stampScope('modified')`. A custom state provider needs the optional `cycleModifiedTopics` hook for draw-only stamping; without it the tournament is stamped as well.
- **A tieFormat for an event that is not TEAM is refused** with `INVALID_TIE_FORMAT`, and so is generating over one a
  7.x record stored there; `tools.removeNonTeamTieFormats` cleans such a record. See
  [Pass `tieFormat` for TEAM draws only](#pass-tieformat-for-team-draws-only) (#6672).
- **`addFlight` refuses a participant already in another flight** with `EXISTING_FLIGHT` (and `context.participantIds`) unless `force: true`. In 7.x it returns a `PARTICIPANT_IN_OTHER_FLIGHT` warning and still adds. With `force: true` it adds and warns as before. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/d449cfd873a93fe0d16cdc61c0e358909c2527a1).
- **`addPoint` no longer mutates the matchUp it is given.** Use its return value. A call that adds nothing returns an equal matchUp, not the same object. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/9d7f02d07b81b4eb6d8ca07390b666ce2b7dc477).
- **Generators no longer attach.** `generateLineUps` (`attach`), `generateFlightProfile` (`attachFlightProfile`), `drawMatic` (`updateParticipantRatings`), `generateDrawTypeAndModifyDrawDefinition` (`modifyOriginal`), `generateEventsFromTieFormat` (attaching unless `addEvents: false`) and `generateTournamentRecord` through an engine return what they generate. Call the matching attach mutation to store it.
  - **Collection events and generated tournaments.** (#6801) Call `generateEventsFromTieFormat({ tieFormat, addEntriesFromTeams: true })`, check the result, then pass its `events` to `addGeneratedEvents({ events })` to store the whole batch. Remove `addEvents` from previews. `tournamentEngine.generateTournamentRecord` now returns a fresh tournament even when a tournament is loaded. Use `modifyTournamentRecord` to extend the current tournament. Fixture setup can still use `mocksEngine.generateTournamentRecord({ setState: true })`.
  - **Flight generation returns a preview.** (#6802) Pass its `flightProfile` to `attachFlightProfile({ eventId, flightProfile, deleteExisting })` to store or replace a profile. To extend a flighted event, generate with `appendFlights: true` and call `appendGeneratedFlights({ eventId, flights: newFlights })` with the generated batch. The writer checks that the entries are still available and the flight numbers still fit.
  - **Draw topology generation returns an owned draw.** (#6804) Remove `modifyOriginal`. Read `drawDefinition` from the generator result, or call `applyGeneratedDrawTopology({ drawId, structures, links, baseTopology })` with the returned topology and its source version. An intervening topology change requires a new preview. Other draw fields retain their stored values.
  - **Whole-draw line-ups (#6805).** Remove `attach` from `generateLineUps`, including `attach: false`. To store the returned draw defaults and missing doubles pairs, pass `lineUps` and `participantsToAdd` to `attachGeneratedLineUps` with the draw id. With an event id alone it stores the pairs. Use `applyLineUps` for an individual team match-up.
  - **DrawMatic ratings (#6806).** Remove `updateParticipantRatings`, including an explicit `false`, from `drawMatic` and `generateDrawMaticRound`. Each round may return a persistable `ratingChanges` batch. Store chosen batches in round order with `addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true })`. Pairings can be stored separately with `addAdHocMatchUps`.
- **Writes are native only.** (#6733) The `LEGACY` and `BRIDGE` schema write modes are removed. Records written by them are still read. The engine’s `schemaWriteMode` and `getSchemaWriteMode` and the global `setSchemaWriteMode` and `getSchemaWriteMode` return `METHOD_REMOVED`. The read-only engine inspection reports `native`.
- **Policies are written to the owning element’s `appliedPolicies` attribute.** (#6728) Attaching or removing a policy preserves the other policies on that element and removes its legacy `appliedPolicies` extension. Records that still hold the extension can be read and migrated.
- **The positional `matchUpStatusCodes` array is no longer written or accepted.** Reasons are submitted and stored keyed; see [status reason codes](#status-reason-codes-keyed-input-no-positional-array) and [records written before 8.0.0](#records-written-before-800).
- **Penalties refuse the old label spellings and the two misspelled type values** (the deprecated aliases of `EQUIPMENT_VIOLATION` and `FAILURE_TO_SIGN_IN`) with `INVALID_VALUES`; `context.code` names the code to store. Store `PenaltyTypeEnum` codes. The two misspelled values leave `penaltyConstants`, `PenaltyTypeEnum` and the schema. A record that already holds a legacy value is still read as its code by `getTournamentPenalties`, and `migrateTournamentRecord` rewrites it. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/e4e9a64a0e61b81c84da3486f11cf6293405296d).
- **Date helpers need the instant.** (#6790) Twelve exported helpers lose their implicit "now"; a clock is an input. Pass the
  instant they work from: inside an app, the competition clock (`tools.competitionNow()`); in a test or a replay, a
  fixed `Date` or ISO string. Called through an engine, nothing changes: the engine passes the instant it captured for
  the call.
  - **Nine date helpers throw a `RangeError`** naming the helper ("timeToDate: asOf is required …") when the instant is missing (`undefined`, `null`, `''`) or unreadable (an invalid `Date`, `NaN`, a string
    that is not a date). In 7.x each read the clock. They are `tools.dateTime.getUTCdateString(date)`,
    `timeUTC(date)`, `offsetDate(date)`, `offsetTime(date)` and `timeToDate(time, date)`;
    `tools.plainDate.weekdays(date, firstDayOfWeek?)` and `isDateInPast(dateString, asOf)`;
    `tools.generateTimeCode(index, asOf)`; and `tools.timeZone.getTimeZoneOffsetMinutes(zone, date)`.
    [70bc8c9e65](https://github.com/CourtHive/competition-factory/pull/6790/commits/70bc8c9e65b6fcf36f2cc570f6725dea1e824964)
  - **The three publishing checks withhold where an embargo exists** and never throw (they answer yes or no, and an
    error object is truthy). When `asOf` is missing or unreadable, an embargo counts as still in force:
    `tools.publishing.isEmbargoed(detail, asOf)` returns `true` for a detail with an embargo and `false` for one
    without, `isVisiblyPublished(detail, asOf)` follows (`false` when embargoed, `true` when published without an
    embargo), and `getRoundVisibilityState(structureDetail, matchUps, asOf)` marks each round that has an embargo
    `embargoed`. In 7.x each fell back to the competition clock.
    [e2bed4d011](https://github.com/CourtHive/competition-factory/pull/6790/commits/e2bed4d011df42e48c587cd2b47f4b94e3047ece)
- **A policy can require every MAIN position to be assigned before scoring; the default does not.** (#6717) `requireAllPositionsAssigned` set under `scoring.stage[stage].stageSequence[n]` was never read in 7.x and now is: under a policy that sets it `true` for MAIN stage sequence 1, as the catalogue's `POLICY_SCORING_USTA` does, a MAIN matchUp is not `readyToScore` and `matchUpActions` does not offer `SCORE`, `EXIT` or `CLEAR_SCORE` for it until every position holds a participant, a BYE or a qualifier. `POLICY_SCORING_DEFAULT` now sets that flag `false`, so a draw still being positioned can be scored by default, as in 7.x. The top-level `requireAllPositionsAssigned` is unchanged.
- **A swap or hand placement that would contradict the draw is refused** with `CONTRADICTORY_POSITION_ACTION`. `context.mustClear` names what to clear first, and `context.reservedFor` names the matchUps a seat is still owed to. See [Contradictory position swaps](#contradictory-position-swaps) and [Seats a pending result still owes](#seats-a-pending-result-still-owes).
- **An exit to an empty side waits for the opponent.** (#6814) A WALKOVER or DEFAULTED carried into a consolation
  matchUp, produced there by a double exit, or recorded by a director while the other side is still empty no longer
  decides the matchUp. It is stored with its `matchUpStatus` and its `sideExitProvenance` but no `winningSide`, and
  no participant advances from it. When a participant arrives on the empty side, the matchUp is decided for them, they advance,
  and the exiting participant goes on over the loser link carrying the exit. If that participant brings an exit of
  their own, the two exits converge into a double exit. In 7.x the empty side was awarded the matchUp at once and the
  carrier was sent on immediately.
  - A consumer that read `winningSide` to show who won such a matchUp sees none until the opponent arrives; the
    exiting side is the one whose `sideExitProvenance` entry records the exit (or, for a director's exit, the side
    that holds a participant).
  - A director's exit to an empty side no longer sends the exiting participant over the loser link; they go when the
    opponent arrives.
  - `getDrawInconsistencies` reports `WINNING_SIDE_WITHOUT_PARTICIPANT` for an exit too: a stored record written by
    7.x with an exit awarded to an empty side is reported until the exit is cleared and entered again.
  - On such a 7.x record, a participant who arrives on the awarded side carrying an exit of their own converges with
    the exit standing there, as above. If a result was recorded below the award, the convergence would take it back,
    so the write returns `ERR_INCOMPATIBLE_MATCHUP_STATUS` and changes nothing. 7.x carried the arriving participant
    past the decided matchUp instead. Migrating the record's exit receipts does not change this. Clear the results
    recorded below the award, then enter the exit.
  - A walkover or default that 7.x carried past such a matchUp into its winner matchUp is withdrawn there when its
    origin is re-entered as a played result, as in 7.x (#6828). If the carry's receipt is still keyed by side number,
    the write is refused with `ERR_INVALID_VALUES` as unmigrated, like any write that would change a matchUp holding
    such a receipt. A write with `force: true` does not read that receipt, so the carry stays as a recorded result.

<!-- part: options -->

### Removed options, constants and fields

- **The second-backend hook is no longer exported** (#6796). Four `globalState` members are removed, from the
  CommonJS and ESM bundles and from every declaration file:
  - `globalState.setFactoryBackend`;
  - `globalState.getFactoryBackend`;
  - the `FactoryBackend` type;
  - the `FactoryBackendCall` type.

  They existed for the repository's own test harness, which runs the suite against a second implementation of the
  engine's methods. Nothing replaces them in the package: remove any call or type reference. The hook is now internal,
  and the protocol a second implementation speaks is versioned; an implementation written against 7.x must state that
  version before 8.0.0's harness will run it (see [A Second Backend](/docs/testing/second-backend)).

- `scheduleCompletedMatchUps` on `scheduleProfileRounds`, `scheduleProfileGrid`, `proAutoSchedule` and mocks `generateTournamentRecord`; and the ignored `pro` and `useGarman` params on `scheduleProfileRounds`. The manual schedule-write methods keep their own correction flag. Mocks `generateTournamentRecord` refuses the removed key with `INVALID_VALUES`. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/3db86834b8433ac24bf5847b7c0d98b2ea0b8557).
- `availabilityConstants` (use `dayStateConstants`; [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/62a0b7153470f66774e96ea227000d328ba6d0c0)), `SCHEDULE_METHOD`, the `restrictAdHocRoundParticipants` option, `getTournamentInfo`'s `eventInfo`, the `EntryFee` alias, and the long-deprecated `getNotices` / `notices`.
- `POLICY_TYPE_DISPLAY` and the `display` policy slot are removed. Store client display settings in the `DISPLAY` extension (`extensionConstants.DISPLAY`) on the tournament, event or draw (#6727).
- `POLICY_PRINT_DEFAULT` and its `fixtures.policies` export. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/33b45e0f58314b9b658ab905a4e0a8253d7e23ad).
- `ScoringEngine.markHardBoundary`, `SetScore.hardBoundaries` and `Point.hardBoundary`. A stored set that still carries `hardBoundaries` is read, and the next recorded action discards it. [#6780](https://github.com/CourtHive/competition-factory/pull/6780/commits/114b7229467fa89992eff2d27a91a8d2574e395a).
- The competitionFormat fixtures' `label` fields.
- `todsAvailabilityToBlocks` and `dateAvailabilityToBlocks` were removed from every route with no replacement (#6711, `c3384691a9`). Callers who need the conversion must build the blocks directly. Both names return `ERR_METHOD_REMOVED` on engines, including bare engines where named dispatch previously returned `ERR_NOT_FOUND_METHOD`. The availability types `TodsDateAvailability`, `TodsVenue` and `TodsCourt` are now `VenueDateAvailability`, `AvailabilityVenue` and `AvailabilityCourt`.
