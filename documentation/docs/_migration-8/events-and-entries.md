<!-- part: entriesGovernor -->

<!-- end generated governor table -->

#### Entry routes retired in 8.0.0

- Move `getEntryFeeRange(fees)`, `isIndeterminateFee(resolvedFee)` and `resolveEntryFee(fee)` to `tools.entries` with their positional arguments. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)

#### Category rating enforcement

- Expect `addEventEntries({ enforceCategory: true })` to judge an object rating (`{ wtnRating: 8 }`) as it judges the same number, read through the rating type's accessor (`wtnRating` for WTN): a participant whose object rating is outside the category's `ratingMin`/`ratingMax`, or from which no number can be read, is refused with `INVALID_PARTICIPANT_IDS`, where 7.x admitted them. A rating of `0` is read as a rating, no longer as a missing one. [#7012](https://github.com/CourtHive/competition-factory/pull/7012) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

<!-- part: eventGovernor -->

<!-- end generated governor table -->

#### Event routes retired in 8.0.0

- Remove `getEventCompleteness`, `removeScaleValues` and `validateCategory` governor calls. [#6775](https://github.com/CourtHive/competition-factory/pull/6775)
- Expect `deleteDrawDefinitions` to remove a deleted draw from the published draws and draw display settings under every publish status key, not only `PUBLIC`. [#6995](https://github.com/CourtHive/competition-factory/pull/6995) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

##### Generated events and flights

- Omit `addEvents` from `generateEventsFromTieFormat` even when false. [#6801](https://github.com/CourtHive/competition-factory/pull/6801)
- To store populated events together, generate with `addEntriesFromTeams: true` and pass the returned batch to `addGeneratedEvents({ events })`. [#6801](https://github.com/CourtHive/competition-factory/pull/6801)
- Pass `generateEventsFromTieFormat` a tie format without collectionIds, such as `resolveTieFormat(name)` returns: it mints the missing ids on a copy before validating, where 7.x refused it with `INVALID_VALUES` ([migration 7.0.0 §8](./migration-7.0.0.md#8-validatetieformat-enforces-collectionid-by-default)). The generated events carry no collectionIds, so `uuids` still feeds only eventIds; `validateTieFormat` itself still requires collectionIds. [#7011](https://github.com/CourtHive/competition-factory/pull/7011) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
- Replace `tournamentEngine.generateTournamentRecord` with `modifyTournamentRecord` when extending a loaded tournament. [#6801](https://github.com/CourtHive/competition-factory/pull/6801)
- Use `mocksEngine.generateTournamentRecord({ setState: true })` to load a generated fixture. [#6801](https://github.com/CourtHive/competition-factory/pull/6801)
- Give `mocksEngine` event and draw profiles a gender from the gender vocabulary (`MALE`, `FEMALE`, `MIXED`, `ANY` or their codes): any other value, including `OTHER`, is refused with `INVALID_VALUES` and `context: { gender }`. It was silently counted under its own key or copied onto default TEAM collections. [#6947](https://github.com/CourtHive/competition-factory/pull/6947)
- Omit `attachFlightProfile` from `generateFlightProfile` even when false. [#6802](https://github.com/CourtHive/competition-factory/pull/6802)
- Store or replace a generated flight profile with `attachFlightProfile({ eventId, flightProfile, deleteExisting })`. [#6802](https://github.com/CourtHive/competition-factory/pull/6802)
- To extend a profile, generate with `appendFlights: true` and pass the returned `newFlights` to `appendGeneratedFlights({ eventId, flights: newFlights })`. [#6802](https://github.com/CourtHive/competition-factory/pull/6802)
- Handle `EXISTING_FLIGHT` from `addFlight` or pass `force: true` to place a participant in an additional flight. [#6780](https://github.com/CourtHive/competition-factory/pull/6780)
- Pass `generateFlightProfile` one `uuids` entry per flight, or omit `uuids`: a supplied pool shorter than `flightsCount` (an empty one included) is refused with `INSUFFICIENT_UUIDS`. The missing drawIds were silently minted. [#6994](https://github.com/CourtHive/competition-factory/pull/6994) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)

##### Event types

- Pass `modifyEvent` an `eventUpdates.eventOtherIds` array (or `null` to clear), `addEvent` an `event.eventOtherIds` array, and a sanctioning `EventProposal` an `eventOtherIds` array (on `createSanctioningRecord`, `addEventProposal` and `updateEventProposal`), whose entries each carry an `organisationId` and of which at most one carries `isOrigin`. Expect `INVALID_VALUES` for a non-array or a second `isOrigin` entry and `MISSING_VALUE` for an entry with no `organisationId`, writing nothing; `activateFromSanctioning` refuses a proposal stored before 8.0.0 with such an array the same way, building no record and leaving the sanctioning record `APPROVED`. 7.x stored the array as given. [#6992](https://github.com/CourtHive/competition-factory/pull/6992) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
- Pass `addEvent` an `eventType` of `SINGLES`, `DOUBLES`, `TEAM` or `HYBRID`, or omit it for the `SINGLES` default: any other value is refused with `INVALID_EVENT_TYPE`, writing nothing and sending no notices, where 7.x stored the value and reported success. [#6887](https://github.com/CourtHive/competition-factory/pull/6887)
- Give `addEvent` (and `mocksEngine` event and draw profiles) a `surfaceCategory` from `SurfaceCategoryEnum` and an `eventLevel` from `TournamentLevelEnum`, or omit them. Any other value is refused with `INVALID_VALUES` (7.x stored it as given). [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`f12300607`) (`275880eea`)
- Write a category's `type` as `AGE`, `RATING` or `BOTH`, or omit it: `CategoryEnum` (and the schema) drops `LEVEL` for `RATING`, so replace `LEVEL` with `RATING`. Every writer of a category refuses any other type with `INVALID_VALUES`: `addEvent`, `modifyEvent`, `setTournamentCategories`, a saved collection definition's category, and the sanctioning event proposals (`createSanctioningRecord`, `addEventProposal`, `updateEventProposal`); 7.x stored it as given. [#6983](https://github.com/CourtHive/competition-factory/pull/6983)
