<!-- part: publishingGovernor -->

<!-- end generated governor table -->

#### publishingGovernor

- Move `isEmbargoed` and `getRoundVisibilityState` to `tools.publishing` with their positional arguments. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Replace `isVisiblyPublished` with `tools.publishing.isVisiblyPublished`. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Replace `isTournamentPublished(record)` with a `getPublishState` query and read `publishState.tournament.status.published`. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Remove `isTournamentVisible` calls. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Pass an explicit `asOf` to all three `tools.publishing` visibility checks to avoid withholding embargoed details when the instant is missing or invalid. [#6790](https://github.com/CourtHive/competition-factory/pull/6790)
- Read `getPublishState`'s `publishedSeeding.seedingScaleNames` as a map (`{}` when none are named), not a list; a list passed to `publishEventSeeding` is stored keyed by the names. [#6891](https://github.com/CourtHive/competition-factory/pull/6891)
- Pass `publishTournamentInfo` an `embargo` with a timezone indicator (`Z` or `±HH:MM`); a bare local datetime is refused, and any invalid embargo is refused with `INVALID_EMBARGO` rather than `INVALID_VALUES`. Omit `embargo` for none: an empty string is now refused with `INVALID_EMBARGO` by `publishEvent`, `publishOrderOfPlay`, `publishParticipants` and `publishTournamentInfo`, where the first three ignored it and published immediately. [#6991](https://github.com/CourtHive/competition-factory/pull/6991) via [#7015](https://github.com/CourtHive/competition-factory/pull/7015)
