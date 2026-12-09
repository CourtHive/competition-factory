---
title: Migration 6.x to 7.0.0
---

This guide lists the steps to move an application from 6.x to 7.0.0. Each section names who is affected
and what to change. For what 7.x added, see [7.0 and the 7.x Journey](./whats-new-7.0.0.md). To continue
from 7.x to 8.0.0, follow [Migration to 8.0.0](./migration-8.0.0.md) next.

Notice and callback payloads are read-only. Move writes in providers or subscribers to an engine mutation,
or keep application-only data separately. See [Subscriptions](./engines/subscriptions.md).

## Breaking changes at a glance

| Change                                                                                      | Who is affected                                                              | See       |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------- |
| `particicipantsRequiredMatchUpStatuses` renamed to `participantsRequiredMatchUpStatuses`    | Anyone importing that constant                                               | §1        |
| Re-applying an identical double exit is a no-op                                             | Callers relying on re-application to re-run propagation                      | §2        |
| A rejected bare `{ winningSide }` leaves the existing result in place                       | Callers matching on `ERR_MISSING_ASSIGNMENTS` for this case                  | §3        |
| Time-zone conversions return an error instead of throwing or guessing                       | Callers of `wallClockToUTC`, `utcToWallClock`, `toEmbargoUTC`                | §4        |
| `checkMatchUpIsComplete` and `getParticipantResults` refuse an absent or stored argument    | Callers passing ids, or stored matchUps                                      | §5        |
| `buildDrawHierarchy` is removed                                                             | Anyone calling it                                                            | §6        |
| `addFinishingRounds` refuses an absent `matchUps` array                                     | Callers relying on the empty-array return                                    | §7        |
| `validateTieFormat` enforces `collectionId`                                                 | Anyone validating a hand-written or published tieFormat directly             | §8        |
| `pressureRating` is a `boolean`                                                             | TypeScript callers that typed it as a string                                 | §9        |
| `usePublishState` omits unpublished and embargoed structures                                | Readers of publish-state-filtered draw data                                  | §10       |
| Request-shape fields and the SEEDING policy are typed                                       | TypeScript callers passing wrong-typed values                                | §11       |
| Exit propagation rules: retirements, removals, empty seats, BYEs, shared individuals        | Callers using `propagateExitStatus`, or overlapping PAIR entries             | §11b–§11k |
| `modifyParticipantOtherName` clears on `''` and ignores `undefined`                         | Anyone setting, clearing or unsetting `participantOtherName`                 | §13       |
| Check-in and sign-in are first-class attestations; a PAIR or TEAM is not a check-in subject | Code reading presence `timeItems`, or checking in a side                     | §14–§18   |
| A produced exit leaves a BYE as a BYE and carries no `winningSide` until someone arrives    | Code reading `matchUpStatus` or `winningSide` on produced exits              | §19–§20   |
| A load-bearing outcome cannot be re-scored while a dependent result stands                  | Anyone correcting a result that has already propagated into a decided match  | §21       |
| `matchUpStatusCodes` is typed and holds display codes only                                  | TypeScript writers, and code reading a side from the array                   | §24       |
| A lone `drawPosition` is stored as `[5]`, never `[undefined, 5]`                            | Anyone reading a side from `matchUp.drawPositions[0]` / `[1]`                | §25       |
| `personnelRules` roles are role codes, matched exactly                                      | Anyone writing a sanctioning policy's `personnelRules` or proposal officials | §26       |

## 1. `participantsRequiredMatchUpStatuses` — a spelling fix {#1-participantsrequiredmatchupstatuses--a-spelling-fix}

Rename the import. The value, type and meaning are unchanged, and there is no alias for the old name.

```diff
- import { particicipantsRequiredMatchUpStatuses } from 'tods-competition-factory';
+ import { participantsRequiredMatchUpStatuses } from 'tods-competition-factory';
```

## 2. Re-applying a double exit is now idempotent {#2-re-applying-a-double-exit-is-now-idempotent}

Sending the same double-exit outcome twice returns success and writes nothing the second time. A real change,
such as `DOUBLE_WALKOVER` to `DOUBLE_DEFAULT`, still propagates.

