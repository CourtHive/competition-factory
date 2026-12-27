---
title: Query Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`getAllowedDrawTypes`](/docs/implementation/records/getAllowedDrawTypes), [`getDrawCompleteness`](/docs/implementation/draws/getDrawCompleteness), [`getEventCompleteness`](/docs/implementation/records/getEventCompleteness) and [`getPositionsPlayedOff`](/docs/implementation/draws/getPositionsPlayedOff). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0). [`allPlayoffPositionsFilled`](/docs/implementation/draws/allPlayoffPositionsFilled), [`getEventInconsistencies`](/docs/implementation/records/getEventInconsistencies) and [`getSeedingThresholds`](/docs/implementation/draws/getSeedingThresholds) keep their engine routes; their full references moved to the implementation reference as well.

:::

```ts
import { queryGovernor } from 'competition-factory';
```

## MatchUp query options and ownership

The all-draw, all-event and all-tournament query layers forward these options through drawn matchUps,
including TEAM child lines. `getDrawData` and `getEventData` expose public structure projections;
they forward `hydrateParticipants` but do not expose every low-level matchUp option.

| Option / contract                   | Meaning and default                                                                                                                                                                                                                                                                 |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inContext`                         | Tournament query defaults to `true`; draw/event callers should request `true` explicitly when they need hydration. Raw `false` results are mutation references. Other options requiring context can trigger it.                                                                     |
| `hydrateParticipants`               | Omitted means full participants on hydrated sides. `false` preserves side IDs, draw positions and scoring facts, but replaces `side.participant` with entry-stage/status and lucky-advancement metadata. It does not disable structural context.                                    |
| `afterRecoveryTimes`                | Opt-in recovery calculation from the scheduling policy (the default scheduling policy when none is attached, as the schedulers use); needs in-context matchUps. Forwarded through event/draw queries and TEAM children. Omit when the consumer does not need readiness/rest fields. |
| `matchUpFilters.matchUpIds`         | Narrows requested output and hydration early. TEAM parents needed to derive a requested line's context are still considered; structural completion/dependency facts come from the whole structure.                                                                                  |
| `contextFilters` / `matchUpFilters` | Applied to the relevant raw/context fields. A narrow payload is not permission to omit structural inputs needed to compute it.                                                                                                                                                      |
| `contextProfile.exclude`            | Final output redaction, including nested TEAM lines; computation, filtering and completion happen first.                                                                                                                                                                            |
| Standalone tournament matchUps      | Also returned by the tournament query, with applicable filters; lack draw/structure/event context. In-context output is copied and strips check-in attribution; raw output exposes stored references.                                                                               |

Hydrated objects are read projections, not a write API. Apply changes through engine mutations;
editing a copy returned by `getState`, `getEvent` or an in-context query does not persist them.
See [performance](../concepts/performance.md) for invocation-scoped reuse and payload/cost choices.

## allDrawMatchUps

Returns all matchUps from all structures within a draw. See examples in [Draw-Specific](../concepts/matchup-overview.md#draw-specific), [Next MatchUps (Winner/Loser Progression)](../concepts/matchup-overview.md#next-matchups-winnerloser-progression), [Next MatchUps (Progression)](../concepts/matchup-context.mdx#next-matchups-progression), [Build Draw Bracket](../concepts/matchup-context.mdx#build-draw-bracket).

```ts
const { matchUps } = engine.allDrawMatchUps({
  participantsProfile: { withISO2: true }, // optional - ability to specify additions to context (see parameters of getParticipants())
  contextFilters: { stages: [MAIN] }, // filters based on context attributes
  matchUpFilters: { roundNumbers: [1] }, // attribute filters
  nextMatchUps: true, // optional - boolean - to include winnerTo and loserTo
  inContext: true, // boolean - add context { drawId, structureId, participant, individualParticipants ... }
  context: { source: 'docs' }, // optional context to be added into matchUps
  usePublishState: true, // optional - boolean - the published view: embargoed rounds withhold their schedule details
  publishStatus: { drawIds: [drawId] }, // optional - overrides the event's own publish status when usePublishState is set
  afterRecoveryTimes: true, // optional - boolean - add recovery times from the scheduling policy to each schedule
  drawId,
});
```

`usePublishState`, `publishStatus` and `afterRecoveryTimes` act on hydrated matchUps, so they need `inContext: true`.

---

## allEventMatchUps

Returns all matchUps for an event. See examples: [Event-Specific](../concepts/matchup-overview.md#event-specific).

```ts
const { matchUps } = engine.allEventMatchUps({
  scheduleVisibilityFilters: { visibilityThreshold: '2026-06-03', eventIds: [eventId] }, // { visibilityThreshold: dateString, eventIds, drawIds }
  participantsProfile: { withISO2: true }, // optional - ability to specify additions to context (see parameters of getParticipants())
  matchUpFilters: { roundNumbers: [1] }, // optional; { scheduledDates, courtIds, stages, roundNumbers, matchUpStatuses, matchUpFormats }
  contextFilters: { stages: [MAIN] }, // filters based on context attributes
  nextMatchUps: true, // include winner/loser target matchUp details
  inContext: true, // include contextual details
  usePublishState: false, // optional - boolean - the published view: embargoed rounds withhold their schedule details
  afterRecoveryTimes: true, // optional - boolean - add recovery times from the scheduling policy to each schedule
  eventId,
});
```

---

## allPlayoffPositionsFilled

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`allPlayoffPositionsFilled`](/docs/implementation/draws/allPlayoffPositionsFilled).

## allTournamentMatchUps

Return an array of all matchUps contained within a tournament. These matchUps default to **inContext**; `inContext: false` returns stored references. See examples in [Extension Hydration](../concepts/extensions.md#extension-hydration), [Clear Separation](../concepts/publishing/publishing-workflows.md#clear-separation), [Clear Separation](../concepts/publishing/publishing-workflows.md#clear-separation), [MatchUp Time Items](../concepts/timeItems.md#matchup-time-items), [Example Usage](../concepts/matchup-overview.md#example-usage), and 2 more.

```ts
const { matchUps, participants } = engine.allTournamentMatchUps({
  scheduleVisibilityFilters: { visibilityThreshold: '2026-06-03', eventIds: [eventId] }, // { visibilityThreshold: dateString, eventIds, drawIds }
  participantsProfile: { withISO2: true }, // optional - ability to specify additions to context (see parameters of getParticipants())
  matchUpFilters: { roundNumbers: [1] }, // optional; { scheduledDates, courtIds, stages, roundNumbers, matchUpStatuses, matchUpFormats }
  contextFilters: { eventIds: [eventId] }, // filters based on context attributes
  nextMatchUps: true, // include winnerTo and loserTo matchUps
  contextProfile: { withCompetitiveness: true, exclude: ['venueName'] }, // optional: { inferGender, withCompetitiveness, withScaleValues, exclude: ['attribute', 'to', 'exclude'] }
  returnParticipants: true, // optional boolean - also return the hydrated participants the read used, to pass back as `participants` (see below)
});
```

`contextProfile.exclude` removes the named attributes from the hydrated matchUps the caller receives, nested `tieMatchUps` included. It changes the payload, not the result: filters, completion (`drawCompleted`, `structureCompleted`), grouping and schedule order are all computed before the attributes are removed. It applies to hydrated (**inContext**) matchUps only; `inContext: false` returns stored matchUps as they are.

### Reading from participants the caller holds

Every read in context starts by hydrating every participant of the tournament, however few matchUps it returns. A
client that reads matchUps repeatedly (a schedule page re-reading the matchUps a change touched) can keep the
participants one read hydrated and hand them to the next:

```ts
const { matchUps, participants } = engine.allTournamentMatchUps({ inContext: true, returnParticipants: true });
// later, re-reading one draw
const { matchUps: drawMatchUps } = engine.allTournamentMatchUps({
  matchUpFilters: { drawIds: [drawId] },
  inContext: true,
  participants,
});
```

The matchUps are those the read would return hydrating its own participants. `participants` is returned only for a
read in context with no `participantsProfile` or `useParticipantMap`, and only such a list is taken back: the list a
read returned, still holding every participant of the record in the record's order. Any other list (a copy, a part of
it, the participants of `getParticipants`, a list from before a participant was added or deleted, another
tournament's) is ignored and the read hydrates its own. What the read cannot see is a participant edited in place
(renamed, re-rated, a team's members changed): the caller keeps the list only while participants are unchanged, and
drops it on a participant notice (`ADD_PARTICIPANTS`, `MODIFY_PARTICIPANTS`, `DELETE_PARTICIPANTS`, `ADD_SCALE_ITEMS`,
`MERGE_INDIVIDUAL_PARTICIPANTS`) or any change it cannot vouch for.

---

## cast

Cast a single `tournamentRecord` into the flattened, query-optimized **read-model row set** (the CQRS read-side that `courthive-query` stores as its `query_*` SQL tables). `cast()` is a **pure** transform (no I/O, no globalState) and is the single, factory-owned source of that shape — shared by the server's incremental projection (on mutation) and the read-model rebuild pipeline, so the two paths stay byte-identical.

Every derived row comes from the factory flattener (`allTournamentMatchUps`, hydrated **inContext**) with `usePublishState: false`, so **all** matchUps are projected. Rows are keyed by **logical** table name (`match_ups`, not `query_match_ups`); the consumer maps logical → physical.

**Publishing & embargo are stored as read-time inputs, never a "visible now" flag.** A projection only refreshes on mutation, so a baked-in visibility boolean would go stale the moment an embargo lifts. Instead each `match_ups` row carries:

- `published` — publish **intent** (embargo-independent), resolved through the **draw → stage → structure** cascade;
- `embargo` — the effective embargo **release timestamp** (ISO), with draw > stage > structure precedence, or `null`.

Actual visibility is computed at **read time**: `published AND (embargo IS NULL OR embargo <= now())`. This is the only way a refresh-on-mutation projection can be embargo-correct.

RUBBER rows carry `tie_value` — the rubber's weight from the parent tie's `tieFormat` collection (`matchUpValue`, else a per-position profile value, else `collectionValue / matchUpCount`); `NULL` for STANDARD/TIE rows.

TIE rows carry `score_source`, so a consumer can tell **"no line detail exists"** from **"the lines have not been entered yet"** — two states that otherwise project identically (a TIE row with no RUBBER rows beneath it):

- `NULL` — `DERIVED`, the default: the tie score comes from its rubbers, and an empty scorecard means results are still outstanding.
- `'REPORTED'` — the competition publishes only the team result and the lines are **unpopulated by design**. Such a tie generates no rubbers at all, so a TIE row with zero RUBBER rows is **complete**, not awaiting entry.

`score_source` is `NULL` on STANDARD and RUBBER rows. It comes from the [tieFormat's `scoreSource`](../concepts/tieFormat.mdx#score-source--derived-vs-reported), resolved hierarchically, so a federation declares it once on the event and every tie beneath it projects the value.

**Bracket topology.** Each `match_ups` row also carries the draw's shape, so a consumer can render a bracket or answer "where does this winner play next" without re-deriving it:

- `winner_match_up_id` / `loser_match_up_id` — the progression edges, copied from the stored matchUp. `NULL` is meaningful, not missing: a terminal matchUp has no winner target, and `loser_match_up_id` is `NULL` wherever no loser feed exists — which is **every** matchUp of a plain single-elimination draw. They appear wherever a feed does: consolation, playoff attachment, qualifying → main.
- `round_position` — the matchUp's position within its round; with `round_number` this is a complete bracket coordinate. `NULL` for adHoc and round-robin matchUps, which have no round position.

These are the only faithful representation of a non-standard topology: the standard-bracket derivation (round _r_ position _p_ → round _r+1_ position ⌈_p_/2⌉) does not hold once consolation feeds, playoff attachment or qualifying → main are involved. Rewiring is carried incrementally too — `removeStructure` strips the loser edge from the matchUps that fed a removed structure and dispatches `MODIFY_MATCHUP` for each, so `matchUpResultRow` carries the edges as well as the result columns.

```ts
const { rows } = engine.cast();
// rows: {
//   tournaments,            // one row: id, name, provider_id, dates, city, published (the tournament roll-up)
//   tournament_discovery,   // one row: the faceted-discovery aggregate (geo, level, fees, facets)
//   events,                 // one row/event: name, type, gender, category, matchUpFormat, dates, published
//   draws,                  // one row/draw: name, type, matchUpFormat
//   structures,             // one row/top-level structure: name, stage, stageSequence, type, matchUpFormat
//   seeds,                  // one row/participant-holding seed assignment (structure_id + seed_number)
//   match_ups,              // STANDARD | TIE (team container) | RUBBER (nested)
//   match_up_competitors,   // per-INDIVIDUAL grain; doubles = 2 rows/side; team_id on team/rubber rows
//   entries,                // participation != matchUps (alternates, withdrawn, un-drawn)
//   venues,                 // facility_id defaults to venue_id
//   courts,                 // one row/court: name, indoorOutdoor, surface, lat/long
//   order_of_play,          // order-of-play PUBLICATION state (published + dates/events + embargo)
//   scheduling_profile,     // the admin scheduling PLAN, one row/date/venue/round-order
//   participant_publish,    // participant-list PUBLICATION state (published + embargo)
//   tournament_venues,      // tournament ↔ venue links
// }
```

**`events.published` resolves through the same cascade as the matchUps** — it is not a truthiness test on the event's `PUBLISH.STATUS.PUBLIC` envelope. `unPublishEvent` leaves that envelope in place with undefined-valued keys, so a truthiness (or even a non-empty) test reports an unpublished event as published while its matchUps correctly report `false`. `readModel.isEventPublished` resolves it at **draw** granularity — an event whose draw publishes only selected structures is still a published event — and treats **seeding as an independent publish surface**: `publishEventSeeding` writes `seeding: { published: true }` with no draw detail at all, and an event with published seeding is published even when no draw is.

**`tournament_discovery` is the one aggregate row in the projection.** Every other table is 1:1 with a source object; this one summarises a tournament _and_ its events, so an event changing dirties its tournament's row. It is attributed through a distinct `tournamentAggregate` entity kind whose coverage rule is "the mutation announced something", because a row that belongs to no single entity cannot be attributed to one. See [Tournament Discovery](../concepts/tournament-discovery.md).

**`entries` carries a TEAM entry's issued identity**, in `team_id` + `organisation_id`. `team_id` is the id an organisation **issued** for that team, taken from `participantOtherIds` — `null` for every other `participantType`, and for a TEAM stating no issued id. It is deliberately **not** `participant_id`, which is tournament-local: keyed on that, a programme would look like a different competitor in every record and its season would be exactly one fixture long. `organisation_id` names the body that issued it, because a subjectId is unique only _within_ its issuing body.

:::warning

`entries.team_id` and `match_up_competitors.team_id` follow **different rules and must not be assumed interchangeable.** The competitors column is `participant.teamId ?? participantId`, so it falls back to a tournament-local id when a record states no durable identity; the entries column is the issued id and is `null` rather than local when none is stated. They coincide wherever a producer happens to set `participantId` to the issued id — which the college-dual corpus does — and diverge everywhere else.

:::

`match_up_competitors.person_id` is populated only for a **real canonical person** — a `personId` that is not equal to the `participantId` and is not a factory `UUID()` (i.e. a provider/federation id such as a UTR id, `link_source: 'providerId'`); synthetic/local participants are left `NULL` (`link_source: 'unresolved'`). `venue.facilityId` is a canonical first-class attribute that **defaults to `venueId`**.

Callable on the engine (injects the loaded `tournamentRecord`) or via `queryGovernor.cast({ tournamentRecord })` (the server / rebuild-pipeline call pattern).

---

## readModel (toolkit)

`cast()` is a full-tournament rebuild. The lower-level primitives it composes are also exported as a namespace so an incremental producer (e.g. the CFS server projecting a single draw on mutation) can emit **byte-identical** rows without re-casting the whole record. Both paths must stay identical, so they share this one toolkit — the single source of the read-model shape.

```ts
import { readModel } from 'competition-factory';
```

| Export                                                                          | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cast`                                                                          | Full-tournament projection (the same function documented above).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `tournamentRow` / `venueRow` / `entryRows`                                      | Row builders for the `tournaments`, `venues`/`tournament_venues`, and `entries` tables. `entryRows` carries a TEAM entry's issued `team_id` + `organisation_id` — see the warning above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `tournamentDiscoveryRow`                                                        | Row builder for the `tournament_discovery` table — the faceted-discovery aggregate over a tournament and its events. The only builder that is not 1:1 with a source object; see [Tournament Discovery](../concepts/tournament-discovery.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `applyProgressionEdges`                                                         | Stamps `winnerMatchUpId` / `loserMatchUpId` onto already-flattened in-context matchUps, **deriving** them from the draw's links and topology (`addGoesTo`) for records that never stored them — older records and tournament records the factory did not write. Without it such a draw projects `NULL` and cannot distinguish "no loser feed" from "never recorded". Pure with respect to the record; costs 1.16×–1.43× a plain flatten, so call it only where projected edges are needed.                                                                                                                                                                                                                                                                                                                                                                   |
| `eventRow` / `seedRow`                                                          | Row builders for the `events` table (one row/event) and the `seeds` table (one row per participant-holding seed assignment; caller supplies the structure context via `SeedRowContext`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `drawRow` / `structureRow`                                                      | Row builders for the `draws` table (one row/draw) and the `structures` table (one row per top-level structure; context via `StructureRowContext`). Nested round-robin group sub-structures are not projected.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `courtRow`                                                                      | Row builder for the `courts` table (one row per court of a placed venue; context via `CourtRowContext`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `orderOfPlayRow` / `schedulingProfileRows`                                      | Row builders for the `order_of_play` table (the publication state — distinct from per-matchUp scheduling) and the `scheduling_profile` table (the flattened admin plan, one row per date/venue/round).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `participantPublishRow`                                                         | Row builder for the `participant_publish` table (participant-list publication state); the `tournaments` row also carries an aggregate `published` flag (the tournament roll-up: a published event draw, order of play, participant list OR tournament information).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `getTournamentPublishStatus`                                                    | Tournament-level publish status (its `orderOfPlay` / `participants` drive the order_of_play / participant_publish rows; the aggregate `tournaments.published` is the full roll-up from `getPublishState`); the tournament analog of `getEventPublishStatus`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `matchUpRowSet`                                                                 | Builds the `match_ups` / `match_up_competitors` rows for a matchUp set (STANDARD / TIE container / nested RUBBER). Typed by `MatchUpRowContext` → `MatchUpRowSet`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `matchUpResultRow` / `rubberTieValue`                                           | Slim result-row projection (status / winning side / score / scheduled date) **plus the progression edges**, so a `MODIFY_MATCHUP` that rewires a matchUp does not leave a dangling edge; and the RUBBER `tie_value` weighting rule.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `resolveMatchUpPublishState`                                                    | Resolves a matchUp's `published` intent + effective `embargo` release timestamp via the draw → stage → structure cascade (returns `MatchUpPublishState`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `getEventPublishStatus`                                                         | Event-level publish status used by the cascade — the raw `PUBLISH.STATUS.PUBLIC` envelope. Do **not** test it for truthiness; see `isEventPublished`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `isEventPublished`                                                              | Resolves `events.published` from that envelope through the draw-level cascade, including published seeding as an independent surface. Shared by `cast()` and incremental producers so the two cannot diverge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `resolvePersonLink` / `isFactoryUuid`                                           | Canonical `person_id` resolution — `LINK_PROVIDER_ID` for a real federation/provider id, `LINK_UNRESOLVED` (`NULL`) for synthetic/local participants (returns `PersonLink`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `publicParticipantDocuments` / `participantPolicyHash` / `publicParticipantRow` | Public participant documents: one flat document per competitor (no GROUPs, no non-competitor roles; a PAIR or TEAM carries `individualParticipantIds`), holding exactly what `getParticipants` emits under the given privacy policy with scale values. The policy is a **required parameter** and is never read from the record: without a participant template the result is `MISSING_POLICY_DEFINITION`, never an unfiltered document. Each document carries `participantPolicyHash(policyDefinitions)`, a stable fingerprint of the template that ignores key order and policy name, so a reader can tell which policy produced it. `publicParticipantRow` maps a document to the `public_participants` table row; that table is in `READ_MODEL_COLUMNS` but is **not** emitted by `cast()`, since a document depends on a policy `cast()` does not take. |

This is an advanced integration surface for read-model producers (`courthive-query`, the CFS incremental projection); most consumers only need `cast()`.

---

## competitionScheduleMatchUps

Returns scheduled matchUps for a competition, with optional publish-state and embargo filtering. See full documentation in the [MatchUp Governor](./matchup-governor.md#competitionschedulematchups).

---

## drawMatchUps

Returns categorized matchUps from all structures within a draw.

```ts
const { upcomingMatchUps, pendingMatchUps, completedMatchUps, abandonedMatchUps, byeMatchUps } = engine.drawMatchUps({
  tournamentAppliedPolicies: {}, // any policies, such as privacy, to be applied to matchUps
  contextFilters: { stages: [MAIN] }, // filters based on context attributes
  matchUpFilters: { roundNumbers: [1] }, // attribute filters
  nextMatchUps: true, // optional - boolean - to include winnerTo and loserTo
  inContext: true, // boolean - add context { drawId, structureId, participant, individualParticipants ... }
  context: { source: 'docs' }, // optional context to be added into matchUps
  drawId,
});
```

---

## eventMatchUps

Returns matchUps for an event grouped by status.

```ts
const { abandonedMatchUps, byeMatchUps, completedMatchUps, pendingMatchUps, upcomingMatchUps } = engine.eventMatchUps({
  scheduleVisibilityFilters: { visibilityThreshold: '2026-06-03', eventIds: [eventId] }, // { visibilityThreshold: dateString, eventIds, drawIds }
  tournamentAppliedPolicies: {},
  contextFilters: { stages: [MAIN] }, // optional; filter by attributes that are only present after matchUpContext has been added (hydration)
  matchUpFilters: { roundNumbers: [1] }, // optional; { scheduledDates, courtIds, stages, roundNumbers, matchUpStatuses, matchUpFormats }
  nextMatchUps: true, // optional boolean; include winner/loser target matchUp details
  inContext: true, // optional - adds context details to all matchUps
  eventId,
});
```

---

## getAllEventData

Returns all `matchUps` for all draws in all events along with `tournamentInfo`, `eventInfo`, and `drawInfo`.

```ts
const { allEventData } = engine.getAllEventData({
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - allows participant data to be filtered via a privacy policy
});

const { tournamentInfo, eventsData, venuesData } = allEventData;
```

---

## getAllStructureMatchUps

Returns the matchUps of one structure (with those of its child structures), plus `roundMatchUps` and
`collectionPositionMatchUps`. The structure is found in the draw by `structureId`; an unknown `structureId` returns
`STRUCTURE_NOT_FOUND`.

```ts
const { matchUps, roundMatchUps } = engine.getAllStructureMatchUps({
  drawId, // required
  structureId, // required
  inContext: true, // optional boolean - hydrate the matchUps
  matchUpFilters: { roundNumbers: [1] }, // optional - see matchUp filtering
});
```

---

## getAllowedDrawTypes

**Removed in 8.0.0.** This governor route has no public replacement. See the [`getAllowedDrawTypes` reference](/docs/implementation/records/getAllowedDrawTypes).

## getAllowedMatchUpFormats

Returns an array of CODES matchUpFormat codes for allowed scoring formats, if any applicable policies have been applied to the tournamentRecord.

```ts
const drawTypes = engine.getAllowedMatchUpFormats();
```

---

## getAvailableMatchUpsCount

For **AD_HOC** structures only; any other structure returns `INVALID_STRUCTURE`.

```ts
const adHocDrawId = 'docs-adhoc-draw'; // an AD_HOC draw with a single structure
const { availableMatchUpsCount, roundMatchUpsCount, lastRoundNumber } = engine.getAvailableMatchUpsCount({
  // structureId is required if there is more than one structure in the drawDefinition
  roundNumber: 1, // optional; will default to last roundNumber
  drawId: adHocDrawId,
});
```

---

## getAvailablePlayoffProfiles

If provided a `structureId`, returns rounds of the selected structure which are available for adding playoff structures. See [Finishing Positions](/docs/concepts/finishing-positions#playofffinishingpositionranges) for how these ranges map to overall draw positions.

```ts
const { playoffRounds, playoffRoundsRanges, positionsPlayedOff } = engine.getAvailablePlayoffProfiles({
  structureId,
  drawId,
});
```

...for a SINGLE_ELIMINATION struture with `{ drawSize: 16 }` this would return:

```ts
{
  playoffRounds: [ 1, 2, 3 ],
  playoffRoundsRanges: [
    { round: 1, range: '9-16' },
    { round: 2, range: '5-8' },
    { round: 3, range: '3-4' }
  ]
}
```

...for a ROUND_ROBIN struture with `{ drawSize: 16 }` and `{ groupSize: 4 }` this would return:

```ts
{
    "finishingPositionsAvailable": [ 1, 2, 3, 4 ],
    "playoffFinishingPositionRanges": [
        {
            "finishingPosition": 1,
            "finishingPositions": [ 1, 2, 3, 4 ],
            "finishingPositionRange": "1-4"
        },
        {
            "finishingPosition": 2,
            "finishingPositions": [ 5, 6, 7, 8 ],
            "finishingPositionRange": "5-8"
        },
        {
            "finishingPosition": 3,
            "finishingPositions": [ 9, 10, 11, 12 ],
            "finishingPositionRange": "9-12"
        },
        {
            "finishingPosition": 4,
            "finishingPositions": [ 13, 14, 15, 16 ],
            "finishingPositionRange": "13-16"
        }
    ],
}
```

When no `structureId` is provided, returns an array of `availablePlayoffProfiles` with entries for each structure in a specified `drawDefinition`.

```ts
const { availablePlayoffProfiles, positionsPlayedOff } = engine.getAvailablePlayoffProfiles({ drawId });
```

---

## getCheckedInParticipantIds

```ts
const {
  allParticipantsCheckedIn, // boolean
  checkedInParticipantIds, // array of participantIds
} = engine.getCheckedInParticipantIds({ matchUp });
```

---

## getCompetitionDateRange

```ts
const { startDate, endDate } = engine.getCompetitionDateRange();
```

---

## getCompetitionMatchUps

```ts
const {
  abandonedMatchUps,
  completedMatchUps,
  upcomingMatchUps,
  pendingMatchUps,
  byeMatchUps,
  groupInfo,
  mappedParticipants, // { [participantId]: participant }
} = tournamentEngine.getCompetitionMatchUps();
```

---

## getCompetitionPenalties

Returns an array of all penalties issued for all tournaments loaded into engine. `penaltyType` is returned as its code: an older record may still hold a display label (`'Ball Abuse'`) until it is run through [migrateTournamentRecord](/docs/engines/migrate-tournament-record) or the penalty is modified, and the query returns that label's code without changing the record. A value outside the legacy labels is returned as stored.

```ts
const { penalties } = engine.getCompetitionPenalties();
```

---

## getCompetitionFormat

Resolves the `competitionFormat` through the hierarchy: structure → draw → event. Returns the first defined value along with each level's individual setting. Accepts any combination of `structureId`, `matchUpId`, `drawId`, or `eventId` to identify the scope.

```ts
const {
  structureDefaultCompetitionFormat, // competitionFormat defined on the structure (if any)
  drawDefaultCompetitionFormat, // competitionFormat defined on the drawDefinition (if any)
  eventDefaultCompetitionFormat, // competitionFormat defined on the event (if any)
  competitionFormat, // resolved value: first defined in the hierarchy
} = engine.getCompetitionFormat({
  structureId, // optional - resolve from a specific structure
  matchUpId, // optional - resolve from the matchUp's structure/draw/event
  drawId, // optional - resolve from a specific draw
  eventId, // optional - resolve from a specific event
});
```

---

## getCompetitionVenues

```ts
const { venues, venueIds } = engine.getCompetitionVenues();
```

---

## getCourtInfo

```ts
const { courtInfo } = engine.getCourtInfo({ courtId });
const {
  altitude,
  courtName,
  courtDimensions,
  latitude,
  longitude,
  surfaceCategory,
  surfaceType,
  surfacedDate,
  pace,
  notes,
} = courtInfo; // courtInfo.courtId is the courtId requested
```

---

## getCourts

Returns courts associated with a tournaments; optionally filter by venue(s).

```ts
const { courts } = engine.getCourts({
  venueId, // optional - return courts for a specific venue
  venueIds: [venueId], // optional - return courts for specified venues
});
```

---

## getDrawData

Primarily used by `getEventData` for publishing purposes.

Every `matchUp` carries its progression links (`winnerMatchUpId`, and `loserMatchUpId` where a loser link leaves its structure), including in a draw that does not store them: they are derived onto a copy of the draw, and the record is not changed.

```ts
const {
  drawInfo: {
    drawActive, // boolean - draw has active matchUps
    drawCompleted, // boolean - all draw matchUps are complete
    drawGenerated, // boolean - draw has structures containing matchUps
    participantPlacements, // boolean - whether any participants have been placed in the draw
  },
  structures,
} = engine.getDrawData({
  refreshResults: true, // optional boolean; recalculate eligible structures rather than using stored results
  allParticipantResults: true, // optional boolean; allow missing participant results to be calculated for tally-bearing structures
  contextProfile: { withCompetitiveness: true }, // optional: { inferGender, withCompetitiveness, withScaleValues, exclude: ['attribute', 'to', 'exclude'] }
  structuresProfile: 'FULL', // optional: 'FULL' (default) | 'STUBS' — how much of each structure to return
  drawId,
});
```

---

### Participant results and refresh

`getDrawData` and `getEventData` read stored position-assignment tallies by default. A returned
participant placement can exist without a stored tally. `allParticipantResults` permits calculation
when the assembled participant-results list is empty; it is not a guarantee that every placement
receives fresh statistics. Use `refreshResults: true` to request recalculation explicitly.

Recalculation is limited to tally-bearing structures: round-robin containers, AD_HOC, and LUCKY
structures as identified by the implementation. Elimination structures are never tallied by these
projection flags. Use `tallyParticipantResults` explicitly for an analytical tally of supplied
matchUps, with an appropriate format/policy; do not request it by relying on an elimination projection.

Round-robin containers refresh each group from that group's matchUps, with the caller's tally policy
or the effective draw/event/tournament policy. A TEAM group tallies parent duals, excluding child
lines from the ranking input. A structure's `report` belongs to that structure's refresh and is not
carried into a subsequent qualifying/playoff/elimination structure. Refresh operates on the query
projection; it is not a mutation that stores replacement tallies.

```ts
// For a draw containing RR groups plus qualifying/playoff structures:
const { structures, error } = engine.getDrawData({ drawId, refreshResults: true });
if (error) throw new Error(error.message);
// Read each structure's participantResults/report separately. RR results are group-local;
// an elimination playoff is not ranked and does not inherit an RR report.
```

---

## getDrawParticipantRepresentativeIds

Get the participantIds of participants in the draw who are representing players by observing the creation of the draw.

```ts
const { representativeParticipantIds } = engine.getDrawParticipantRepresentativeIds({
  drawId,
});
```

---

## getEligibleVoluntaryConsolationParticipants

```ts
const { eligibleParticipants } = engine.getEligibleVoluntaryConsolationParticipants({
  excludedMatchUpStatuses: [DOUBLE_WALKOVER], // optional - array of matchUpStatuses which are excluded from matchUpsLimit
  includeQualifyingStage: false, // optional - allow losers in qualifying
  finishingRoundLimit: 3, // optional number - limits considered matchUps by finishingRound, e.g. 3 doesn't consider past QF
  roundNumberLimit: 2, // optional number - considers only rounds 1..roundNumberLimit
  matchUpsLimit: 1, // optional number - limits the number of considered matchUps; works in tandem with excludedMatchUpStatuses; 0 (here or for roundNumberLimit) is a limit, unset = no limit
  winsLimit: 0, // optional number - most wins an eligible participant may have; 0 = no wins, unset = no limit
  requireLoss: true, // optional boolean - defaults to true; if false then all participants who have played and appear in MAIN draw are considered
  requirePlay: true, // optional boolean - defaults to true: only participants who have played at least one considered matchUp (a WALKOVER or DOUBLE_WALKOVER is not play); if false then both participants of a DOUBLE_WALKOVER count as losers, and with requireLoss: false and allEntries: true all entries are considered
  allEntries: false, // optional boolean - consider all entries, regardless of whether placed in draw
  includeEventParticipants: false, // optional boolean - consider event entries rather than draw entries (if event is present)
  drawId,
});
```

---

## getEntriesAndSeedsCount

See examples: [Client-Implemented Seeding](../concepts/scaleItems.md#client-implemented-seeding), [Using Factory getScaledEntries()](../concepts/scaleItems.md#using-factory-getscaledentries).

```ts
const { error, entries, seedsCount, stageEntries } = engine.getEntriesAndSeedsCount({
  policyDefinitions: POLICY_SEEDING_DEFAULT, // seeding policy which determines # of seeds for # of participants/drawSize
  eventId,
  drawSize: 32, // optional - overrides number calculated from entries in either event or draw
  drawId, // optional - scopes entries to a specific flight/drawDefinition
  stage: MAIN, // optional - scopes entries to a specific stage
});
```

---

## getEvent

Get an event by either its `eventId` or by a `drawId` which it contains. Also returns `drawDefinition` if a `drawId` is specified. See examples in [Use Cases](../concepts/events/entries.mdx#use-cases), [Resolving Events from Draw IDs](../engines/engine-middleware.md#resolving-events-from-draw-ids).

```ts
const {
  event,
  drawDefinition, // only returned if drawId is specified
} = engine.getEvent({
  eventId, // optional - find event by eventId
  drawId, // optional - find the event which contains specified drawId
});
```

While deep copy is enabled (the default) `event` and `drawDefinition` are deep copies: modifying them does not modify engine state, so make changes through engine methods, by id. With `setDeepCopy(false)` they are the live objects held in state.

---

## getEvents

Return **deepCopies** of all events in a tournament record. See examples: [Programmatic Generation](../concepts/scheduling-profile.mdx#programmatic-generation), [Setting Active Tournament](../engines/engine-middleware.md#setting-active-tournament), [Single Tournament (No ID Required)](../engines/engine-middleware.md#single-tournament-no-id-required).

```ts
const { events } = engine.getEvents({
  withScaleValues: true, // optional boolean
  scaleEventType: SINGLES, // override event.eventType for accessing scales, e.g. SINGLES override for DOUBLES events
  inContext: true, // optional boolean hydrates with tournamentId
  eventIds: [eventId], // optional array
  drawIds: [drawId], // optional array
  context: { source: 'docs' }, // optional object to spread into all targeted events
});
```

---

### structuresProfile

The structure-grain counterpart of [`drawsProfile`](#drawsprofile). `STUBS` skips
`getAllStructureMatchUps` entirely and returns cheap per-structure metadata.

A structure stub carries:

```ts
{
  structureId, structureName, structureType, stage, stageSequence,
  finishingPosition, matchUpFormat, display,
  structureActive,     // boolean - any matchUp played
  structureCompleted,  // boolean - every matchUp in a completed status; in a TEAM structure, every TEAM matchUp
}
```

`structureActive` and `structureCompleted` are included because both reduce `matchUpStatus`, which is
available on the un-hydrated matchUp — so a structure list still renders a status column for free.

In a TEAM structure `structureCompleted` reads the TEAM matchUps only: a decided dual completes its round
even when a dead rubber is never played. The stub and `FULL` agree on this.

**Absent** from a stub: `roundMatchUps`, `roundProfile`, `participantResults`, `seedAssignments`,
`positionAssignments` and `report`. None can be produced without the assembly this profile exists to skip.

Purely additive — omitting it is byte-identical to `FULL`, and an unrecognised value returns
`INVALID_VALUES` rather than falling back.

## getStructureData

One structure's data — the drill-in tier of the payload decomposition. A client lists draws with
[`drawsProfile: 'STUBS'`](#drawsprofile), lists structures with
[`structuresProfile: 'STUBS'`](#structuresprofile), then fetches exactly the structure it is about to
render.

As with [`getDrawData`](#getdrawdata), a draw that does not store its progression links is read from a copy that carries them.

```ts
const { structure, drawInfo } = engine.getStructureData({
  drawId,
  structureId,
  // ...accepts the same optional params as getDrawData
});
```

> **This narrows the payload, not the computation.** Every draw type measured — single elimination,
> round robin, compass, Curtis consolation, feed-in championship, and a qualifying-fed draw — resolves
> to a **single structure group**, because `getStructureGroups` partitions by linkage and a draw's
> structures are linked by construction. There is no independent group to skip, and assembling one
> structure in isolation is not available cheaply: within-group values depend on siblings
> (`sourceStructuresComplete` reads `completedStructures[sourceId]`).
>
> The value is a **smaller response** and a **per-structure cache entry** — cache granularity is
> invalidation granularity, so a score in one structure need not evict another's cached payload.

Returns `STRUCTURE_NOT_FOUND` when the id is not in the draw, and `MISSING_STRUCTURE_ID` when omitted. A
structure filtered out by publish state yields `structure: undefined` with `success` — a legitimate
empty result for a public reader rather than an error.

## getEventData

Returns event information optimized for publishing: `matchUps` have context and separated into rounds for draw visualizations. See examples: [Event Data Payload](../concepts/publishing/publishing-data-subscriptions.md#event-data-payload), [Event Data](../concepts/publishing/publishing-workflows.md#event-data), [Test Publish State](../concepts/publishing/publishing-workflows.md#test-publish-state).

Every `matchUp` carries its progression links (`winnerMatchUpId`, and `loserMatchUpId` where a loser link leaves its structure), including in a draw that does not store them: they are derived onto a copy of the draw, and the record is not changed.

See [Policies](../concepts/policies.md) for more details on `policyDefinitions`.

```ts
const { eventData } = engine.getEventData({
  refreshResults: true, // optional boolean; recalculate eligible structures rather than using stored results
  allParticipantResults: true, // optional boolean; allow missing participant results to be calculated for tally-bearing structures
  participantsProfile: { withISO2: true }, // optional - ability to specify additions to context (see parameters of getParticipants())
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional
  usePublishState: false, // optional - filter out draws which are not published; enforces embargo timestamps
  contextProfile: { withCompetitiveness: true }, // optional: { inferGender, withCompetitiveness, withScaleValues, exclude: ['attribute', 'to', 'exclude'] }
  drawsProfile: 'FULL', // optional: 'FULL' (default) | 'STUBS' — how much of each draw to return
  withParticipantsVersion: true, // optional boolean; return a participantsVersion stamp
  participantsVersion: 'a3f9', // optional string; a stamp previously received, to be checked
  eventId,
});
const { drawsData, venuesData, eventInfo, tournamentInfo } = eventData;
```

When `usePublishState: true`, this method enforces [embargo](../concepts/publishing/publishing-embargo.md) timestamps — embargoed draws, stages, and structures are filtered from `drawsData` until the embargo passes.

### drawsProfile

Selects how much of each draw is assembled. The axis is monotone containment — `drawInfo ⊃ structures ⊃ roundMatchUps` — so it is one ordinal parameter rather than independent flags.

| value            | returns                                                                       |
| ---------------- | ----------------------------------------------------------------------------- |
| `FULL` (default) | every draw hydrated through `getDrawData` — unchanged, pre-existing behaviour |
| `STUBS`          | cheap per-draw metadata only; structure assembly is skipped entirely          |

`STUBS` is intended for the most common first request — _"what is in this event?"_ — where a client renders a list of draws and only later drills into one. On a Grand-Slam singles event it is roughly **15 KB against 788 KB**.

A stub carries:

```ts
{
  drawId, drawName, drawType, matchUpFormat, updatedAt, display,
  drawGenerated,  // boolean - draw has matchUps
  drawCompleted,  // boolean - every matchUp is in a completed status
  drawPublished,  // present only when usePublishState
}
```

`drawGenerated` and `drawCompleted` are included because both reduce `matchUpStatus`, which is available on the un-hydrated matchUp — so they cost nothing extra and a draw list can still render a status column.

`participantPlacements`, `drawActive` and `structures` are **absent** from a stub: they cannot be derived without the structure assembly this profile exists to skip. Request `FULL`, or fetch the draw individually, when they are needed.

`drawsProfile` is purely additive — omitting it is byte-identical to `FULL`. An unrecognised value returns `INVALID_VALUES` rather than falling back, so a typo cannot silently return the full payload.

### participantsVersion

A conditional-fetch handshake for the `participants` array, in the spirit of an HTTP `ETag`. A client that already holds the current participant set can be told so instead of being sent it again.

```ts
// first call — ask for a stamp
const first = engine.getEventData({ eventId, withParticipantsVersion: true });
// first.participants        → the full array
// first.participantsVersion → e.g. 'a3f9…'

// later calls — send the stamp back
const next = engine.getEventData({ eventId, participantsVersion: first.participantsVersion });
// next.participants === undefined   when the set is unchanged
// next.participants === [...]       when it has changed (and a fresh version accompanies it)
```

Only an **exact** match omits `participants`. A mismatch, an absent stamp, or a stale one all send the array exactly as before, so the failure direction is "sent bytes that were not needed" rather than a blank bracket.

**Opt-in, deliberately.** Hashing the participant set costs roughly 18 ms of an ~89 ms five-event build (~20%), so the stamp is computed only when it can be used — when the caller either supplied a version to check or asked for one with `withParticipantsVersion`. There is no separate enabling flag: supplying a version implies wanting the comparison, and a two-things-to-set design eventually gets one of them set, silently selecting the slow-and-useless combination.

`participantsVersion` is present on the response **only** when it was computed. It is a conditional key rather than an explicitly-`undefined` one, so a caller that did not ask sees the response shape it has always seen.

**See**: [Embargo](../concepts/publishing/publishing-embargo.md) for details on how embargo timestamps work.

---

## getStructureInconsistencies

Read-only audit that scans a draw's structures for internal inconsistencies — decided
matchUps whose derived fields have drifted out of agreement. Returns `valid` plus an
`inconsistencies` array (empty when consistent). Intended for tests (assert zero
inconsistencies after mutations), CI fixture sweeps, and operator-facing audits of a
loaded tournament.

:::info `valid` means "no ERROR", and a finding can be advisory

Every inconsistency carries a `severity` of `error`, `warning` or `info`, and **`valid` is
`true` when none of them is an `error`**. So `valid: true` with a non-empty
`inconsistencies` array is a legitimate result: it says the draw is structurally sound and
something advisory was nonetheless observed.

Render `inconsistencies` rather than gating on `valid` if you want to show everything the
audit found — which is what an operator-facing audit usually wants. Gate on `valid` when
the question is specifically "is this draw sound enough to act on".

The default severity is `error`, so a check is blocking unless it deliberately opts down.

`STALLED_POSITION` — a participant facing a seat that can never be filled, reported once
nothing in the draw is playable — is an `error`, so a stalled draw is not
`valid`. It shipped as a `warning` and was promoted once randomised play at scale (40,000
scenarios per arm, three arms) and a randomized early-exit test both read zero.

Seven states are not reported, because nobody in them is waiting for an opponent who cannot arrive:

- a matchUp that is `DEAD_RUBBER`, `CANCELLED` or `ABANDONED` — it will never be played;
- any matchUp one of those feeds, all the way downstream;
- a lone occupant whose own side carries an exit in `sideExitProvenance` — they withdrew;
- a `DOUBLE_WALKOVER` or `DOUBLE_DEFAULT` holding one participant — a double
  exit produces onward, so the seat it leaves is a produced exit, not a wait. This is the
  shape left when an exit is recorded against a lone occupant and the other side later
  carries in an exit of its own;
- in a lucky draw (`LUCKY_DRAW`, `ADAPTIVE`), a lone occupant behind a double exit. A lucky
  draw's double exit advances nobody and produces nothing downstream, so the seat it leaves
  open is the intended state: the matchUps the double exit feeds (winner and loser side), and
  what those feed in turn while they hold no winner, are not reported. Any other open seat
  in a lucky draw is still reported, and so is the same shape in every other draw type.
- a lone occupant waiting on a draw position that holds neither a participant nor a BYE —
  a qualifier seat whose qualifier has not been placed, or a position vacated by a withdrawal
  or a removal — and anyone waiting, through undecided matchUps, on such a matchUp. That seat
  is filled by assignment, not by a result, so the draw has not stopped. The same holds for
  anyone waiting on the winner of a walkover or default awarded to an unplaced qualifier's
  seat. A position is filled by assignment unless a link feeds the round it first appears in:
  a DOUBLE_ELIMINATION main structure receives the backdraw winner in its final, and its
  first-round positions are still placed by a director. A seat owed by a matchUp that can
  never produce anybody is still reported in the same draw.
- an empty side of an ad hoc matchUp (`AD_HOC`, `SWISS`, `LADDER`). Nothing feeds an ad hoc
  matchUp: a director fills each side with `assignMatchUpSideParticipant`, so a side left empty
  by `removeMatchUpSideParticipant`, or a matchUp with only one side assigned, is waiting on a
  person, not on a result.

:::

```ts
const { valid, inconsistencies } = engine.getStructureInconsistencies({
  drawId, // required — resolved to drawDefinition by the engine
  structureId, // optional — restrict the scan to a single structure
});
// inconsistencies: [{ issueType, message, matchUpId, structureId, winningSide, ... }]
```

Most checks start from a decided matchUp. One starts from the other end:
`ADVANCED_FROM_UNDECIDED` reports a participant standing in a later round although the
matchUp that delivered their drawPosition has no result (no `winningSide`, `TO_BE_PLAYED`,
no BYE). It names the participant, the `drawPosition` and the `feederMatchUpId`. It is what
a withdrawn result leaves behind when the advancement it made is not released.

`ADVANCED_ACROSS_LINK_FROM_UNDECIDED` asks the same question across a draw link. A participant
stands in a link's target structure, at or after the target round, although the source-round
matchUp they play in has no result (no `winningSide`, not a BYE). It names the participant, the
`linkType` (`WINNER` or `LOSER`) and the `sourceMatchUpId`. `ADVANCED_FROM_UNDECIDED` reads within
one structure, so this is the only check that sees, say, a Backdraw finalist still in a
double-elimination grand final after the Backdraw final lost its result. Since 7.7.0,
`setMatchUpStatus` releases such a placement once the draw has settled. Since 8.0.0 the matchUp asked
is the furthest the participant has reached in the source structure up to the source round, not only
one in the source round: a Backdraw finalist carried into the grand final through BYEs, whose BYEs
were then taken back, plays in an earlier Backdraw round again, and was reported by nothing.

`BYE_ADVANCEMENT_MISSING_ACROSS_LINK` is the mirror for a BYE. `BYE_ADVANCEMENT_MISSING` stops at
the structure; this one reports a participant beside a BYE at the source round of a cross-structure
`WINNER` link who is not standing in the link's target while that target is still undecided — a
Backdraw champion left beside a propagated BYE while the grand final waits. It names the
participant and the `winnerMatchUpId`. The check and the settle that performs the crossing share one
predicate, so what is reported is exactly a crossing the engine owes and has not made. A decided
target is left alone. Since 8.0.0 the positional actions make the crossing too: placing a BYE,
replacing a removed participant with one, and placing an alternate beside one.

`TWO_POSITIONS_FROM_ONE_FEEDER` (severity `error`) reports a matchUp both of whose positions were
delivered by the same earlier matchUp. A matchUp sends ONE position on; two from one feeder is what a
BYE holder left behind when the participant who passed it was added beside the position it had
already advanced (7.7.0, fixed in the same release). Fed positions are never counted, and a round a
link feeds is not checked: a double-elimination Backdraw champion re-enters the Main final on their own
Main drawPosition, beside the semifinal they lost, which is a legitimate rematch.

`BYE_WITH_RESULT` (severity `error`, since 8.0.0) reports a matchUp opposite a BYE that holds a result (a
`winningSide`, a score with value, or a status other than `TO_BE_PLAYED` and `BYE`), or a TEAM dual opposite a BYE
one of whose lines does; `lineMatchUpIds` names those lines. A matchUp with a BYE in one position is a BYE: its
opponent advances through it, and nothing is played. `setMatchUpStatus` refuses a result there, so a record the engine
did not write is what carries one: one stored before 8.0.0, an import, a hand edit. The next `setMatchUpStatus` call
on the draw writes such a matchUp back to the BYE and clears its lines, except one the BYE won, which is reported and
left as it stands.

You can also call it directly against a `drawDefinition` object, without loading a
tournament into the engine — useful when validating records built outside the factory:

```ts
import { drawsGovernor } from 'competition-factory';

const { valid, inconsistencies } = drawsGovernor.getStructureInconsistencies({ drawDefinition });
```

### Validating hand-built / reconstructed CODES draws

Beyond internal engine regression testing, this method is a **structural conformance check
for drawDefinitions that were _not_ produced by the factory's own generators**. Third-party
provisioners and ingest pipelines routinely reconstruct CODES draw structures by hand — for
example scraping results from an external provider or reconstructing draws from a
national federation's data (Czech Tennis, ITF, Tennis Europe). Those pipelines have to place
participants into `positionAssignments`, wire `winnerMatchUpId` / `loserMatchUpId` feeds, and
set `winningSide` / `matchUpStatus` on each matchUp — exactly the relationships this checker
audits. Running `getStructureInconsistencies` over a reconstructed `drawDefinition` surfaces
the common reconstruction defects (an advanced participant that disagrees with `winningSide`,
a decided matchUp pointing at an empty drawPosition, an exit code on the wrong side, unsorted
`drawPositions`) as a concrete, machine-readable list of what is missing or wrong — before the
record is published or fed into ranking / scheduling. It complements `analyzeDraws` /
`getDrawData` (which describe a draw) by _asserting_ that its decided state is self-consistent.

Checks (each a distinct `issueType`):

- `WINNING_SIDE_WITHOUT_PARTICIPANT` — a non-exit decided matchUp whose winning side
  holds no participant. Legitimately pending propagated exits (a `WALKOVER`/`DEFAULTED`
  whose winner slot is still an empty feed) are not flagged.
- `WINNING_SIDE_ADVANCEMENT_MISMATCH` — the losing-side participant advanced into the
  `winnerMatchUp` while the winning-side participant did not (the
  `winningSide`/`drawPositions` drift class).
- `WINNER_NOT_ADVANCED` — a decided matchUp's winning-side participant is absent from its next
  matchUp **within the same structure**. Winning advances unconditionally within a structure, so
  the winner must be present. Cross-structure `winnerMatchUpId` feeds are **excluded** because they
  are conditional on history — e.g. a `DOUBLE_ELIMINATION` consolation-final winner feeds back into
  MAIN only if they have lost exactly once; the pointer is present but unused otherwise (the winner
  mirror of the FMLC loser-feed caveat that makes cross-structure progression a deferred sub-phase).
- `DRAW_POSITIONS_NOT_SORTED` — a matchUp's `drawPositions` are not stored in ascending
  order (the sort invariant the engine relies on to derive sides, fed positions, and
  rendering).
- `EXIT_CODE_ON_WINNER_SIDE` — on a single `WALKOVER`/`DEFAULTED`, a status code sits on
  the winning side rather than the exiting (loser) side.
- `EXIT_WITHOUT_LOSER` — a single `WALKOVER`/`DEFAULTED` with a `winningSide` whose losing
  side holds a **fed** drawPosition but no participant (an orphaned exit — nobody who walked
  over). Three legitimate empty-loser cases are excluded: a pending exit (the loser side
  holds the exit carrier); an exit whose losing slot was never fed because an upstream
  double-exit produced no advancer; and an exit the engine _produced_ by propagation into a
  fed-but-empty slot (recorded on that side in `sideExitProvenance` — e.g. a consolation
  walkover fed a double-walkover void).
- `DRAW_POSITION_UNASSIGNED` — a decided, non-exit matchUp references a drawPosition whose
  stored `positionAssignment` holds no participant, bye or qualifier (a phantom position).
  Evaluated over **stored** structure state (`drawPositions` ↔ `positionAssignments`) rather
  than inContext sides: inContext derives sides _from_ the assignments, so an empty **losing**
  slot on an otherwise-decided matchUp silently resolves to a side with no `participantId` and
  is not surfaced by any inContext check (`WINNING_SIDE_WITHOUT_PARTICIPANT` inspects only the
  winning side). Exits are excluded because a legitimately pending propagated exit may hold an
  empty slot. The result carries `phantomPositions` (the offending drawPositions).

The `winningSide`/`drawPositions` and stored-vs-inContext passes are exercised together by a
CI-style engine-consistency guard (`getStructureInconsistenciesCorpus.test.ts`) that generates
every supported draw type at sizes 8/16/32/64, seeds each with a mix of
`WALKOVER`/`DEFAULTED`/`RETIRED`/`DOUBLE_WALKOVER` outcomes, completes it, and asserts zero
inconsistencies — so the checker doubles as a regression guard on exit-propagation and
advancement drift across the generators.

### Deferred check: `STALE_EXIT_STATUS`

A proposed check — a single `WALKOVER`/`DEFAULTED` with a `winningSide`, no exit status code,
and no upstream feeder that is itself an exit (an exit that should have collapsed to
`TO_BE_PLAYED`) — is intentionally **not** implemented. It cannot be made zero-false-positive
from stored state: a legitimate direct walkover is stored with no reason code, has
a `winningSide`, and has no upstream exit — indistinguishable from the hypothesised stale exit.
A reason code is optional metadata that legitimate walkovers routinely omit, so the
heuristic would flag the entire codeless-walkover population. A trustworthy version would need
to re-derive whether the exit is still justified at the mutation boundary that produces it, not
as a read-only post-hoc scan.

## getStructureCompleteness

The **companion** to `getStructureInconsistencies`. Where the inconsistency checker asks _"is the
decided state self-consistent?"_, completeness asks _"what is still missing before the draw is
fully populated and played?"_ — the question a manual position-assignment workflow or a
third-party CODES reconstruction pipeline needs answered at a publish checkpoint. An unassigned
drawPosition or an unplayed matchUp is a valid in-progress state, **not** a defect, so it is
deliberately reported separately from the inconsistency checks (which stay silent for
in-progress draws).

```ts
const { complete, completeness } = engine.getStructureCompleteness({
  drawId, // required — resolved to drawDefinition by the engine
  structureId, // optional — restrict the scan to a single structure
});
// complete: true when nothing is outstanding across the scanned structures
// completeness: {
//   unassignedPositionCount,   // total empty positionAssignments (no participant/bye/qualifier)
//   unplayedMatchUpCount,      // total matchUps with no winningSide and no completed status
//   structures: [{ structureId, structureName, stage, unassignedPositions, unplayedMatchUps }]
// }
```

Only structures with something outstanding appear in `completeness.structures`; a fully populated
and played draw returns `complete: true` with an empty array. A matchUp counts as played when it
has a `winningSide`, is a `BYE`, or carries a completed status that resolves without a winner
(`DOUBLE_WALKOVER` / `DOUBLE_DEFAULT` / `CANCELLED` / `ABANDONED` / `DEAD_RUBBER`). Like the
inconsistency checker it reads stored structure state, so it also runs directly against a
hand-built `drawDefinition`:

```ts
import { drawsGovernor } from 'competition-factory';

const { complete, completeness } = drawsGovernor.getStructureCompleteness({ drawDefinition });
```

Pair the two for reconstruction pipelines: `getStructureInconsistencies` proves the decided state
is correct, `getStructureCompleteness` enumerates what remains to be filled in.

## The integrity query hierarchy (draw / event / tournament)

`getStructureInconsistencies` / `getStructureCompleteness` are the **leaf** of a four-level
hierarchy that mirrors the data hierarchy. Each higher level fans out to the level below and adds
checks that are only visible at its own level — relationships the lower level cannot see:

```text
getTournamentInconsistencies   cross-event checks (identity duplication)
  └─ getEventInconsistencies    eventType ↔ participantType coherence, event dates
      └─ getDrawInconsistencies  cross-structure LINK integrity
          └─ getStructureInconsistencies   (leaf)
```

The `*Completeness` functions compose the same way (`getDrawCompleteness` → `getEventCompleteness`
→ `getTournamentCompleteness`), rolling up `unassignedPositionCount` / `unplayedMatchUpCount` while
preserving the per-draw / per-event breakdown.

### Inconsistency envelope

Every inconsistency returned anywhere in the hierarchy carries a common shape:

```ts
// {
//   issueType,     // the specific check that fired
//   message,       // human-readable description
//   severity,      // 'error' | 'warning' | 'info' — route alerts on this
//   scope,         // 'STRUCTURE' | 'DRAW' | 'EVENT' | 'TOURNAMENT' — where the check lives
//   tournamentId, eventId, drawId, structureId, matchUpId,  // provenance (stamped as it bubbles up)
//   fingerprint,   // stable hash of the identity fields — dedup key
//   ...            // issue-specific detail
// }
```

Provenance is **stamped as results bubble up**: a `STRUCTURE`-scoped leaf issue keeps its scope,
but the draw layer stamps `drawId`, the event layer `eventId`, the tournament layer `tournamentId`,
recomputing the `fingerprint` at each level so it reflects every id known there. The `fingerprint`
is a deterministic FNV-1a hash of the identity fields (`issueType` + all ids) — a consumer scanning
repeatedly can dedup on it (the same defect produces the same fingerprint every scan) and route on
`severity`. These functions stay **pure** — they return data and know nothing of transport,
alerting, or storage.

## getDrawInconsistencies

The **draw** layer. Fans out to `getStructureInconsistencies` for every structure of the draw and
adds the checks that require the whole draw in view — the integrity of the cross-structure `links`:

```ts
const { valid, inconsistencies } = engine.getDrawInconsistencies({ drawId });
```

Or, directly against a record built outside the factory:

```ts
import { drawsGovernor } from 'competition-factory';

const { valid, inconsistencies } = drawsGovernor.getDrawInconsistencies({ drawDefinition });
```

Draw-level checks (in addition to every structure-level `issueType`):

- `DANGLING_LINK` — a link whose `source` or `target` `structureId` is not a structure in the draw.
  Detected structurally **before** fan-out, because inContext derivation itself throws on such a
  draw. (error)
- `LINK_MISSING_SOURCE_ROUND` — a link that must name a round and does not: a `WINNER`/`LOSER` link
  out of an elimination structure with no `source.roundNumber` (missing or 0), or a `WINNER` link out of
  a round robin naming no `finishingPositions`; the engine cannot determine which round feeds the target.
  A link out of a round robin that names `finishingPositions` is directed by them, labelled `POSITION`
  or `WINNER`, and needs no round: see
  [Rounds and finishing positions](/docs/concepts/draw-links#rounds-and-finishing-positions-how-a-link-traverses). A link that is also dangling is reported
  once, as `DANGLING_LINK`. (error)
- `INVALID_LINK` — an entry of `links` that is not an object (`null`, a string, an array), with its
  `linkIndex`. Every reader that dereferences it throws, so it is reported here and the rest of the
  scan reads the draw without it. (error)
- `SCAN_ERROR` — structure-level derivation threw on this draw (corrupt state the leaf could not
  read); surfaced rather than allowed to crash the scan. (error)
- `DROPPED_PROGRESSION` — a `LOSER`- or `WINNER`-linked source matchUp whose feeding participant is
  **eligible** to feed the target structure yet is absent from its `positionAssignments` — a
  consolation or feed-back progression that silently failed. The `direction` field records `LOSER`
  vs `WINNER`. A target position whose links are disabled is not reported: that is how
  `removeDrawPositionAssignment` with `replaceWithBye` records a loser who declined a consolation,
  and the engine feeds nobody there. The scan asks `getTargetMatchUp`, the lookup progression itself
  uses. (error)
- `CONSOLATION_RESERVATION_MISMATCH` — a consolation seat fed over a `FIRST_MATCHUP` link whose
  reservation disagrees with the first round. Once both first-round feeders of an undecided matchUp
  hold a scored win, whoever loses it cannot enter the consolation, so the engine reserves the seat
  that loser would have taken with a BYE (`byeFromPropagation`). The `expected` field reads `'BYE'`
  when the reservation is owed and the seat holds no BYE, and `'OPEN'` when the seat holds a
  reservation BYE that is no longer owed (a correction took a feeder's scored win back).
  `structureId` and `matchUpId` name the feeding matchUp; `targetStructureId`, `targetDrawPosition`
  and `targetMatchUpId` name the consolation seat. (warning)

  The engine settles these seats after every result it writes, with the same rule this check reads,
  so the finding is expected in a record the engine did not write (an imported or older record, or
  one edited by hand). The check repairs nothing: the next result
  written to the draw settles the seat. It is a `warning`, so `valid` is unchanged by it. A draw
  with no `FIRST_MATCHUP` link does no work for it.

The three link findings (`DANGLING_LINK`, `LINK_MISSING_SOURCE_ROUND`, `INVALID_LINK`) are repaired, or
removed and reported, by [`repairMalformedLinks`](/docs/governors/draws-governor#repairmalformedlinks).

**Sound progression via the engine's own feed logic.** The link alone over-approximates feeding, so
`DROPPED_PROGRESSION` reuses the engine's actual positioning logic per direction:

- **`LOSER`** — whether a loser feeds depends on eligibility the link does not encode (a
  `FIRST_MATCH_LOSER_CONSOLATION` round-2 link feeds only players whose first match _was_ round 2 —
  zero prior scored wins). The check reuses `isFedLoserEligible`, which shares `getDrawPositionWinCount`
  with `directLoser` (the mutation-time positioning code), so check and engine cannot diverge.
- **`WINNER`** — `directWinner` places the winner into any open target position **unconditionally**
  (verified: zero absent across many completed double-elimination draws), so no predicate is needed.
  The sole exception is a `QUALIFYING` source, whose winners are placed by a separate deferred
  qualifier mutation and are therefore not asserted here.

> **Still deferred — qualifier-slot resolution.** Qualifying → main placement (filling
> `qualifier`-marked positions after the qualifying structure completes) is its own mechanism and a
> later sub-phase.

## getDrawCompleteness

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`getDrawCompleteness`](/docs/implementation/draws/getDrawCompleteness).

## getEventInconsistencies

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`getEventInconsistencies`](/docs/implementation/records/getEventInconsistencies).

## getEventCompleteness

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`getEventCompleteness`](/docs/implementation/records/getEventCompleteness).

## getTournamentInconsistencies

The **top** layer. Fans out to `getEventInconsistencies` for every event (resolving the participant
map once for reuse, stamping `tournamentId`) and adds the checks only visible tournament-wide:

```ts
const { valid, inconsistencies } = engine.getTournamentInconsistencies();
```

- `PARTICIPANT_IDENTITY_DUPLICATION` — a single person (`personId`) is represented by more than one
  distinct `INDIVIDUAL` participant; the classic merged/imported-data defect that silently splits a
  competitor's results across two identities. (warning)

- `EVENT_DATES_OUTSIDE_TOURNAMENT` — from the event layer: an event's `startDate` or `endDate` lies outside the
  tournament's range. Carries `startDate`, `endDate`, `tournamentStartDate`, `tournamentEndDate` (day parts) and
  `disjoint`, true when no day of the event range is inside the tournament range. A scheduler that meets a disjoint
  range ignores it and uses the tournament range; this finding is how that is flagged. `setTournamentDates` never
  produces such a range, so it marks a record written before that rule or edited outside the engine. (warning)

- `PARTICIPANT_ROLE_MISSING` — participants carrying no `participantRole`. CODES requires only `participantId`, so
  the record is valid; every role filter and role decision reads the absence as `COMPETITOR` without rewriting the
  record (see [getParticipants](./participant-governor.md#getparticipants)). One entry per tournament, so the default
  being applied is visible rather than silent. (info — never makes `valid` false)

```ts
const finding = {
  issueType: 'PARTICIPANT_ROLE_MISSING',
  message: '172 participant(s) have no participantRole and are treated as COMPETITOR',
  severity: 'info',
  scope: 'TOURNAMENT',
  participantsCount: 172,
  participantIds: ['...'],
  assumedRole: 'COMPETITOR',
};
```

- `PARTICIPANT_ROLE_INVALID` — participants whose `participantRole` is not a `ParticipantRoleEnum` value (e.g.
  `"PLAYER"`). These are **not** defaulted to `COMPETITOR` (a misspelt staff role would then count as a player), so a
  role filter excludes them; this finding says what to fix. One entry per tournament, with a row per offending value
  and a `suggestedRole` only where the intent is evident (a case variant of a real role, or `PLAYER`/`ATHLETE`/
  `ENTRANT`/`CONTESTANT` → `COMPETITOR`). (warning — never makes `valid` false)

```ts
const finding = {
  issueType: 'PARTICIPANT_ROLE_INVALID',
  message: 'PLAYER is not a participant role (172 participant(s)); use COMPETITOR',
  severity: 'warning',
  scope: 'TOURNAMENT',
  participantsCount: 172,
  participantIds: ['...'],
  invalidRoles: [
    { participantRole: 'PLAYER', participantsCount: 172, participantIds: ['...'], suggestedRole: 'COMPETITOR' },
  ],
};
```

- `MATCHUP_FORMAT_MALFORMED` — a stored `matchUpFormat` code that cannot be parsed, or a value that is not a
  string, anywhere in the record: an event, draw, structure or matchUp, a tieFormat's collection definitions,
  `competitionFormat`, schedule timing, or an applied scoring, scheduling or sanctioning policy (the locations
  [getMatchUpFormatReport](./tournament-governor.md#getmatchupformatreport) reads). There is one entry per element,
  listing every malformed code it holds. `scope` and ids are those of the most specific element the code is stored
  under. (error)

```ts
const finding = {
  issueType: 'MATCHUP_FORMAT_MALFORMED',
  message: 'matchUpFormat malformed: NOT-A-FORMAT (tournamentRecord.events[0].matchUpFormat)',
  severity: 'error',
  scope: 'EVENT',
  eventId: '...',
  matchUpFormats: [
    { location: 'EVENT', path: 'tournamentRecord.events[0].matchUpFormat', matchUpFormat: 'NOT-A-FORMAT' },
  ],
};
```

- `MATCHUP_FORMAT_REFUSED_FOR_NEW_USE` — a stored code that parses, but would be refused if it were being set now
  (for example an implicit best-of with an even count). It is still read and scored as stored, and records written
  by older versions are expected to hold some. Same shape as `MATCHUP_FORMAT_MALFORMED`; each code's `info`
  explains the refusal. (warning — never makes `valid` false)
- `MATCHUP_SCORE_INVALID_FOR_FORMAT` — a stored score that the matchUp's effective format cannot produce, judged
  by the same `validateScore` that refuses such a score when it is written. A TEAM line is judged by its collection's
  format. A score can be stored this way legitimately: an import or a correction passed `disableScoreValidation`,
  or the score predates the rule that now refuses it. Not reported for a TEAM matchUp (its score is the dual's
  tally), nor for a score with no resolvable format. One finding per matchUp. (warning — never makes `valid` false)

```ts
const finding = {
  issueType: 'MATCHUP_SCORE_INVALID_FOR_FORMAT',
  severity: 'warning',
  scope: 'STRUCTURE',
  eventId,
  drawId,
  structureId,
  matchUpId,
  message: 'score 3-7 6-4 6-4 is invalid for SET3-S:6/TB7: Set 1: …',
  matchUpFormat: 'SET3-S:6/TB7',
  matchUpStatus: 'COMPLETED',
  code: 'ERR_INVALID_SCORE',
  info: 'Set 1: …',
};
```

> Scheduling collisions are deferred — they require the scheduling model and are a later sub-phase.

## getTournamentCompleteness

The **top** layer of the completeness roll-up: aggregates `getEventCompleteness` across the
tournament's events, preserving the per-event breakdown.

```ts
const { complete, completeness } = engine.getTournamentCompleteness();
// completeness: { tournamentId, unassignedPositionCount, unplayedMatchUpCount, byEvent: [...] }
```

## getTournamentActionableMatchUps

Reports whether a tournament is **effectively complete** — nothing is left to score — which is
looser than the strict `getTournamentCompleteness` roll-up. Every non-BYE matchUp is classified:

- **decided** — has a `winningSide`, or a terminal `completedMatchUpStatus` (COMPLETED / RETIRED /
  WALKOVER / DEFAULTED / DOUBLE_* / **ABANDONED** / **CANCELLED** / DEAD_RUBBER).
- **actionable** — `IN_PROGRESS` / `SUSPENDED`, or `readyToScore` with no winner. The only matchUps
  that can still be scored, so the only ones that block completion.
- **pending** — not ready and not decided (waiting on upstream). A pending matchUp whose feeders are
  terminal-without-advancer (e.g. both abandoned) can never become ready, so it does **not** block.

`effectivelyComplete` is true when there are **no actionable matchUps**. This surfaces the case where
every ready-to-score matchUp was abandoned as complete, which strict completeness would not.

```ts
const { effectivelyComplete, allDecided, counts, actionableMatchUpIds } = engine.getTournamentActionableMatchUps();
// counts: { total, decided, actionable, pending }
// effectivelyComplete === (counts.actionable === 0)
// allDecided === (counts.actionable === 0 && counts.pending === 0)
```

## getMatchUpFormatVariance

Reports where a draw's `matchUpFormat` (scoring format) is **not uniform**, grouped by structure
and round. Two kinds of variance mean very different things to a tournament director, and the query
separates them:

- **Within-structure** variance — a structure's own matchUps do not all share one format. A round
  that departs from the structure's dominant format and then a later round that **returns** to it
  (`revertPattern`) is the fingerprint of an in-tournament format change: e.g. a weather event that
  shortened a day's matches, then a return to the original format the next day. This is the notable
  signal.
- **Cross-structure** variance — different structures use different formats (MAIN plays best-of-3,
  CONSOLATION plays a match tiebreak). Expected and deliberate; reported informationally, never
  flagged as within-structure variance.

```ts
const { hasVariance, variance } = engine.getMatchUpFormatVariance({
  drawId, // required — resolved to drawDefinition by the engine
  structureId, // optional — restrict the scan to a single structure
});
// hasVariance: true when any structure has within-structure variance
// variance: {
//   structures: [{
//     structureId, structureName, stage,
//     baselineFormat,          // the structure's dominant (most common) format
//     distinctFormats,         // every format seen in the structure
//     rounds: [{ roundNumber, formats, differsFromBaseline }],
//     withinStructureVariance, // true
//     revertPattern,           // departed from baseline then returned (weather signal)
//   }],
//   crossStructureVariance,    // structures use different dominant formats (informational)
//   crossStructureFormats,     // the distinct dominant formats across structures
// }
```

Variance is measured on the **raw `matchUpFormat` string** — nothing is parsed, normalized or
collapsed. Any difference in the string is a real difference in the format: a change in set count,
games per set, no-ad, the final-set spec (`-F:TB10` = a match-tiebreak deciding set, shorter if the
match goes the distance) or the tiebreak trigger point are all deliberate scoring choices. Only
matchUps that carry format **evidence** participate — an explicit matchUp-level `matchUpFormat` or a
played result — so a future, unplayed, format-less matchUp (which merely inherits the current
default) cannot manufacture false variance against rounds that carry stamped formats. Team ties
(`collectionId` matchUps, which carry a `tieFormat` rather than a `matchUpFormat`) are excluded.

Like the integrity queries it reads stored structure state, so it also runs directly against a
hand-built `drawDefinition`:

```ts
import { drawsGovernor } from 'competition-factory';

const { hasVariance, variance } = drawsGovernor.getMatchUpFormatVariance({ drawDefinition });
```

## getTimeItem

Returns the latest `timeItem` of `itemType` on one element: the participant when `participantId` is given, else the draw
(`drawId`), else the event (`eventId`), else the tournament. `info: NOT_FOUND`, with no error, when the element holds
no matching item, or no `timeItems` at all; test `timeItem` rather than `error`. `itemType` is required: a call without
it is refused with `MISSING_VALUE`. `error: MISSING_TIME_ITEMS` is returned only when the element's `timeItems` is not
a list. See examples: [Retrieving Time Items](../concepts/timeItems.md#retrieving-time-items), [External Ranking Integration](../concepts/timeItems.md#external-ranking-integration).

```ts
const { timeItem, info, error } = engine.getTimeItem({
  itemType: 'RETRIEVAL.RANKING.SINGLES.ATP',
  itemSubTypes: ['U18'], // optional - the item must carry one of these subTypes
  eventId, // optional
});
// an event holding no timeItems at all: no timeItem, info -> NOT_FOUND
```

Or call without engine:

```ts
import { queryGovernor } from 'competition-factory';

const { timeItem, info, error } = queryGovernor.getTimeItem({
  itemSubTypes: ['U18'], // optional
  itemType: 'RETRIEVAL.RANKING.SINGLES.ATP', // required
  element: drawDefinition, // optional - arbitrary element, e.g. participant
  // or, in place of element: drawDefinition, event or tournamentRecord (with participantId, the participant it holds)
});
// an element holding no timeItems at all: no timeItem, info -> NOT_FOUND
```

---

## getEventProperties

Gather attributes of events which come from other tournament elements, e.g. participants which have rankings/ratings/seedings for a given event.

```ts
const { entryScaleAttributes, hasSeededParticipants, hasRankedParticipants, hasRatedParticipants } =
  engine.getEventProperties({ eventId });
```

... where **entryScaleAttributes** is an array of `{ participantId, participantName, seed, ranking, rating }`

---

## getEventMatchUpFormatTiming

Method is used internally in advanced scheduling to determine averageMatchUp times for matchUps within an event.

Requires an array of `matchUpFormats` either be defined in scoring policy that is attached to the tournamentRecord or an event, or passed in as parameter. `matchUpFormats` can be passed either as an array of strings, or an array of `[{ matchUpFormat }]`.

```ts
const { eventMatchUpFormatTiming } = engine.getEventMatchUpFormatTiming({
  matchUpFormats: ['SET3-S:6/TB7'], // optional - can be retrieved from policy
  categoryType: 'ADULT', // optional - falls back to the event's category when not supplied
  eventId,
});
```

**Category name.** Overrides are read under `category.categoryName`, else `category.ageCategoryCode`, else the event's
`eventId`: the same key `modifyEventMatchUpFormatTiming` writes and `getMatchUpFormatTiming` and the schedulers read.

**Category resolution.** When `categoryType` is not supplied it is resolved from the event — `event.category.categoryType`, falling back to `event.category.subType`. An explicitly-passed value still wins.

This matters because timing figures are category-dependent: `POLICY_SCHEDULING_DEFAULT` gives ADULT and WHEELCHAIR doubles 30 minutes of recovery and JUNIOR doubles 60. Callers that relied on the previous behaviour — where an unsupplied `categoryType` meant the event's category was ignored — will now see junior figures for junior events.

---

## getEventStructures

```ts
const { structures, stageStructures } = engine.getEventStructures({
  withStageGrouping: true, // optional return structures grouped by stages
  stageSequences: [1], // optional - specify stageSequences to include
  stageSequence: 1, // optional - filter by stageSequence
  stages: [MAIN], // optional - specify stages to include
  stage: MAIN, // optional - filter by stage
  eventId, // REQUIRED
});
```

---

## getFlightProfile

A `flightProfile` lives on the **event** — `event.flightProfile`, or the `flightProfile` extension on records written before the CODES first-class attributes — and details the parameters used to generate the event's `drawDefinitions`. A draw carries no flight profile of its own: its flight is the entry in `flights` whose `drawId` matches it, and the draw records that flight's `flightNumber`. See examples: [Creating Draws from Flight Profiles](../concepts/events/flights.mdx#creating-draws-from-flight-profiles).

Called through an engine, `getFlightProfile` returns a **copy** in which each flight that has already been used to generate a draw carries that `drawDefinition` (`HydratedFlightProfile`). The stored profile never holds draws.

```ts
const { flightProfile } = engine.getFlightProfile({ eventId });
```

The shape is typed (`FlightProfile`, exported from `competition-factory`) and validated by the CODES schema:

```ts
type FlightProfile = {
  flights: Flight[];
  scaleAttributes?: ScaleAttributes; // how entries were ordered for the split, when they were
  splitMethod?: string; // e.g. SPLIT_LEVEL_BASED, SPLIT_WATERFALL, SPLIT_SHUTTLE
  links?: FlightLink[]; // legacy (flight-based voluntary consolation, removed 2022)
};

type Flight = {
  flightNumber: number; // the flight's level, fixed when it is made; never renumbered by reordering or deletion
  drawOrder?: number; // display order, set by updateDrawIdsOrder / refreshEventDrawOrder
  drawId: string; // the draw this flight generates (or generated)
  drawEntries: Entry[]; // always an array, possibly empty
  drawName?: string;
  manuallyAdded?: boolean; // added with a draw rather than by an automated split
  stage?: StageTypeUnion;
  qualifyingPositions?: number;
};
```

---

## getMatchUpCompetitiveProfile

Returns a categorization of a completed matchUp as "Competitive", "Routine" or "Decisive". A matchUp with no `winningSide` returns `INVALID_VALUES`.

```ts
const matchUp = matchUps.find(({ winningSide }) => winningSide); // a decided matchUp
const {
  competitiveness, // [COMPETITIVE, DECISIVE, ROUTINE]
  pctSpread, // 0-100 - rounded loser's percent of games required to win
} = engine.getMatchUpCompetitiveProfile({
  profileBands: { DECISIVE: 20, ROUTINE: 50 }, // optional - can be attached to tournamentRecord as a policy
  matchUp,
});
```

---

## getMatchUpContextIds

The context ids of a matchUp in a list of in-context matchUps; also `matchUpGovernor.getMatchUpContextIds` and `tools.matchUps.getMatchUpContextIds`. See [`getMatchUpContextIds`](/docs/implementation/records/getMatchUpContextIds).

## getMatchUpDependencies

Builds a directed acyclic graph (DAG) of matchUp dependencies across all structures within a draw or across all draws in a tournament/competition. For every `matchUpId` the result contains the complete set of upstream matchUps that must finish first, downstream matchUps that depend on this one, optional participant tracking, and source information grouped by round distance.

This is the factory's authoritative source for scheduling constraint data and is used internally by all automated scheduling paths.

### Parameters

```ts
const result = engine.getMatchUpDependencies({
  includeParticipantDependencies: true, // optional boolean (default false) — when true, accumulates
  // all potential participantIds for each matchUp transitively
  drawDefinition, // optional — scope to a single draw definition
  matchUps, // optional — pre-fetched matchUps (must be inContext); avoids re-fetching
  matchUpIds: [matchUpId], // optional — restrict dependency checking to specific matchUpIds
  drawIds: [drawId], // optional — restrict to specific drawIds
  linkedStructures: true, // optional boolean (default true) — false: follow only winner and loser edges, not the
  // qualifying and POSITION links between structures
});
```

When called via a competition engine, `tournamentRecords` is supplied automatically. When calling the governor directly, pass either `tournamentRecord` or `tournamentRecords`. A `drawDefinition` passed without the record that holds it has its own links followed too.

### Return Value

```ts
const result = engine.getMatchUpDependencies();
const {
  matchUpDependencies, // Record<matchUpId, DependencyEntry>
  sourceMatchUpIds, // Record<matchUpId, string[]> — direct feeder matchUpIds (non-transitive)
  positionDependencies, // Record<structureId, string[]> — cross-structure POSITION link dependencies
  matchUps, // HydratedMatchUp[] — the matchUps used for analysis
  success, // boolean
} = result;
```

#### DependencyEntry

Each entry in `matchUpDependencies` has the following shape:

```ts
type DependencyEntry = {
  matchUpIds: string[]; // transitive closure of ALL upstream matchUpIds
  dependentMatchUpIds: string[]; // direct downstream matchUpIds (matchUps that depend on this one)
  participantIds: string[]; // the participantIds of this matchUp and of every upstream matchUp
  //   (when includeParticipantDependencies is true)
  sources: string[][]; // upstream matchUpIds grouped by round distance:
  //   sources[0] = direct feeders (1 round back)
  //   sources[1] = 2 rounds back
  //   sources[2] = 3 rounds back, etc.
};
```

#### sourceMatchUpIds vs matchUpIds

- `sourceMatchUpIds[matchUpId]` contains only the **direct** feeder matchUpIds (the two matchUps whose winner/loser feeds into this one)
- `matchUpDependencies[matchUpId].matchUpIds` contains the **complete transitive closure** — every matchUp in the entire upstream chain

#### positionDependencies

For draws that use **POSITION links** (e.g., Round Robin → Playoff, Swiss → Playoff), `positionDependencies` maps a source `structureId` to all `matchUpIds` within that structure. This captures the constraint that _every_ matchUp in the source structure must complete before _any_ matchUp in the linked target structure can begin.

```ts
// { [sourceStructureId]: [matchUpId1, matchUpId2, ...] } — all matchUpIds in the source structure
type PositionDependencies = Record<string, string[]>;
```

### Cross-Structure Awareness

`getMatchUpDependencies` follows **all** draw link types:

| Link Type                                               | How It's Captured                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Winner progression** (elimination draws)              | `winnerMatchUpId` on each matchUp                                                                                                                                                                                                                                                                                                                                                 |
| **Loser progression** (consolation, compass, feed-in)   | `loserMatchUpId` on each matchUp                                                                                                                                                                                                                                                                                                                                                  |
| **POSITION links** (RR → Playoff, Swiss → Playoff)      | `positionDependencies` — all matchUps in the source structure become dependencies of every matchUp in the target structure                                                                                                                                                                                                                                                        |
| **WINNER links between structures** (Qualifying → Main) | an unfilled qualifier position depends on every matchUp of the linked qualifying round, since any qualifying winner can be placed there; a filled one depends only on the matchUp of that round its occupant won (all of them when none is found, such as for a lucky loser). The dependency includes the matchUps before those, and every matchUp after the position inherits it |

This means a consolation Round 1 matchUp will correctly list the main draw Round 1 matchUp it depends on (via `loserMatchUpId`), and a playoff matchUp after a Round Robin will list every RR group matchUp as a dependency.

`participantIds` is the plain union over the upstream chain: it does not remove a participant who has already lost a
completed upstream matchUp. Automated scheduling works out who can still reach each matchUp from the draw itself (a
completed matchUp sends only its winner on, and only its loser to a consolation), so a participant eliminated earlier
in the draw is never booked or counted against a later round.

### Usage Example

```ts
const { matchUpDependencies, sourceMatchUpIds, positionDependencies } = engine.getMatchUpDependencies({
  includeParticipantDependencies: true,
});
const targetMatchUpId = matchUpId; // any matchUpId in the analysed draws

// Check what must complete before a specific matchUp
const deps = matchUpDependencies[targetMatchUpId];
console.log(`${deps.matchUpIds.length} upstream matchUps must complete first`);
console.log(`${deps.participantIds.length} potential participants`);

// Check direct feeders only
const feeders = sourceMatchUpIds[targetMatchUpId];
console.log(`${feeders.length} direct feeder matchUps`);

// Check round distance
const oneRoundBack = deps.sources[0]; // direct feeders
const twoRoundsBack = deps.sources[1]; // feeders of feeders
```

### Role in Automated Scheduling

`getMatchUpDependencies` is the foundation of the factory's scheduling constraint enforcement. The [automated scheduling](../concepts/automated-scheduling.md) pipeline calls it early in the process (step 2 of [scheduleProfileRounds](../concepts/automated-scheduling.md#pseudocode)) and threads the dependency data through four constraint functions:

| Function                     | Constraint                                                                                                                 | Uses                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `checkDependenciesScheduled` | **Gate**: all upstream matchUps must already be scheduled before this one can be assigned a time                           | `matchUpIds` (transitive closure) |
| `checkDependentTiming`       | **Gate**: scheduling this matchUp must not create a timing conflict with already-scheduled downstream matchUps             | `dependentMatchUpIds`             |
| `checkRecoveryTime`          | **Gate**: every potential participant must have sufficient rest (`timeAfterRecovery`) since their last scheduled matchUp   | `participantIds`                  |
| `updateTimeAfterRecovery`    | **State**: after scheduling a matchUp, updates the recovery deadline for all potential participants in downstream matchUps | `participantIds`                  |

The [pro scheduler](../concepts/pro-scheduling.md) uses the same dependency data in its `proConflicts` post-hoc analysis to detect ordering violations, court double-bookings, and insufficient recovery gaps.

### Relationship to the Scheduling Profile

The [scheduling profile](../concepts/scheduling-profile.mdx) defines _which_ rounds to schedule on each date/venue. `getMatchUpDependencies` enforces _whether_ that ordering is valid:

- **Profile validation**: The factory's `getSchedulingProfileIssues()` method calls `getMatchUpDependencies` and checks that no matchUp appears _after_ a matchUp it depends on within the profile ordering. It returns `profileIssues` with the violating round indices.
- **Profile building**: Applications that build scheduling profiles interactively (e.g., using the `courthive-components` scheduling profile builder) can use the dependency data to validate the profile in real time before it is submitted for execution.

### DependencyAdapter Pattern

The `courthive-components` library provides a **DependencyAdapter** that lifts matchUp-level dependencies to round-level for scheduling profile validation:

```ts
interface DependencyAdapter {
  getRoundDependencies: (roundKeyString: string) => string[];
}
```

The adapter is built from `getMatchUpDependencies` results:

1. Call `getMatchUpDependencies({ includeParticipantDependencies: true })` on the factory engine
2. Build a `matchUpId → roundKey` index where `roundKey` is a compound string `"tournamentId|eventId|drawId|structureId|roundNumber"`
3. For each matchUp, map its upstream `matchUpIds` to their corresponding `roundKey` values
4. Aggregate to produce round-level dependencies: "Round A depends on Round B" if _any_ matchUp in Round A has a dependency on _any_ matchUp in Round B

The adapter enables the profile builder to detect:

- **Cross-date violations**: a round scheduled on Day 1 that depends on rounds not scheduled until Day 2
- **Cross-structure violations**: rounds from linked structures scheduled in the wrong order on the same day (e.g., consolation R1 before main draw R1)
- **Missing prerequisite rounds**: rounds scheduled that depend on rounds not present in the profile at all

These are surfaced as `DEPENDENCY_VIOLATION` issues with suggested fix actions (`MOVE_ITEM_AFTER`, `MOVE_ITEM_BEFORE`, `JUMP_TO_ITEM`).

:::tip
**Performance**: `getMatchUpDependencies` walks all matchUps and builds transitive closures. For large tournaments, compute the result once per session and cache it. The dependency graph is stable unless draws are regenerated or entries change. Pass cached `matchUps` via the `matchUps` parameter to avoid redundant matchUp fetching.
:::

---

## getMatchUpFormat

Returns `matchUpFormat` codes for specified context(s). Refer to `getMatchUpFormat.test.js` for specfic use cases.

`matchUpFormat` for each matchUp is determined by traversing the hierarchy: `matchUp => stucture => drawDefinition => event`

```ts
const { matchUpFormat, structureDefaultMatchUpFormat, drawDefaultMatchUpFormat, eventDefaultMatchUpFormat } =
  engine.getMatchUpFormat({
    eventId,
    drawId,
    structureId,
    matchUpId,
  });
```

---

## getMatchUpFormatTiming

Searches for policy definitions or extensions to determine the `averageMinutes` and `recoveryMinutes` for a given `matchUpFormat`. Extensions are considered to be overrides of policy definitions.

```ts
const { averageMinutes, recoveryMinutes, typeChangeRecoveryMinutes, overnightMinutes, recoveryFromPlayedMinutes } =
  engine.getMatchUpFormatTiming({
    defaultAverageMinutes: 90, // optional setting if no matching definition found
    defaultRecoveryMinutes: 60, // optional setting if no matching definition found
    matchUpFormat: 'SET3-S:6/TB7',
    categoryName: 'U18', // optional
    categoryType: 'JUNIOR', // optional
    eventType: SINGLES, // optional - defaults to the event's type, else SINGLES; SINGLES, DOUBLES, TEAM
    eventId, // optional - prioritizes policy definition attached to event before tournament record
    policyDefinitions: POLICY_SCHEDULING_DEFAULT, // optional - evaluate against a policy not attached to the record
    playedMinutes: 95, // optional - measured duration of the previous matchUp; keys byPlayedMinutes bands
  });
```

**Returns:**

| Field                       | Meaning                                                                                                                                  |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `averageMinutes`            | Expected duration for the format                                                                                                         |
| `recoveryMinutes`           | Rest required after a matchUp of this format                                                                                             |
| `typeChangeRecoveryMinutes` | Rest required when the participant crosses singles ↔ doubles                                                                             |
| `overnightMinutes`          | Minimum rest across a day boundary; `undefined` when no rule is configured (the default policy configures `0` outside JUNIOR categories) |
| `recoveryFromPlayedMinutes` | `true` when `recoveryMinutes` came from a `byPlayedMinutes` band rather than the flat table                                              |

**Category key.** When `categoryName` is not supplied it is resolved from the event: `category.categoryName`, else
`category.ageCategoryCode`, else the event's `eventId`. This is the key `modifyEventMatchUpFormatTiming` writes an
event's override under, so an event with no category reads its own override rather than the policy default.

**TEAM events.** Each line uses the minutes for its own match-up type (SINGLES or DOUBLES), then the default.
`modifyEventMatchUpFormatTiming` stores a TEAM event’s format override as the event default. An older override
stored under `TEAM` on that event still supplies its default for the format.

`policyDefinitions` supplies a scheduling policy in place of whatever is attached to the tournamentRecord, following the same `policyDefinitions ?? appliedPolicies` precedence used across the query surface. It lets a caller ask "what would this look like under a different policy" without mutating the record. Omitted, resolution is exactly as before.

`playedMinutes` selects a [`byPlayedMinutes`](/docs/policies/scheduling#duration-banded-recovery) band. It is opt-in on **both** sides — the policy must author bands and the caller must supply a duration it actually **measured**. Applied to an estimated duration the banding would be circular, since the estimate is `averageMinutes` drawn from the very policy being consulted. No scheduler call site supplies it, so scheduling behaviour is unchanged by construction.

:::caution `overnightMinutes` absent means "no rule"
`undefined` is not zero. Adult play carries no equivalent to the junior twelve-hour overnight rule, so an absent value must be reported as _unconstrained_ rather than substituted with a figure of the caller's own. This matches the contract `getMatchUpDailyLimits` already has. Under the default scheduling policy the value is not absent: JUNIOR categories resolve to `720` and every other category to `0`; `undefined` appears only when the governing policy configures no `overnightTimes`.
:::

---

## getMatchUpFormatTimingUpdate

Returns an array of methods/params necessary for updating a remote instance of a tournamentRecord to match a local instance. This method enables multiple "provisional" updates to be made on a local document without contacting a server; support deployments where a server is considered "master".

```ts
const { methods } = engine.getMatchUpFormatTimingUpdate();
```

---

## getMatchUpScheduleDetails

Returns the latest values for all `matchUp.timeItems`, along with calculated values, that relate to the scheduling of a `matchUp`.

```ts
const {
  schedule: {
    time,
    courtId,
    venueId,
    startTime,
    endTime,
    milliseconds,
    scheduledDate,
    scheduledTime,
    allocatedCourts, // [{ venueId, courtId }] - applies only to TEAM matchUps
  },
} = engine.getMatchUpScheduleDetails({
  scheduleVisibilityFilters: { visibilityThreshold: '2026-06-03', eventIds: [eventId] }, // { visibilityThreshold: dateString, eventIds, drawIds }
  matchUp,
});
```

---

## getMatchUpsStats

Returns percentages of matchUps which fall into `cmpetitiveBands` defined as "Competitive", "Routine", and "Decisive".

```ts
const { competitiveBands } = engine.getMatchUpsStats({
  profileBands: { DECISIVE: 20, ROUTINE: 50 }, // optional - can also be set in policyDefinitions
  matchUps,
});
```

---

## getMatchUpDailyLimits

Returns the tournament-wide daily match limits for singles/doubles/total matches.

```ts
const { matchUpDailyLimits } = engine.getMatchUpDailyLimits({
  tournamentId, // optional - select one tournament in a multi-tournament context
});

// `matchUpDailyLimits` is undefined when no scheduling policy is attached
const { DOUBLES, SINGLES, total } = matchUpDailyLimits ?? {};
```

:::caution `undefined` means "no limit configured"
Unlike its sibling `getMatchUpFormatTiming`, this method does **not** fall back to
`POLICY_SCHEDULING_DEFAULT`. An unpoliced tournament returns `undefined` rather than the fixture's
`{ SINGLES: 2, DOUBLES: 2, total: 3 }`, and a consumer must report that as _no limit configured_
rather than substituting one — inventing a constraint would make the scheduler refuse placements
under a rule the tournament never adopted. Rationale and the full asymmetry in
[Scheduling Policy → Retrieving Daily Limits](/docs/policies/scheduling#retrieving-daily-limits).
:::

---

## getModifiedMatchUpFormatTiming

Returns `averageTimes` and `recoveryTimes` configuration objects for specified `matchUpFormat`. Useful before calling `modifyMatchUpFormatTiming` to preserve existing modifications.

```ts
const { matchUpFormat, averageTimes, recoveryTimes } = engine.getModifiedMatchUpFormatTiming({
  matchUpFormat: 'SET3-S:6/TB7', // CODES matchUpFormat code
  event, // optional - include event in scope for search
});
```

---

## getPairedParticipant

Returns the `{ participantType: PAIR }`, if any, which contains the specified `individualParticipantIds`.

```ts
const { participants: pairs } = engine.getParticipants({ participantFilters: { participantTypes: [PAIR] } });
const { individualParticipantIds } = pairs[0];

const { participant } = engine.getPairedParticipant({
  participantIds: individualParticipantIds,
});
```

---

## getParticipantEventDetails

Returns an array of eventDetails in which a specified `participantId` appears. For details on draw entry within events use `engine.getParticipants({ inContext: true })`.

```ts
const { eventDetails } = engine.getParticipantEventDetails({
  participantId,
});

const [{ eventName, eventId }] = eventDetails;
```

---

## getParticipantIdFinishingPositions

Returns the Range of finishing positions possible for all participantIds within a draw

```ts
const idMap = engine.getParticipantIdFinishingPositions({
  byeAdvancements: true, // optional boolean - whether or not to consider byeAdvancements
  drawId,
});

const { relevantMatchUps, finishingPositionRanges, finishingPositionRange } = idMap[participantId];
```

---

## getParticipantMembership

Returns all grouping participants which include `participantId` in `{ individualParticipantIds }`. See examples: [Participant Membership](../concepts/participants.md#participant-membership).

```ts
const {
  [PAIR]: doublesParticipantIds,
  [GROUP]: groupParticipantIds,
  [TEAM]: teamParticipantIds,
} = engine.getParticipantMembership({
  participantId,
});
```

---

## getParticipantResults

```ts
const { participantResults } = engine.getParticipantResults({
  participantIds, // optional array to filter results; used in ROUND_ROBIN for groups
  tallyPolicy: POLICY_ROUND_ROBIN_TALLY_DEFAULT.roundRobinTally, // the round robin tally policy
  matchUps, // must be inContext matchUps
});
```

---

## getParticipants

Returns **deepCopies** of competition participants filtered by participantFilters which are arrays of desired participant attribute values. This method is an optimization of `getCompetitionParticipants` and will replace it going forward. See examples in [Basic Retrieval](../concepts/participants.md#basic-retrieval), [Participants](../concepts/publishing/publishing-participants.md), [withMatchUps](../concepts/participant-context.md#withmatchups), [Participant Filtering](../concepts/accessors.mdx#participant-filtering), [Basic Conflict Detection](../concepts/scheduling-conflicts.mdx#basic-conflict-detection), and 1 more.

```ts
import { participantRoles } from 'competition-factory';
const { COMPETITOR } = participantRoles;

const participantFilters = {
  accessorValues: [{ accessor: 'person.sex', value: 'MALE' }], // optional - see Accessors in Concepts
  eventEntryStatuses: [DIRECT_ACCEPTANCE], // participants entered in an event with one of these entryStatuses
  participantTypes: [INDIVIDUAL],
  participantRoles: [COMPETITOR], // a participant with no participantRole counts as COMPETITOR
  signInStatus: SIGNED_IN, // specific signIn status
  eventIds: [eventId], // events in which participants appear
};
const {
  participantIdsWithConflicts, // returns array of participantIds which have scheduling conflicts
  missingParticipantIds, // individualParticipantIds of PAIR/TEAM/GROUP participants that name no participant in the record
  eventsPublishStatuses,
  derivedEventInfo,
  derivedDrawInfo,
  participantMap, // object { ['participantId']: participant } - NOTE: Not fully hydrated
  mappedMatchUps, // object { [matchUpId]: matchUp }; when { withMatchUps: true }
  participants, // array of hydrated participants
  matchUps, // array of all matchUps; when { withMatchUps: true }
} = engine.getParticipants({
  convertExtensions: true, // optional - BOOLEAN - convert extensions so _extensionName attributes
  participantFilters, // optional - filters
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - can accept a privacy policy to filter participant attributes
  usePublishState: false, // optional - BOOLEAN - don't add seeding information when not published
  scheduleAnalysis: {
    scheduledMinutesDifference: 60, // optional - scheduling conflicts determined by scheduledTime difference between matchUps
  },
  withDraws: true, // optional - defaults to true if any other context options are specified
  withEvents: true, // optional - defaults to true if any other context options are specified
  withIndividualParticipants: true, // optional - boolean or attributeFilter template - include hydrated individualParticipants for TEAM/PAIR participants
  withIOC: true, // optional - will add IOC country code and countryName to participant persons
  withISO2: true, // optional - will add ISO2 country code and countryName to participant persons
  withMatchUps: true, // optional - include all matchUps in which the participant appears, as well as potentialMatchUps
  withOpponents: true, // optional - include opponent participantIds
  withPotentialMatchUps: true, // optional boolean
  withRankingProfile: true, // optional boolean - include details necessary for point awards
  withScaleValues: true, // optional - include { ratings, rankings } attributes extracted from timeItems
  withSeeding: true, // optional - add event seeding
  withScheduleItems: true, // optional boolean - include array of scheduled matchUp details
  withSignInStatus: true, // optional boolean
  withStatistics: true, // optional - adds events, matchUps and statistics, e.g. 'winRatio'
  withTeamMatchUps: true, // optional boolean
});
```

## getLinkedTournamentIds

Returns `linkedTournamentIds` for each tournamentRecord loaded in `compeitionEngine`.

Caters for the possibility that, for instance, two "linked" tournaments and one "unlinked" tournament could be loaded.

```ts
const { linkedTournamentIds } = engine.getLinkedTournamentIds();
/*
{
  'tournamentId-1': ['tournamentId-2', 'tournamentId-3'],
  'tournamentId-2': ['tournamentId-1', 'touranmentId-3'],
  'tournamentId-3': ['tournamentId-1', 'tournamentId-2']
}
*/
```

---

## getPositionsPlayedOff

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`getPositionsPlayedOff`](/docs/implementation/draws/getPositionsPlayedOff).

## getRounds

Returns all rounds of all `structures` in all `tournamentRecords`.

```ts
const { rounds, excludedRounds } = engine.getRounds({
  excludeScheduleDateProfileRounds: '2026-06-02', // optional date string - exclude rounds which appear in schedulingProfile on given date
  excludeCompletedRounds: true, // optional boolean - exclude rounds where all matchUps are completed
  excludeScheduledRounds: true, // optional boolean - exclude rounds where all matchUps are scheduled
  inContextMatchUps: matchUps, // optional - if not provided will be read from tournamentRecords
  schedulingProfile: [], // optional - if not provided will be read from tournamentRecords (where applicable)
  withSplitRounds: true, // optional boolean - read schedulingProfile and split rounds where defined
  matchUpFilters: { roundNumbers: [1] }, // optional - filter competition matchUps before deriving rounds
  withRoundId: true, // optional boolean - return a unique id for each derived round
  scheduleDate: '2026-06-02', // optional - filters out events which do not play on specified date (see getEventPlayingDates)
  venueId, // optional - filters out events which are not valid for specified venue
  context: { source: 'docs' }, // optional - object to be spread into derived rounds
});
```

Returns the following detail for each round:

```ts
const {
  rounds: [round],
} = engine.getRounds({ withRoundId: true });
const {
  roundSegment, // { segmentsCount, segmentNumber } if the round has been split in schedulingProfile
  winnerFinishingPositionRange,
  unscheduledCount,
  incompleteCount,
  minFinishingSum,
  matchUpsCount,
  stageSequence,
  segmentsCount, // when { withSplitRounds: true } and a round split is defined in schedulingProfile
  structureName,
  tournamentId,
  isScheduled, // whether every matchUp in the round has been scheduled (does not consider matchUpStatus: BYE)
  isComplete, // whether every matchUp in the round has been COMPLETED or ABANDONED/CANCELLED
  matchUpType,
  roundNumber,
  structureId,
  eventName,
  roundName,
  drawName,
  matchUps,
  playingDates, // the event's playing days, only when its own dates narrow the tournament's
  byeCount,
  eventId,
  drawId,
  id, // unique id provided when { withRoundId: true }
} = round;
```

---

## getParticipantScaleItem

Return a ranking or rating or seeding value for a participant, referenced by participantId. See examples in [Get Specific Scale Item](../concepts/scaleItems.md#get-specific-scale-item), [Scale Item Values](../concepts/accessors.mdx#scale-item-values), [Complex Scale Item Retrieval](../concepts/accessors.mdx#complex-scale-item-retrieval).

See [Scale Items](../concepts/scaleItems.md).

```ts
const scaleAttributes = {
  scaleType: RATING,
  eventType: SINGLES,
  scaleName: 'WTN',
  accessor: 'wtnRating', // optional - string determining how to access attribute if scaleValue is an object
};
const { scaleItem, tournamentId } = engine.getParticipantScaleItem({
  scaleAttributes,
  participantId,
});
const scaleValue = scaleItem?.scaleValue; // scaleItem is undefined when the participant holds no matching item
```

---

## getParticipantSchedules

```ts
const { participantSchedules } = engine.getParticipantSchedules({
  participantFilters: { participantIds, participantTypes: [INDIVIDUAL], eventIds: [eventId] },
});
```

---

## getParticipantSignInStatus

Returns `'SIGNED_IN'` when the latest recorded state is signed in, `false` when the latest recorded state is a sign-out, and `undefined` when no sign-in state was ever recorded. See [modifyParticipantsSignInStatus](/docs/governors/participant-governor#modifyparticipantssigninstatus).

```ts
const signInStatus = engine.getParticipantSignInStatus({
  participantId,
});
```

---

## getPersonRequests

Returns an object with array of requests for each relevant `personId`. Request objects are returned with a `requestId` which can be used to call [modifyPersonRequests](/docs/governors/participant-governor#modifypersonrequests).

See [addPersonRequests](/docs/governors/participant-governor#addpersonrequests) for request object structure.

```ts
const { personRequests } = engine.getPersonRequests({
  requestType: 'DO_NOT_SCHEDULE', // optional filter
});
```

---

## getPolicyDefinitions

Finds policies which have been attached to the tournamentRecord, or to a target event, or target drawDefinition, in reverse order.
Once a matching `policyType` has been found, higher level policies of the same type are ignored, enabling a default policy to be attached to the tournamentRecord and for event-specific or draw-specific policies to override the default(s).

The constructed `policyDefinitions` object contains targeted policies from all levels, scoped to the lowest level specified.

See [Policies](../concepts/policies.md).

```ts
const { policyDefinitions } = engine.getPolicyDefinitions({
  policyTypes: [POLICY_TYPE_SEEDING],
  eventId, // optional
  drawId, // optional
});
```

---

## getPositionAssignments

Returns an array of `positionAssignments` for a structure. Combines `positionAssginments` for child structures in the case of ROUND_ROBIN where `{ structureType: CONTAINER }`.

```ts
let { positionAssignments } = engine.getPositionAssignments({
  structureId, // optional if { structure } is provided
  structure, // optional if { drawId, structureId } are provided
  drawId, // optional if { structure } is provided
});

const [{ drawPosition, participantId, qualifier, bye }] = positionAssignments;
```

---

## getPredictiveAccuracy

```ts
const { accuracy, zoneDistribution } = engine.getPredictiveAccuracy({
  exclusionRule: { valueAccessor: 'confidence', range: [0, 70] }, // exclude low confidence values

  zoneMargin: 3, // optional - creates +/- range and report competitiveness distribution
  zonePct: 20, // optional - PERCENT of the scale range; takes precedence over zoneMargin, defaults to 100%

  valueAccessor: 'wtnRating', // optional if `scaleName` is defined in factory `ratingsParameters`
  ascending: true, // optional - scale goes from low to high with low being the "best"
  scaleName: WTN,
});
```

> **`zonePct` is a percent of the scale's range**, so the resolved margin depends on the scale.
> WTN spans `|40 - 1| = 39`, so `zonePct: 20` resolves to a margin of **7.8**. The resolved
> `zoneMargin` is returned alongside the result, so a caller can assert it rather than infer it.
> (Before a precedence fix, `zonePct` produced a margin **100x too large** — `20` on WTN gave 780,
> not 7.8 — so figures computed against older builds are not comparable.)

---

## getRoundMatchUps

Organizes matchUps by roundNumber. **roundMatchUps** contains matchUp objects; **roundProfile** provides an overview of drawPositions which have advanced to each round, a matchUpsCount, finishingPositionRange for winners and losers, and finishingRound.

```ts
const { roundMatchUps, roundProfile } = engine.getRoundMatchUps({
  matchUps,
});
```

---

## getScaledEntries

Retrieves event entries sorted by their scale values (ratings, rankings, etc.). This method is useful for generating seeding when standard sorting by a scale value is sufficient. See examples: [Using Factory getScaledEntries()](../concepts/scaleItems.md#using-factory-getscaledentries).

**Purpose:**

- Sort participants by rating/ranking values
- Prepare entries for seeding generation
- Filter and order entries for draw placement

**Use Cases:**

- **Simple Seeding** - When seed order directly follows rating/ranking values
- **Pre-Processing** - Before applying custom sorting logic
- **Validation** - Checking participant ratings before seeding

See [Scale Items](../concepts/scaleItems.md) and [Generating Seeding Scale Items](../concepts/scaleItems.md#generating-seeding-scale-items).

```ts
const { scaledEntries } = engine.getScaledEntries({
  // Entry Source (choose one)
  eventId, // optional - uses event.entries filtered by stage
  entries: event.entries, // optional - provide custom array of entries (overrides eventId)

  // Filters
  stage: MAIN, // optional - 'MAIN', 'QUALIFYING', 'CONSOLATION' - filter entries by stage
  stageSequence: 1, // optional - filter entries by entryStageSequence

  // Scale Configuration
  scaleAttributes: { scaleType: RATING, scaleName: 'WTN', eventType: SINGLES }, // required - { scaleType, scaleName, eventType, accessor?, ascending? }

  // Sorting Options
  scaleSortMethod: (a, b) => a.scaleValue - b.scaleValue, // optional - function(a, b) {} - custom sort comparator
  sortDescending: false, // optional - boolean - default is ASCENDING
});
```

### getScaledEntries Parameters

**eventId** - _string_ (optional)

- Event from which to retrieve entries
- Mutually exclusive with `entries` parameter
- When provided, uses `event.entries` as source

**entries** - _array_ (optional)

- Custom array of entry objects
- Overrides `eventId` if both provided
- Must include `participantId` for each entry

**stage** - _string_ (optional)

- Filter entries by stage: `'MAIN'`, `'QUALIFYING'`, `'CONSOLATION'`
- Applies to `entries` as well as to the entries of `eventId`
- Returns only entries matching the specified stage; entries with no `entryStage` are kept

**stageSequence** - _number_ (optional)

- Filter entries by `entryStageSequence`; entries with no `entryStageSequence` are kept

**scaleAttributes** - _object_ (required)

- Defines which scale to use for sorting
- **scaleType**: `'RATING'`, `'RANKING'`, or `'SEEDING'`
- **scaleName**: Identifier (e.g., `'WTN'`, `'UTR'`, `'ATP'`)
- **eventType**: `'SINGLES'`, `'DOUBLES'`, or `'TEAM'`
- **accessor** (optional): Path to nested value if `scaleValue` is an object
- **ascending** (optional): `false` sorts descending, as `sortDescending: true` does

**scaleSortMethod** - _function_ (optional)

- Custom comparator function: `(a, b) => number`
- Receives two scaled entries (entry attributes plus `scaleValue`, `scaleName`, etc.) for comparison
- Return negative/zero/positive like standard sort
- Useful when `scaleValue` is an object or custom logic needed

**sortDescending** - _boolean_ (optional)

- `true`: Sort from highest to lowest (largest value first)
- `false`: Sort from lowest to highest (smallest value first)
- Default is `false` (ascending order)
- Only applies to default sorting (not `scaleSortMethod`)

### getScaledEntries Return Value

```ts
{
  scaledEntries; // array of entries sorted by scale values
}
```

**scaledEntries** - Array of entry objects, each containing:

- Original entry attributes
- Participant scale information
- Sorted by scale value according to parameters

Only entries with a selected `entryStatus` (`STRUCTURE_SELECTED_STATUSES`, e.g. `DIRECT_ACCEPTANCE`, `WILDCARD`, `QUALIFIER`) and a matching scale value are returned.

### Examples

#### Basic Usage - Sort by Rating

```ts
// Get entries sorted by WTN rating (ascending)
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});

// scaledEntries[0] has lowest WTN rating
// scaledEntries[last] has highest WTN rating
```

#### Sort by Ranking (Descending)

```ts
// Get entries sorted by ATP ranking (highest rank first)
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  scaleAttributes: {
    scaleType: 'RANKING',
    scaleName: 'ATP',
    eventType: 'SINGLES',
  },
  sortDescending: true, // largest value first
});

// scaledEntries[0] has the largest ranking number (the lowest-ranked player)
```

#### Filter by Stage

```ts
// Get only qualifying entries sorted by rating
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  stage: 'QUALIFYING',
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'UTR',
    eventType: 'SINGLES',
  },
});
```

#### Custom Entries Array

```ts
// Sort custom set of participants
const myEntries = [
  { participantId: 'p1', entryStage: 'MAIN', entryStatus: 'DIRECT_ACCEPTANCE' },
  { participantId: 'p2', entryStage: 'MAIN', entryStatus: 'DIRECT_ACCEPTANCE' },
  { participantId: 'p3', entryStage: 'MAIN', entryStatus: 'WILDCARD' },
];

const { scaledEntries } = tournamentEngine.getScaledEntries({
  entries: myEntries, // Use custom array instead of event entries
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});
```

#### Complex Scale Values with Accessor

```ts
// When scaleValue is an object, use accessor to specify comparison value
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'NTRP',
    eventType: 'SINGLES',
    accessor: 'ntrpRating', // Extract this property from scaleValue object
  },
});

// Participants have scale items like:
// scaleValue: { ntrpRating: 4.5, ratingYear: '2024', ustaRatingType: 'C' }
// Accessor 'ntrpRating' tells method to sort by the 4.5 value
```

#### Custom Sort Method

```ts
// Custom sorting logic for complex cases
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
  scaleSortMethod: (a, b) => {
    // a and b are scaled entries; the rating is in scaleValue
    // Custom logic: prioritize by confidence, then by rating
    const confidenceDiff = (b.scaleValue?.confidence || 0) - (a.scaleValue?.confidence || 0);
    if (confidenceDiff !== 0) return confidenceDiff;
    return a.scaleValue?.wtnRating - b.scaleValue?.wtnRating; // Ascending rating
  },
});
```

### Common Workflows

#### Generating Seeding from Scaled Entries

```ts
// Step 1: Get scaled entries
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  stage: 'MAIN',
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
  sortDescending: true, // Highest rating first
});

// Step 2: Get seeds count, and the entries of the stage
const { seedsCount, stageEntries } = tournamentEngine.getEntriesAndSeedsCount({
  policyDefinitions: POLICY_SEEDING_DEFAULT,
  eventId, // the singles event
  stage: 'MAIN',
});

// Step 3: Take top entries
const topEntries = scaledEntries.slice(0, seedsCount);

// Step 4: Generate seeding scale items
const { scaleItemsWithParticipantIds } = tournamentEngine.generateSeedingScaleItems({
  scaleAttributes: {
    scaleType: 'SEEDING',
    scaleName: 'singles-main',
    eventType: 'SINGLES',
  },
  scaledEntries: topEntries,
  stageEntries, // every entry of the stage gets an item; those beyond seedsCount have no scaleValue
  seedsCount,
  scaleName: 'singles-main',
});

// Step 5: Save to participants
tournamentEngine.setParticipantScaleItems({ scaleItemsWithParticipantIds });
```

#### Validating Rating Coverage

```ts
// Check how many entries have ratings; unrated entries are not returned, so compare with the event's entries
const { event } = tournamentEngine.getEvent({ eventId });
const { scaledEntries } = tournamentEngine.getScaledEntries({
  eventId, // the singles event
  scaleAttributes: {
    scaleType: 'RATING',
    scaleName: 'WTN',
    eventType: 'SINGLES',
  },
});

const totalEntries = event.entries.length;
const ratedEntries = scaledEntries.length;
const ratingCoverage = (ratedEntries / totalEntries) * 100;

console.log(`${ratingCoverage.toFixed(1)}% of entries have WTN ratings`);
```

### Notes

**Missing Scale Values:**

- Entries without a matching scale value are excluded from `scaledEntries`
- With `scaleSortMethod`, every entry with a non-null `scaleValue` is passed to the comparator

**Performance:**

- Method retrieves scale items for all entries
- More efficient than manually querying each participant
- Results are suitable for immediate use in seeding generation

**Comparison with autoSeeding():**

- `getScaledEntries()` only sorts entries; doesn't assign seeds
- Allows inspection/modification before generating seeds
- More control over seeding process
- `autoSeeding()` combines sorting and assignment in one call

### See Also

- **[Scale Items](../concepts/scaleItems.md)** - Complete scale items documentation
- **[Generating Seeding Scale Items](../concepts/scaleItems.md#generating-seeding-scale-items)** - Seeding generation patterns
- **[Auto Seeding](/docs/governors/draws-governor#autoseeding)** - Automatic seeding
- **[generateSeedingScaleItems](/docs/governors/generation-governor#generateseedingscaleitems)** - Generate seed assignments

---

## getSchedulingProfile

Returns a `schedulingProfile` (if present). Checks the integrity of the profile to account for any `venues` or `drawDefinitions` which have been deleted.

```ts
const { schedulingProfile } = engine.getSchedulingProfile();
```

---

## getSchedulingProfileIssues

Analyzes the `schedulingProfile` (if any) that is attached to the `tournamentRecord(s)` and reports any issues with the ordering of rounds.

The analysis for each `scheduleDate` only includes `matchUps` to be scheduled on that date.
In other words, the method only reports on scheduling issues relative to the group of `matchUpIds` derived from rounds which are being scheduled for each date.

:::note
In some cases it is valid to schedule a second round, for instance, before a first round, because there may be some second round `matchUps` which are ready to be played... possibly due to `participants` advancing via first round BYEs or WALKOVERs.

Regardless of issues reported, `engine.scheduleProfileRounds()` will attempt to follow the desired order, but will not schedule `matchUps` before dependencies.
:::

```ts
const {
  // object includes matchUpIds which are out of order:
  // { matchUpIdShouldBeAfter: { [matchUpId]: { earlierRoundIndices: [index], shouldBeAfter: [matchUpId] } } }
  // earlierRoundIndices: indices of scheduled rounds which must be scheduled before matchUpId
  // shouldBeAfter: array of matchUpIds which must be scheduled before matchUpId
  profileIssues,
  // roundIndex is the index of the round to be scheduled within the schedulingProfile for a given date:
  // { [scheduleDate]: { [index]: [indexOfEarlierRound] } } maps the index of the round within a date's scheduled rounds
  // to those rounds which should be scheduled first
  roundIndexShouldBeAfter,
  issuesCount, // number of out-of-order matchUps
  eventDateIssues, // { [date]: [{ roundKey, eventId, reason }] } - profiled rounds whose event does not play on that date
} = engine.getSchedulingProfileIssues({
  scheduleDates: ['2026-06-02'], // optional array of target dates
});
const { matchUpIdShouldBeAfter } = profileIssues;
```

---

## getSeedsCount

Takes a policyDefinition, drawSize and participantsCount and returrns the number of seeds valid for the specified drawSize

:::note
`drawSizeProgression` will be overridden by a `{ drawSizeProgression }` value in a policyDefinition.
:::

```ts
const { seedsCount, error } = engine.getSeedsCount({
  drawSizeProgression: true, // optional - fits the seedsCount to the participantsCount rather than the drawSize
  policyDefinitions: POLICY_SEEDING_DEFAULT,
  participantsCount: 15,
  drawSize: 128,
});
```

---

## getSeedingThresholds

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`getSeedingThresholds`](/docs/implementation/draws/getSeedingThresholds).

## getStructureSeedAssignments

Returns seedAssignments for a specific structure based on structureId or structure

The structure of an **_assignment object_** is as follows:

```json
{
  "seedNumber": 1,
  "seedValue": "1",
  "participantId": "uuid-of-participant"
}
```

The most basic usage is to retrieve seed assignments for a draw which has a single main stage structure

```ts
const { seedAssignments } = engine.getStructureSeedAssignments({
  structureId,
  drawId,
});
```

---

## getTeamLineUp

```ts
const { lineUp } = engine.getTeamLineUp({ drawId, participantId });
```

---

## getTieFormat

Returns `tieFormat` definition objects for specified context(s).

`tieFormat` for each matchUp is determined by traversing the hierarchy: `matchUp => stucture => drawDefinition => event`

```ts
const { tieFormat, structureDefaultTieFormat, drawDefaultTieFormat, eventDefaultTieFormat } = engine.getTieFormat({
  structureId,
  matchUpId,
  eventId,
  drawId,
});
```

---

## compareTieFormats

Compares two tie format definitions and returns details about their differences, including added/removed/modified collections and value changes.

```ts
import { tieFormats } from '@courthive/competition-catalogue';

const ancestor = tieFormats.COLLEGE_DEFAULT;
const descendant = tieFormats.COLLEGE_D3;

const {
  different, // boolean — whether the formats differ
  invalid, // falsy, or the array of collections whose values could not be totalled
  valueDifference, // number — descendant total value minus ancestor total value
  matchUpCountDifference, // number — descendant matchUp count minus ancestor matchUp count
  matchUpFormatDifferences, // matchUpFormats present in only one of the two
  nameDifference, // boolean — collection names differ (only with considerations.collectionName)
  orderDifference, // boolean — collection order differs (only with considerations.collectionOrder)
  ancestorDifferences, // { collectionIds only in ancestor, collectionsValue, groupsCount }
  descendantDifferences, // { collectionIds only in descendant, collectionsValue, groupsCount }
} = queryGovernor.compareTieFormats({
  ancestor, // required — the original tieFormat object
  descendant, // required — the modified tieFormat object
  considerations: { collectionName: true, collectionOrder: true }, // optional — booleans: also compare names / order
});
```

---

## getTournamentCalendarEntry

Derives the lightweight **calendar-list entry** for a tournament — the shape a tournaments list renders from without loading full tournament records. It wraps `getTournamentInfo` (so the `tournament` projection already carries `onlineResources`) and flattens the URL tournament image to `tournamentImageURL`. Non-URL images (e.g. court-SVG) are not flattened but remain available in `onlineResources` for the consumer to extract.

Intended as the single source of truth for every calendar surface — a server persists it as a provider-calendar side-effect and a client can derive the identical entry from a local record, so remote and offline lists match. Pure: server-specific projections (e.g. an ownership stamp) are added by the caller.

```ts
const { searchText, tournamentId, providerId, tournament } = engine.getTournamentCalendarEntry({ tournamentRecord });
// tournament: { ...getTournamentInfo projection, startDate, endDate, tournamentName, tournamentImageURL }
```

Because the entry spreads the `getTournamentInfo` projection, a field must be projected there to reach a calendar at all — `tournamentLevel` was populated at rest and absent from every calendar built from it until the projection carried it. An unstated level stays `undefined` and must not acquire a default.

---

## getTournamentInfo

Returns tournament attributes. Used to attach details to publishing payload by `getEventData`.

`parentOrganisation` (the owning provider — `organisationId` / `organisationName` / `organisationAbbreviation`) is included when present. It is public information and lets off-server consumers scope provider-keyed reads/writes (e.g. courthive-public registration against the declarations service) without a mutation-server round-trip. Absent when the tournament has no owning organisation.

```ts
const { tournamentInfo } = engine.getTournamentInfo();
const {
  tournamentId,
  tournamentLevel, // organisational SCOPE (CLUB … INTERNATIONAL); undefined when unstated — never defaulted
  tournamentRank,

  formalName,
  tournamentName,
  promotionalName,
  onlineResources,

  localTimeZone,
  startDate,
  endDate,

  hostCountryCode,
  tournamentStatus,

  registrationProfile,
  parentOrganisation, // { organisationId, organisationName, organisationAbbreviation }
  tournamentContacts, // staff whose contacts are marked public — see below
} = tournamentInfo;
```

### tournamentContacts

The tournament's publishable personnel: participants holding a staff role, carrying the contact details they consented to publish.

```ts
const { tournamentInfo } = engine.getTournamentInfo({
  policyDefinitions: POLICY_PRIVACY_STAFF, // optional — override the bundled POLICY_PRIVACY_STAFF
});

tournamentInfo.tournamentContacts;
// [{ participantId, participantName, participantRole, participantRoleResponsibilities,
//    person: { contacts: [{ name, mobileTelephone, emailAddress, isPublic: true }] } }]
```

Two gates decide what appears — the staff **role** list, and `Contact.isPublic === true` on each individual contact. Appearing in the role list publishes nothing on its own, and absent or `false` both withhold. This subtree is filtered by the bundled `POLICY_PRIVACY_STAFF` rather than by a caller's participant policy; `policyDefinitions` replaces it where a provider needs different attributes. See [Staff contacts](../policies/participantPolicy.md#staff-contacts) for the role list and the reasoning.

### Counts

With `withMatchUpStats: true`, `individualParticipantCount` counts **competitors** — individuals whose `participantRole` is `COMPETITOR` or absent — rather than every INDIVIDUAL participant. Staff and officials are INDIVIDUAL participants too, so counting people would report a tournament of 32 players and 8 officials as 40, beside a draw size.

`tournamentInfo.eventInfo` carries one projection per event (filtered to published events when
`usePublishState` is set). Alongside the event's own attributes it includes two format fields:

```ts
const { tournamentInfo } = engine.getTournamentInfo();
const [event] = tournamentInfo.eventInfo;

event.matchUpFormat; // the event's OWN declared code, or undefined
event.competitionFormat; // the event's OWN competitionFormat, or undefined
event.matchUpFormats; // every distinct code declared anywhere in the event
event.playingDates; // the event's playing days, only when its own dates, activeDates or weekdays narrow them
```

`playingDates` is present only when the event's own range, `activeDates` or `weekdays` narrow the days the
tournament plays (see [Event playing days](./schedule-governor.md#event-playing-days)).

`matchUpFormats` is a **survey, not a resolution.** It collects distinct codes from the event, each of its
drawDefinitions, and their structures (depth-first, recursing because round-robin item structures nest),
in encounter order. Nothing about the order implies precedence — `competitionFormat` documents the
effective-format hierarchy as `matchUp > structure > drawDefinition > event`, where specificity flows
downward, so a caller must not read `matchUpFormats[0]` as "the" format for the event. When draws disagree
the survey keeps every code, precisely so a caller can tell the event is not uniform. It is omitted when
nothing declares a format.

The survey exists because a scoring code identifies the **sport** being played, and the sport is a property
of the whole event however deep the code happens to be stored. In practice codes are declared at
drawDefinition level far more often than on the event: a live tournament surveyed when this was added
declared nothing on the event and `SET3-S:6/TB7` on its drawDefinition, so an event-level read alone
reported no format at all.

---

## getTournamentPersons

Returns **deepCopies** of persons extracted from tournament participants. Each person includes an array of `participantIds` from which person data was retrieved.

```ts
import { participantRoles } from 'competition-factory';
const { COMPETITOR } = participantRoles;

const { tournamentPersons } = engine.getTournamentPersons({
  participantFilters: { participantRoles: [COMPETITOR] }, // optional - filters
});
```

---

## getTournamentPenalties

Returns an array of all penalties issued during a tournament. `penaltyType` is returned as its code: an older record may still hold a display label (`'Ball Abuse'`) until it is run through [migrateTournamentRecord](/docs/engines/migrate-tournament-record) or the penalty is modified, and the query returns that label's code without changing the record. A value outside the legacy labels is returned as stored.

```ts
const { penalties } = engine.getTournamentPenalties();
```

---

## getTournamentStructures

```ts
const { structures, stageStructures } = engine.getTournamentStructures({
  withStageGrouping: true, // optional return structures grouped by stages
  stageSequences: [1], // optional - specify stageSequences to include
  stageSequence: 1, // optional - filter by stageSequence
  stages: [MAIN], // optional - specify stages to include
  stage: MAIN, // optional - filter by stage
});
```

---

## getValidGroupSizes

Returns valid Round Robin group sizes for specified `drawSize`.

```ts
const { validGroupSizes } = engine.getValidGroupSizes({
  groupSizeLimit: 8, // optional - defaults to 10
  drawSize: 16,
});
```

---

## getVenuesAndCourts

Returns an array of all Venues which are part of a tournamentRecord and an aggregation of courts across all venues.

```ts
const { venues, courts } = engine.getVenuesAndCourts({
  convertExtensions: true, // optional boolean
  ignoreDisabled: true, // optional boolean
  dates: ['2026-06-02'], // optional - used with ignoreDisabled - applies to courts
});
```

---

## getVenueData

Returns restricted venue attributes along with information for all associated courts. Used primarily by `getEventData` to return a subset of venue/courts information for publishing purposes.

```ts
const { venueData } = engine.getVenueData({ venueId });
const {
  venueName,
  venueAbbreviation,
  courtsInfo, // array of courts and associated attributes
} = venueData; // venueData.venueId is the venueId requested
```

---

## isCompletedStructure

Returns boolean whether all matchUps in a given structure have been completed

```ts
const structureIsComplete = engine.isCompletedStructure({
  structureId,
  drawId, // required
});
```

---

## isValidForQualifying

Provides determination of whether qualifying structure(s) may be added to the structure specified by `structureId`.

```ts
const { valid } = engine.isValidForQualifying({
  structureId,
  drawId,
});
```

---

## isValidMatchUpFormat

Returns boolean indicating whether matchUpFormat code is valid.

```ts
const valid = engine.isValidMatchUpFormat({ matchUpFormat: 'SET3-S:6/TB7' });
```

---

## matchUpActions

Return an array of all validActions for a specific matchUp. See examples: [Usage](../concepts/actions.mdx#usage), [MatchUp Actions](../concepts/matchup-overview.md#matchup-actions).

```ts
const {
  isByeMatchUp, // boolean; true if matchUp includes a BYE
  structureIsComplete, // boolean; true if structure is ready for positioning
  validActions, // array of possible actions given current matchUpStatus
} = engine.matchUpActions({
  sideNumber: 1, // optional - select side to which action should apply; applies to AD_HOC position assignments
  matchUpId, // required - reference to targeted matchUp
  drawId, // optional - not strictly required; method will find matchUp by brute force without it
});

const [validAction] = validActions;
const {
  type, // 'REFEREE', 'SCHEDULE', 'PENALTY', 'STATUS', 'SCORE', 'START', 'END', 'SUBSTITUTION'.
  method, // engine method relating to action type
  payload, // attributes to be passed to method
  // additional method-specific options for values to be added to payload when calling method
} = validAction;
```

In AD_HOC (SWISS included) and LADDER draws, the side actions `ASSIGN_PARTICIPANT`, `ALTERNATE` and `REMOVE_PARTICIPANT` are not offered on a matchUp that holds a result (a winner, a score, or a completed status such as WALKOVER or DEFAULTED), and `SWAP_PARTICIPANTS` offers no participant from such a matchUp; clear the result first.

---

## participantScaleItem

Similar to [getParticipantScaleItem](#getparticipantscaleitem) but takes a `participant` object and doesn't require `engine.setState(tournamentRecord)`.

See [Scale Items](../concepts/scaleItems.md).

```ts
const scaleAttributes = {
  scaleType: RATING,
  eventType: SINGLES,
  scaleName: 'WTN',
  accessor: 'wtnRating', // optional - string determining how to access attribute if scaleValue is an object
};
const participant = participants[0];
const { scaleItem } = engine.participantScaleItem({
  scaleAttributes,
  participant,
});
const scaleValue = scaleItem?.scaleValue; // scaleItem is undefined when the participant holds no matching item
```

---

## positionActions

Returns valid actions for a given `drawPosition`. If params includes `matchUpId` will pass through to [matchUpActions](#matchupactions) when called for **AD_HOC** structures. See examples: [Usage](../concepts/actions.mdx#usage).

```ts
const positionActions = engine.positionActions({
  policyDefinitions: POLICY_POSITION_ACTIONS_DEFAULT, // optional - policy defining what actions are allowed in client context
  returnParticipants: true, // optional boolean; defaults to true; performance optimization when false requires client to provide participants.
  drawPosition: 1,
  structureId,
  drawId,
});

const {
  isActiveDrawPosition, // boolean
  isByePosition, // boolean
  isDrawPosition, // boolean
  hasPositionAssigned, // boolean
  validActions,
} = positionActions;

const [validAction] = validActions;
const {
  type, // 'ASSIGN', 'LUCKY', 'SWAP', 'BYE', 'REMOVE'
  method, // engine method relating to action type
  payload, // attributes to be passed to method
  // additional method-specific options for values to be added to payload when calling method
} = validAction;
```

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

## resolveHomeParticipantId

Which side of a matchUp is at home, and on what basis. Read-only: it infers at read time and never writes, so the
explicit `homeParticipantId` written by `setMatchUpHomeParticipantId` stays the only stored fact. Bases are
`homeParticipantConstants`. A signal counts only when it singles out **exactly one** side; precedence:

1. `EXPLICIT`: `matchUp.schedule.homeParticipantId` (or its legacy timeItem), when it names one of the sides.
2. `VENUE`: the matchUp's venue (`schedule.venueId`, or the venue of `schedule.courtId`) is in one side's TEAM
   `homeVenueIds`.
3. `HOST_ORGANISATION`: the tournament owner, `parentOrganisation.organisationId`, issued an id to one side: it is
   the `organisationId` of an entry in that side's `participantOtherIds` that carries a `participantId`. Teams are
   matched on `participantOtherIds`, never on the tournament-local `participantId`. The tournament's
   `parentOrganisationId` (a governing body) is not used.
4. `NONE`: no signal, or a signal matches both sides (same school, shared venue). There is no home participant and
   `homeParticipantId` is absent; no side is assumed, side 1 included.

Who is viewing is not a signal. `getHomeParticipantId` is unchanged and still returns only the stored value.

```ts
const { homeParticipantId, basis } = engine.resolveHomeParticipantId({
  matchUpId, // required unless matchUp is given
  drawId, // optional; resolved from matchUpId when absent
  matchUp, // optional: a hydrated matchUp ({ inContext: true }), used as is
});
// basis: 'EXPLICIT' | 'VENUE' | 'HOST_ORGANISATION' | 'NONE'
```

---

## tallyParticipantResults

Generates participant results and groupOrder for round robin structures. Calculates standings based on win/loss records, sets, games, points, and applies tiebreaking directives from the round robin tally policy.

### Basic Usage

```ts
import { mocksEngine, queryGovernor, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawType: 'ROUND_ROBIN', drawSize: 4 }],
  completeAllMatchUps: true,
  setState: true,
});
const { matchUps } = tournamentEngine.allTournamentMatchUps(); // one round robin group

const { participantResults, order, bracketComplete, report, readableReport } = queryGovernor.tallyParticipantResults({
  policyDefinitions: POLICY_ROUND_ROBIN_TALLY_DEFAULT, // Optional - policy with roundRobinTally configuration
  matchUps, // Required - array of round robin matchUps (one structure)
  matchUpFormat: 'SET3-S:6/TB7', // Optional - default format for the structure
  perPlayer: 3, // Optional - expected matchUps per participant
  subOrderMap: {}, // Optional - sub-order mapping for playoff placement
  pressureRating: false, // Optional - calculate pressure ratings
  generateReport: false, // Optional - generate detailed tiebreaking report
});
```

### Return Values

**participantResults** - Object keyed by participantId with statistics and placement

**order** - Array of participants in final/provisional order with resolution status

**bracketComplete** - Boolean indicating if all matchUps are complete

**report** - Array of tiebreaking steps (when generateReport: true)

**readableReport** - Human-readable tiebreaking explanation (when generateReport: true)

### The generateReport Parameter

When `generateReport: true`, returns detailed information about **exactly how tiebreaks were resolved**:

**Why use it?**

- **Transparency** - Show participants how their placement was determined
- **Debugging** - Understand why specific tiebreaking directives were used
- **Validation** - Verify that tiebreaking followed the expected policy
- **Documentation** - Record the complete tiebreaking process

**What's included?**

For each tiebreaking step:

1. Which directive was applied (e.g., `matchUpsPct`, `headToHead.setsPct`)
2. How participants grouped by that directive's values
3. Whether the directive used idsFilter (head-to-head for tied participants only)
4. Whether maxParticipants excluded the directive (skipping 3+ way ties)
5. Which participants remained tied after the directive
6. Final order with resolution status

**Example readableReport output:**

```text
Step 1: 4 participants were grouped by matchUpsPct
0.75 matchUpsPct: Player A, Player B
0.50 matchUpsPct: Player C
0.25 matchUpsPct: Player D
----------------------
Step 2: 2 participants were separated by headToHead.matchUpsPct
headToHead.matchUpsPct was calculated considering ONLY TIED PARTICIPANTS
1.00 headToHead.matchUpsPct: Player A
0.00 headToHead.matchUpsPct: Player B
----------------------
Final Order:
1: Player A => resolved: true
2: Player B => resolved: true
3: Player C => resolved: true
4: Player D => resolved: true
```

**Example usage:**

```ts
import { mocksEngine, queryGovernor, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawType: 'ROUND_ROBIN', drawSize: 4 }],
  completeAllMatchUps: true,
  setState: true,
});
const { matchUps: roundRobinMatchUps } = tournamentEngine.allTournamentMatchUps();

const { participantResults, order, report, readableReport } = queryGovernor.tallyParticipantResults({
  matchUps: roundRobinMatchUps,
  policyDefinitions: {
    roundRobinTally: {
      tallyDirectives: [
        { attribute: 'matchUpsPct' },
        { attribute: 'headToHead.matchUpsPct', idsFilter: true, maxParticipants: 2 },
        { attribute: 'headToHead.setsPct', idsFilter: true, maxParticipants: 2 },
        { attribute: 'setsPct' },
      ],
    },
  },
  generateReport: true,
});

// Display human-readable report
console.log(readableReport);

// Analyze programmatically: a step either groups participants by a directive's values,
// or records the directives skipped (maxParticipants) for the participants still tied
report.forEach((step) => {
  if (step.excludedDirectives) {
    console.log(`${step.participantIds.length} tied: some directives skipped (maxParticipants)`);
    return;
  }
  console.log(`${step.attribute}: ${Object.keys(step.groups).length} distinct values`);
  if (step.idsFilter) console.log('  → Head-to-head calculation');
});
```

:::tip Development Context
Setting `engine.devContext({ tally: true })` will automatically log `readableReport` to the console during calculation, even when `generateReport: false`.

In browser consoles of client applications use: `dev.context({ tally: true })` where available.
:::

### Further Reading

- **[Round Robin Tally Policy](../policies/roundRobinTallyPolicy.md)** - Complete policy documentation
- **[tallyDirectives](../policies/roundRobinTallyPolicy.md#tallydirectives)** - Configure tiebreaking order
- **[idsFilter](../policies/roundRobinTallyPolicy.md#idsfilter)** - Head-to-head calculations
- **[maxParticipants](../policies/maxParticipants.md)** - Participant count thresholds

---

## tournamentMatchUps

Returns tournament matchUps grouped by matchUpStatus. These matchUps are returned with _context_.

```ts
const {
  abandonedMatchUps,
  completedMatchUps,
  upcomingMatchUps,
  pendingMatchUps,
  byeMatchUps,
  groupInfo,
  participants,
} = engine.tournamentMatchUps({
  scheduleVisibilityFilters: { visibilityThreshold: '2026-06-03', eventIds: [eventId] }, // { visibilityThreshold: dateString, eventIds, drawIds }
  policyDefinitions: POLICY_PRIVACY_DEFAULT, // optional - a privacy policy filtering the participants on the matchUps
  matchUpFilters: { roundNumbers: [1] }, // optional; { scheduledDates, courtIds, stages, roundNumbers, matchUpStatuses, matchUpFormats }
});
```

---

## findExtension

Finds and returns a specific extension by name from a tournament element (tournament, event, draw, participant, matchUp, etc.). See examples: [Retrieving Scheduling Profile](../concepts/scheduling-profile.mdx#retrieving-scheduling-profile).

```ts
const { extension, info } = engine.findExtension({
  name: 'privateNote', // extension name to find
  element: tournamentRecord, // object containing extensions array
  discover: true, // optional - search in params for extension
});

if (extension) {
  console.log(extension.value);
}
```

**Parameters:**

```ts
{
  name: string;                    // required - extension name
  element?: any;                   // object with extensions array
  discover?: boolean | string[];   // search params for extension
  [key: string]: any;              // additional objects to search (if discover is true)
}
```

**Returns:**

```ts
{
  extension?: Extension;
  info?: string;  // NOT_FOUND if extension doesn't exist; 'no extensions' if element has no extensions array
  error?: ErrorType;  // MISSING_VALUE if name or element missing
}
```

**Notes:**

- Returns first matching extension by name
- If `discover` is `true`, searches all params for objects with extensions
- If `discover` is `string[]`, only searches specified param keys
- Useful for finding custom extensions without knowing exact location

---

## credits

Returns an acknowledgments string recognizing contributors to the CourtHive/CODES project.

```ts
const acknowledgments = engine.credits();
console.log(acknowledgments);
```

**Returns:** `string` - Multi-line acknowledgments text

**Note:** This method provides attribution and thanks to the many people who contributed to the development of the tournament management system and CODES standards.

---
