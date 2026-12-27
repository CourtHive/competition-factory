---
name: hosting-on-a-server
description: Run competition-factory behind an API. Covers the request pattern (per-request state with an async state provider, a per-tournament lock, load, executionQueue without rollback, save only on success, then broadcast), serving queries, and keeping a tournament in parts instead of one document using footprints - tools.getMutationFootprint, tools.getQueryFootprint, tools.reduceRecordToFootprint, engine.loadedFootprint and draw-level stamps - so a score entry loads and writes one draw. Points to the small reference server in the factory repository and to competition-factory-server as the full implementation. Use when building or reviewing a server, a storage layer, a sync endpoint, or when a record has grown too large to load and save whole on every request.
---

# Hosting the factory on a server

The engine is pure: it takes a tournament record and a list of methods, and returns the record changed or a refusal.
It does no I/O. A server is therefore small, and the same every time: find the record, hand it to the engine, store
what comes back. This skill is that pattern, and then what the factory's design allows beyond it: loading and writing
only the part of a record a request touches.

For the batch a client sends, see [execution-queue](../execution-queue/SKILL.md). For what the client does around it,
see [building-a-client](../building-a-client/SKILL.md).

## The request pattern

For each mutation request:

1. **Give the request its own state.** Engine state is process-wide by default. On a server, install an async state
   provider and wrap each request in its scope, so two requests never see each other's records.
2. **Serialize writes per tournament.** Take a lock on the tournament for the length of the request. The factory does
   not do this for you.
3. **Load** the stored record into the engine.
4. **Run** the client's methods as one `executionQueue`.
5. **Save only on success.** A refused queue is not saved, so the stored record is the rollback. The server can run
   the queue without `rollbackOnError`, which spares a copy of every loaded record on every request, and report the
   refusal to the client as rolled back.
6. **Then tell the world.** Broadcast the applied methods to the tournament's other clients, evict caches and write
   audit rows only after the save has succeeded.

The example is the middle of that, steps 3 to 5, with a `Map` for storage. A real server uses
`tournamentEngineAsync`, which is asynchronous and bound to the request's state; the calls are the same.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tools, tournamentEngine } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 8 } });
type TournamentRecord = typeof tournamentRecord;
type Directive = { method: string; params?: Record<string, unknown> };

const storage = new Map<string, TournamentRecord>([[tournamentRecord.tournamentId, tournamentRecord]]);
let saves = 0;

function handle({ tournamentId, methods }: { tournamentId: string; methods: Directive[] }) {
  const stored = storage.get(tournamentId);
  if (!stored) return { error: { code: 'ERR_MISSING_TOURNAMENT' } };
  tournamentEngine.setState(stored);
  // no rollback: nothing of a refused queue is saved, so the stored record is the rollback
  const result = tournamentEngine.executionQueue(tools.makeDeepCopy(methods));
  if (!result.success) return { error: result.error, rolledBack: true };
  const changed = tournamentEngine.getTournament().tournamentRecord;
  if (changed) storage.set(tournamentId, changed);
  saves += 1;
  return { success: true, appliedMethods: methods };
}

const { tournamentId } = tournamentRecord;
const participantIds = (tournamentRecord.participants ?? []).map((participant) => participant.participantId);

const accepted = handle({
  tournamentId,
  methods: [
    { method: 'addEvent', params: { event: { eventId: 'open', eventName: 'Open', eventType: 'SINGLES' } } },
    { method: 'addEventEntries', params: { eventId: 'open', participantIds } },
  ],
});
assert.ok(accepted.success);
assert.equal(storage.get(tournamentId)?.events?.[0]?.entries?.length, 8);

// the first directive of this queue succeeds and the second is refused: nothing is stored
const refused = handle({
  tournamentId,
  methods: [
    { method: 'addEvent', params: { event: { eventId: 'doubles', eventName: 'Doubles', eventType: 'DOUBLES' } } },
    { method: 'addEventEntries', params: { eventId: 'no-such-event', participantIds } },
  ],
});
assert.equal(refused.error?.code, 'ERR_NOT_FOUND_EVENT');
assert.equal(refused.rolledBack, true);
assert.equal(storage.get(tournamentId)?.events?.length, 1);
assert.equal(saves, 1);
```

What the example leaves out is the setup a real server does once, at startup. The async state provider is not
exported from the package: copy the reference implementation from the factory repository (below).

```text
globalState.setStateMethods(governors, true, 1, true)   // executionQueue resolves methods by name
globalState.setStateProvider(asyncGlobalState)          // your copy of the reference provider

