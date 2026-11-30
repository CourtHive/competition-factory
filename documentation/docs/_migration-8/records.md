<!-- part: plain-data -->

### Records are plain data

A record handed to the engine must be **plain data** (objects, arrays and primitive values, as `JSON.parse`
produces), whether the engine copies it (`setState(record)`, the default) or borrows it (`setState(record, false)`) (#6665).

- **Hydrated documents are not supported.** A document from a mapping library (a Mongoose document, or anything with
  getters, setters, casts or change tracking) passed to `setState`, or installed by a state provider, is not handled
  specially in 8.0.0: the factory no longer reads a document's `_doc` field layout, preserves its `push` or `$push`
  operations, or reads back what its setters canonicalised. Convert it first, for example with `doc.toObject()`, and
  persist the plain record the call leaves.
- **Borrowed plain records stay supported**, as does the default copy. A server that loads records, mutates them in
  place without copying and saves them keeps working unchanged.
- **Submitted values are plain data too.** A participant or other value given to a mutation is stored as given; a
  hydrated value is not unwrapped.

<!-- part: ids -->

### Public methods take ids, not resolved draw state

A public method resolves its own context from the ids it is given. In 7.x a few accepted the resolved state, or the
"already checked" flags, that the factory's own callers hand the functions behind them, and a caller that passed one
skipped a check the method makes before writing. In 8.0.0 an engine call (direct, queued, `invoke`, `ask` or `dryRun`)
naming one is refused with `INVALID_VALUES`, its `context.params` naming the keys, before anything is read or written:

| Method                                                                                 | Refused params                                                                                                                      |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `assignDrawPositionBye`                                                                | `structure`, `matchUpsMap`, `inContextDrawMatchUps`, `loserMatchUp`, `byeFromPropagation`, `drawPositionsInactive`, `activityAsked` |
| `addMatchUpScheduleItems`                                                              | `playedOrderChecked`, `recordedOrderChecked`                                                                                        |
| `addMatchUpScheduledTime`, `addMatchUpScheduledDate`, `bulkScheduleTournamentMatchUps` | `playedOrderChecked`                                                                                                                |
| `addMatchUpStartTime`, `addMatchUpEndTime`                                             | `recordedOrderChecked`                                                                                                              |
| `modifyCourt`, `modifyCourtAvailability`                                               | `venueMatchUps`                                                                                                                     |
| `addEvent`                                                                             | `internalUse`                                                                                                                       |
| `automatedPositioning`                                                                 | `matchUpsMap`, `inContextDrawMatchUps`                                                                                              |

Pass the ids and let the method resolve the draw state. With the built-in state provider, `rollbackOnError` takes a
snapshot for a queue of two or more directives, a bulk writer, a custom method, or a public BYE placement. The BYE
forms are `assignDrawPositionBye` and `assignDrawPosition` with `bye: true`, whether called directly or as the only
queue directive. A state provider that implements `makeDeepCopy` supplies its own rollback snapshot.
