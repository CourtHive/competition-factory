---
title: matchUp Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`getMatchUpType`](/docs/implementation/records/getMatchUpType), [`participantScheduledMatchUps`](/docs/implementation/records/participantScheduledMatchUps), [`validMatchUp`](/docs/implementation/validation/validMatchUp) and [`validMatchUps`](/docs/implementation/validation/validMatchUps). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0).

:::

```ts
import { matchUpGovernor } from 'competition-factory';
```

The examples on this page that need a TEAM event use one added to the loaded tournament here: a draw of four teams, each
playing three DOUBLES and six SINGLES lines.

<!-- docs-fences:setup — the TEAM draw the TEAM examples below use -->

```ts
const { tournamentRecord: record } = tournamentEngine.getTournament();
mocksEngine.modifyTournamentRecord({
  tournamentRecord: record,
  eventProfiles: [{ eventType: TEAM, eventId: 'team-event', drawProfiles: [{ drawId: 'team-draw', drawSize: 4 }] }],
});
tournamentEngine.setState(record);

const teamDrawId = 'team-draw';
const teamMatchUp = tournamentEngine
  .allDrawMatchUps({ drawId: teamDrawId, inContext: true, matchUpFilters: { matchUpTypes: [TEAM] } })
  .matchUps.find((m) => m.readyToScore);
const teamMatchUpId = teamMatchUp.matchUpId;
// a SINGLES line of that dual, and a member of each team
const tieMatchUpId = teamMatchUp.tieMatchUps.find((m) => m.matchUpType === SINGLES).matchUpId;
const [team1, team2] = teamMatchUp.sides.map((side) => side.participant);
const [singlesCollection] = teamMatchUp.tieFormat.collectionDefinitions.filter((c) => c.matchUpType === SINGLES);
```

:::info Also on tools

These matchUpGovernor queries read no tournament state, so each is also on `tools`, the same function, called with the same params object: `tools.matchUps.analyzeMatchUp`, `tools.matchUps.filterMatchUps`, `tools.matchUps.getCheckedInParticipantIds`, `tools.matchUps.getDualIssues`, `tools.matchUps.getHomeParticipantId`, `tools.matchUps.getMatchUpCheckInState`, `tools.matchUps.getMatchUpUpset`, `tools.matchUps.getRoundMatchUps`, `tools.formats.calculateWinCriteria`. The former matchUpGovernor queries `tools.matchUps.calculateMatchUpMargin`, `tools.matchUps.getMatchUpType` and `tools.matchUps.participantScheduledMatchUps` were removed in 8.0.0 and are on `tools` only; an engine call returns `METHOD_REMOVED`. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject).

:::

## abandonTournamentMatchUps

Bulk "end the tournament": sets every undecided matchUp to `ABANDONED`. Intended for tournaments whose draws cannot be completed (for example, rain) — rather than leaving unplayed matchUps as `TO_BE_PLAYED`, a director marks them `ABANDONED` in a single call.

Every matchUp the tournament has not decided is selected: no `winningSide`, not a BYE, and not already in a terminal status. Later rounds still waiting for participants who never arrived are included, so no matchUp is left `TO_BE_PLAYED`. BYEs, already-decided matchUps (`COMPLETED`, `WALKOVER`, `RETIRED`, …) and already-terminal matchUps (`ABANDONED`, `CANCELLED`) are never touched, so no result is lost and a second call abandons nothing more. `ABANDONED` is a non-directing status, so no participant is advanced. Before 8.3.0 only matchUps with participants on both sides were selected, and empty downstream rounds stayed `TO_BE_PLAYED`.

This mutates matchUps only — it does **not** change event or tournament status. TEAM container matchUps and tie collection matchUps are out of scope.

```ts
const { abandoned, matchUpIds } = engine.abandonTournamentMatchUps({
  eventIds: [eventId], // optional - restrict to these events
  drawIds: [drawId], // optional - restrict to these draws
  requireNoScore: true, // optional - default true; when true, in-progress matchUps that already
  // have a partial score are left untouched. Set false to also abandon
  // started-but-unfinished matchUps; their partial score is kept.
});
// abandoned: number of matchUps set to ABANDONED
// matchUpIds: ids of the matchUps that were abandoned
```

---

## allCompetitionMatchUps

