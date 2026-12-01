<!-- part: team -->

### Pass `tieFormat` for TEAM draws only

A tieFormat describes the lines of a TEAM tie. In 7.x a `tieFormat`, `tieFormatName`, `tieFormatId` or `tieFormats`
supplied for an event or draw that is not TEAM (SINGLES, DOUBLES or HYBRID) was accepted:

- `addEvent` and the mocks profiles stored it on the event.
- `generateDrawDefinition` ignored a `tieFormatName`. A `tieFormat` object beside a `matchUpFormat` was kept and the
  `matchUpFormat` was not: the draw definition stored the `tieFormat` and its SINGLES or DOUBLES matchUps were generated
  with tie matchUps. Without a `matchUpFormat` the `tieFormat` was dropped, and the draw took the event's
  `matchUpFormat` or the standard format.

In 8.0.0 each of these returns `INVALID_TIE_FORMAT` (`context.supplied` names the inputs) and changes nothing:
`addEvent`, `generateDrawDefinition`, `addDrawDefinition` (a draw that carries a tieFormat or tie matchUps), the
generators that take a `tieFormat` (`generateDrawTypeAndModifyDrawDefinition`, `generateVoluntaryConsolation`,
`generateQualifyingStructure`, `generateDrawStructuresAndLinks`), `setMatchUpFormat`, the mocks `drawProfiles` and
`eventProfiles`, and the sanctioning event proposals (`createSanctioningRecord`, `addEventProposal`,
`updateEventProposal`, `activateFromSanctioning`). `modifyEvent` returns `INVALID_EVENT_TYPE` for a change away from
TEAM while the event holds a tieFormat. The tieFormat governor's edits return `INVALID_TIE_FORMAT` for a non-TEAM event
or draw that holds one, which only a record written by 7.x can.

**A client that sends a `tieFormat` or `tieFormatName` with every event must stop sending it for events that are not
TEAM.** 8.0.0 refuses the call: send `tieFormat` only when the event and the draw are TEAM, and `matchUpFormat`
otherwise.

**Records written by 7.x.** A record can hold a tieFormat on a non-TEAM event, draw definition or structure. It reads
unchanged, but every draw and tie generator (`generateDrawDefinition`, AD_HOC rounds included, playoff, qualifying and
consolation structures) refuses to generate over it with `INVALID_TIE_FORMAT`, before writing anything;
`context.location` is `event`, `drawDefinition` or `structure`, with the `eventId`, `drawId` and `structureId` that find
it. The tieFormat governor's edits refuse it too. Clean such a record once, before loading it or before generating on
it:

```js
import { tools } from 'competition-factory';

const { tournamentRecord: cleaned, removed } = tools.removeNonTeamTieFormats({ tournamentRecord });
engine.setState(cleaned);
```

The helper removes `tieFormat` and `tieFormatId` from every non-TEAM event, draw definition and structure, and a
non-TEAM event's `tieFormats` list. It leaves TEAM events and their tie formats as they are, does not change matchUps,
and returns a copy: the record passed in is not changed. `removed` lists where each was.

<!-- part: ladderGovernor -->

#### ladderGovernor

| Old call                              | Replacement | Notes                                                                   |
| ------------------------------------- | ----------- | ----------------------------------------------------------------------- |
| `ladderGovernor.getLadderMovement`    | None        | See [its reference](/docs/implementation/records/getLadderMovement).    |
| `ladderGovernor.refreshLadderRatings` | None        | See [its reference](/docs/implementation/records/refreshLadderRatings). |

<!-- end generated governor table -->

#### ladderGovernor

- `ladderGovernor.getLadderMovement` has no public replacement. A tournament engine call to this ladder-policy query returns `ERR_METHOD_REMOVED` (#6774).

- `ladderGovernor.refreshLadderRatings` has no public replacement. An engine call to this bulk rating refresh returns `ERR_METHOD_REMOVED` and leaves the ratings untouched.

<!-- part: scheduleGovernor -->

#### scheduleGovernor

| Old call                                    | Replacement | Notes                                                                          |
| ------------------------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `scheduleGovernor.validateScheduleScenario` | None        | See [its reference](/docs/implementation/validation/validateScheduleScenario). |

<!-- end generated governor table -->

#### scheduleGovernor

- `scheduleGovernor.validateScheduleScenario` has no public replacement. The former standalone engine validation returns `ERR_METHOD_REMOVED`.

<!-- part: tieFormatGovernor -->

#### tieFormatGovernor

| Old call                                     | Replacement | Notes                                                                          |
| -------------------------------------------- | ----------- | ------------------------------------------------------------------------------ |
| `tieFormatGovernor.removeOrphanedTieFormats` | None        | See [its reference](/docs/implementation/validation/removeOrphanedTieFormats). |

<!-- end generated governor table -->

#### tieFormatGovernor

- `tieFormatGovernor.removeOrphanedTieFormats` has no public replacement. Remove calls to this cleanup route. Its engine stub returns `ERR_METHOD_REMOVED` without editing the record.

<!-- part: tournamentGovernor -->

#### tournamentGovernor

| Old call                                             | Replacement                                           | Notes                                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `tournamentGovernor.addNotes`                        | None                                                  | See [its reference](/docs/implementation/records/addNotes).                                                |
| `tournamentGovernor.getAllowedDrawTypes`             | None                                                  | See [its reference](/docs/implementation/records/getAllowedDrawTypes).                                     |
| `tournamentGovernor.getTournamentTimeItem`           | None                                                  | See [its reference](/docs/implementation/scheduling/getTournamentTimeItem).                                |
| `tournamentGovernor.query.cleanExpiredMutationLocks` | `tournamentGovernor.mutate.cleanExpiredMutationLocks` | The same params object. The engine method stays: `queryGovernor` keeps the name. Only this placement goes. |
| `tournamentGovernor.removeNotes`                     | None                                                  | See [its reference](/docs/implementation/records/removeNotes).                                             |

<!-- end generated governor table -->

#### tournamentGovernor

- `tournamentGovernor.addNotes` has no public replacement. Its engine stub returns `ERR_METHOD_REMOVED` and leaves the supplied element untouched.

- Replace `tournamentGovernor.query.cleanExpiredMutationLocks` with `tournamentGovernor.mutate.cleanExpiredMutationLocks`. The flat tournament governor, query governor and assembled engine retain the original cleanup operation. A fresh engine that imports only `tournamentGovernor.query` omits this method.

- `tournamentGovernor.getAllowedDrawTypes` and its `queryGovernor.getAllowedDrawTypes` alias have no public replacement. The former engine query returns `ERR_METHOD_REMOVED`.

- `tournamentGovernor.getTournamentTimeItem` and its `queryGovernor.getTournamentTimeItem` alias have no public replacement. The tournament engine returns `ERR_METHOD_REMOVED` for this query.

- `tournamentGovernor.removeNotes` has no public replacement. The former engine call returns `ERR_METHOD_REMOVED` and preserves the notes on the supplied element.

<!-- part: venueGovernor -->

#### venueGovernor

| Old call                        | Replacement | Notes                                                                 |
| ------------------------------- | ----------- | --------------------------------------------------------------------- |
| `venueGovernor.publicFindVenue` | None        | See [its reference](/docs/implementation/scheduling/publicFindVenue). |

<!-- end generated governor table -->

#### venueGovernor

- `venueGovernor.publicFindVenue` and its `queryGovernor.publicFindVenue` alias have no public replacement. The former engine query returns `ERR_METHOD_REMOVED`.
