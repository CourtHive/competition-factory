---
title: Fluent Builders
---

`engine.build.*` exposes chainable builders that collapse the multi-call event/draw/entries composition into one sentence. Built on top of `executionQueue` — no new mutation surface, just an ergonomic facade.

## EventBuilder

```ts
const { eventId, drawIds } = tournamentEngine.build
  .event({ eventName: 'U16 Singles' })
  .singles()
  .draw(32, { seedsCount: 8 })
  .entries(participantIds)
  .create();
```

Compare to the equivalent direct calls, in the order the builder runs them — entries before the draw, since the draw is generated from the event's entries:

```ts
const event = { eventName: 'U16 Singles', eventType: SINGLES_EVENT };
const { eventId } = tournamentEngine.addEvent({ event }).event;
tournamentEngine.addEventEntries({
  eventId,
  participantIds,
  entryStage: MAIN,
  entryStatus: DIRECT_ACCEPTANCE,
});
const { drawDefinition } = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 32, seedsCount: 8 });
tournamentEngine.addDrawDefinition({ eventId, drawDefinition });
```

`seedsCount` caps how many seeds are placed; seeds come from the entered participants' scale values. This event has no `category`, so the draw looks for `SEEDING` scale items named for the event (its `eventId`, or `seedingScaleName` when passed): participants with none leave the draw unseeded.

### Chain methods

| Method                                                          | Effect                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.singles()` / `.doubles()` / `.team(tieFormat?)` / `.hybrid()` | Sets `eventType`. `.team()` optionally sets `tieFormat` (an object; there is no `tieFormatName` form).                                                                                                                                                                                                      |
| `.named(name)`                                                  | Sets `eventName`.                                                                                                                                                                                                                                                                                           |
| `.gender('MALE' \| 'FEMALE' \| 'MIXED' \| 'ANY' \| 'OTHER')`    | Sets `gender`.                                                                                                                                                                                                                                                                                              |
| `.category(category)`                                           | Sets the event `category`.                                                                                                                                                                                                                                                                                  |
| `.dates(startDate, endDate)`                                    | Sets event date range.                                                                                                                                                                                                                                                                                      |
| `.tieFormat(tieFormat)`                                         | Sets the event's `tieFormat` (an object). A string is stored as `tieFormat` too, never as `tieFormatName`.                                                                                                                                                                                                  |
| `.draw(drawSize, opts?)`                                        | Adds a draw. **v1 limit:** call once per event. Multi-flight is a v2 addition.                                                                                                                                                                                                                              |
| `.entries(participantIds, opts?)`                               | Stages an `addEventEntries` directive. `opts.entryStage` defaults to `MAIN`, `opts.entryStatus` to `DIRECT_ACCEPTANCE`. `opts.enforceGender` / `opts.enforceCategory` pass through to the underlying entry-check (omit to keep `addEventEntries`' own defaults: enforceGender:true, enforceCategory:false). |

### Terminals

| Terminal          | Returns                                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `.create(opts?)`  | Runs the assembled directives now via `engine.executionQueue`. Returns `{ success, eventId, drawIds, directives, results }`. |
| `.toRequest()`    | `{ directives, eventId, drawIds }` — server-bound payload, no execution. Send over the wire.                                 |
| `.toDirectives()` | Raw `Directives` array (for inspection or custom dispatch).                                                                  |

### Pre-assigned IDs

`builder.eventId` and `builder.drawIds` are populated _before_ a terminal runs. The builder generates UUIDs in the constructor / `.draw()` and threads them into the directives. This means the caller can reference IDs in subsequent chains or UI before `.create()` resolves:

```ts
declare function postToDevToolsPreview(id: string, request: unknown): void; // your application's own

const builder = tournamentEngine.build.event().singles().draw(8);
const previewId = builder.eventId; // already a UUID
postToDevToolsPreview(previewId, builder.toRequest());
builder.create();
```

## ParticipantBuilder

```ts
const { participantId } = tournamentEngine.build
  .participant()
  .individual({ givenName: 'Petr', familyName: 'Novák', sex: 'M', nationalityCode: 'CZE' })
  .create();
```

| Method                                                                      | Effect                                                                           |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `.individual({ givenName, familyName, sex?, nationalityCode?, personId? })` | INDIVIDUAL participant + person sub-object. `personId` defaults to a fresh UUID. |
| `.pair([individualId1, individualId2], name?)`                              | PAIR participant referencing two existing individuals.                           |
| `.team(name, individualParticipantIds?)`                                    | TEAM participant.                                                                |
| `.role(role)`                                                               | Overrides `participantRole`. Default: `COMPETITOR`.                              |
| `.create()` / `.toRequest()` / `.toDirectives()`                            | Same shape as EventBuilder.                                                      |

## What's deferred to v2

These will land as additive APIs after v1 sees usage; nothing about v1 will need to change to accommodate them:

- `engine.build.playoffs(drawId)...` — chainable `addPlayoffStructures`.
- `engine.build.tieFormat(drawId)...` — chainable composition over `modifyTieFormat` / `addCollectionDefinition` / `removeCollectionDefinition`.
- Multi-flight draws on a single `EventBuilder` (v1 throws if `.draw()` is called twice).
- A standalone person registry / dedup builder (v1 inlines the person's fields via `.individual({ givenName, familyName, sex, nationalityCode, personId })`).

See `src/forge/builders/` for the implementation.
