<!-- part: officiatingGovernor -->

<!-- end generated governor table -->

#### officiatingGovernor

- Factory 8.0 moves `officiatingGovernor.queryOfficialRecord({ officialRecord })` to `tools.officiating.queryOfficialRecord({ officialRecord })` for reading a supplied official record. [#6774](https://github.com/CourtHive/competition-factory/pull/6774) · [Officiating and sanctioning changes](https://github.com/CourtHive/competition-factory/commit/8b111eec27305cf8d2b6835d5527ef41fca6d059).

- Replace `officiatingGovernor.validateOfficiatingStatusTransition` with `tools.officiating.validateOfficiatingStatusTransition`. Pass the same `entityType`, `fromStatus` and `toStatus` in the parameter object.

<!-- part: sanctioningGovernor -->

<!-- end generated governor table -->

#### sanctioningGovernor

- Replace `sanctioningGovernor.querySanctioningRecord({ sanctioningRecord })` with `tools.sanctioning.querySanctioningRecord({ sanctioningRecord })`. It returns the supplied record as a copy.

- Replace `sanctioningGovernor.validateStatusTransition` with `tools.sanctioning.validateStatusTransition`. Pass the same `fromStatus` and `toStatus` values to check a proposed sanctioning transition.
