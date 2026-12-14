---
title: Subscriptions
---

Subscriptions enable external methods to be called when certain events occur while the Competition Factory engines are mutating a tournament document.

The payload for each subscription is an array of objects, with each element of the array having been produced by an `addNotice` statement within engine methods. Subscription methods are called **_after_** an engine method completes, not during execution.

A call that returns an error delivers no notices, with one exception. A bulk mutation that commits some items and then refuses another returns its error with `committed: true`. Unless rollback was requested, the engine then delivers the notices of the committed items in the usual topic order. A refused item buffers no notices. Inside an `executionQueue` without rollback, the directives that succeeded before a refusal are announced in the same way, whatever the refusing directive (see [Transaction Pattern](/docs/engines/mutation-engines#transaction-pattern)).

Subscription payloads are read-only, including the array and every object reachable through it. To update a score, take the matchUp ID from the notice and use it in a subsequent `setMatchUpStatus` call. Keep display-only annotations in a separate application object.

## Auditing a provider or subscriber

The published package delivers each payload as it is: in some pipelines it is the live record object, and copying or freezing it would add latency. A standalone audit engine checks for writes instead. Build it from a Factory source checkout at the revision you want to audit, with Git, Node 24 or later and the pnpm version in the checkout's `packageManager` field. From the workspace root run:

```sh
pnpm install --frozen-lockfile
cd packages/competition-factory
pnpm build:notice-diagnostics
```

The build writes two standalone Node entry points in `.diagnostics/notice-payloads/`. You can copy the matching file into your integration test project. Its write check is on from the moment it loads. Use the provider and engine from the same imported instance throughout the audit. For ESM:

<!-- docs-fences:partial — the audit build is a local file built from a source checkout, not the package -->

```ts
import { globalState, syncEngine } from './.diagnostics/notice-payloads/index.mjs';

// Install your provider on globalState, or register your subscriber, then exercise syncEngine.
```

For CommonJS:

<!-- docs-fences:partial — the audit build is a local file built from a source checkout, not the package -->

```ts
const { globalState, syncEngine } = require('./.diagnostics/notice-payloads/index.cjs');
```

The audit engine hands enqueue (`addNotice`) and subscriber delivery (`callListener`) a read-only view of each payload, including nested references retained after delivery and lazily built payloads. A write through a view throws a `TypeError`. A synchronous subscriber's throw rejects the delivery promise, as any subscriber error does. Views preserve aliases within the delivery. A reference you held before the notice was raised has a different identity from its view, and native `structuredClone` cannot clone a view. In the published package the detector is absent. (In 7.x the audit build turned the check on with `setOutcomePipeline('differential', { checkNoticePayloadWrites: true })`; 8.0.0 removes that selector.)

In the Factory source test suite, `NOTICE_PAYLOAD_WRITE_CHECK=1` compiles the detector in and turns it on for every test. A write through a payload then fails its test, even when the throw is caught. For example, run `NOTICE_PAYLOAD_WRITE_CHECK=1 pnpm exec vitest run path/to/provider.test.ts` from the package directory.

:::note `UPDATE_INCONTEXT_MATCHUP` is built only when it is delivered
The in-context matchUp this topic carries costs a hydration, so it is built only when the notices are delivered, after
the engine method has succeeded, and only while the topic is subscribed. A method that returns an error builds none
and sends none. One payload is delivered per matchUp the method wrote, showing the matchUp as the method left it.
:::

<!-- docs-fences:setup -->

```ts
const subscriptions = {
  [topicConstants.AUDIT]: (payload) => {},

  [topicConstants.ADD_MATCHUPS]: (payload) => {},
  [topicConstants.DELETED_MATCHUP_IDS]: (payload) => {},
  [topicConstants.MODIFY_MATCHUP]: (payload) => {},

  // factory will use generated or generate inContextMatchUp (for updating public site)
  // this can be used on client but may not have all participantContext options
  [topicConstants.UPDATE_INCONTEXT_MATCHUP]: (payload) => {},

  [topicConstants.PUBLISH_EVENT]: (payload) => {},
  [topicConstants.UNPUBLISH_EVENT]: (payload) => {},

  [topicConstants.PUBLISH_EVENT_SEEDING]: (payload) => {},
  [topicConstants.UNPUBLISH_EVENT_SEEDING]: (payload) => {},

  [topicConstants.PUBLISH_ORDER_OF_PLAY]: (payload) => {},
  [topicConstants.UNPUBLISH_ORDER_OF_PLAY]: (payload) => {},

  [topicConstants.PUBLISH_PARTICIPANTS]: (payload) => {},
  [topicConstants.UNPUBLISH_PARTICIPANTS]: (payload) => {},

  [topicConstants.PUBLISH_TOURNAMENT_INFO]: (payload) => {},
  [topicConstants.UNPUBLISH_TOURNAMENT_INFO]: (payload) => {},

  // fires when the tournament stops being published: no information, event draw, order of play or participant list
  // remains published — including when the last published draw or event is deleted
  [topicConstants.UNPUBLISH_TOURNAMENT]: (payload) => {},

  [topicConstants.ADD_VENUE]: (payload) => {},
  [topicConstants.MODIFY_VENUE]: (payload) => {},
  [topicConstants.DELETE_VENUE]: (payload) => {},

  [topicConstants.ADD_PARTICIPANTS]: (payload) => {},
  [topicConstants.MODIFY_PARTICIPANTS]: (payload) => {},
  [topicConstants.DELETE_PARTICIPANTS]: (payload) => {},

  [topicConstants.MODIFY_POSITION_ASSIGNMENTS]: (payload) => {},
  [topicConstants.MODIFY_SEED_ASSIGNMENTS]: (payload) => {},
  [topicConstants.MODIFY_SCHEDULING_PROFILE]: (payload) => {},

  [topicConstants.ADD_DRAW_DEFINITION]: (payload) => {},
  [topicConstants.MODIFY_DRAW_DEFINITION]: (payload) => {},
  [topicConstants.DELETED_DRAW_IDS]: (payload) => {},

  [topicConstants.ADD_EVENT]: (payload) => {},
  [topicConstants.MODIFY_EVENT]: (payload) => {},
  [topicConstants.DELETE_EVENT]: (payload) => {},

  [topicConstants.MODIFY_EVENT_ENTRIES]: (payload) => {},
  [topicConstants.MODIFY_DRAW_ENTRIES]: (payload) => {},

  [topicConstants.MODIFY_TOURNAMENT_DETAIL]: (payload) => {},
  [topicConstants.ADD_SCALE_ITEMS]: (payload) => {},
  [topicConstants.DATA_ISSUE]: (payload) => {},

  // to notify of all mutations { methods, params }
  [topicConstants.MUTATIONS]: (payload) => {},
};
```

Subscriptions are defined once for all engines.

```ts
import { globalState } from 'competition-factory';
const { setSubscriptions } = globalState;

setSubscriptions({ subscriptions });
```

## Completeness guarantee

The **goal** is a complete, faithful change-log of the tournament record: every mutation that changes the record dispatches at least one notice whose topic covers the changed entity, so an external cache, read-model or reactive UI can be kept in sync from notices alone.

**It is not yet complete.** A conformance harness (`src/tests/mutations/notifications/noticeConformance`) runs a catalog of mutation scenarios, structurally diffs the record before and after, and fails CI when a changed entity is not covered by an emitted notice. That guarantee holds for the scenarios in the catalog. Measured over **every** engine call in the whole test suite (2026-10-15), some methods still change the record without a covering notice in some calls — among them parts of exit propagation in `setMatchUpStatus`, and court and venue changes. The draw, draft, ladder and competition-state writers announce what they change since 2026-10-18 (`MODIFY_DRAW_DEFINITION`, `MODIFY_POSITION_ASSIGNMENTS` for a ladder standing, `MODIFY_MATCHUP` for a challenge). Fixes are landing method by method. Until they are complete, a consumer that must not miss a change should re-read what it caches after a mutation that may not announce itself, or persist the whole record.

To measure it yourself, see [Measuring notice coverage](/docs/testing/testing-overview#measuring-notice-coverage).

Topics that extend the coverage to events and entries:

| Topic                                         | Fires when                                                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ADD_EVENT` / `MODIFY_EVENT` / `DELETE_EVENT` | an event is added, its attributes change (name, dates, gender, category, `matchUpFormat`, `tieFormat`, flight profile), or it is deleted |
| `MODIFY_EVENT_ENTRIES`                        | an event's entries change — added, removed, status change, or re-ordered                                                                 |
| `MODIFY_DRAW_ENTRIES`                         | a draw's entries change                                                                                                                  |
| `MODIFY_SCHEDULING_PROFILE`                   | the scheduling plan (`scheduling.profile`) changes — previously a silent extension mutation                                              |

These topics are additive; existing subscribers are unaffected.

Notices describe the record **as stored**: `addEvent`'s `ADD_EVENT` carries the event with its generated `eventId` and
normalised values, and the draw notices it sends carry `tournamentId` and `eventId`. Grouping changes are announced
too: `scaledTeamAssignment` sends `MODIFY_PARTICIPANTS` for the teams it fills and `MODIFY_EVENT_ENTRIES` /
`MODIFY_DRAW_ENTRIES` for the entries it moves, and `removeEventEntries` sends `MODIFY_EVENT` when it changes a flight.

`MODIFY_EVENT` covers everything stored on the event itself, not only its named attributes: its extensions
(`addEventExtension`, `removeEventExtension`, `attachPolicies` / `removePolicy` on an event,
`modifyEventMatchUpFormatTiming`, `removeEventMatchUpFormatTiming`), its timeItems (`addEventTimeItem`, `addTimeItem`
naming an event, the event context of `setParticipantScaleItems`, the record `deleteDrawDefinitions` keeps of a
deletion), its `tieFormat` and `tieFormats` (`aggregateTieFormats` and the collection definition and collection group
writers at any scope, since a fork or a centralised tieFormat lives on the event), and its flight profile
(`addDrawEntries`, `removeDrawEntries`, `modifyEntriesStatus`, `modifyPairAssignment` and
`deleteFlightProfileAndFlightDraws` when they change a flight). Each is sent only when the event changed. Entries
are announced where they change: `addDrawEntries` (and `addEventEntries` / `addEventEntryPairs` with a `drawId`),
`promoteAlternate(s)`, `seedWithdrawalCascade`, `modifyPairAssignment` and `resetVoluntaryConsolationStructure`
send `MODIFY_DRAW_ENTRIES` and `MODIFY_EVENT_ENTRIES` for the lists they change. Seeding publication is event
publish state announced by its own topics, `PUBLISH_EVENT_SEEDING` and `UNPUBLISH_EVENT_SEEDING`.

The engine's `addExtension` and `removeExtension` announce the stored element they write: the tournament record as
`MODIFY_TOURNAMENT_DETAIL`, an event, drawDefinition, venue or participant on its own topic. `removePolicy` announces
the draw, event or tournament it removes from; `setTournamentStatus` sends `MODIFY_TOURNAMENT_DETAIL`;
`removeStageEntries` and `resetDrawDefinition` send `MODIFY_DRAW_ENTRIES` for the entries they remove;
`removeDelegatedOutcome` and `pruneDrawDefinition` send `MODIFY_MATCHUP` for the matchUps they change; and
`generateDrawTypeAndModifyDrawDefinition` on a stored draw sends `ADD_MATCHUPS`. `generateDrawDefinition` for an
existing `drawId` changes nothing until `addDrawDefinition({ allowReplacement: true })` commits it.
`addEventEntryPairs` sends `ADD_PARTICIPANTS` once, from `addParticipants`, with the `tournamentId`.

## Reading outcome notices

An engine call delivers one notice per topic and entity key. When a key is written more than once, its notice
carries the final payload and retains any identity fields an earlier write supplied and the last write omitted.
Within a topic, delivery order is unspecified. Index notices by their topic and entity key when replaying a batch.

A satisfied outcome call leaves the record as it was. It sends no notice and advances neither an entity's
`updatedAt` nor the factory stamp. An entity’s `updatedAt` advances once per engine call that stamps it,
using the captured clock. If its previous `updatedAt` is equal to or later than that instant, Factory adds one
millisecond to the previous value. Use this strictly increasing value to order writes to the same entity.
For a matchUp, the enclosing draw and its top-level structure are stamped. In a round robin that structure is
the container. Stamping the matchUp also removes legacy positional codes and stale status reasons.

## The MODIFY_MATCHUP envelope

`tournamentId`, `eventId`, `drawId` and `structureId` ride the notice **envelope**, alongside the `matchUp` itself:

```ts
const routing = {
  [topicConstants.MODIFY_MATCHUP]: (payload) => {
    payload.forEach(({ matchUp, tournamentId, eventId, drawId, structureId }) => {
      // route or evict without resolving the matchUp first
    });
  },
};
```

A subscriber that only needs to know _which_ event or structure changed — cache eviction, fan-out routing, a read-model projection — should not have to hydrate the matchUp to find out.

`eventId` and `structureId` are populated best-effort rather than being required of every call site. A stored matchUp carries no `structureId` (only an inContext one does), so a notice emitted from a mutation that holds only a `drawDefinition` resolves it from the draw. Likewise a caller that supplies `event` rather than `eventId` still produces a populated `eventId`. Both are also populated for **propagated** matchUps — the downstream matchUps a result advances into — so a subscriber sees the same attribution on the matchUp a winner moves to as on the one that was scored.

For an outcome change on a tournament record, including a propagated result or assignment, all four ids are
present. A team line names the structure holding its dual, and a round-robin match names its group.
A draw notice is keyed by draw and carries the structure of its last contributing notice. Use matchUp and
assignment notices to identify each affected structure when a call crosses a draw link.
`context` is diagnostic information. Its wording and the writer it names can change between versions.

A subscriber to `UPDATE_INCONTEXT_MATCHUP` receives one fully hydrated matchUp per changed result, built from
the tournament record at delivery. A result that a call awards or withdraws downstream is included. A position
change alone sends a matchUp modification and does not request another result hydration.

Notices additionally carry a flattened sanctioning origin — `originOrganisationId`, `originTournamentId`, `originEventId`, `originDrawId` — absent in the ordinary single-sanction case. The most specific grain wins: an origin declared on the draw takes precedence over one declared on the event, so a flight that models a draw but no event still carries attribution.

## The structures a draw notice lists

One `modifyDrawDefinition` notice is delivered per draw per call, however many structures the call changed: a score whose loser crosses a link changes two, a rename can change several. Its `structureIds` lists every top-level structure of the draw the call changed, which is each one whose `updatedAt` it moved.

```js
const subscriptions = {
  modifyDrawDefinition: (payload) => {
    payload.forEach(({ drawDefinition, structureIds }) => {
      for (const structureId of structureIds ?? []) refreshStructure(drawDefinition.drawId, structureId);
    });
  },
};
```

A subscriber that keeps data per structure refreshes the structures listed. `structureIds` is absent only on a notice raised by a provider or a build that does not set it; treat that as every structure of the draw.

`structureId` on this notice is **deprecated**. It names at most one of the structures a call changed, and which one is not specified, so it cannot be read as the list. It is removed in the next major version.

## Typed event bus (`engine.on / once / off / waitFor`)

The forge namespace provides a multi-subscriber ergonomic surface on top of `setSubscriptions`. Handlers receive **one payload per call** (the bus iterates the underlying notice array for you), supports unsubscribe by returned closure, and a Promise-based `waitFor` for tests.

```ts
// multiple handlers per topic — both fire, each notice triggers one call per handler
const off1 = tournamentEngine.on('addMatchUps', (e) => relay.publish(e.matchUps));
const off2 = tournamentEngine.on('addMatchUps', (e) => log.info(`added ${e.matchUps.length} matchUps`));

// fire-once subscriptions
tournamentEngine.once('publishEvent', (e) => analytics.track('event_published', e.eventData));

// unsubscribe by returned closure …
off1();

// … or by handler reference, or by topic (omit handler to drop all)
tournamentEngine.off('addMatchUps', off2 as never); // by reference no longer needed
tournamentEngine.off('addMatchUps'); // clears any remaining

// promise-based, with optional predicate: settles when a later call modifies that matchUp
const modified = tournamentEngine.waitFor('modifyMatchUp', (p) => p.matchUp.matchUpId === matchUpId);
tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome: { matchUpStatus: 'WALKOVER', winningSide: 1 } });
const matchUp = await modified;
```

`TopicPayloadMap` (exported from the package as a type) precisely types the highest-traffic topics — `addEvent`, `addDrawDefinition`, `modifyDrawDefinition`, `deletedDrawIds`, `addMatchUps`, `modifyMatchUp`, `deletedMatchUpIds`, `addParticipants`, `modifyParticipants`, `deleteParticipants`, `publishEvent`, `modifyTournamentDetail`. Topics outside the map are still subscribable; their payload arrives as `unknown` and the caller narrows at the call site.

**Interop with `setSubscriptions`:** the bus claims the underlying single-callback slot on first `on()` for a topic. Don't mix the two APIs on the same topic — use one or the other.

See `src/forge/bus.ts` for the implementation and `src/types/topicTypes.ts` for the payload map.
