<!-- part: overview -->

## Other 8.0.0 changes

Each change below is planned for 8.0.0 and announced in 7.x; one marked _proposed_ still awaits its final decision. The 8.0.0 release notes repeat this list with links.

From 7.49.0, the published type declarations carry a `@deprecated` tag, which an editor
shows as a strike-through with its message, on:

- each method leaving the engines and governors, and each positional governor function moving to `tools` or
  `availability`: on the governor member (`drawsGovernor.addGoesTo`, `drawsGovernor.query.addGoesTo`,
  `governors.drawsGovernor.addGoesTo` and the `tods-competition-factory/governors` subpath) and on the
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

- _Proposed:_ **the default `stampScope` becomes `'modified'`.** The factory `{ version, timeStamp }` stamp goes on each drawDefinition a call modified, and on the tournament only when something outside its draws changed. A consumer that reads `tournament.factory` as "last write anywhere" must read the draw stamps. Opt in during 7.x with `engine.stampScope('modified')`. A custom state provider uses the optional `cycleModifiedTopics` hook.
- **A tieFormat for an event that is not TEAM is refused** with `INVALID_TIE_FORMAT`, and so is generating over one a
  7.x record stored there; `tools.removeNonTeamTieFormats` cleans such a record. See
  [Pass `tieFormat` for TEAM draws only](#pass-tieformat-for-team-draws-only) (#6672).
- **`addFlight` refuses a participant already in another flight** with `EXISTING_FLIGHT` (and `context.participantIds`) unless `force: true`. In 7.x it returns a `PARTICIPANT_IN_OTHER_FLIGHT` warning and still adds. With `force: true` it adds and warns as before. [addFlight refusal](https://github.com/CourtHive/competition-factory/commit/825e8842a2c55ec4b60902e2c235e78f0f09ed71).
- **`addPoint` no longer mutates the matchUp it is given.** Use its return value. A call that adds nothing returns an equal matchUp, not the same object. [addPoint contract](https://github.com/CourtHive/competition-factory/commit/32aa18c2c1c3120754ba8b15a93c79563d0e5fdd).
- **Generators no longer attach.** `generateLineUps` (`attach`), `generateFlightProfile` (`attachFlightProfile`), `drawMatic` (`updateParticipantRatings`), `generateDrawTypeAndModifyDrawDefinition` (`modifyOriginal`), `generateEventsFromTieFormat` (attaching unless `addEvents: false`) and `generateTournamentRecord` through an engine return what they generate. Call the matching attach mutation to store it.
- **Writes are native only.** (#6733) The `LEGACY` and `BRIDGE` schema write modes are removed. Records written by them are still read. The engine’s `schemaWriteMode` and `getSchemaWriteMode` and the global `setSchemaWriteMode` and `getSchemaWriteMode` return `METHOD_REMOVED`. The read-only engine inspection reports `native`.
- **Policies are written to the owning element’s `appliedPolicies` attribute.** (#6728) Attaching or removing a policy preserves the other policies on that element and removes its legacy `appliedPolicies` extension. Records that still hold the extension can be read and migrated.
- **The positional `matchUpStatusCodes` array is no longer written or accepted.** Reasons are submitted and stored keyed; see [status reason codes](#status-reason-codes-keyed-input-no-positional-array) and [records written before 8.0.0](#records-written-before-800).
- **Penalties refuse the old label spellings and the two misspelled type values** (the deprecated aliases of `EQUIPMENT_VIOLATION` and `FAILURE_TO_SIGN_IN`) with `INVALID_VALUES`; `context.code` names the code to store. Store `PenaltyTypeEnum` codes. The two misspelled values leave `penaltyConstants`, `PenaltyTypeEnum` and the schema. A record that already holds a legacy value is still read as its code by `getTournamentPenalties`, and `migrateTournamentRecord` rewrites it. [Penalty type refusal](https://github.com/CourtHive/competition-factory/commit/047a47a7534e3dc7a52523ef7a90cbde87955060).
- **Date helpers need the instant.** Exported date helpers lose their implicit "now" in 8.0.0. In 7.x, pass a Date or ISO date string as the second argument to `tools.plainDate.isDateInPast(dateString, asOf)` and `tools.generateTimeCode(index, asOf)`. When omitted, both still read the call clock.
- **`asOf` is required** on `tools.publishing` (`isEmbargoed`, `isVisiblyPublished`, `getRoundVisibilityState`).
- **A policy can require every MAIN position to be assigned before scoring; the default does not.** (#6717) `requireAllPositionsAssigned` set under `scoring.stage[stage].stageSequence[n]` was never read in 7.x and now is: under a policy that sets it `true` for MAIN stage sequence 1, as the catalogue's `POLICY_SCORING_USTA` does, a MAIN matchUp is not `readyToScore` and `matchUpActions` does not offer `SCORE`, `EXIT` or `CLEAR_SCORE` for it until every position holds a participant, a BYE or a qualifier. `POLICY_SCORING_DEFAULT` now sets that flag `false`, so a draw still being positioned can be scored by default, as in 7.x. The top-level `requireAllPositionsAssigned` is unchanged.
- **A swap or hand placement that would contradict the draw is refused** with `CONTRADICTORY_POSITION_ACTION`. `context.mustClear` names what to clear first, and `context.reservedFor` names the matchUps a seat is still owed to. See [Contradictory position swaps](#contradictory-position-swaps) and [Seats a pending result still owes](#seats-a-pending-result-still-owes).

<!-- part: options -->

### Removed options, constants and fields

- `scheduleCompletedMatchUps` on `scheduleProfileRounds`, `scheduleProfileGrid`, `proAutoSchedule` and mocks `generateTournamentRecord`; and the ignored `pro` and `useGarman` params on `scheduleProfileRounds`. The manual schedule-write methods keep their own correction flag. Mocks `generateTournamentRecord` refuses the removed key with `INVALID_VALUES`. [Scheduling options](https://github.com/CourtHive/competition-factory/commit/50b4d0eba2f2ce4bb49f2c2f6b54397d44e92ec6).
- `availabilityConstants` (use `dayStateConstants`; [alias removal](https://github.com/CourtHive/competition-factory/commit/c34ab89a279f17f150ce490ffbdc7c3eb3f6f1be)), `SCHEDULE_METHOD`, the `restrictAdHocRoundParticipants` option, `getTournamentInfo`'s `eventInfo`, the `EntryFee` alias, and the long-deprecated `getNotices` / `notices`.
- `POLICY_TYPE_DISPLAY` and the `display` policy slot are removed. Store client display settings in the `DISPLAY` extension (`extensionConstants.DISPLAY`) on the tournament, event or draw (#6727).
- `POLICY_PRINT_DEFAULT` and its `fixtures.policies` export. [Fixture removal](https://github.com/CourtHive/competition-factory/commit/d30e31c106ad3812342f8c5ccf7aebd270b92b00).
- `ScoringEngine.markHardBoundary`, `SetScore.hardBoundaries` and `Point.hardBoundary`. A stored set that still carries `hardBoundaries` is read, and the next recorded action discards it. [Hard boundary removal](https://github.com/CourtHive/competition-factory/commit/8ef41a2273ed988d6d116da519ff1cb146c4e3cf).
- The competitionFormat fixtures' `label` fields.
- `todsAvailabilityToBlocks` and `dateAvailabilityToBlocks` were removed from every route with no replacement (#6711, `c3384691a9`). Callers who need the conversion must build the blocks directly. Both names return `ERR_METHOD_REMOVED` on engines, including bare engines where named dispatch previously returned `ERR_NOT_FOUND_METHOD`. The availability types `TodsDateAvailability`, `TodsVenue` and `TodsCourt` are now `VenueDateAvailability`, `AvailabilityVenue` and `AvailabilityCourt`.
