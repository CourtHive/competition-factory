<!-- part: publishingGovernor -->

<!-- end generated governor table -->

#### publishingGovernor

- Move `isEmbargoed` and `getRoundVisibilityState` to `tools.publishing` with their positional arguments. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Replace `isVisiblyPublished` with `tools.publishing.isVisiblyPublished`. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Replace `isTournamentPublished(record)` with a `getPublishState` query and read `publishState.tournament.status.published`. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Remove `isTournamentVisible` calls. [#6759](https://github.com/CourtHive/competition-factory/pull/6759)
- Pass an explicit `asOf` to all three `tools.publishing` visibility checks to avoid withholding embargoed details when the instant is missing or invalid. [#6790](https://github.com/CourtHive/competition-factory/pull/6790)
