<!-- part: matchUpGovernor -->

#### matchUpGovernor

| Old call                                         | Replacement                                   | Notes                                                                             |
| ------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------- |
| `matchUpGovernor.calculateMatchUpMargin`         | `tools.matchUps.calculateMatchUpMargin`       | The same params object.                                                           |
| `matchUpGovernor.getMatchUpRatingDelta`          | None                                          | See [its reference](/docs/implementation/records/getMatchUpRatingDelta).          |
| `matchUpGovernor.getMatchUpType`                 | `tools.matchUps.getMatchUpType`               | The same params object.                                                           |
| `matchUpGovernor.participantScheduledMatchUps`   | `tools.matchUps.participantScheduledMatchUps` | The same params object.                                                           |
| `matchUpGovernor.predictMatchUpCompetitiveBands` | None                                          | See [its reference](/docs/implementation/records/predictMatchUpCompetitiveBands). |
| `matchUpGovernor.validMatchUp`                   | `tools.matchUps.validMatchUp`                 | Positional arguments: call it directly, not through an engine.                    |
| `matchUpGovernor.validMatchUps`                  | `tools.matchUps.validMatchUps`                | Positional arguments: call it directly, not through an engine.                    |

<!-- end generated governor table -->

#### Match-up routes retired in 8.0.0

- `matchUpGovernor.calculateMatchUpMargin` and `queryGovernor.calculateMatchUpMargin` moved to `tools.matchUps.calculateMatchUpMargin({ matchUp })`. Pass the scored matchUp object.
- `matchUpGovernor.getMatchUpRatingDelta` and `queryGovernor.getMatchUpRatingDelta` retired without a public replacement.
- Replace `matchUpGovernor.getMatchUpType` or `queryGovernor.getMatchUpType` with `tools.matchUps.getMatchUpType({ matchUp })`.
- Replace `matchUpGovernor.participantScheduledMatchUps` or `queryGovernor.participantScheduledMatchUps` with `tools.matchUps.participantScheduledMatchUps({ matchUps })`. Supply the participant's matchUps to group them by scheduled date.
- `matchUpGovernor.predictMatchUpCompetitiveBands` and `queryGovernor.predictMatchUpCompetitiveBands` retired. The prediction model remains internal to Factory.
- Use `tools.matchUps.validMatchUp(matchUp)` for the former `matchUpGovernor.validMatchUp` and `queryGovernor.validMatchUp` calls. It takes the matchUp itself and returns a boolean.
- Use `tools.matchUps.validMatchUps(matchUps)` for `matchUpGovernor.validMatchUps` and `queryGovernor.validMatchUps`. Pass the array directly.

<!-- part: participantGovernor -->

#### participantGovernor

| Old call                                          | Replacement                     | Notes                                                                          |
| ------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------ |
| `participantGovernor.getParticipantTimeItem`      | None                            | See [its reference](/docs/implementation/scheduling/getParticipantTimeItem).   |
| `participantGovernor.getPresenceExpectation`      | None                            | See [its reference](/docs/implementation/records/getPresenceExpectation).      |
| `participantGovernor.getPresenceRules`            | None                            | See [its reference](/docs/implementation/records/getPresenceRules).            |
| `participantGovernor.getScaleValues`              | `tools.rankings.getScaleValues` | The same params object.                                                        |
| `participantGovernor.validateLineUp`              | None                            | See [its reference](/docs/implementation/validation/validateLineUp).           |
| `participantGovernor.validatePresenceAttribution` | None                            | See [its reference](/docs/implementation/records/validatePresenceAttribution). |

<!-- end generated governor table -->

#### Participant routes retired in 8.0.0

- `participantGovernor.getParticipantTimeItem` and `queryGovernor.getParticipantTimeItem` retired without a public replacement.
- `participantGovernor.getPresenceExpectation` and `queryGovernor.getPresenceExpectation` retired. Factory still resolves presence expectations internally.
- `participantGovernor.getPresenceRules` and `queryGovernor.getPresenceRules` retired without a public replacement.
- Replace `participantGovernor.getScaleValues` or `queryGovernor.getScaleValues` with `tools.rankings.getScaleValues({ participant })` to read that participant's ratings, rankings and seedings.
- `participantGovernor.validateLineUp` and `queryGovernor.validateLineUp` retired without a public replacement.
- `participantGovernor.validatePresenceAttribution` and `queryGovernor.validatePresenceAttribution` retired without a public replacement.