per request:
  asyncGlobalState.runWithInstanceState(() =>
    withTournamentLock(tournamentId, async () => { load, executionQueue, save, then fan out }))
```

Do not trust what a client sends beyond the methods and their params. Check that the caller may change each
tournament and run each method before the queue runs, and never accept a record, a draw or a claim about what is
loaded from the request.

## Queries

A read needs no lock and writes nothing. Load the record in the request's scope and call the query method; the
`askEngine` dispatches queries without the notice machinery. A public endpoint calls the same queries with
`usePublishState: true`, and its results cache well: evict them from the notices a mutation raises (see the
[notifications](../notifications/SKILL.md) skill).

## A record in parts: footprints

A tournament record is one document, and the simplest server loads and saves it whole. That stops being cheap when a
large tournament takes a score every few seconds: every one of them reads and rewrites every draw and every
participant to change one matchUp.

Because every method is a pure function of the record and its params, the factory can say **before anything is
loaded** which part of a record a queue will read and may write. That is its **footprint**:

| Shard              | What it holds                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `shell`            | The tournament without its participants, its events without their draws. Always present. |
| `draw`             | The drawDefinitions named in `drawIds`.                                                  |
| `drawParticipants` | The participants those draws reference.                                                  |
| `eventDraws`       | Every drawDefinition of the events named in `eventIds`.                                  |
| `participants`     | Every participant.                                                                       |
| `tournament`       | The whole record: the answer for any method with no declared footprint.                  |

So a storage layer can keep a tournament as rows (a shell, one row per draw, the participants) and a request can load
only its footprint. Three calls make that safe:

- `tools.getMutationFootprint({ methods })` (and `tools.getQueryFootprint` for the action queries) plans the load.
  Both are pure: they read the methods and params, never the record.
- `engine.loadedFootprint(footprint)` tells the engine what the loaded record holds. From then on any method that
  needs more is **refused** with `ERR_FOOTPRINT_NOT_LOADED` before it reads or writes. A partial record can never
  quietly produce a wrong answer.
- `tools.reduceRecordToFootprint` builds the partial record from a whole one. Use it to test a footprint against a
  record you already hold; a sharded store builds the same shape from its rows.

A method that has no declared footprint needs the whole record, so the worst an undeclared method costs is speed. The
declared ones are the frequent ones: score entry, matchUp scheduling, position assignment, check-in.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tools, tournamentEngine } from 'competition-factory';

const {
  tournamentRecord,
  drawIds: [smallDrawId, bigDrawId],
} = mocksEngine.generateTournamentRecord({
  participantsProfile: { participantsCount: 64 },
  drawProfiles: [
    { drawSize: 8, idPrefix: 'small' },
    { drawSize: 32, idPrefix: 'big' },
  ],
});
assert.ok(smallDrawId && bigDrawId);

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const methods = [{ method: 'setMatchUpStatus', params: { drawId: smallDrawId, matchUpId: 'small-1-1', outcome } }];

// planned from the methods alone
const footprint = tools.getMutationFootprint({ methods });
assert.deepEqual(footprint.shards, ['shell', 'draw', 'drawParticipants']);
assert.deepEqual(footprint.drawIds, [smallDrawId]);

// the part of the record that footprint names: one draw of two, and the 8 players in it
const partial = tools.reduceRecordToFootprint({ tournamentRecord, footprint });
const loadedDraws = (partial.events ?? []).flatMap((event) => event.drawDefinitions ?? []);
assert.deepEqual(
  loadedDraws.map((draw) => draw.drawId),
  [smallDrawId],
);
assert.equal(partial.participants?.length, 8);
assert.ok(JSON.stringify(partial).length < JSON.stringify(tournamentRecord).length / 2);

tournamentEngine.setState(partial);
tournamentEngine.loadedFootprint(footprint); // after setState
assert.ok(tournamentEngine.executionQueue(methods).success);

// anything that reaches past what was loaded is refused, not answered from half a record
const outside = tournamentEngine.setMatchUpStatus({ drawId: bigDrawId, matchUpId: 'big-1-1', outcome });
assert.equal(outside.error?.code, 'ERR_FOOTPRINT_NOT_LOADED');
assert.equal(tournamentEngine.getParticipants().error?.code, 'ERR_FOOTPRINT_NOT_LOADED');
```

