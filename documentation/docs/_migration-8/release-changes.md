<!-- part: overview -->

## Other 8.0.0 changes

- Check the published 7.x declarations for `@deprecated` messages that point to replacement APIs. [#6622](https://github.com/CourtHive/competition-factory/pull/6622)

<!-- part: behaviour -->

### Behaviour changes

- Pass the reference instant to `getUTCdateString`, `timeUTC`, `offsetDate`, `offsetTime` and `timeToDate(time, date)` in `tools.dateTime`. [#6790](https://github.com/CourtHive/competition-factory/pull/6790)
- Supply the date or `asOf` to `tools.plainDate.weekdays`, `tools.plainDate.isDateInPast`, `tools.generateTimeCode` and `tools.timeZone.getTimeZoneOffsetMinutes`. [#6790](https://github.com/CourtHive/competition-factory/pull/6790)
- Submit canonical `PenaltyTypeEnum` codes such as `EQUIPMENT_VIOLATION` and `FAILURE_TO_SIGN_IN`, using `context.code` to correct rejected legacy spellings. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Expect a WALKOVER or DEFAULTED to an empty side to wait for its opponent: it is stored with no `winningSide`, nothing advances until a participant arrives, and an arriving exit converges with it into a double exit. [#6814](https://github.com/CourtHive/competition-factory/pull/6814)
- Expect one exception: a WALKOVER or DEFAULTED a director records against the participant present, awarding a seat held for a qualifier not yet placed, is stored with that `winningSide`, with or without `propagateExitStatus`. Nobody advances until the qualifier is placed, then the qualifier takes the walkover and advances. [#6814](https://github.com/CourtHive/competition-factory/pull/6814) [#6873](https://github.com/CourtHive/competition-factory/pull/6873)
- Identify the exiting side of a pending exit from its `sideExitProvenance` entry, not `winningSide`. [#6814](https://github.com/CourtHive/competition-factory/pull/6814)
- Clear and re-enter a 7.x exit awarded to an empty side, which `getDrawInconsistencies` reports as `WINNING_SIDE_WITHOUT_PARTICIPANT`. [#6814](https://github.com/CourtHive/competition-factory/pull/6814)
- On a 7.x record with an exit awarded to an empty side and results recorded below it, expect an arriving exit to be refused with `ERR_INCOMPATIBLE_MATCHUP_STATUS` and nothing written; migrating receipts does not change this. Clear the results below the award, then enter the exit. [#6814](https://github.com/CourtHive/competition-factory/pull/6814) [#6828](https://github.com/CourtHive/competition-factory/pull/6828)
- Expect a walkover or default that 7.x carried past such a matchUp to be withdrawn when its origin is re-entered as played; with a side-keyed receipt the write is refused as unmigrated, and with `force: true` the carry stays. [#6828](https://github.com/CourtHive/competition-factory/pull/6828)
- Expect `removeMatchUpSideParticipant` to refuse with `CANNOT_REMOVE_PARTICIPANTS`, writing nothing, while the AD_HOC matchUp holds a result (a `winningSide`, a score or a completed status) and when the side holds no participant; clear the result first. `REMOVE_PARTICIPANT` is no longer offered on a matchUp with a `winningSide`. [#6844](https://github.com/CourtHive/competition-factory/pull/6844)
- Expect a seat whose participant has a `WALKOVER` or `DEFAULTED` recorded at that matchUp to be active, even before their opponent arrives: an alternate, lucky loser or qualifier cannot replace them there (`ERR_ACTIVE_DRAW_POSITION`), and `positionActions` does not offer it. To replace them, clear the exit first. [#6849](https://github.com/CourtHive/competition-factory/pull/6849)
- Expect a `WALKOVER` or `DEFAULTED` recorded before the opponent arrived to keep holding the result that sent its participant there once the opponent has taken it, as when the exit is entered with both opponents present: changing that result's winner is refused with `ERR_UNCHANGED_CANNOT_CHANGE_WINNING_SIDE` (7.x accepted it or refused `ERR_EXISTING_POSITION_ASSIGNMENT`), clearing it is refused with `ERR_INCOMPATIBLE_MATCHUP_STATUS`, nothing is written, and `matchUpActions` does not offer `CLEAR_SCORE` there. The result that sent the opponent who took it is held the same way. Clear the exit first. [#6860](https://github.com/CourtHive/competition-factory/pull/6860) [#6859](https://github.com/CourtHive/competition-factory/pull/6859)
- Expect a qualifying result to be held by its qualifier's result in the main draw: once the qualifier has a result in MAIN, clearing or changing the qualifying result is refused with `ERR_INCOMPATIBLE_MATCHUP_STATUS`, nothing is written, and `matchUpActions` does not offer `CLEAR_SCORE` there, where 7.x accepted it and left the qualifier in MAIN with no qualifying result. Clear the MAIN result first. [#6870](https://github.com/CourtHive/competition-factory/pull/6870)
- Expect `positionActions` to offer `REMOVE_SEED` only at a seat whose participant holds a seed assignment in that structure. It is not offered for an unseeded participant, an empty seat or a qualifier placeholder, including through `activePositionOverrides`; `removeSeededParticipant` refuses those with `NOT_FOUND`, as in 7.x. [#6868](https://github.com/CourtHive/competition-factory/pull/6868)
- Expect `getStructureInconsistencies` and `getDrawInconsistencies` not to report `STALLED_POSITION` for a participant waiting on an unfilled main-draw position, such as an unplaced qualifier or a vacated seat; such a draw is `valid`. [#6846](https://github.com/CourtHive/competition-factory/pull/6846)
- Expect `getStructureInconsistencies` and `getDrawInconsistencies` not to report `STALLED_POSITION` for a participant waiting on the winner of an exit awarded to an unplaced qualifier's seat, or on a first-round position of a DOUBLE_ELIMINATION main structure that a director fills; such a draw is `valid`. [#6863](https://github.com/CourtHive/competition-factory/pull/6863)
- Implement `getPayloads` on a custom state provider; a 7.x provider adds `getPayloads: getNotices`. `setStateProvider` refuses a provider without it and names each missing member, and `GetNoticesArgs` is renamed `GetPayloadsArgs`. [#6826](https://github.com/CourtHive/competition-factory/pull/6826)

<!-- part: options -->

### Removed options, constants and fields

- Remove references to `globalState.setFactoryBackend`, `globalState.getFactoryBackend`, `FactoryBackend` and `FactoryBackendCall`. [#6796](https://github.com/CourtHive/competition-factory/pull/6796)
- Replace `SCHEDULE_METHOD` with `SCORE_METHOD`. [#6560](https://github.com/CourtHive/competition-factory/pull/6560) [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Omit `restrictAdHocRoundParticipants` from draw options. [#6560](https://github.com/CourtHive/competition-factory/pull/6560) [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Read event information from `getTournamentInfo().tournamentInfo.eventInfo`. [#6560](https://github.com/CourtHive/competition-factory/pull/6560) [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Replace the `EntryFee` type alias with `RegistrationEntryFee`. [#6560](https://github.com/CourtHive/competition-factory/pull/6560) [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Read `availablePlayoffProfiles` instead of `availablePlayoffRounds` from `getAvailablePlayoffProfiles` called without a `structureId`. [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Remove references to `UNSUPPORTED_IN_LEGACY_MODE`; writes are native only, so nothing returns it. [#6816](https://github.com/CourtHive/competition-factory/pull/6816)
- Remove calls to `globalState.writeNativeEnabled` and `globalState.writeLegacyEnabled` and reads of `inspect().schemaWriteMode`; writes are native only. [#6836](https://github.com/CourtHive/competition-factory/pull/6836)
- Replace `getNotices` with `getPayloads` and `CallListenerArgs.notices` with `payloads`. [#6560](https://github.com/CourtHive/competition-factory/pull/6560) [#6816](https://github.com/CourtHive/competition-factory/pull/6816) [#6826](https://github.com/CourtHive/competition-factory/pull/6826)
- Move display settings from `POLICY_TYPE_DISPLAY` or the `display` policy slot to a `DISPLAY` extension on the tournament, event or draw. [#6727](https://github.com/CourtHive/competition-factory/pull/6727)
- Remove `POLICY_PRINT_DEFAULT` from policy imports and fixture lookups. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Supply display labels for competition-format fixture penalties and point results in the application. [#6559](https://github.com/CourtHive/competition-factory/pull/6559)
- Replace `tournamentEngineUntyped` and `competitionEngineUntyped`, which 8.0.0 removes, with the typed `tournamentEngine` and `competitionEngine`; to keep the open shape, type a local as `FactoryEngine`, which stays. [#6708](https://github.com/CourtHive/competition-factory/pull/6708) [#6825](https://github.com/CourtHive/competition-factory/pull/6825)