Re-sending an outcome no longer repairs a draw whose advancement is missing. `getDrawInconsistencies` reports
that state as `WINNER_NOT_ADVANCED` or `DROPPED_PROGRESSION`; repair it deliberately.

## 3. A rejected bare `{ winningSide }` no longer unwinds the existing result {#3-a-rejected-bare--winningside--no-longer-unwinds-the-existing-result}

`setMatchUpStatus` validates a bare `{ winningSide }` outcome before it removes anything, so a refused call
leaves the recorded result in place. The error code for this case is `ERR_INVALID_MATCHUP_STATUS`, not
`ERR_MISSING_ASSIGNMENTS`. Delete any logic that repaired state after such an error.

A refused direct call leaves the draw unchanged. See
[Validation and borrowed storage](./engines/mutation-engines.md#rollback-on-error).

## 4. Time-zone conversions refuse rather than throw or guess {#4-time-zone-conversions-refuse-rather-than-throw-or-guess}

`zonedDateTime` is the single zoned-time implementation, and `timeZone` is an adapter over it.

| Input             | Result                                                   |
| ----------------- | -------------------------------------------------------- |
| zone absent       | the caller's `utcOffsetMinutes`, with `source: 'offset'` |
| zone unrecognised | refused: `{ error: INVALID_TIME_ZONE }`                  |
| zone recognised   | resolved per instant, with `source: 'zone'`              |

Malformed input returns `{ error: INVALID_DATE }` or `{ error: INVALID_TIME }`. Nothing throws.

- Handle the error return from `wallClockToUTC`, `utcToWallClock` and `toEmbargoUTC`, and remove any
  `try`/`catch` that was there for a throw.
- `getTimeZoneOffsetMinutes` returns `number | undefined`. Branch on `undefined` for an unrecognised or
  absent zone.

```ts
const { wallClockToUTC } = tools.timeZone;
const [date, time, timeZone] = ['2026-07-15', '09:00', 'America/New_York'];

const utc = wallClockToUTC(date, time, timeZone);
if (typeof utc !== 'string') return utc; // { error: INVALID_TIME_ZONE | INVALID_DATE | INVALID_TIME }
```

See [tools.zonedDateTime](./tools/tools-api.md#toolszoneddatetime).

## 5. Two queries refuse an absent object param instead of answering {#5-two-queries-refuse-an-absent-object-param-instead-of-answering}

`checkMatchUpIsComplete` takes a matchUp object and `getParticipantResults` takes an array of in-context
matchUps. Neither takes an id. Called without them, they return `ERR_MISSING_MATCHUP` and
`ERR_MISSING_MATCHUPS`. Resolve the objects first:

```ts
const { matchUp } = tournamentEngine.findMatchUp({ matchUpId, drawId });
const complete = tournamentEngine.checkMatchUpIsComplete({ matchUp });

const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
const { participantResults } = tournamentEngine.getParticipantResults({ matchUps });
```

- An empty array is still valid and returns an empty answer.
- `getParticipantResults` refuses the whole call with `INVALID_MATCHUP` if any matchUp has no `sides`, which
  is true only of stored matchUps. Pass in-context matchUps from `allDrawMatchUps`, `allStructureMatchUps` or
  `allTournamentMatchUps`.
- `checkMatchUpIsComplete` still returns `true`, the `winningSide` or `undefined`. A refusal is an object and
  so is truthy: guard the entry before using it in `.filter()` or `.every()`.

## 6. `buildDrawHierarchy` is removed {#6-builddrawhierarchy-is-removed}

`buildDrawHierarchy` and `collapseHierarchy` are removed. A renderer can use `getRoundMatchUps` or the draw's
structures and links instead. If you need the old shape,
[open an issue](https://github.com/CourtHive/competition-factory/issues).

## 7. `addFinishingRounds` refuses an absent `matchUps` array {#7-addfinishingrounds-refuses-an-absent-matchups-array}

Without a `matchUps` array it returns `{ error: MISSING_MATCHUPS }` instead of `[]`. It stamps the matchUps in
place and returns the same array, so `tournamentEngine.addFinishingRounds({ matchUps })` needs no assignment.

## 8. `validateTieFormat` enforces `collectionId` by default {#8-validatetieformat-enforces-collectionid-by-default}

A tieFormat whose collections have no `collectionId` is refused with `ERR_INVALID_TIE_FORMAT`. Published
`fixtures.tieFormats.*` objects carry no ids, so validating one directly, or passing one to
`generateEventsFromTieFormat`, is refused. `generateDrawDefinition` and `addEvent` still accept a fixture: they
mint the ids before validating.

To mint ids yourself, use `mintCollectionIds` (removed in 8.0.0; see [Migration to 8.0.0](./migration-8.0.0.md)). Supply `uuids` whenever the same mutation runs in more than one
place, such as on a client and on a server, so both mint the same ids:

<!-- docs-fences:partial — 7.x API, release history: mintCollectionIds is removed in 8.0.0 -->

```ts
const uuids = tools.UUIDS(tieFormat.collectionDefinitions.length);
tournamentEngine.mintCollectionIds({ tieFormat, uuids });
```

A pool that runs out returns `ERR_INSUFFICIENT_UUIDS`. Pass `checkCollectionIds: false` to validate before
the ids exist.

## 9. `pressureRating` is a boolean {#9-pressurerating-is-a-boolean}

`tallyParticipantResults` and `getParticipantResults` type `pressureRating` as `boolean`. Runtime behaviour is
unchanged; only TypeScript callers that typed it as a string need to change.

## 10. `usePublishState` honours discrete structure publishing {#10-usepublishstate-honours-discrete-structure-publishing}

`getDrawData({ usePublishState: true })` omits a structure that `isVisiblyPublished` reads as unpublished or
embargoed. A structure with no publishing detail is still returned, and an unpublished draw still returns no
structures. Expect fewer structures where some were explicitly hidden.

## 11. Three request-shape fields gain real types {#11-three-request-shape-fields-gain-real-types}

These are compile-time changes only. Every value that worked at runtime still works.

| Field                                                       | Type                                                                   | What to check                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------- |
| `SeedingProfile.positioning`                                | `SeedingProfileUnion` (`ADJACENT`, `CLUSTER`, `SEPARATE`, `WATERFALL`) | Any other string was already ignored              |
| `WithPlayoffsArgs.finishingPositionNaming`                  | `NamingEntry`                                                          | Each entry needs both `name` and `abbreviation`   |
| `ScheduledMatchUpArgs.schedule`                             | `MatchUpSchedule`                                                      | Only a non-object is rejected                     |
| `PolicyDefinitions` `seeding` key                           | `SeedingPolicy`                                                        | Declared fields are checked; extra fields compile |
| `StructureProfile.stage` / `.rootStage`, `PointAward.stage` | `StageTypeUnion`                                                       | Only code writing a non-stage string is affected  |

`PolicyDefinitions` does not catch a misspelled seeding field, because unknown keys stay legal. Annotate a
policy with `satisfies SeedingPolicy` to check it.

## 11b. A retirement no longer carries into the consolation by default {#11b-a-retirement-no-longer-carries-into-the-consolation-by-default}

With `propagateExitStatus: true`, a `RETIRED` result no longer gives the opponent a `WALKOVER` in the retiring
player's consolation matchUp. The scoring-policy setting `propagateRetirementAsExit` decides, and defaults to
`false`. `POLICY_SCORING_USTA` sets it to `true`. To keep the old behaviour, set it in your policy or pass it
per call:

```ts
policyDefinitions: {
  [POLICY_TYPE_SCORING]: { propagateExitStatus: true, propagateRetirementAsExit: true },
}
```

## 11c. Removing a result now takes back the exits it produced {#11c-removing-a-result-now-takes-back-the-exits-it-produced}

Clearing or re-scoring a matchUp withdraws every exit it propagated, through every linked structure, and
releases the advancements those exits granted. Clearing used to fail with `ERR_PROPAGATED_EXITS_DOWNSTREAM`.
Where the consolation matchUp also holds a participant from an unrelated matchUp, the clear is still refused,
now as `ERR_INCOMPATIBLE_MATCHUP_STATUS`. If you branch on the code, match both. `matchUpActions` withholds
`CLEAR_SCORE` in either case.

## 11d. An exit cannot be awarded to a drawPosition nobody holds {#11d-an-exit-cannot-be-awarded-to-a-drawposition-nobody-holds}

A directly entered `WALKOVER` or `DEFAULTED` whose `winningSide` is a claimed but vacant drawPosition is
refused with `ERR_INVALID_MATCHUP_STATUS`. An unfilled feed slot that holds no drawPosition can still be the
winning side. Award the exit to the side that holds the participant.

## 11e. A BYE can never be the winning side {#11e-a-bye-can-never-be-the-winning-side}

An exit whose `winningSide` names a BYE is refused with `ERR_INVALID_MATCHUP_STATUS`. A matchUp containing a
BYE takes no `winningSide` at all: the BYE always advances its opponent.

## 11f. A person can never be on both sides of a matchUp {#11f-4890-a-person-can-never-be-on-both-sides-of-a-matchup}

PAIR entries may share an individual, which allows rotating-partner doubles. Generation no longer schedules
such a person against themselves. Each of these returns `SHARED_INDIVIDUAL_PARTICIPANT`, listing every pair
in `context.conflictingPairs`:

| Call                                                                | Behaviour                                                           |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `generateDrawDefinition` with a round-robin `drawType`              | refuses when two entrants share an individual                       |
| `generateAdHocRounds` with `pairingProfile: { shape: ROUND_ROBIN }` | the same                                                            |
| `generateDrawMaticRound`                                            | never selects such a pairing                                        |
| `generateAdHocMatchUps`                                             | refuses a conflicting `participantIdPairings` entry                 |
| `assignMatchUpSideParticipant`                                      | refuses an assignment opposite a PAIR or TEAM the participant is in |

Drive overlapping pairs with AD_HOC rounds rather than a round robin.

## 11g. Draw entries for a bracketed draw cannot share an individual {#11g-4891-draw-entries-for-a-bracketed-draw-cannot-share-an-individual}

In a bracketed draw any two entrants may meet, so `generateDrawDefinition` and `addDrawEntries` refuse entries
that share an individual with `SHARED_INDIVIDUAL_PARTICIPANT`. `generateDrawDefinition` judges the entries the
draw will hold, so a non-overlapping `drawEntries` subset generates normally. AD_HOC types (`AD_HOC`, `LADDER`,
`SWISS`) still accept overlapping entries.

## 11h. A person can play in only one matchUp per round {#11h-4903-a-person-can-play-in-only-one-matchup-per-round}

- DrawMatic does not schedule an entrant that shares an individual with one already in the round, so a round
  can hold fewer matchUps than entries ÷ 2.
- `generateSwissRound` refuses entrants that share an individual, with `SHARED_INDIVIDUAL_PARTICIPANT`.
- `assignMatchUpSideParticipant` refuses a participant already in another matchUp of the round, with
  `EXISTING_ROUND_PARTICIPANT`.
- `restrictAdHocRoundParticipants` is deprecated and has no effect.

## 11i. A directly-entered exit is never awarded to the player who is there {#11i-a-directly-entered-exit-is-never-awarded-to-the-player-who-is-there}

On a matchUp with one participant, an exit may be recorded only with `winningSide` naming the side still to
arrive: the participant who is there has withdrawn, and whoever arrives advances. Naming the present
participant, or naming the player opposite a BYE, is refused with `ERR_INVALID_MATCHUP_STATUS`.

## 11j. A winning-side flip can be refused by a first-match consolation {#11j-a-winning-side-flip-can-be-refused-by-a-first-match-consolation}

On `FIRST_MATCH_LOSER_CONSOLATION` draws, a flip sent with `allowChangePropagation` is refused with
`ERR_ACTIVE_DRAW_POSITION` when the departing loser has already played on in the consolation and the new
loser is not eligible. `matchUpActions` still offers the flip. Clear the consolation result first, then flip.

## 11k. A consolation loser who played on through a bye keeps their upstream result {#11k-a-consolation-loser-who-played-on-through-a-bye-keeps-their-upstream-result}

Where a loser fed a `FIRST_MATCHUP` consolation, advanced through a BYE and played on, clearing or re-scoring
the main result is refused with `ERR_INCOMPATIBLE_MATCHUP_STATUS`. Clear the consolation results from the
latest round back first.

## 12. Non-breaking additions worth knowing {#12-non-breaking-additions-worth-knowing}

- `plainDate`, `plainTime` and `zonedDateTime` are published. See
  [Four questions, not one](./concepts/date-time-handling.md#four-questions-not-one).
- The `LADDER` draw type and its engine methods, from `issueChallenge` to `refreshLadderRatings`, are
  additive. See [Ladder](./concepts/draw-types/ladder.md).
- `PositionAssignment.byeFromPropagation` and `matchUp.sideExitProvenance` record why a BYE or an exit is
  where it is. See [Exit Propagation](./concepts/exit-propagation.md#bye-provenance-byefrompropagation).
- `matchUpStatusCodes` values can change: each exit resolves to its own code (`DEF`, `RET`), and a BYE
  contributes none. Re-check branches on `WO`.
- An inContext matchUp holding no position carries no `drawPositions` key. Guard reads with
  `drawPositions?.[n]`, and note that `.every()` over an empty array is `true`. `sides` always has length 2.
- A lone drawPosition resolves to its side by role, not by how the array is written. See
  [drawPositions](./concepts/draw-positions.md).
- An inContext matchUp carries `hasFedDrawPosition`. `side.participantFed` and `side.participantAdvanced` no
  longer appear on a `DOUBLE_ELIMINATION` main final. Read `feedRound` to decide which side an arrival takes.

### The `matchUpStatus` of a convergence can change too

Where two exits converge, the double exit is derived from both sides' origins. Two defaults give
`DOUBLE_DEFAULT`; any other pair gives `DOUBLE_WALKOVER`. The result no longer depends on entry order. Test for a
double exit with `[DOUBLE_WALKOVER, DOUBLE_DEFAULT].includes(status)` rather than equality.

### Exhaustive switches

If you `switch` with no `default` over these enums, add the new cases:

- `MatchUpStatusEnum` gains `CHALLENGED`, valid only in a `LADDER` draw. Elsewhere `setMatchUpStatus` returns
  `ERR_MATCHUP_STATUS_OUT_OF_SCOPE`. It is in `upcomingMatchUpStatuses`.
- `DisciplineEnum` gains `SQUASH` and `BADMINTON`.
- `getDrawInconsistencies` reports the issue types `BYE_ADVANCEMENT_MISSING` (§22) and `PROPAGATED_EXIT_LOST`
  (§23).

`isAdHocType` includes `LADDER`. Use `isLadder` where the difference matters; both are on `drawsGovernor`.

## 13. `modifyParticipantOtherName` honours the clear contract {#13-modifyparticipantothername-honours-the-clear-contract}

`modifyParticipantOtherName` follows the same rule as `modifyParticipant`:

| Input                 | Result                     |
| --------------------- | -------------------------- |
| `''`                  | clears, deleting the key   |
| absent or `undefined` | leaves the value untouched |
| a non-string          | ignored                    |

If you called it with no `participantOtherName` to clear the field, pass `''` instead.

## 14. Check-in becomes a first-class attestation {#14-4933-check-in-becomes-a-first-class-attestation}

Per-matchUp check-in is stored in `matchUp.checkIns[]`, a collection of `PresenceAttestation` objects, rather
than in `matchUp.timeItems`. `checkedInParticipantIds` and `allParticipantsCheckedIn` are unchanged: hydration
reads either form.

```text
matchUp.checkIns: [{ attestationId, participantId, state: 'CHECKED_IN', occurredAt, recordedAt, attributedTo? }]
```

### 14.1 The storage surface

Only code that reads `CHECK_IN` or `CHECK_OUT` timeItems directly is affected. `migrateTournamentRecord`
promotes stored timeItems and reports `promoted.matchUpCheckIns`. Records that are not migrated are still read.

### 14.2 A PAIR or TEAM is no longer a valid subject

`checkInParticipant` and `checkOutParticipant` return `ERR_INVALID_ATTESTATION_SUBJECT` when the
`participantId` names a side. Check in its individual members. A side still reads as checked in when all its
members are.

### 14.3 New optional arguments

| argument        | purpose                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `attributedTo`  | who attested the presence: a `PARTICIPANT`, `PERSON`, `DECLARED` person not in the record, `DEVICE`, `SYSTEM` or `USER` |
| `occurredAt`    | when the check-in happened, as distinct from when it was recorded; defaults to now                                      |
| `attestationId` | minted at the origin so a replayed mutation is idempotent                                                               |
| `notes`         | free text                                                                                                               |

## 15. Sign-in becomes a first-class attestation, and gains an as-of-date query {#15-4933-sign-in-becomes-a-first-class-attestation-and-gains-an-as-of-date-query}

Tournament sign-in is stored in `participant.presence[]`, the same `PresenceAttestation` shape. Nothing signs
anyone out at the end of a day, so use the as-of-date queries to ask who is here on a given day:

```ts
engine.getParticipantPresenceHistory({ participantId }); // { presence }, oldest first
engine.getParticipantSignedInOnDate({ participantId, date: '2026-06-01' }); // timeZone optional; { signedIn, entries, timeZone, zoneSource }
engine.getParticipantsStillSignedInOnDate({ date: '2026-06-01' }); // timeZone optional; { participantIds, timeZone, zoneSource }
```

- `getParticipantSignInStatus` and `participant.signedIn` still return the latest state, and keep the
  tri-state return: `undefined` (never recorded), `false` (signed out) or `'SIGNED_IN'`.
- `signedIn` on a date is the last action recorded that day. A day with no entry is `false`, meaning "not signed
  in on this date".
- `zoneSource` is `supplied`, `tournament` (`localTimeZone`), `venue` or `none`. With `none`, instants were read
  in UTC. Set `localTimeZone` to get the local day.
- `modifyParticipantsSignInStatus` accepts `attributedTo` and `notes`. Signing in when already signed in is a
  no-op, and a bulk sign-in stamps one instant across the batch.
- `migrateTournamentRecord` promotes stored sign-in timeItems and reports `promoted.participantPresence`.

## 16. The presence attester is never emitted in bulk {#16-4934-the-presence-attester-is-never-emitted-in-bulk}

`attributedTo` can name a person outside the record, so it is removed from every bulk emission:
`getParticipants`, every hydrated matchUp and `anonymizeTournamentRecord`. Read it by name through
`getParticipantPresenceHistory` (sign-in) or `getMatchUpCheckInHistory` (check-in), which a server can gate on
permissions.

## 17. Presence expectation becomes part of sanctioning {#17-4936-presence-expectation-becomes-part-of-sanctioning}

`POLICY_TYPE_SANCTIONING` takes an optional `presence` key that states, per participant role, whether sign-in and
match check-in are `required`, `advisory` or `notUsed`, and who may attest. A participant with no role resolves
as `COMPETITOR`. The shipped sanctioning policies declare none.

`required` is a policy value, not a block: no mutation refuses a check-in because of it. Read it with
`getPresenceExpectation`; `declared: false` means the tournament gave no answer. Check an attester with
`validatePresenceAttribution`. Its `onInvalid` is `'record'` by default, or `'warn'` or `'reject'`
(`ERR_INVALID_ATTRIBUTION`). A `byCategory` entry replaces the outer lists and applies to `matchCheckIn` only.
See [getPresenceExpectation](./implementation/records/getPresenceExpectation.md) and
[validatePresenceAttribution](./implementation/records/validatePresenceAttribution.md).

## 18. Check-in attribution is forwarded, and readable {#18-check-in-attribution-is-forwarded-and-readable}

`toggleParticipantCheckInState` forwards `attributedTo`, `occurredAt`, `attestationId` and `notes`.
`getMatchUpCheckInHistory({ drawId, matchUpId })` returns `{ checkIns }` with `attributedTo` included. The
`USER` attribution variant names a desk operator who is not a participant:
`{ attributionType: 'USER', userId, email?, displayName? }`. A server that authenticates the request should
overwrite it with the identity it holds.

## 19. A propagated exit no longer overwrites a BYE {#19-a-propagated-exit-no-longer-overwrites-a-bye}

An exit carried into a matchUp that holds a BYE leaves its `matchUpStatus` as `BYE`. The exit is recorded on
the side it reached, in `sideExitProvenance`. The participant beside the BYE still advances. To ask whether an
exit reached a matchUp, read `!!matchUp.sideExitProvenance`, not the status.

## 20. A produced exit has no `winningSide` until someone arrives {#20-a-produced-exit-has-no-winningside-until-someone-arrives}

An exit produced into the next round carries no `winningSide` until an opponent arrives. A naive
`if (matchUp.winningSide)` renders nothing for it. Test the pending state and read which side exited:

```ts
// any exit, single or double (the factory's own predicate is internal)
const isAnyExit = (status) =>
  ['WALKOVER', 'DEFAULTED', 'RETIRED', 'DOUBLE_WALKOVER', 'DOUBLE_DEFAULT'].includes(status);

const exitPending = isAnyExit(matchUp.matchUpStatus) && !matchUp.winningSide;
const whichSideExited = matchUp.sideExitProvenance; // keyed by sideNumber
```

## 21. A load-bearing outcome cannot be re-scored while a dependent result stands {#21-4942-a-load-bearing-outcome-cannot-be-re-scored-while-a-dependent-result-stands}

Re-scoring a matchUp whose winner or double exit fed a result that has since been decided is refused. Unwind
the dependent results first, in dependency order. Entering a first result is always allowed.

| situation                                            | error                        |
| ---------------------------------------------------- | ---------------------------- |
| an existing `winningSide` is being changed           | `CANNOT_CHANGE_WINNING_SIDE` |
| the outcome carries no `winningSide` (a double exit) | `CANNOT_CHANGE_OUTCOME`      |

## 22. A BYE advancement survives `resetDrawDefinition`, and `BYE_ADVANCEMENT_MISSING` reports when it has not {#22-a-bye-advancement-survives-resetdrawdefinition-and-bye_advancement_missing-reports-when-it-has-not}

`resetDrawDefinition` keeps the advancements BYEs gave; it clears only positions that played matches
delivered. `getDrawInconsistencies` and `getStructureInconsistencies` report a participant opposite a BYE who
did not advance as `BYE_ADVANCEMENT_MISSING`.

## 23. A participant arriving at a pending exit is awarded it, and `PROPAGATED_EXIT_LOST` reports when they were not {#23-a-participant-arriving-at-a-pending-exit-is-awarded-it-and-propagated_exit_lost-reports-when-they-were-not}

A participant who arrives at a pending propagated exit is awarded it and advances. `getDrawInconsistencies`
reports `PROPAGATED_EXIT_LOST` where a side holding no participant carries exit provenance while the matchUp
records no exit and no winner. A draw that read `valid: true` can now read `valid: false` for that state.

## 24. `matchUpStatusCodes` is typed, and carries scoring codes only {#24-4948-matchupstatuscodes-is-typed-and-carries-scoring-codes-only}

`matchUpStatusCodes` holds the scoring policy's display codes, one string per side. Do not index it to decide
which side did something.

| question                                                                    | read                                                |
| --------------------------------------------------------------------------- | --------------------------------------------------- |
| which side exited, and what produced it                                     | `matchUp.sideExitProvenance`, keyed by `sideNumber` |
| which reason code belongs to which side                                     | `matchUp.sideStatusCodes`, keyed by `sideNumber`    |
| the reason for a result nobody won (`ABANDONED`, `CANCELLED`, `INCOMPLETE`) | `matchUp.matchUpStatusCode`                         |
| what to display                                                             | `matchUp.matchUpStatusCodes`                        |

## 25. Read sides, not array positions: a lone `drawPosition` is stored without a hole {#25-5255-read-sides-not-array-positions-a-lone-drawposition-is-stored-without-a-hole}

A matchUp holding one position stores it as `[5]`, never `[undefined, 5]`. Treat the stored array as a set and
read sides from a hydrated matchUp:

```ts
const side2 = matchUp.sides.find((side) => side.sideNumber === 2);
side2.drawPosition; // 5, whatever the stored array looks like
```

Older records may still hold holes. The engine reads them, any write compacts the matchUp, and
`migrateTournamentRecord` compacts the whole record. See [drawPositions](./concepts/draw-positions.md).

## 26. `personnelRules` name roles by code, matched exactly {#26-personnelrules-name-roles-by-code-matched-exactly}

`PersonnelRole.roleName` and `OfficialProposal.role` are role codes (`ParticipantRoleUnion` or an official role
subtype), matched by equality. `minimumCount` is enforced, and `certificationRequired` applies to every person
counted. A display-string role matches nothing and reports as unfilled.

```ts
{ roleName: 'CHAIR_UMPIRE', required: true, minimumCount: 2 }
officials: [{ role: 'CHAIR_UMPIRE', personName: 'Carol' }]
```
