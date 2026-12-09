<!-- part: officiatingGovernor -->

<!-- end generated governor table -->

#### officiatingGovernor

- Move `queryOfficialRecord` and `validateOfficiatingStatusTransition` to `tools.officiating` with the same parameter objects. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)

<!-- part: sanctioningGovernor -->

<!-- end generated governor table -->

#### sanctioningGovernor

- Move `querySanctioningRecord` and `validateStatusTransition` to `tools.sanctioning` with the same parameter objects. [#6774](https://github.com/CourtHive/competition-factory/pull/6774)
- Give each event proposal an `eventType` of `SINGLES`, `DOUBLES`, `TEAM` or `HYBRID`: `createSanctioningRecord`, `addEventProposal` and `updateEventProposal` refuse any other value with `INVALID_EVENT_TYPE`, and `activateFromSanctioning` refuses a proposal amended to one, leaving the record unchanged, where 7.x stored the value and activated it into the event. [#6887](https://github.com/CourtHive/competition-factory/pull/6887)
- Handle `proposeAmendment` and `reviewAmendment` refusing an amendment that would leave an event proposal no event writer accepts: an `eventType` outside `SINGLES`, `DOUBLES`, `TEAM` and `HYBRID` (`INVALID_EVENT_TYPE`), a tieFormat on a proposal that is not `TEAM` (`INVALID_TIE_FORMAT`), or a category type, `eventOtherIds` list or `events` value no event can take (`INVALID_VALUES`). `proposeAmendment` stores nothing, whether the amendment would be auto-approved or wait for review; a refused approval writes nothing and leaves the amendment `PROPOSED`, so it can still be rejected. 7.x stored and applied such an amendment, leaving a record `activateFromSanctioning` refuses. [#7023](https://github.com/CourtHive/competition-factory/pull/7023) (`1f73e2a08`)