Returns all matchUps from all tournaments in a competition. See examples in [Using proConflicts() for Analysis](../concepts/pro-scheduling.md#using-proconflicts-for-analysis).

```ts
// the engine passes the tournamentRecords it holds; called directly, tournamentRecords is required
const { matchUps } = competitionEngine.allCompetitionMatchUps({
  matchUpFilters: { matchUpStatuses: [COMPLETED] }, // optional
});
```

---

## allDrawMatchUps

Returns all matchUps from a specific draw.

```ts
const { matchUps } = engine.allDrawMatchUps({
  drawId, // required
});
```

---

## allEventMatchUps

Returns all matchUps from a specific event.

```ts
const { matchUps } = engine.allEventMatchUps({
  eventId, // required
});
```

---

## allTournamentMatchUps

Returns all matchUps from a tournament.

```ts
const { matchUps } = engine.allTournamentMatchUps();
```

---

## analyzeMatchUp

Analyzes a matchUp to extract detailed information.

```ts
const { calculatedWinningSide, isCompletedMatchUp, completedSetsCount, aggregateScores } = engine.analyzeMatchUp({
  matchUp, // required
});
// the analysis is returned flat, not under an analysis key
```

For an aggregate `matchUpFormat` (the match-level `A` modifier) the winner is the side with more
points across every set, not the side that won more sets, and the totals are returned as
`aggregateScores`. Every set the format plays must be recorded. Equal totals give no
`calculatedWinningSide`: a decider is owed.

```ts
// SET2XA-S:T10 with sets 22-21 and 15-19
// aggregateScores: [37, 40], calculatedWinningSide: 2
```

---

## applyLineUps

Applies `lineUps` to the `sides` of a _TEAM_ matchUp. Order is not important as team side is determined automatically, from the roster members in each lineUp. A lineUp may include players who are on no team; it may not include a player of another team.

**One player, one team, per event.** A player who belongs to another team of the event (on its roster, or in its
lineUp in any of the event's draws) is refused with `SHARED_INDIVIDUAL_PARTICIPANT`, and `context` names the player
and that team. A player who belongs to no team may be placed: the result is a success with a `NOT_ON_TEAM_ROSTER`
warning (`warnings: [{ code: 'NOT_ON_TEAM_ROSTER', info: { participantIds } }]`), and from then on the player belongs
to that team for the rest of the event.

```ts
// a lineUp: each team member with the collection positions they play
const lineUps = [team1, team2].map((team) =>
  team.individualParticipantIds.slice(0, 2).map((participantId, index) => ({
    participantId,
    collectionAssignments: [{ collectionId: singlesCollection.collectionId, collectionPosition: index + 1 }],
  })),
);
const result = engine.applyLineUps({
  matchUpId: teamMatchUpId, // must be { matchUpType: TEAM }
  lineUps, // array of at most two lineUps (see CODES)
  drawId: teamDrawId, // reference to draw in which matchUp occurs
});
```

---

## assignMatchUpSideParticipant

Assign participant to AD_HOC matchUp.

Refused with `SHARED_INDIVIDUAL_PARTICIPANT` when the participant shares an individual with the opposing side, and with `EXISTING_ROUND_PARTICIPANT` when the participant — or a PAIR/TEAM sharing one of its individuals — already plays in another matchUp of the same round.

```ts
// an AD_HOC draw with one empty matchUp, and a participant entered in its event
const adHocDrawId = 'docs-adhoc-draw';
const { matchUps: adHocMatchUps } = engine.generateAdHocMatchUps({
  drawId: adHocDrawId,
  matchUpsCount: 1,
  newRound: true,
});
engine.addAdHocMatchUps({ drawId: adHocDrawId, matchUps: adHocMatchUps });
const adHocParticipantId = engine.getEvent({ drawId: adHocDrawId }).event.entries[0].participantId;

engine.assignMatchUpSideParticipant({
  participantId: adHocParticipantId,
  sideNumber: 1,
  matchUpId: adHocMatchUps[0].matchUpId,
  drawId: adHocDrawId,
});
```

---

## assignTieMatchUpParticipantId

Used when interactively assigning participants to `matchUps`. When individual `participantIds` are assigned to `{ matchUpType: 'DOUBLES' }` it handles creating `{ participantType: PAIR }` participants dynamically. See examples: [Creating Pairs Automatically](../concepts/participants.md#creating-pairs-automatically).

```ts
engine.assignTieMatchUpParticipantId({
  teamParticipantId: team1.participantId, // optional - participant team can be derived from participantId; required for a player on no team
  participantId: team1.individualParticipantIds[0], // id of INDIVIDUAL or PAIR participant to be assigned to a matchUp
  tieMatchUpId, // matchUpId of a SINGLES or DOUBLES that is part of a matchUp between teams
  sideNumber: 1, // optional - only necessary if a participant is part of both teams (edge case!)
  drawId: teamDrawId, // identifies draw in which matchUp is present
});
```

Refused with `INVALID_MATCHUP` when `tieMatchUpId` names a SINGLES or DOUBLES matchUp that is not a line of a TEAM matchUp. A TEAM matchUp itself is refused the same way.

**One player, one team, per event.** A player who belongs to another team of the event (on its roster, or in its
lineUp in any of the event's draws) is refused with `SHARED_INDIVIDUAL_PARTICIPANT`, and `context` names the player
and that team. A player who belongs to no team may be placed: the result is a success with a `NOT_ON_TEAM_ROSTER`
warning (`warnings: [{ code: 'NOT_ON_TEAM_ROSTER', info: { participantIds } }]`), and from then on the player belongs
to that team for the rest of the event.

**Assignment fills a free seat**. A SINGLES line whose side already shows another player, or a DOUBLES line
whose side already shows a full pair, is refused with `EXISTING_PARTICIPANT`; `context` names the holders, the
`collectionId`, `collectionPosition` and `sideNumber`. Change who holds a seat with
[replaceTieMatchUpParticipantId](#replacetiematchupparticipantid), or with a substitution once the line is in play. This is
the rule [matchUpActions](/docs/governors/query-governor#matchupactions) applies when it offers `ASSIGN`. Assigning the
player who already holds the seat is still a success.

---

## bulkMatchUpStatusUpdate

Provides the ability to update the outcomes of multiple matchUps at once. Each outcome is applied with [setMatchUpStatus](#setmatchupstatus), and a result entered in bulk propagates exactly as the same result entered singly.

```ts
const outcomes = [
  {
    tournamentId, // required
    eventId, // required
    drawId, // required — a draw of that event
    matchUpId, // required
    matchUpFormat: 'SET3-S:6/TB7', // optional
    matchUpStatus: COMPLETED,
    winningSide: 1,
    score: {
      sets: [
        { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
        { setNumber: 2, side1Score: 6, side2Score: 4, winningSide: 1 },
      ],
    },
    notes: 'entered from the scorecard', // optional
    // schedule — optional
    // optional — any option below, for this outcome only
  },
];
engine.bulkMatchUpStatusUpdate({
  outcomes,
  // policyDefinitions — optional
  // optional — applied to every outcome; one set on an outcome wins over the same one set here
  allowChangePropagation: false,
  propagateExitStatus: false,
  propagateRetirementAsExit: false,
  disableScoreValidation: false,
  // disableAutoCalc, enableAutoCalc — TEAM matchUps only
  setTBlast: false,
});
```

The options mean what they mean on `setMatchUpStatus`, with the same precedence for the three propagation flags: an applied scoring policy that speaks on a flag wins over the call, and the call decides only where the policy is silent.

Each outcome is one unit, applied whole or not at all. Outcomes are processed in the order given, each against the record as the outcomes before it left it: its tournament, event, draw (which must belong to that event) and matchUp are located, its result is planned, and only then is it written. An outcome that is refused writes nothing, and the outcomes before and after it are still applied. The result has one entry per outcome in `results`, in order: `{ outcomeIndex, tournamentId, eventId, drawId, matchUpId, success, warnings? }` for an outcome written, or the same identifiers with its `error` for one refused (`MISSING_TOURNAMENT_RECORD`, `MISSING_EVENT`, `EVENT_NOT_FOUND`, `MISSING_DRAW_ID`, `DRAW_DEFINITION_NOT_FOUND`, `MISSING_MATCHUP_ID`, `MATCHUP_NOT_FOUND`, or what `setMatchUpStatus` refuses it with). If any outcome is refused, the call also returns the first refusal as its own `error`, with `context.outcomeIndex` naming it, and `committed: true` when some outcome was written; the engine then announces what was written. A malformed `outcomes` (missing or not an array) is refused before any outcome is looked at. Pass `rollbackOnError: true` to make the whole call all or nothing.

This item-by-item behaviour applies **within this one call**. Inside an `executionQueue`, a refused directive stops the queue instead: see [A call, a bulk call's items, and a queue](/docs/engines/mutation-engines#a-call-a-bulk-calls-items-and-a-queue).

---

## checkInParticipant

Set the check-in state for a participant. Used to determine when both participants in a matchUp are available to be assigned to a court. See examples: [Sign-In Management](../concepts/participants.md#sign-in-management), [Participant Check-In](../concepts/matchup-overview.md#participant-check-in).

```ts
engine.checkInParticipant({
  participantId: matchUp.sides[0].participantId, // a participant of the matchUp
  matchUpId,
  drawId,
});
```

---

## checkOutParticipant

```ts
const sideParticipantId = matchUp.sides[0].participantId;
engine.checkInParticipant({ participantId: sideParticipantId, matchUpId, drawId });
engine.checkOutParticipant({
  participantId: sideParticipantId, // a participant checked in to the matchUp
  matchUpId,
  drawId,
});
```

See examples: [Sign-In Management](../concepts/participants.md#sign-in-management).

---

## calculateWinCriteria

Calculates the win criteria for a TEAM tieFormat from its collection values.

```ts
const { valueGoal, aggregateValue } = engine.calculateWinCriteria({
  collectionDefinitions: teamMatchUp.tieFormat.collectionDefinitions, // the tieFormat's collectionDefinitions
  collectionGroups: teamMatchUp.tieFormat.collectionGroups, // optional - the tieFormat's collectionGroups
});
// valueGoal: the value a side must reach (more than half the total value);
// aggregateValue: true instead, when no value total can be determined
```

---

## checkMatchUpIsComplete

Checks if a matchUp is complete: it has a completed matchUpStatus or a winning side.

```ts
const result = engine.checkMatchUpIsComplete({
  matchUp, // required
});
// true for a completed matchUpStatus, else the matchUp's winningSide (1 or 2);
// otherwise nothing (undefined) - not an object with an isComplete key
const isComplete = Boolean(result);
```

---

## competitionScheduleMatchUps

Returns scheduled matchUps across all tournaments in a competition, with support for publish-state filtering and embargo enforcement. See examples: [Querying Published Schedules](../concepts/publishing/publishing-order-of-play.md#querying-published-schedules).

```ts
const {
  completedMatchUps, // completed matchUps (for the filtered date when not using alwaysReturnCompleted)
  mappedParticipants, // { [participantId]: participant } - returned when hydrateParticipants is false
  dateMatchUps, // all incomplete matchUps for the filtered date(s)
  courtPrefix, // court prefix string (returned when withCourtGridRows is true)
  courtsData, // array of court objects, each with a matchUps array
  groupInfo, // group/round-robin information
  venues, // venue data
  rows, // court grid rows (returned when withCourtGridRows is true)
} = engine.competitionScheduleMatchUps({
  courtCompletedMatchUps: true, // boolean - include completed matchUps in court.matchUps; useful for pro-scheduling
  alwaysReturnCompleted: false, // boolean - return completed matchUps regardless of publish state
  activeTournamentId: tournamentId, // optional string - target a specific tournament in multi-tournament competitions
  hydrateParticipants: true, // boolean - defaults to true; when false, sides contain participantId and context-specific attributes only
  participantsProfile: { withISO2: true }, // optional - specify additions to context (see getParticipants())
  // policyDefinitions — optional - e.g. privacy policies
  withCourtGridRows: true, // optional boolean - return { rows } of matchUps for courts laid out as a grid, with empty cells
  minCourtGridRows: 10, // optional integer - minimum number of rows to return
  sortDateMatchUps: true, // boolean - optional - defaults to true
  usePublishState: false, // boolean - filter by publish state: published eventIds, scheduledDates, and embargo timestamps
  contextFilters: { drawIds: [drawId] }, // optional - filters based on context attributes (e.g. drawIds)
  matchUpFilters: { scheduledDate: startDate }, // optional - { scheduledDate, scheduledDates[], courtIds[], stages[], roundNumbers[], matchUpStatuses[], matchUpFormats[], eventIds[], isMatchUpTie }
  sortCourtsData: true, // boolean - optional
  nextMatchUps: true, // boolean - include winnerTo and loserTo matchUps
  status: 'PUBLIC', // optional string - publish status key, defaults to 'PUBLIC'
  matchUps, // optional - the matchUps the caller already holds; see below
});
```

### Reading from matchUps the caller holds

A scheduling client that keeps the competition's matchUps (read with `allCompetitionMatchUps({ inContext: true })`
and kept current as the records change) can pass them as `matchUps`. The method then groups and lays out those
matchUps instead of hydrating every matchUp in the competition again, and returns them as they are: the same objects,
in the same groups and order the hydrating read gives.

`matchUps` is used only for the plain read: without `usePublishState`, `contextFilters`, `contextProfile`,
`policyDefinitions`, `hydrateParticipants`, `alwaysReturnCompleted` or `nextMatchUps`. Each of those shapes the
hydration itself, so a read that asks for any of them ignores `matchUps` and hydrates as before. Without hydration
the result has no `mappedParticipants` or `groupInfo`.

The list must cover the records: every structure's matchUps, each once, and nothing else. A list that does not
(a tournament, draw or matchUp missing or extra) is not used, and the method hydrates as before. Keeping the matchUps
themselves current is the caller's part: a matchUp held from before a change is laid out as it was.

### Publish-state filtering

When `usePublishState: true`, the method reads the `PUBLISH.STATUS` timeItem from the tournament and applies the following filters:

- **Published dates**: only matchUps whose `scheduledDate` is in `orderOfPlay.scheduledDates` are returned. An empty `scheduledDates` array (or omitted) means all dates are published.
- **Published events**: if `orderOfPlay.eventIds` is non-empty, only matchUps from those events are returned.
- **Published draws**: only matchUps from published draws are included, determined by event-level publish status.

### Embargo enforcement

When `usePublishState: true`, this method also enforces [embargo](../concepts/publishing/publishing-embargo.md) timestamps at all levels:

- **Order of Play embargo**: returns empty `dateMatchUps` if the OOP embargo timestamp has not passed
- **Draw embargo**: filters out matchUps from embargoed draws
- **Stage embargo**: filters out matchUps from embargoed stages
- **Structure embargo**: filters out matchUps from embargoed structures
- **Round-level filtering**: `roundLimit` on a structure caps which rounds appear in the schedule. `scheduledRounds` is an override map for per-round control within the ceiling — unlisted rounds pass through normally; `{ published: false }` hides the round; embargoed rounds are returned **without schedule data** (schedule stripped) until the embargo passes. See [Scheduled Rounds](../concepts/publishing/publishing-embargo.md#scheduled-rounds).

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for details on how embargo timestamps work.

---

## describeOutcome

Says, in plain statements, what one `setMatchUpStatus` call changed in a draw. It takes the `outcomeAccount` that `setMatchUpStatus` returns when called with `returnOutcomeAccount: true`. The account is data: an ordered list of events (a result entered, changed or removed; a participant placed, removed or moved to the other side; a BYE placed or removed; a team line-up set, removed, rearranged or left behind; a round robin group completed, reopened or reordered), each naming the request or the earlier event it follows from. The same account always gives the same statements.

```ts
const { outcomeAccount } = engine.setMatchUpStatus({
  outcome: { matchUpStatus: WALKOVER, winningSide: 1 },
  returnOutcomeAccount: true,
  matchUpId,
  drawId,
});

const { statements, text } = engine.describeOutcome({
  outcomeAccount, // required — as returned by setMatchUpStatus
  withNames: false, // optional boolean — name participants from the tournament record; otherwise Participant A, B, …
  detail: false, // optional boolean — also say where a team's own line-up was set or removed beside it
});

// statements: [{ eventId, text }], one per event that is said
// text: the statements joined into one paragraph
```

For a quarterfinal result in a feed-in draw:

```text
Main, Quarterfinal, match 2: Participant A defeated Participant B, 6-1 6-2.
Participant A advances to Main, Semifinal, match 1, side 2.
Participant B moves to Consolation, C-Semifinal-Q, match 1, side 2 as the loser of Main, Quarterfinal, match 2.
Participant B goes on through the BYE to Consolation, C-Semifinal, match 1, side 2.
```

The account reports what the stored draw holds after the call. A line-up that stands beside a team it does not belong to, or that stays on a side its team has left, is said as such.

---

## disableTieAutoCalc

Disable default behavior of auto calculating TEAM matchUp scores.

```ts
engine.disableTieAutoCalc({ drawId: teamDrawId, matchUpId: teamMatchUpId });
```

This is a **per-matchUp** override — "this particular tie's score was entered by hand". Resume calculation
explicitly with `enableTieAutoCalc`; clearing a score is a separate operation. See
[Manual TEAM results](../concepts/manual-team-results.md) for score/edit/clear behavior and the UI flow.
To state that an entire competition publishes only team results and never line detail,
declare [`scoreSource: REPORTED`](/docs/concepts/tieFormat#score-source--derived-vs-reported) on the
tieFormat instead: it is inherited by every tie under it and carries no per-matchUp state.

---

## enableTieAutoCalc

Re-enable default behavior of auto calculating TEAM matchUp scores, and trigger auto calculation.

```ts
engine.enableTieAutoCalc({ drawId: teamDrawId, matchUpId: teamMatchUpId });
```

Recomputes the parent TEAM result from its current lines, subject to normal progression checks.
See [Manual TEAM results](../concepts/manual-team-results.md) for the distinction between clearing a
score and restoring automatic calculation.

---

## drawMatchUps

Returns matchUps from a specific draw with filtering options, grouped by state.

```ts
const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps } = engine.drawMatchUps({
  drawId, // required
  matchUpFilters: { roundNumbers: [1] }, // optional - filter criteria
  inContext: true, // optional - add context attributes
});
```

---

## eventMatchUps

Returns matchUps from a specific event with filtering options, grouped by state.

```ts
const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps } = engine.eventMatchUps({
  eventId, // required
  matchUpFilters: { roundNumbers: [1] }, // optional
  inContext: true, // optional
});
```

---

## filterMatchUps

Filters matchUps based on provided criteria.

```ts
const filteredMatchUps = engine.filterMatchUps({
  matchUps, // required - matchUps to filter
  roundNumbers: [1], // filter criteria, passed at the top level, e.g. roundNumbers, matchUpStatuses
  matchUpStatuses: [TO_BE_PLAYED],
});
// returns the filtered array itself, not an object; without a matchUps array it returns []
```

---

## findMatchUp

Finds a matchUp by `matchUpId`. If `drawId` is not provided, performs a brute-force search across all tournament matchUps. The matchUp is always returned in context (a copy hydrated with `drawId`, `structureId`, participants, etc.).

```ts
const {
  matchUp, // HydratedMatchUp — the found matchUp
} = engine.findMatchUp({
  matchUpId, // required — matchUp to find
  drawId, // optional — narrows search scope; auto-resolved if omitted
  eventId, // optional — narrows search scope
  nextMatchUps: true, // optional boolean — include winnerTo and loserTo matchUp details
  afterRecoveryTimes: false, // optional boolean — include recovery time calculations
  participantsProfile: { withISO2: true }, // optional — control participant hydration (see getParticipants())
  // contextProfile — optional — control which context attributes are included
  // contextContent — optional — pre-computed context content (optimization)
});
```

---

## getAllDrawMatchUps

Returns all matchUps from all structures in a draw.

```ts
const { matchUps } = engine.getAllDrawMatchUps({
  drawId, // required
  inContext: true, // optional
});
```

---

## getAllStructureMatchUps

Returns all matchUps of a structure.

```ts
const { matchUps } = engine.getAllStructureMatchUps({
  drawId, // required with structureId
  structureId, // required unless structure is given
  // structure — optional - the structure object itself
  inContext: true, // optional
});
```

---

## getCheckedInParticipantIds

Returns the ids checked in for a hydrated matchUp. A side is counted as checked in when all its individuals
are, and a side checked in (from a record predating 7.0.0) checks in its individuals. Every hydrated matchUp
already carries `checkedInParticipantIds` and `allParticipantsCheckedIn`. For the desk's view, with names and
counts, see `getMatchUpCheckInState`.

```ts
const { checkedInParticipantIds, allParticipantsCheckedIn, allRelevantParticipantIds } =
  engine.getCheckedInParticipantIds({
    matchUp, // required — hydrated ({ inContext: true })
  });
```

---

## getCompetitionMatchUps

Returns matchUps from all tournaments in a competition.

```ts
const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps } =
  competitionEngine.getCompetitionMatchUps({
    // the engine passes the tournamentRecords it holds; called directly, tournamentRecords is required
    matchUpFilters: { roundNumbers: [1] }, // optional
  });
```

---

## getDualIssues

What is wrong with a TEAM dual, for a scorecard to show. Reports only; changes nothing. Codes are
`dualIssueConstants`.

Per line (`matchUpId` and `collectionId` name the line):

- `LINEUP_INCOMPLETE`: a side has no participant, or a doubles side has one (`sideNumber`)
- `DUPLICATE_IN_COLLECTION`: one participant on two lines of a collection (`participantIds`, `matchUpIds`)
- `INELIGIBLE_GENDER`: a participant does not fit the line's or collection's gender; a MIXED doubles pair must
  be one of each (`info` is the gender required)
- `INELIGIBLE_CATEGORY`: a participant's birth date is outside the category's ages on the considered date
- `SCORE_INCOMPLETE`: a COMPLETED line holds a set its format cannot finish on (`info` names the set)
- `MISSING_REASON`: a RETIRED or DEFAULTED line has no status code (`info` is the status)

Per dual:

- `DUAL_DECIDED`: a team has won with lines still unplayed (`matchUpIds`)
- `MANUAL_SCORE`: automatic team scoring is off (`disableTieAutoCalc`, or a score set with `disableAutoCalc`)
- `MANUAL_SCORE_DIVERGES`: the held score differs from what the lines produce (`info` is the lines' score)

```ts
const { issues } = engine.getDualIssues({
  matchUpId: teamMatchUpId, // required unless matchUp is given: the TEAM dual
  drawId: teamDrawId, // optional; resolved from matchUpId when absent
  // matchUp — optional — a hydrated dual, used as is
  consideredDate: '2026-06-01', // optional — the date ages are measured on; default the dual's scheduled date. Without one, ages are not checked
});
// issues: [{ code, matchUpId?, matchUpIds?, collectionId?, participantIds?, sideNumber?, info? }]
```

---

## getEventMatchUpFormatTiming

Returns format timing configuration for an event. When `categoryType` is not supplied it is resolved from the event's own category.

```ts
const { eventMatchUpFormatTiming } = engine.getEventMatchUpFormatTiming({
  eventId, // required
  matchUpFormats: ['SET3-S:6/TB7'], // optional - can be retrieved from policy
  categoryType: 'ADULT', // optional - falls back to the event's category when not supplied
});
```

See [queryGovernor.getEventMatchUpFormatTiming](/docs/governors/query-governor#geteventmatchupformattiming) for category resolution details.

---

## getMatchUpCheckInState

Who is at the desk for a matchUp: each individual who may check in (an INDIVIDUAL side, or each member of a
PAIR or TEAM side; never the PAIR or TEAM itself), whether they have, and the counts. One call for a check-in
desk, so a client does not re-derive the membership rule. Who attested a check-in is not included; that is
`getMatchUpCheckInHistory`'s, which a server can gate on its own.

```ts
const { participants, total, checkedInCount, allCheckedIn, partial } = engine.getMatchUpCheckInState({
  matchUpId, // required unless matchUp is given
  drawId, // optional; resolved from matchUpId when absent
  matchUp, // optional — a hydrated matchUp, used as is
});
// participants: [{ participantId, participantName, sideNumber, checkedIn }], side 1 first
// allCheckedIn is false when there is nobody to check in; partial means some but not all
```

---

## getMatchUpCompetitiveProfile

Returns the competitive profile of a matchUp that has a `winningSide`: its band (`competitiveness`) from the score
spread, and, when `scaleName` is given, the signed rating delta between the sides and its band. A matchUp with no
`winningSide` is refused with `INVALID_VALUES`. The bands resolve as described in
[Where the bands come from](../policies/competitiveBands.md#where-the-bands-come-from).

```ts
const { competitiveness, pctSpread, perspectiveSideNumber, signedDelta, deltaBand } =
  engine.getMatchUpCompetitiveProfile({
    matchUp: matchUps.find((m) => m.drawId === drawId && m.winningSide), // required - a matchUp with a winningSide
    profileBands: { DECISIVE: 20, ROUTINE: 50 }, // optional - { DECISIVE, ROUTINE }; overrides the competitive bands policy
    // policyDefinitions — optional - a competitive bands policy, ahead of an attached one
    // scaleName — optional - e.g. 'WTN'; engages the signed rating delta
    // deltaBands — optional - overrides the policy's deltaBands
    // participantId — optional - the perspective for signedDelta
    // sideNumber — optional - the perspective for signedDelta
    // scaleAccessor — optional
    // ascending — optional - the direction of a scale ratingsParameters does not know
    // singlesForDoubles — optional
  });
// competitiveness: 'DECISIVE' | 'ROUTINE' | 'COMPETITIVE'; pctSpread: 0-100
// perspectiveSideNumber and signedDelta only with scaleName; deltaBand only when deltaBands resolve
```

---

## getMatchUpContextIds

The `drawId`, `eventId`, `structureId` and `tournamentId` of the matchUp with `matchUpId`, found in the in-context `matchUps` passed. It reads only those params; `tools.matchUps.getMatchUpContextIds` is the same function for matchUps you hold. Full reference: [`getMatchUpContextIds`](/docs/implementation/records/getMatchUpContextIds).

```ts
const { drawId, eventId, structureId, tournamentId } = engine.getMatchUpContextIds({ matchUps, matchUpId });
```

## getMatchUpDailyLimits

Returns daily participation limits for matchUps: the limits stored on the tournament, else the scheduling policy's. `undefined` when neither is present.

```ts
const { matchUpDailyLimits } = engine.getMatchUpDailyLimits();
```

See [queryGovernor.getMatchUpDailyLimits](/docs/governors/query-governor#getmatchupdailylimits) for
the `undefined`-means-no-limit contract.

---

## getMatchUpDailyLimitsUpdate

Returns the methods that replay the loaded tournaments' daily limits (the `scheduleLimits` extension) on another
engine, e.g. to sync local changes to a server. Takes no parameters; reads the loaded tournament records.

```ts
const { methods } = engine.getMatchUpDailyLimitsUpdate();
// methods: [{ method: 'addExtension', params: { extension, discover: true } }, ...]
```

---

## getMatchUpDependencies

Builds a directed acyclic graph (DAG) of matchUp dependencies across all structures and draws. Returns the complete transitive closure of upstream matchUpIds, direct downstream dependents, optional participant tracking, and cross-structure POSITION link dependencies (e.g., Round Robin → Playoff).

Used internally by the [automated scheduling](../concepts/automated-scheduling.md) pipeline to enforce dependency ordering, recovery time, and participant conflict constraints. Also used by the `DependencyAdapter` pattern in `courthive-components` for interactive [scheduling profile](../concepts/scheduling-profile.mdx) validation.

```ts
const {
  matchUpDependencies, // Record<matchUpId, { matchUpIds, dependentMatchUpIds, participantIds, sources }>
  sourceMatchUpIds, // Record<matchUpId, string[]> — direct feeder matchUpIds
  positionDependencies, // Record<structureId, string[]> — cross-structure POSITION link deps
  matchUps, // HydratedMatchUp[] — the matchUps used for analysis
} = engine.getMatchUpDependencies({
  includeParticipantDependencies: true, // optional boolean (default false)
  // drawDefinition — optional — scope to a single draw
  // matchUps — optional — pre-fetched inContext matchUps
  // matchUpIds — optional — restrict to specific matchUpIds
  drawIds: [drawId], // optional — restrict to specific drawIds
});
```

For full documentation including return value details, cross-structure awareness, scheduling integration, and the DependencyAdapter pattern, see [getMatchUpDependencies in the Query Governor](./query-governor.md#getmatchupdependencies).

---

## getMatchUpFormat

Returns the matchUp format for a matchUp.

```ts
const { matchUpFormat } = engine.getMatchUpFormat({
  matchUpId, // one of matchUpId, structureId, drawId or eventId is required
  structureId, // optional
  drawId, // optional
  eventId, // optional
});
```

---

## getMatchUpFormatTiming

Returns timing parameters for a matchUp format.

```ts
const { averageMinutes, recoveryMinutes, typeChangeRecoveryMinutes, overnightMinutes, recoveryFromPlayedMinutes } =
  engine.getMatchUpFormatTiming({
    matchUpFormat: 'SET3-S:6/TB7', // required
    eventType: SINGLES, // optional - defaults to SINGLES
    categoryName: 'U18', // optional
    categoryType: 'JUNIOR', // optional
    // policyDefinitions — optional - evaluate against a policy not attached to the record
    playedMinutes: 95, // optional - measured duration; keys byPlayedMinutes bands
  });
```

See [queryGovernor.getMatchUpFormatTiming](/docs/governors/query-governor#getmatchupformattiming) for the full parameter and return reference.

---

## getMatchUpFormatTimingUpdate

Returns the methods that replay the loaded tournaments' matchUpFormat timing (the `scheduleTiming` extension) on
another engine, e.g. to sync local changes to a server. Takes no parameters; reads the loaded tournament records.

```ts
const { methods } = engine.getMatchUpFormatTimingUpdate();
// methods: [{ method: 'addExtension', params: { extension, discover: true } }, ...]
```

---

## getMatchUpParticipantIds

The ids of a hydrated matchUp's participants. `individualParticipantIds` is who may check in.

```ts
const { individualParticipantIds, sideParticipantIds, nestedIndividualParticipantIds, allRelevantParticipantIds } =
  engine.getMatchUpParticipantIds({
    matchUp, // required — hydrated ({ inContext: true })
  });
```

Potential participants (the possible winners of a feeding matchUp) are not included.

---

## getMatchUpScheduleDetails

Returns detailed schedule information for a matchUp, including its live duration as `schedule.time` and `schedule.milliseconds` (read at [competition time](/docs/concepts/competition-clock#live-matchup-duration)). See [`getMatchUpScheduleDetails`](/docs/governors/query-governor#getmatchupscheduledetails) for the full shape.

```ts
const { schedule } = engine.getMatchUpScheduleDetails({
  matchUp, // required — hydrated ({ inContext: true }); a matchUpId is not resolved
  drawId, // optional
});
```

---

## getMatchUpType

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`getMatchUpType`](/docs/implementation/records/getMatchUpType).

## getMatchUpUpset

Whether a matchUp's result was an upset: the side that lost was the stronger on the chosen basis.

```ts
const { isUpset, basis, winningSide, winnerValue, loserValue, info } = engine.getMatchUpUpset({
  matchUp: matchUps.find((m) => m.drawId === drawId && m.winningSide), // required: a matchUp object, e.g. from allTournamentMatchUps({ inContext: true })
  scaleType: 'SEEDING', // optional: 'SEEDING' (default), 'RANKING' or 'RATING'
  // scaleName — required for RANKING and RATING, e.g. 'WTN'
  // scaleAccessor — optional: overrides the scale's declared value accessor
  // ascending — optional: a RATING scale's direction, for a scale ratingsParameters does not know
  // singlesForDoubles — optional: rate a doubles matchUp by its players' SINGLES values
});
```

- **Only a fully scored result can be an upset**: `COMPLETED`, with a `winningSide` and a score whose every set is
  finished and legal under the matchUp's `matchUpFormat` (the same completeness rule the score-entry dialog applies).
  A retirement, walkover or default answers `isUpset: false` with `info: 'not a fully scored result'`.
- **SEEDING**: the loser was seeded and the winner was unseeded or a lower seed (a higher number). `~` is
  unseeded; a seed block such as `5-8` counts as its first seed.
- **RANKING**: a lower ranking position is stronger. Both sides need a value on `scaleName`.
- **RATING**: the direction is the scale's own, from `ratingsParameters` (lower WTN is stronger; higher UTR, ELO,
  DUPR are). Values may be stored as strings. A pair is rated by its players' mean. Both sides need a value; a
  scale of unknown direction is an error unless `ascending` is given.

Ratings and rankings are read from the hydrated participants (`participant.ratings` / `participant.rankings` by
matchUpType), as `getEventData` and `allTournamentMatchUps({ inContext: true })` provide them.

---

## getMatchUpsStats

Returns the competitive-band distribution of a collection of matchUps, as percentages.

```ts
const { competitiveBands } = engine.getMatchUpsStats({
  matchUps, // required
  profileBands: { DECISIVE: 20, ROUTINE: 50 }, // optional - overrides the attached competitive bands policy
});
// e.g. { COMPETITIVE: 28.57, ROUTINE: 71.43, DECISIVE: 0, WALKOVER: 0, RETIRED: 0 }
```

---

## getModifiedMatchUpFormatTiming

Returns timing with custom modifications applied.

```ts
const { matchUpFormat, averageTimes, recoveryTimes } = engine.getModifiedMatchUpFormatTiming({
  matchUpFormat: 'SET3-S:6/TB7', // required
  eventId, // optional
});
```

---

## getParticipantResults

Returns results for participants across matchUps.

```ts
const { participantResults } = engine.getParticipantResults({
  matchUps: matchUps.filter((m) => m.structureId === structureId), // required
});
```

---

## getPredictiveAccuracy

Returns accuracy metrics for predictive algorithms.

```ts
const { accuracy } = engine.getPredictiveAccuracy({
  scaleName: 'WTN', // required - e.g. 'WTN'
  matchUps, // optional - inContext matchUps; otherwise read from the tournament record
});
```

---

## getRoundMatchUps

Groups the matchUps passed by round.

```ts
const { roundMatchUps, roundNumbers, roundProfile } = engine.getRoundMatchUps({
  matchUps, // required - the matchUps to group
  interpolate: true, // optional
});
// roundMatchUps: { [roundNumber]: matchUps }
```

---

## getRounds

Returns round information for the tournament's matchUps.

```ts
const { rounds, excludedRounds } = engine.getRounds({
  matchUpFilters: { eventIds: [eventId] }, // optional - narrows the matchUps read
  // inContextMatchUps — optional - matchUps to read instead
  scheduleDate: startDate, // optional
  venueId, // optional
});
```

---

## getHomeParticipantId

```ts
const { homeParticipantId } = engine.getHomeParticipantId({ matchUp });
```

Returns only the stored value. To infer the home side from the venue or the host organisation when none is stored,
see [`resolveHomeParticipantId`](/docs/governors/query-governor#resolvehomeparticipantid).

---

## isValidMatchUpFormat

Validates a matchUp format code. Returns a boolean, not an object.

```ts
const valid = engine.isValidMatchUpFormat({
  matchUpFormat: 'SET3-S:6/TB7', // required - a matchUpFormat code string
});
```

---

## matchUpActions

Returns available actions for a matchUp. The returned `validActions` array contains action objects with `type`, `method`, and `payload` that can be dispatched. Action types include `SCORE`, `STATUS`, `SCHEDULE`, `REFEREE`, `PENALTY` (the `ADD_PENALTY` constant), `START`, and `END`.

```ts
const {
  validActions, // array of action objects
  withheldActions, // optional — actions a later result does not allow, and why
  structureIsComplete, // boolean — all matchUps in the structure are complete
  isDoubleExit, // boolean — matchUp has DOUBLE_WALKOVER or DOUBLE_DEFAULT
  isByeMatchUp, // boolean — matchUp involves a BYE
} = engine.matchUpActions({
  matchUpId, // required — target matchUp
  drawId, // optional — resolved by engine; auto-resolved via brute force if omitted
  // policyDefinitions — optional — override matchUp action policies
  sideNumber: 1, // optional — restrict actions to a specific side (1 or 2)
  // participantId — optional — scope actions to a specific participant
  enforceGender: false, // optional boolean — enforce gender restrictions for tie matchUp assignments
  // tournamentParticipants — optional — pre-fetched participants (optimization)
  // inContextDrawMatchUps — optional — pre-fetched inContext matchUps (optimization)
  // matchUpsMap — optional — pre-fetched matchUps map (optimization)
});
```

`CLEAR_SCORE` is in `validActions` exactly where the clear would succeed. Where the matchUp has a result that a later
one holds, it is in `withheldActions` instead:

```js
[{ type: 'CLEAR_SCORE', code: 'ERR_RESULTS_DOWNSTREAM', context: { blockingMatchUpId } }];
```

The code and `blockingMatchUpId` are the ones `setMatchUpStatus` returns when the clear is tried. The blocking matchUp is
the result to clear first. For a line of a TEAM matchUp it is the result that depends on the TEAM matchUp. Without a
`context`, a carried exit holds the clear and no single result can be named. An exit carried to this matchUp is changed
where it was entered, so nothing is listed for it. `withheldActions` is absent when nothing is withheld.

---

## projectMatchUpsFinish

How close each matchUp is to its end, from its score alone: the points and minutes expected to be left, a range, the chance it ends in the set in play, how complete it is, each side's chance of winning, and the order the matchUps are expected to finish in. Team matchUps are projected through their tieFormat's values. See [Finish Projection](../concepts/finish-projection).

```ts
const { projections, order } = engine.projectMatchUpsFinish({
  matchUps, // required - hydrated matchUps; completed ones are left out
  now: '2026-12-26T15:00:00Z', // optional - ISO string or epoch milliseconds
  assumptions: { serverPointWin: 0.62 }, // optional - also averageMinutes
});
```

---

## participantScheduledMatchUps

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`participantScheduledMatchUps`](/docs/implementation/records/participantScheduledMatchUps).

## removeMatchUpSideParticipant

Removes participant assigned to AD_HOC matchUp.

```ts
// an AD_HOC matchUp with a participant assigned to side 1
const adHocDrawId = 'docs-adhoc-draw';
const { matchUps: adHocMatchUps } = engine.generateAdHocMatchUps({
  drawId: adHocDrawId,
  matchUpsCount: 1,
  newRound: true,
});
engine.addAdHocMatchUps({ drawId: adHocDrawId, matchUps: adHocMatchUps });
const adHocMatchUpId = adHocMatchUps[0].matchUpId;
const adHocParticipantId = engine.getEvent({ drawId: adHocDrawId }).event.entries[0].participantId;
engine.assignMatchUpSideParticipant({
  participantId: adHocParticipantId,
  sideNumber: 1,
  matchUpId: adHocMatchUpId,
  drawId: adHocDrawId,
});

engine.removeMatchUpSideParticipant({
  sideNumber: 1, // optional - 1 or 2; without it both sides are cleared
  matchUpId: adHocMatchUpId, // required
  drawId: adHocDrawId, // required
});
```

Refused with `CANNOT_REMOVE_PARTICIPANTS`, writing nothing and sending no notice, while the matchUp holds a result (a
`winningSide`, a score with a value, or a completed or double-exit status; clear the result first), and when the side
holds no participant. `matchUpActions` offers `REMOVE_PARTICIPANT` only where neither applies.

---

## replaceTieMatchUpParticipantId

```ts
const [existingParticipantId, newParticipantId] = team1.individualParticipantIds;
engine.assignTieMatchUpParticipantId({ participantId: existingParticipantId, tieMatchUpId, drawId: teamDrawId });

engine.replaceTieMatchUpParticipantId({
  existingParticipantId,
  newParticipantId, // a teammate
  tieMatchUpId,
  drawId: teamDrawId,
});
```

The new player follows the rule of [assignTieMatchUpParticipantId](#assigntiematchupparticipantid): refused when on another team of the event, a `NOT_ON_TEAM_ROSTER` warning when on none.

Refused with `INVALID_MATCHUP` when `tieMatchUpId` names a SINGLES or DOUBLES matchUp that is not a line of a TEAM matchUp. A TEAM matchUp itself is refused the same way.

---

## removeTieMatchUpParticipantId

```ts
const assignedParticipantId = team1.individualParticipantIds[0];
engine.assignTieMatchUpParticipantId({ participantId: assignedParticipantId, tieMatchUpId, drawId: teamDrawId });

engine.removeTieMatchUpParticipantId({
  participantId: assignedParticipantId, // id of INDIVIDUAL or PAIR be removed
  tieMatchUpId, // tieMatchUp, matchUpType either DOUBLES or SINGLES
  drawId: teamDrawId, // draw within which tieMatchUp is found
});
```

Refused with `INVALID_MATCHUP` when `tieMatchUpId` names a SINGLES or DOUBLES matchUp that is not a line of a TEAM matchUp. A TEAM matchUp itself is refused the same way.

---

## removeDelegatedOutcome

Removes a delegated outcome from a matchUp. Announced with `MODIFY_MATCHUP`, as `setDelegatedOutcome` is; a matchUp with
no delegated outcome sends nothing.

```ts
const delegated = { score: { sets: [{ setNumber: 1, side1Score: 6, side2Score: 2, winningSide: 1 }] } };
engine.setDelegatedOutcome({ matchUpId, drawId, outcome: delegated });

engine.removeDelegatedOutcome({
  matchUpId, // required
  drawId, // required
  disableNotice: false, // optional boolean - send no notice
});
```

---

## resetMatchUpLineUps

Clears lineups from a TEAM matchUp.

```ts
engine.resetMatchUpLineUps({
  matchUpId: teamMatchUpId, // required
  drawId: teamDrawId, // required
});
```

---

## resetAdHocMatchUps

Will remove all results (scores) and optionally all participant assignments from specified matchUps (via matchUpIds or roundNumbers).

Each matchUp is reset as one unit: its scorecard and, with `removeAssignments`, its line-ups, its blank outcome with what that propagates, and its side assignments. A unit that is refused at any step leaves that matchUp exactly as it was. MatchUps are reset in order and every one is attempted. The result has one entry per matchUp in `results`: `{ index, matchUpId, success }` or `{ index, matchUpId, error }` (an unknown ID is `MATCHUP_NOT_FOUND`). If any is refused, the call returns the first refusal as its own `error`; the matchUps reset before and after it stay reset, and the result then carries `committed: true` so the engine announces them.

This item-by-item behaviour applies **within this one call**. Inside an `executionQueue`, a refused directive stops the queue instead: see [A call, a bulk call's items, and a queue](/docs/engines/mutation-engines#a-call-a-bulk-calls-items-and-a-queue).

```ts
// an AD_HOC draw with a first round
const adHocDrawId = 'docs-adhoc-draw';
const { matchUps: adHocMatchUps } = engine.generateAdHocMatchUps({
  drawId: adHocDrawId,
  matchUpsCount: 2,
  newRound: true,
});
engine.addAdHocMatchUps({ drawId: adHocDrawId, matchUps: adHocMatchUps });

const result = engine.resetAdHocMatchUps({
  removeAssignments: true, // optional; remove all assigned participants
  roundNumbers: [1], // one of roundNumbers or matchUpIds is required
  // matchUpIds — one of roundNumbers or matchUpIds is required
  // structureId — optional - defaults to the structure holding matchUpIds, else the draw's first structure
  drawId: adHocDrawId, // required
});
```

---

## resetScorecard

Removes all scores from `tieMatchUps` within a TEAM `matchUp`; preserves `lineUps`. If `tiebreakReset` is true, checks whether a "Tiebreaker" collectionDefinition was added to the matchUp's tieFormat and resets it back to the inherited tieFormat if so.

Validates that the matchUp is `{ matchUpType: TEAM }` and that there are no active downstream matchUps (returns `CANNOT_CHANGE_WINNING_SIDE` error if downstream is active).

```ts
engine.resetScorecard({
  matchUpId: teamMatchUpId, // required — must be a TEAM matchUp
  drawId: teamDrawId, // required — resolved to drawDefinition by engine
  tiebreakReset: true, // optional boolean — check for added tiebreak collectionDefinition and reset tieFormat
});
```

---

## resetTieFormat

Remove the `tieFormat` from a TEAM `matchUp` if there is a `tieFormat` further up the hierarchy; modifies `matchUp.tieMatchUps` to correspond.

```ts
engine.resetTieFormat({
  tournamentId, // required
  matchUpId: teamMatchUpId, // must be a TEAM matchUp
  drawId: teamDrawId, // required
  // uuids — optional - in client/server scenarios generated matchUps must have equivalent matchUpIds
});
```

---

## setDelegatedOutcome

Sets a delegated outcome for a matchUp (e.g., referee decision, or a crowd-sourced
score the tournament director has accepted as provisional).

The `outcome` is the canonical outcome shape. Its `score` may be supplied either
as pre-derived per-side strings (`{ scoreStringSide1, scoreStringSide2 }`) or as a
canonical `{ sets }` array. When only `sets` is supplied, the per-side score
strings are derived internally via `generateScoreString`, so callers never have to
round-trip the score into strings.

```ts
engine.setDelegatedOutcome({
  matchUpId, // required
  drawId, // required
  // required - { score: { sets } | { scoreStringSide1, scoreStringSide2 }, winningSide?, matchUpStatus? }
  outcome: {
    score: {
      sets: [
        { setNumber: 1, side1Score: 6, side2Score: 4, winningSide: 1 },
        { setNumber: 2, side1Score: 6, side2Score: 3, winningSide: 1 },
      ],
    },
    winningSide: 1,
    matchUpStatus: COMPLETED,
  },
});
```

---

## setMatchUpFormat

Sets the `matchUpFormat` for a specific `matchUp` or for any scope within the hierarchy of a `tournamentRecord`.

:::info
If an array of `scheduledDates` is provided then `matchUps` which have `matchUpStatus: TO_BE_PLAYED` and are scheduled to be played on the specified dates will have their `matchUpFormat` fixed rather than inherited. This means that subsequent changes to the parent `structure.matchUpFormat` will have no effect on such `matchUps`.

The `force` attribute will remove the `matchUpFormat` from all targeted `matchUps` which have `matchUpStatus: TO_BE_PLAYED`; this allows the effect of using `scheduledDates` to be reversed. Use of this attribute will have no effect if `scheduledDates` is also provided.

An explicitly empty `scheduledDates: []` selects no matchUps, even when `force` is true. Omit `scheduledDates` to clear all targeted unplayed overrides. Scored matchUps retain their formats. MatchUp format changes are included in `modificationsCount` and emit `MODIFY_MATCHUP` notices.

:::

```ts
engine.setMatchUpFormat({
  matchUpFormat: 'SET3-S:6/TB7', // CODES matchUpFormatCode
  eventType: SINGLES, // optional - restrict to SINGLES or DOUBLES

  // matchUpId — optional - set matchUpFormat for a specific matchUp
  drawId, // required only if matchUpId, structureId or structureIds is present
  force: false, // optional boolean - when setting for structure, draws or events, strip any defined matchUpFormat from all TO_BE_PLAYED matchUps

  // scoping options
  scheduledDates: [startDate], // optional - ['2022-01-01']
  // stageSequences — optional - [1, 2]
  // structureIds — optional - ['structureId1', 'structureId2']
  structureId, // optional
  // eventIds — optional - ['eventId1', 'eventId2']
  // eventId — optional
  // drawIds — optional - ['drawId1', 'drawId2']
  // stages — optional - ['MAIN', 'CONSOLATION']
});
```

---

## setMatchUpNotes

Writes, replaces or removes the `notes` of a `matchUp`, of a TEAM `matchUp` or one of its lines, or of a BYE. Nothing
else changes: the result, the status and everything they sent on in the draw stay as they are. Announced with
`MODIFY_MATCHUP`; the text that is already there is accepted and announces nothing.

```ts
engine.setMatchUpNotes({
  notes: 'Played before the final was corrected: 6-3 6-3', // required - '' or null removes the notes
  matchUpId, // required
  drawId, // required
});
```

Notes are for those who run the event. Reads with `usePublishState: true` leave the notes of matchUps out.

[`setMatchUpStatus`](#setmatchupstatus) also takes `notes`, to store them together with a result. Without an outcome
that call takes the result away, so use `setMatchUpNotes` for a note alone.

---

## setMatchUpState

**Removed in 8.0.0.** This was the internal state writer behind [`setMatchUpStatus`](#setmatchupstatus), and called
directly it could refuse a result after writing part of it. It is no longer on `matchUpGovernor`, and a call through
an engine returns `METHOD_REMOVED`. Use `setMatchUpStatus`.

---

## setMatchUpStatus

Sets either matchUpStatus or score and winningSide; values to be set are passed in outcome object. Handles any winner/loser participant movements within or across structures, including multi-level consolation propagation (e.g., COMPASS draws). See examples: [Setting Scores](../concepts/matchup-overview.md#setting-scores), [MatchUp Operations](../engines/engine-middleware.md#matchup-operations), [Real-World Example: Live Scoring Updates](../engines/mutation-engines.md#real-world-example-live-scoring-updates).

```ts
const outcome = {
  matchUpStatus: RETIRED, // optional — e.g. COMPLETED, RETIRED, WALKOVER, DEFAULTED, DOUBLE_WALKOVER
  sideStatusCodes: { 2: 'RJ' }, // optional — reason codes keyed by side, e.g. { 2: 'DM' }; replaces the reasons held
  // matchUpStatusCode — optional — reason code for a status that belongs to the match (ABANDONED, CANCELLED, INCOMPLETE)
  // clearStatusCodes — optional boolean — remove the reasons held; with neither of the above, reasons that still describe the result are kept
  winningSide: 1, // optional — 1 or 2
  // optional — { sets } — see note; per-side strings are derived, not accepted
  score: {
    sets: [
      { setNumber: 1, side1Score: 6, side2Score: 3, winningSide: 1 },
      { setNumber: 2, side1Score: 2, side2Score: 1 },
    ],
  },
  matchUpFormat: 'SET3-S:6/TB7', // optional — override matchUpFormat for this matchUp
};

engine.setMatchUpStatus({
  matchUpId, // required
  drawId, // required — resolved to drawDefinition by engine
  outcome, // optional — score/status/winningSide object

  matchUpFormat: 'SET3-S:6/TB7', // optional — set matchUpFormat before applying score (validated against); a score with no resolvable format is refused
  disableScoreValidation: false, // optional boolean — skip score validation, including the completeness rule below
  allowChangePropagation: false, // optional boolean — allow winner/loser swap to propagate through structures; a scoring policy that sets it wins
  propagateExitStatus: false, // optional boolean — propagate exit status (WALKOVER, etc.) to consolation matchUps; a scoring policy that sets it wins
  propagateRetirementAsExit: false, // optional boolean — with propagateExitStatus, carry a RETIRED loser on as an exit (default false); a scoring policy that sets it wins
  // disableAutoCalc — optional boolean — applies only to TEAM matchUps
  // enableAutoCalc — optional boolean — applies only to TEAM matchUps
  setTBlast: false, // optional boolean — when true, tiebreak score appears last in set score string
  // policyDefinitions — optional — scoring policies
  tournamentId, // optional — for multi-tournament operations
  eventId, // optional — helps resolve drawDefinition
  notes: 'retired in the second set', // optional — add note (string) to matchUp object
  returnOutcomeAccount: false, // optional boolean — add `outcomeAccount` to a successful result; see describeOutcome

  schedule: {
    // optional — set schedule items alongside status
    // courtIds — optional — applies only to TEAM matchUps => creates .allocatedCourts
    courtId, // optional — requires scheduledDate
    venueId, // optional
    scheduledDate: startDate, // optional
    scheduledTime: '10:00', // optional
    startTime: '10:05', // optional
    endTime: '11:20', // optional
  },
});
```

### A refused result writes nothing

Under the sole 8.0.0 outcome pipeline (`v2`), `setMatchUpStatus` returns a refusal before it writes anything: the record
is left exactly as it was and nothing is announced. This includes a result refused over a loser seat
downstream that cannot be filled, reached directly or through exit propagation: a seat already holding that
participant (`ERR_EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT`) or one held by a BYE placed there by hand
(`ERR_OCCUPIED_DRAW_POSITION`). It holds with several tournament records loaded too: every record the call names is
copied, and the refusal is returned before any of them is written.

A refusal that names a matchUp in its `context` returns it detached from the record: `context.matchUp`, its lines and
its positions can be read or altered without changing the tournament record, whether the engine holds the record or the
call supplied it. The context is copied as a whole, so references within it still agree with each other. Through 8.5.0
the context could hold the stored matchUp itself.

A saved draw can hold a matchUp with more drawPositions than it has sides. A result whose placement depends on that
structure's rounds is then refused with `INVALID_MATCHUP` and nothing is written; clearing the result that sent the extra
position there succeeds and repairs the draw.

In 7.51.0, under `v1` or `differential` (see [outcomePipeline](../engines/engine-methods.md#outcomepipeline)), such a refusal is
met only after the result and the winner's advance are written, and those writes stay. Pass `rollbackOnError: true` to
have the call take a snapshot and restore it: the result then reports `rolledBack: true` only over a
record that was restored. See [Rollback on Error](../engines/mutation-engines.md#rollback-on-error).

### What one call sets in motion

A result is rarely a write to one matchUp. `setMatchUpStatus` is the entry to the
[outcome pipeline](../concepts/outcome-pipeline.md). In one call it can:

- advance the winner;
- direct the loser into a linked structure;
- place a BYE where nobody will ever arrive;
- carry an exit on to the loser's next matchUp.

When a result is corrected, the same call takes back exactly what the earlier result placed. Each
step can set off the next, several rounds or structures away.
[Exit propagation](../concepts/exit-propagation.md) describes that cascade and what the engine
guarantees while it runs.

Providers settle these questions differently, so the pipeline has nine settings. Four can be passed
on the call. The other five are read only from a policy attached to the tournament, event or draw.

#### Settings passed on the call

| Setting                     | What it decides                                                                                                                                                                                                                                                                      | Absent policy and call |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| `propagateExitStatus`       | Whether a `WALKOVER` or `DEFAULTED` follows the loser into the matchUp they are fed to, as a [carried exit](../concepts/exit-propagation.md#the-pending-propagated-exit), rather than arriving as an ordinary loser                                                                  | off                    |
| `propagateRetirementAsExit` | With `propagateExitStatus` on: whether a `RETIRED` loser arrives as an exit, a walkover to the opponent, or as an ordinary loser who may still play. [Details](../concepts/exit-propagation.md#propagateretirementasexit)                                                            | `false`                |
| `allowChangePropagation`    | Whether a changed `winningSide` on a matchUp whose winner has already advanced swaps winner and loser downstream. The later results stay, and the two trade places in them. Refused for a final whose decider has a result, until that is cleared. Not supported for `TEAM` matchUps | off                    |
| `disableScoreValidation`    | Skips both score checks, bounds and completeness (see [below](#a-completed-score-must-be-complete)). Used for imports and corrections to history. Read from the call only                                                                                                            | validated              |

**The policy governs, both ways.** A scoring policy that sets one of the first three to `true` or
`false` overrides the value passed on the call. The call decides only where the policy is silent.
The resolution is `policy ?? param ?? default`. `POLICY_SCORING_DEFAULT` is silent on
all three. `TEMPLATE_SCORING_USTA` sets both exit flags to `true`. See
[Scoring Policy](../policies/scoringPolicy.md).

#### Settings read from an attached policy

| Policy                                          | Setting                         | What it decides                                                                                                                                                                                                                                        | Absent the setting |
| ----------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| [scoring](../policies/scoringPolicy.md)         | `requireParticipantsForScoring` | Whether both participants must be present before a matchUp is scored. Only `false` relaxes it. A single exit can be recorded against the one participant present either way ([below](#recording-an-exit-before-the-second-opponent-arrives))           | required           |
| [progression](../policies/progressionPolicy.md) | `doubleExitPropagateBye`        | A double exit sends nobody on. This setting decides what fills the seat in a linked structure that its loser would have taken: a BYE (`true`) or a produced `WALKOVER` / `DEFAULTED` (`false`). The double exit's own structure is the same either way | `true`             |
| [progression](../policies/progressionPolicy.md) | `autoPlaceQualifiers`           | Whether a qualifier is placed into an open qualifier position in the main structure when they win through                                                                                                                                              | `false`            |
| [progression](../policies/progressionPolicy.md) | `autoReplaceQualifiers`         | Whether a placed qualifier is replaced when the qualifying result's `winningSide` changes                                                                                                                                                              | `false`            |
| [progression](../policies/progressionPolicy.md) | `autoRemoveQualifiers`          | Whether a placed qualifier is removed when the qualifying result is removed                                                                                                                                                                            | `false`            |

`POLICY_SCORING_DEFAULT` sets `requireParticipantsForScoring: false`, so a tournament with it
attached can score a matchUp that is missing a participant. `POLICY_PROGRESSION_DEFAULT` sets the
four progression values shown in the table. `TEMPLATE_PROGRESSION_USTA` differs from it only in
`doubleExitPropagateBye: false`: USTA requires a produced `WALKOVER`, not a BYE, in the linked structure.

**How the exit settings are tested.** An
[exit-propagation harness](../testing/exit-propagation-harness.md) has driven the settings that
shape the cascade.

- A 600-cell matrix crosses ten draw types with draw sizes, exit statuses and `propagateExitStatus`.
- Relational suites check undo, idempotence, monotonicity and order independence.
- A route differential enters the same outcome with and without `allowChangePropagation` and
  compares the draws.
- A randomized play-forward test runs three arms: `allowChangePropagation` off, `allowChangePropagation` on,
  and `doubleExitPropagateBye: false`. It plays each draw forward in a random order,
  at 135,000 seeds per arm per run, and checks every resulting draw for
  inconsistencies.

The qualifier settings and `requireParticipantsForScoring` are covered by ordinary unit tests and
not by the randomized play-forward test.

**Warnings.** A successful call can return `warnings`. When the recorded score holds a set decided by
its tiebreak with no tiebreak points (`7-6`), the result carries
`{ code: 'TIEBREAK_POINTS_NOT_RECORDED', setNumbers }`. It is not reported under
`disableScoreValidation`, nor for a TEAM matchUp, whose score is the dual's tally.

### A completed score must be complete

Score validation asks two questions of `score.sets`, under the matchUp's effective
`matchUpFormat`:

1. **Bounds** — no set exceeds what the format allows, and the `winningSide` named is the
   one the set counts produce.
2. **Completeness** — every set is one the format could actually produce:
   - every set **before the last** is a finished, legal set;
   - the **last** set is finished too when the outcome claims completion (`COMPLETED`, or
     a `winningSide` with no `matchUpStatus`);
   - otherwise (`RETIRED`, `DEFAULTED`, `IN_PROGRESS`, `SUSPENDED` …) the last set may be
     unfinished, but never past the format's ceiling. This holds even when the set carries
     a `winningSide`, as `parseScoreString` gives one to the side leading an unfinished set.

Under `SET3-S:6/TB7` this refuses `3-7 6-4 6-4` (a 7-3 set does not exist with a tiebreak
at six) and `4-2 2-6 2-6` (the first set never finished), both of which were previously
recorded as `COMPLETED`. A refusal returns `INVALID_SCORE` with an `info` naming the set,
e.g. `Set 1: …`, and the matchUp is left unchanged. A score with no resolvable `matchUpFormat` is refused with `ERR_MISSING_MATCHUP_FORMAT`
(since 2026-10-02): every rule above is a question about the format. A TEAM line's format is its
collection definition's, and is resolved from there.

**To record a score the format cannot produce** — an import, a migration, a correction to
history, an abandoned line — pass `disableScoreValidation: true`. It skips both questions.

Three tiebreak records are settled:

- **`7-6` with no tiebreak points is a finished set.** It is recorded, and `validateScore` names
  the set in a `TIEBREAK_POINTS_NOT_RECORDED` warning. The analysis agrees with the
  record: `checkSetIsComplete` calls the tiebreak games score finished with no
  points, `getSetWinningSide` and `analyzeSet` name the games leader, and a score-entry interface
  delegating to them can submit the score the engine records. `6-6` is a tiebreak still being
  played and names nobody; points on one side only, or a pair the set winner did not win, are
  still refused.
- **A match tiebreak recorded as `1-0` in its game fields** is a finished set whose points were not
  kept. `1-0` in the tiebreak-point fields is refused, except under `TB1`.
- **Impossible tiebreak points are refused**, such as `7-6(10-7)` with a tiebreak to seven. An
  ingestion pipeline can call `scoreGovernor.repairScore` first, which drops such points and keeps
  `7-6`.
- **`0` and `0` in the tiebreak-point fields are not recorded points**. No
  tiebreak finishes 0-0, so `setMatchUpStatus` drops the pair before validating and storing the
  set. A `6-7` sent with `0`/`0` is recorded as a bare `7-6`, with the
  `TIEBREAK_POINTS_NOT_RECORDED` warning, and its score string reads `6-7`, not `6-7(0)`. Every
  reader applies the same rule: `validateSetScore`, `checkSetIsComplete`, `analyzeSet`
  and `generateScoreString` read a `0-0` pair as no points, so a score carrying one is analysed
  exactly as it will be recorded.

### Score strings are derived, never trusted

`score.sets` is the source of truth. `scoreStringSide1` / `scoreStringSide2` are
**regenerated from `sets` on every call**, and any strings supplied by the caller are
discarded rather than persisted.

Previously generation was skipped whenever the caller supplied its own strings, so a
client could persist strings the factory would never emit and its own `parseScoreString`
could not round-trip — including set scores present in the string but absent from `sets`.
Callers that hand-author score strings should stop doing so; send `sets` and read the
derived strings back.

Two consequences worth knowing:

- The matchUp's **effective** `matchUpFormat` is resolved via `getMatchUpFormat` rather
  than read off `outcome.matchUpFormat`, which is usually absent. Without it a
  tiebreak-only deciding set (`F:TB10`) rendered as a plain game score instead of
  `[10-8]`.
- The derived score object is **merged into** `outcome.score` rather than replacing it,
  so non-derived attributes such as `score.side1PointScore` survive.

### Recording an exit before the second opponent arrives

A `WALKOVER` or `DEFAULTED` can be recorded against the one participant present before the opponent
arrives, whether or not `propagateExitStatus` is on. It is stored with no `winningSide`, and nothing
advances until a participant arrives; whoever arrives takes the walkover and advances. The exception is
a seat held for a qualifier not yet placed: an exit awarding that seat is stored with its `winningSide`,
and the qualifier takes the walkover and advances once placed. See
[Who may receive a directing outcome](../concepts/outcome-pipeline.md#21-who-may-receive-a-directing-outcome)
and the `EXIT` action in [MatchUp Actions](../policies/matchUpActions.md).

A double exit (`DOUBLE_WALKOVER`, `DOUBLE_DEFAULT`) entered directly needs both seats reached: one
exit per seat. Beside a seat nobody has reached it is refused.

### Reversing a propagated exit

A propagated exit can advance through a consolation BYE into a later matchUp that then
**resolves** — a real participant falls through into the empty winner slot and advances
onward. Once that has happened the downstream consolation matchUp is active, and the
standard active-downstream rule applies: **the source result cannot be reset** to
`TO_BE_PLAYED` until the resolving consolation matchUps are undone first. This holds
whether you attempt to reset the exit source itself or the later fall-through completion,
and for both `WALKOVER` and `DEFAULTED` exits.

`isActiveDownstream` looks **past** the fed FMLC BYE the exit advanced through, so the
resolved walkover is correctly detected as active rather than being masked by the BYE. A
still-**pending** propagated exit (its winning side is an empty feed slot, nothing has
fallen through yet) is not active, so the source result can still be reset while pending.

A carried exit is corrected at its **origin**. Where the exit was carried, a direct write that
would re-score it, name another winner, relabel it as a played result or clear it is refused with
`CANNOT_CHANGE_OUTCOME`; clearing or re-scoring the origin re-derives it.

An exit **recorded** against a vacant side, rather than carried there, is active whatever the other
side holds. Flipping the winner of the matchUp that feeds it is refused with
`CANNOT_CHANGE_WINNING_SIDE`.

That holds after the opponent arrives too. A `WALKOVER` or `DEFAULTED` recorded against the one
participant present stays a result for them once an opponent arrives and takes it. The matchUp that
sent that participant there therefore has a decided matchUp downstream. Changing its winner is refused
with `CANNOT_CHANGE_WINNING_SIDE`, and clearing it is refused with `INCOMPATIBLE_MATCHUP_STATUS`.
`matchUpActions` still offers `SCORE` there, for a score that keeps the winner, and does not offer
`CLEAR_SCORE`.

### A qualifying result held by MAIN

A qualifier and a lucky loser both stand in MAIN because of a qualifying result: one won it, the other
lost it. Before either has a result in MAIN, clearing the qualifying result takes them back out of MAIN.
Once either has a result there (a win, a loss, or a `WALKOVER` or `DEFAULTED` recorded against them, even
before their opponent arrives), the qualifying result is held: clearing it is refused with
`INCOMPATIBLE_MATCHUP_STATUS`, changing its winner with `CANNOT_CHANGE_WINNING_SIDE`, nothing is
written, and `matchUpActions` does not offer `CLEAR_SCORE` there. Clear the MAIN result first.

### Reverting a completed matchUp to a live status

A `COMPLETED` matchUp whose score **validates as a completed outcome** (a decisive
`winningSide` backed by valid completed sets) cannot be reverted directly to a "still
live" status — `IN_PROGRESS` or `SUSPENDED` — when no new outcome is supplied. Such a
call returns `INCOMPATIBLE_MATCHUP_STATUS`. This guards against a completed result being
silently stripped and the draw un-advanced (e.g. an upstream client re-asserting
`IN_PROGRESS` on already-finished matches).

The guard is deliberately narrow:

- **Allowed** — submitting a new `outcome` (a corrected score / `winningSide`), which is a
  re-score rather than a bare downgrade.
- **Allowed** — reverting `RETIRED` / `DEFAULTED` (irregular endings whose incomplete
  scores do not validate as a completed outcome) to `IN_PROGRESS`.
- **Blocked** — a bare `{ matchUpStatus: IN_PROGRESS }` (or `SUSPENDED`) on a validated
  `COMPLETED` matchUp.

To reopen a completed match, submit a new outcome or clear the result first (e.g.
`removeWinningSide`, or reset to `TO_BE_PLAYED`).

The inverse is also rejected: a **single submission** whose score/winner _implies_
completion cannot carry a live status. Passing an explicit `winningSide`, or a score
that resolves a winner under the matchUpFormat (e.g. `6-2 6-3` in a best-of-3), together
with `matchUpStatus: IN_PROGRESS` (or `SUSPENDED`) returns `INCOMPATIBLE_MATCHUP_STATUS`.
A non-decisive in-progress score (e.g. a single set won in a best-of-3) is unaffected.
TEAM matchUps are excluded (their tie score is auto-calculated).

---

## setOrderOfFinish

Sets the `orderOfFinish` attribute for `matchUps` specified by `matchUpId` in the `finishingOrder` array.

### Validation

Validation is done within a _cohort_ of `matchUps` which have equivalent `structureId`, `matchUpType`, `roundNumber`, and `matchUpTieId` and `collectionId` (if applicable): a TEAM dual's lines are numbered per collection.

- `matchUpIds` in `finishingOrder` must be part of the same _cohort_
- `orderOfFinish` values must be unique positive integers within the _cohort_
- a dual's line takes a number only when it was played to a result (`COMPLETED`, `RETIRED`, or `DEFAULTED` with a score); a walkover, a scoreless default, a dead rubber or an abandoned line is refused with `INVALID_MATCHUP_STATUS`

### Automatic numbering of a dual's lines

The factory numbers a dual's lines as they finish, on every write of a line's result, so `setOrderOfFinish` is needed only to correct the order:

- a line played to a result that has no number finishes after the others in its collection. No number goes past the lines that can still count; a gap left by an older record is closed first
- a line whose result is cleared, or becomes one that does not count, loses its number and the later lines move up
- a score edit, or a corrected winner, keeps the number

```ts
// a matchUp played to a result
const playedMatchUpId = matchUps.find((m) => m.drawId === drawId && m.winningSide).matchUpId;
engine.setOrderOfFinish({
  finishingOrder: [{ matchUpId: playedMatchUpId, orderOfFinish: 1 }],
  drawId,
});
```

---

## setParticipantCheckInState

Brings an individual participant's presence for one matchUp to an explicit state. Where `toggleParticipantCheckInState` flips whatever the record holds, this records an intention: two desks that both press "check in" leave one attestation, by the first attester.

```ts
const { changed } = engine.setParticipantCheckInState({
  checkedIn: true, // required boolean: the state the operator asked for
  participantId: matchUp.sides[0].participantId, // an INDIVIDUAL on one of the matchUp's sides
  matchUpId,
  drawId,
  // attributedTo — optional: who attested the arrival or departure
  occurredAt: '2026-06-01T09:45:00Z', // optional ISO timestamp; defaults to now
  // attestationId — optional; supplied by a server so every copy holds the same attestation
});
```

- A request for the state already held returns `{ success: true, changed: false }` and writes nothing.
- An actual transition returns `{ success: true, changed: true }` and appends one attestation, applying the same rules as `checkInParticipant` / `checkOutParticipant`.
- A check-out is refused with `INVALID_ACTION` once the matchUp has begun, whether or not the participant is already out. Any one of these says it has: a call to court (`schedule.calledAt`), a recorded start or end time, a score, or an active or completed `matchUpStatus`. A planned date, time or court does not.
- Attribution policy is checked only on an actual arrival, as with `checkInParticipant`.

`changed: false` holds no fact for another copy of the record to replay. The legacy `toggleParticipantCheckInState` and the strict `checkOutParticipant` (which refuses a redundant check-out) are unchanged.

---

## substituteParticipant

Substitutes one team member for another in a tieMatchUp (a collection matchUp within a TEAM dual matchUp). The
substitute must be another individual participant of the same team.

```ts
const [existingParticipantId, substituteParticipantId] = team1.individualParticipantIds;
engine.assignTieMatchUpParticipantId({ participantId: existingParticipantId, tieMatchUpId, drawId: teamDrawId });

engine.substituteParticipant({
  matchUpId: tieMatchUpId, // required - the tieMatchUpId
  drawId: teamDrawId, // required
  existingParticipantId, // required - the participant being replaced
  substituteParticipantId, // required - a teammate of existingParticipantId
  sideNumber: 1, // optional - when provided, must be the side of existingParticipantId
});
```

---

## tallyParticipantResults

Calculates participant results/standings from matchUps.

```ts
const { participantResults, order, report } = engine.tallyParticipantResults({
  matchUps: matchUps.filter((m) => m.structureId === structureId), // required - the matchUps of one structure
});
```

---

## toggleParticipantCheckInState

```ts
engine.toggleParticipantCheckInState({
  participantId: matchUp.sides[0].participantId,
  tournamentId,
  matchUpId,
  drawId,
});
```

See examples: [Sign-In Management](../concepts/participants.md#sign-in-management).

---

## updateTieMatchUpScore

Trigger automatic calculation of the score of a TEAM matchUp.

```ts
engine.updateTieMatchUpScore({
  tournamentId, // optional if default tournament set
  matchUpId: teamMatchUpId,
  drawId: teamDrawId,
});
```

---

## tournamentMatchUps

Returns all matchUps from the current tournament, grouped by state.

```ts
const { abandonedMatchUps, completedMatchUps, upcomingMatchUps, pendingMatchUps, byeMatchUps } =
  engine.tournamentMatchUps({
    matchUpFilters: { eventIds: [eventId] }, // optional
    inContext: true, // optional - defaults to true
  });
```

---

## validMatchUp

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`validMatchUp`](/docs/implementation/validation/validMatchUp).

## validMatchUps

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`validMatchUps`](/docs/implementation/validation/validMatchUps).
