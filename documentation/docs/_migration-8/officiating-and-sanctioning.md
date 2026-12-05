<!-- part: officiatingGovernor -->

<!-- end generated governor table -->

#### officiatingGovernor

- Move `queryOfficialRecord` and `validateOfficiatingStatusTransition` to `tools.officiating` with the same parameter objects. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)

<!-- part: sanctioningGovernor -->

<!-- end generated governor table -->

#### sanctioningGovernor

- Move `querySanctioningRecord` and `validateStatusTransition` to `tools.sanctioning` with the same parameter objects. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Give each event proposal an `eventType` of `SINGLES`, `DOUBLES`, `TEAM` or `HYBRID`: `createSanctioningRecord`, `addEventProposal` and `updateEventProposal` refuse any other value with `INVALID_EVENT_TYPE`, and `activateFromSanctioning` refuses a proposal amended to one, leaving the record unchanged, where 7.x stored the value and activated it into the event. [#6887](https://github.com/CourtHive/competition-factory/pull/6887)