## Writing back only what changed

Loading a footprint is half of it. The other half is knowing which of the loaded rows a queue actually changed, and
the engine says that as well:

- **Stamps.** After a mutation the engine stamps `{ version, timeStamp }` on each drawDefinition it modified, and on
  the tournament only when something outside its draws changed. A score entry advances one draw's stamp and nothing
  else.
- **Notices.** `MODIFY_MATCHUP`, `MODIFY_DRAW_DEFINITION` and the other topics carry the ids of what was written. A
  server that collects them during the queue has its write list when the queue returns.

Use one as the write list and the other as the check. If a write ever shows up with no notice to account for it,
write everything that was loaded.

The example keeps a tournament as rows and serves a score entry from them: it reads the shell, one draw and the
participants, and rewrites one row.

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, tools, topicConstants, tournamentEngine } from 'competition-factory';

const {
  tournamentRecord,
  drawIds: [firstDrawId, secondDrawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    { drawSize: 8, idPrefix: 'a' },
    { drawSize: 8, idPrefix: 'b' },
  ],
});
assert.ok(firstDrawId && secondDrawId);
type TournamentRecord = typeof tournamentRecord;
type DrawDefinition = NonNullable<NonNullable<TournamentRecord['events']>[number]['drawDefinitions']>[number];

// ── the store: a shell, a row per draw, the participants ──
const whole = tools.makeDeepCopy(tournamentRecord);
const drawRows = new Map<string, { eventId: string; draw: DrawDefinition }>();
for (const event of whole.events ?? []) {
  for (const draw of event.drawDefinitions ?? []) drawRows.set(draw.drawId, { eventId: event.eventId, draw });
  event.drawDefinitions = [];
}
const participantsRow = whole.participants ?? [];
const shellRow: TournamentRecord = { ...whole, participants: [] };
const written: string[] = [];

// a loader may load more than a footprint names (here, every participant), never less
function load(drawIds: string[]): TournamentRecord {
  const record = tools.makeDeepCopy(shellRow);
  record.participants = tools.makeDeepCopy(participantsRow);
  for (const drawId of drawIds) {
    const row = drawRows.get(drawId);
    const event = record.events?.find((candidate) => candidate.eventId === row?.eventId);
    if (row && event) event.drawDefinitions = [...(event.drawDefinitions ?? []), tools.makeDeepCopy(row.draw)];
  }
  return record;
}

// ── a request ──
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const methods = [{ method: 'setMatchUpStatus', params: { drawId: secondDrawId, matchUpId: 'b-1-1', outcome } }];

const footprint = tools.getMutationFootprint({ methods });
assert.equal(footprint.tournament, false);

const changedDrawIds = new Set<string>();
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MODIFY_DRAW_DEFINITION]: (notices: { drawId: string }[]) =>
      notices.forEach((notice) => changedDrawIds.add(notice.drawId)),
  },
});

tournamentEngine.setState(load(footprint.drawIds));
tournamentEngine.loadedFootprint(footprint);
assert.ok(tournamentEngine.executionQueue(methods).success);
globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_DRAW_DEFINITION]: () => undefined } });

// save: only the draws the queue announced
const after = tournamentEngine.getTournament().tournamentRecord;
for (const event of after?.events ?? []) {
  for (const draw of event.drawDefinitions ?? []) {
    if (!changedDrawIds.has(draw.drawId)) continue;
    drawRows.set(draw.drawId, { eventId: event.eventId, draw });
    written.push(draw.drawId);
  }
}