<!-- part: status -->

### Status reason codes: keyed input, no positional array

A scoring policy's reason codes (`W1`, `DM`, `RJ`, ...) are stored where they are attributed: `sideStatusCodes`,
keyed by side, for a reason a side gave (`DEFAULTED`, `WALKOVER`, `RETIRED`, and both sides of a double exit), and
`matchUpStatusCode` for a reason that belongs to the match (`ABANDONED`, `CANCELLED`, `INCOMPLETE`). Both fields exist
in 7.x. 8.0.0 removes the positional `matchUpStatusCodes` array that carried a copy of them (#6664).

**Writing a reason.** Submit it keyed, as it is stored:

```js
// 7.x: positional, side 2 at index 1
engine.setMatchUpStatus({
  drawId,
  matchUpId,
  outcome: { matchUpStatus: DEFAULTED, winningSide: 1, matchUpStatusCodes: ['', 'DM'] },
});

// 8.0.0: keyed by side
engine.setMatchUpStatus({
  drawId,
  matchUpId,
  outcome: { matchUpStatus: DEFAULTED, winningSide: 1, sideStatusCodes: { 2: 'DM' } },
});

// a reason for the match
engine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: ABANDONED, matchUpStatusCode: 'OA' } });
```

- **An outcome that carries `matchUpStatusCodes` is refused** with `INVALID_VALUES`, before anything is written, so a
  client that has not moved to the keyed input finds out at once rather than losing its reasons.
- **Submitted reasons replace the ones the matchUp held.** A submitted reason that does not describe the result is not
  stored: a side reason for the winner of a single exit, or a side reason on a status that belongs to the match.
- **A write that submits no reason keeps the reasons the matchUp holds**, where they still describe the result it
  writes: the status still takes a reason, and the side a reason names still exited. A result corrected to a played
  win, or removed, keeps none. In 7.x an absent or empty array cleared them.
- **An engine write keeps no reason its result no longer has.** When the engine moves a matchUp off the result its
  reasons were given for, the reasons go with the result: a produced exit withdrawn because its source was corrected
  or cleared, a matchUp collapsed to a BYE, a result removed with the position it was carried to, a draw reset. A
  matchUp left `TO_BE_PLAYED`, a `BYE` or any other status that takes no reason keeps none, except that a BYE standing
  over an exit its `sideExitProvenance` still records keeps that exit's reason. When an exit is reduced or relabelled
  because the exit opposite it was withdrawn (a `DOUBLE_WALKOVER` reduced to a `WALKOVER` when one side's position is
  removed or its source cleared, an award re-derived to the other side), it keeps only the reason of the side that
  still exited; a produced exit left pending, with no winner until its opponent arrives, keeps only the reason of the
  exit that still stands (#6679). When a decided matchUp's sides are re-sorted under its winner (a correction upstream
  changes who reaches it), the reason moves with the side that exited, as the winner and the score do. In 7.x such a
  matchUp could keep the reasons of a result it no longer held, or a reason keyed to the side that now wins (#6669).
- **Clearing a result removes its reasons.** A result cleared or removed leaves the matchUp `TO_BE_PLAYED`, a status
  that takes no reason, so the matchUp keeps none, with or without `clearStatusCodes`. The same holds for a result
  corrected to a played win or to a live score. A clear does not keep the reason for a later re-entry: enter the
  reason again with the result.
- **`clearStatusCodes` removes reasons the result would otherwise keep.** `outcome.clearStatusCodes: true` matters
  where the status written still takes a reason: a `WALKOVER` re-entered for the same winner keeps the reason it held,
  and with `clearStatusCodes: true` keeps none. With submitted reasons beside it, the clear goes first and the
  submitted reasons are stored. It must be a boolean; anything else is refused with `INVALID_VALUES`. The score-entry
  clear, `{ score: { sets: [] }, clearStatusCodes: true }`, carries it; the cleared matchUp holds no reasons either
  way.
- **A server that checks client outcomes against an allow-list of keys** replaces `matchUpStatusCodes` in that list
  with `sideStatusCodes` (an object keyed `1` or `2`, each a non-empty string), `matchUpStatusCode` (a non-empty
  string) and `clearStatusCodes` (a boolean). It rejects an outcome that still carries `matchUpStatusCodes`, as the
  engine does.
- **Mocks and simulation.** Authored outcomes (`drawProfiles[].outcomes`, `applyOutcomes`) take `sideStatusCodes` and
  `matchUpStatusCode` in place of `matchUpStatusCodes`.
- **Score entry state.** `toEngineOutcome` emits the keyed input and the explicit clear. **`positionalCodes` is removed
  from the `score-entry-state` export**, and `keyedStatusCodes` replaces it: it returns `{ sideStatusCodes }` for a
  side's exit, `{ matchUpStatusCode }` for an ending that belongs to the match, and `undefined` when there is no
  reason. A package that imports or re-exports `positionalCodes` fails to compile against 8.0.0.

**Reading a reason.** Read `sideStatusCodes[sideNumber]` and `matchUpStatusCode`. Nothing in 8.x reads the array to
decide anything. Which side exited, and where an exit came from, is `sideExitProvenance`.

**Writing with positional exit receipts.** `setMatchUpStatus` and `assignDrawPositionBye` return `ERR_INVALID_VALUES`
when a match-up they would change has a `sideExitProvenance` entry keyed by side number. Migrate the stored receipts
before writing, or pass `force: true` to discard the affected positional entries on an accepted write. For
`bulkMatchUpStatusUpdate`, set `force` on the individual outcome. A refused write preserves the record and emits no
notices. Scheduling-only updates preserve the receipts (#6737, `ac76cd892`).

A scoring write also returns `ERR_INVALID_VALUES` when competing incoming feeders prevent it from identifying the
receiving side. The error names the receiving match-up and the incoming feeders. Correct the draw links before
retrying. This refusal applies with `force: true` and leaves the record and notifications untouched.

A new exit receipt identifies the immediate winner or loser feeder in its key. Its `sourceMatchUpId` identifies the
match-up where the exit originated, even when a BYE carries it through another round.

When scoring carries a walkover past a BYE and the receiving side changes during that score, subscribers now receive
the walkover earlier in the `modifyMatchUp` batch, with context `modifyMatchUpScore`. The engine no longer emits
`reconcileProvenanceSides` for that walkover.

**Records written before 8.0.0.** A record that holds the array is read as it is, and `matchUpStatusCodes` stays on
the `MatchUp` type and in `tournament.schema.json`, marked deprecated, so such a record still types and validates. The
array never makes a record count as unmigrated, and a write is not refused for it: any 8.x write removes the array from
the matchUps it touches. A reason held only in the array of such a record is not moved into the keyed fields by the
engine; the separate record migration does that.

<!-- part: exit-receipts -->

### Match-up exit receipt keys

A stored `MatchUp.sideExitProvenance` can use positional keys or encoded feeder keys. An in-context match-up query
resolves a verified feeder to the side it currently serves. Read `matchUp.sideExitProvenance?.[1]` or
`matchUp.sideExitProvenance?.[2]` when displaying a side.

In TypeScript, `keyof NonNullable<MatchUp['sideExitProvenance']>` widens from `number` to `string | number`.
Numeric keys remain valid. Code that assigns an arbitrary receipt key to a `number` must first narrow it. Compare
with `1`, `2`, `'1'` or `'2'` for a positional key, or retain the full key when copying a stored receipt (#6739, `705185af7`).

### Migrate stored side exit receipts offline

From an 8.x factory checkout, build the package and run the migration on a tournament export. Each JSONL row must have
a `data` field containing a tournament record. Use absolute paths for the export and any output file.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm migrate:side-exit-receipts /path/to/tournaments.jsonl
```

The dry run reports counts and the input SHA-256. The tool moves a numbered `sideExitProvenance` receipt only when
the stored origin, feeder, assigned participant and receiving side agree, and the public draw query returns the same
matchUps. It checks the proposed record a second time for idempotence. Unresolved receipts and legacy status-code
arrays retain their original values. To write the result, append `--output /path/to/new-tournaments.jsonl` using a
new file name. The command runs from the repository checkout.