// one row of the tournament was rewritten
assert.deepEqual(written, [secondDrawId]);
// the stamp agrees with the notice: the draw's advanced, and nothing outside the draw was stamped
assert.ok(drawRows.get(secondDrawId)?.draw.updatedAt !== drawRows.get(firstDrawId)?.draw.updatedAt);
assert.deepEqual(after?.updatedAt, shellRow.updatedAt);

// and the tournament, read back whole from its rows, has the result
tournamentEngine.setState(load([firstDrawId, secondDrawId]));
const scored = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpIds: ['b-1-1'] } }).matchUps?.[0];
assert.equal(scored?.winningSide, 1);
```

Rules for a store kept in parts:

- Read a consistent snapshot: the shell, the draws and the participants of one request come from one transaction.
- Say truthfully what was loaded. `loadedFootprint` is the engine's only knowledge of it.
- Guard the write. Another request must not have changed the same rows since they were read: the per-tournament lock
  gives that within one process, and a revision check on the rows gives it across processes.
- A footprint is not authorization, and not something a client may assert. It is a plan the server makes for itself.

## Where to read a server

**The small one.** The factory repository carries a reference server of about forty source files, used by its own
tests: [`packages/competition-factory/src/server`](https://github.com/CourtHive/competition-factory/tree/master/packages/competition-factory/src/server),
a NestJS application with file storage. Start with
[`providers/factory/functions/executionQueue.ts`](https://github.com/CourtHive/competition-factory/blob/master/packages/competition-factory/src/server/providers/factory/functions/executionQueue.ts),
which is the whole request in forty lines, and
[`providers/factory/engines/mutationEngine.ts`](https://github.com/CourtHive/competition-factory/blob/master/packages/competition-factory/src/server/providers/factory/engines/mutationEngine.ts),
which is the startup. The async state provider to copy is
[`src/examples/asyncEngine/asyncGlobalState.ts`](https://github.com/CourtHive/competition-factory/blob/master/packages/competition-factory/src/examples/asyncEngine/asyncGlobalState.ts).
It keeps the simple choices: whole records, and a queue run with rollback.

**The full one.** [competition-factory-server](https://github.com/CourtHive/competition-factory-server) is the server
CourtHive runs: NestJS over Postgres and Redis, with authorization, durable commands, a public cache, live broadcasts
and a read model. Files to read on its default branch:

- [`src/modules/factory/factory.controller.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/factory.controller.ts):
  `POST /factory`, the one route every mutation arrives by, and the public query routes.
- [`src/modules/factory/functions/private/executionQueue.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/functions/private/executionQueue.ts):
  the request pattern in full: scope, lock, load, run without rollback, save, then the effects that wait for the save.
- [`src/modules/factory/engines/getMutationEngine.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/engines/getMutationEngine.ts):
  startup, and what each notice topic does on a server.
- [`src/modules/factory/engines/asyncGlobalState.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/engines/asyncGlobalState.ts):
  its copy of the state provider.
- [`src/services/tournamentMutex.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/services/tournamentMutex.ts):
  the per-tournament lock.
- [`src/modules/factory/helpers/fetchQueryRecords.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/helpers/fetchQueryRecords.ts)
  and [`src/storage/postgres/physicalFootprintReader.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/storage/postgres/physicalFootprintReader.ts):
  a query planned with `getQueryFootprint` and read from a tournament stored in parts.

That server can store a tournament as a shell row, a row per draw and the participants, and read a query's footprint
from those rows; an operator turns it on one tournament at a time. Running mutations on a footprint, and writing back
only the rows the notices name, is the part still being rolled out there behind configuration: follow its `dev`
branch for that.

## Further reading

- [Hosting on a server](https://courthive.github.io/competition-factory/docs/engines/hosting-on-a-server): the engines
  to choose from, the state provider, the request pattern and the bundling hazard
- [Mutation and query footprints](https://courthive.github.io/competition-factory/docs/tools/tools-api)
- [Engine methods: loadedFootprint, stampScope](https://courthive.github.io/competition-factory/docs/engines/engine-methods)
- [Mutation locks](https://courthive.github.io/competition-factory/docs/concepts/mutation-locks)
- [Subscriptions](https://courthive.github.io/competition-factory/docs/engines/subscriptions)
