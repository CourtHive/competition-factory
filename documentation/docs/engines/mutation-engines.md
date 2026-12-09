---
title: Mutation Engines
---

Mutation engines provide state-modifying operations with built-in change tracking, notifications, and error handling. They can operate **synchronously** or **asynchronously** depending on the execution context.

**Key Features:**

- Automatic mutation logging and audit trails
- Subscription-based notification system
- Rollback on error capabilities
- Asynchronous state management for multi-client scenarios
- Integration with middleware for automatic resolution

---

## Synchronous vs Asynchronous Engines

### Synchronous Engines

Use `syncEngine` for single-threaded, single-client applications:

```ts
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);
tournamentEngine.addEvent({ event: { eventName: 'Singles', eventType: 'SINGLES' } });
```

**When to Use:**

- Single-user desktop applications
- Command-line tools
- Test suites
- Simple server endpoints with isolated state per request

### Asynchronous Engines

Use `tournamentEngineAsync` for multi-client server applications. It carries every governor, and with an async state
provider installed each request gets its own state. The full pattern is in
[Hosting factory on a server](./hosting-on-a-server.md).

**API Reference:** [addEvent](/docs/governors/event-governor#addevent)

<!-- docs-fences:partial — a server module: the async provider (the application's copy) and the app are the application's own -->

```ts
import { globalState, governors, tournamentEngineAsync } from 'competition-factory';
import asyncGlobalState from './asyncGlobalState'; // your copy of the reference implementation

// Once, at startup
globalState.setStateMethods(governors, true, 1, true); // executionQueue resolves methods by name from here
globalState.setStateProvider(asyncGlobalState);

// Each client request gets isolated state
app.post('/api/tournament/:id/event', async (req, res) => {
  const result = await asyncGlobalState.runWithInstanceState(async () => {
    const tournamentRecord = await loadTournament(req.params.id);
    const { error } = tournamentEngineAsync.setState(tournamentRecord);
    if (error) return { error };

    const outcome = await tournamentEngineAsync.addEvent({ event: req.body.event }); // async methods return promises
    if (!outcome.error) await saveTournament(tournamentEngineAsync.getTournament().tournamentRecord);
    return outcome;
  });

  res.json(result);
});
```

To assemble an engine with only some governors, `asyncEngine` is a factory **function**: call it inside the request
scope, after installing the provider (without one it returns `{ error }`), and import the methods it needs.

**When to Use:**

- Multi-user web servers
- REST APIs serving multiple clients
- WebSocket servers with concurrent connections
- Any scenario with concurrent state modifications

**State Isolation:**
Async engines keep separate state per async execution context via `AsyncLocalStorage`,
preventing state collision between concurrent requests. Bind a fresh state to each
request with `runWithInstanceState` — see [Asynchronous State Provider](#asynchronous-state-provider)
for the provider contract and the failure modes it is designed around.

---

## Notifications

Mutation engines emit notifications for state changes, enabling reactive updates across your application.

### Subscribing to Notifications

```ts
import { globalState, tournamentEngine } from 'competition-factory';

const { setSubscriptions } = globalState;

// One call registers a map of topic -> handler, passed as `subscriptions`. Each handler receives the
// notice ARRAY for its topic, and runs after the engine method completes rather than during it.
setSubscriptions({
  subscriptions: {
    addMatchUps: (payloads) => {
      console.log('MatchUps added:', payloads);
      // Update UI, trigger webhooks, etc.
    },
    modifyMatchUp: (payloads) => {
      console.log('MatchUp modified:', payloads);
    },
  },
});

// Now mutations notify subscribers
const { drawDefinition: newDraw } = tournamentEngine.generateDrawDefinition({ eventId, drawSize: 16 });
tournamentEngine.addDrawDefinition({ eventId, drawDefinition: newDraw });
// Adding the draw triggers the addMatchUps subscription (generating it does not)
```

:::tip
For multiple handlers per topic, unsubscribe closures and a promise-based `waitFor`, use the typed
event bus — `engine.on / once / off / waitFor`. See [Subscriptions](./subscriptions.md).
:::

### Common Notification Topics

- `addMatchUps` - New matchUps created
- `modifyMatchUp` - MatchUp properties changed
- `publishEvent` / `unPublishEvent` - Event published / unpublished
- `deletedMatchUpIds` - MatchUps removed
- `modifyDrawDefinition` - Draw structure changed
- `audit` - Any mutation for audit trail

### Real-World Example: Live Scoring Updates

**API Reference:** [generateDrawDefinition](/docs/governors/generation-governor#generatedrawdefinition)

```ts
import { globalState, tournamentEngine } from 'competition-factory';
declare function broadcastToWebSocketClients(message: object): void; // your application's own

const { setSubscriptions } = globalState;

// Broadcast score changes to connected clients
setSubscriptions({
  subscriptions: {
    modifyMatchUp: (payloads) => {
      for (const { matchUp } of payloads) {
        if (!matchUp.score) continue;
        broadcastToWebSocketClients({
          type: 'SCORE_UPDATE',
          matchUpId: matchUp.matchUpId,
          score: matchUp.score,
          matchUpStatus: matchUp.matchUpStatus,
        });
      }
    },
  },
});

// Recording a score triggers notification
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-4 6-3', winningSide: 1 });
tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });
// WebSocket clients receive live update
```

See [Subscriptions](/docs/engines/subscriptions) for complete notification documentation.

---

## A Call, a Bulk Call's Items, and a Queue

Three different units can succeed or fail, and they behave differently. Keep them apart:

| Unit                                                                                      | When part of it is refused                                                                                    | Without rollback                                                                                                                                         | With `rollbackOnError: true`                            |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **One call** (any mutation)                                                               | The call writes nothing                                                                                       | Nothing to undo: a refused call leaves the record unchanged                                                                                              | Same; nothing to undo                                   |
| **A bulk call's items** (`bulkMatchUpStatusUpdate`, `deleteCourts`, `resetAdHocMatchUps`) | The refused **item** writes nothing; the items before **and after** it are still applied                      | The applied items stay, and the call returns its first refusal with `committed: true` and one `results` entry per item                                   | Every item is undone; nothing is kept or announced      |
| **A bulk schedule's matchUps** (`bulkScheduleTournamentMatchUps`, `bulkScheduleMatchUps`) | The batch **stops** at the refused matchUp, which writes nothing; the matchUps **after** it are not scheduled | The matchUps before it stay, and the call returns the refusal with `committed: true` and one `results` entry per matchUp scheduled, plus the refused one | Every matchUp is undone; nothing is kept or announced   |
| **A queue's directives** (`executionQueue`)                                               | The queue **stops** at the refused directive; later directives never run                                      | The directives before it stay and are announced; the refused one wrote nothing                                                                           | Every directive is undone; nothing is kept or announced |

"Skip the refused one and carry on" happens **only inside a single bulk call**, among its own items, and **not in the
bulk schedulers**: `bulkScheduleTournamentMatchUps` and `bulkScheduleMatchUps` stop at the first refused matchUp (a
schedule-locked one is skipped, not refused). A queue never
skips a refused directive and carries on.

**A bulk call.** One call with four outcomes, where the second is invalid:

<!-- docs-fences:partial — schematic: a to d stand for four outcomes, b an invalid one -->

```ts
engine.bulkMatchUpStatusUpdate({ outcomes: [a, b, c, d] }); // b is invalid
// a, c and d are applied; b is refused and its matchUp is untouched
// → { error, committed: true, results: [{ …a, success }, { …b, error }, { …c, success }, { …d, success }] }
```

**A queue.** Four directives, where the second is refused:

<!-- docs-fences:partial — schematic: A to D stand for four directives, B a refused one -->

```ts
engine.executionQueue([A, B, C, D]); // B is refused, rollback off
// A stays applied and is announced; B wrote nothing; C and D never run

engine.executionQueue([A, B, C, D], true); // B is refused, rollback on
// A is undone too: the records are as they were before the queue, and nothing is announced
```

**Both at once.** When the refused directive is itself a bulk call that applied some of its items, those items count
as part of that directive: with rollback off they stay and are announced along with A, and the queue still stops
there; with rollback on they are undone with everything else.

## Rollback on Error

The factory validates a mutation before writing to the record. A factory validation error must leave the record,
including its timestamps, unchanged on a direct call or a queue directive. Writer migrations are in progress. Known
violations are tracked and tested with rollback disabled.

**A record is plain data.** With the default `setState(record)` the factory works on a deep copy of the record; with
`setState(record, false)` it borrows the caller's record and writes into it. Either way the record must be plain data
(objects, arrays and primitive values). A hydrated document from a mapping library, with getters, setters, casts or
change tracking, is not supported: convert it with `toObject()` (or its equivalent) before `setState`, and persist the
plain record after the call succeeds.

To protect a borrowed record from a failed call, submit the operation with
`executionQueue([{ method, params }], true)`. Queue rollback restores the record when a directive returns an error. A
record that cannot be restored faithfully (its root a class instance, say) yields `ROLLBACK_UNAVAILABLE` before the
queue writes. An error raised later when saving to the database is handled by
the persistence layer. [Borrowed records and rollback support](/docs/engines/global-state#rollback-snapshots)

### Basic Rollback

**API Reference:** [automatedPositioning](/docs/governors/draws-governor#automatedpositioning)

Engine methods do not throw on failure: an error is **returned** as `result.error`. (Only a
truthy [devContext](/docs/engines/engine-methods#devcontext) lets an exception escape; with
`rollbackOnError` the state is restored from its snapshot before it does.) Check the result rather than wrapping the
call in `try`/`catch`.

A rollback restores more than the records: the selected tournament, the buffered notices (a refused
write's notices are never delivered; an enclosing operation's are kept) and the modification flag.
When the state cannot be snapshotted faithfully, a call with `rollbackOnError` is refused **before it
writes anything**, with `ROLLBACK_UNAVAILABLE`.

A restored result says so and claims no kept work. It carries `rolledBack: true` and never `committed`. A bulk call's
per-item `results` keep one entry per input, in order: a refused item keeps its `error`, and an item that had
succeeded is listed with `rolledBack: true` in place of `success`.

```ts
const [c1, , c3] = venue.courts.map((court) => court.courtId);
tournamentEngine.deleteCourts({ courtIds: [c1, 'unknown', c3], force: true, rollbackOnError: true });
// → { error: COURT_NOT_FOUND (code ERR_NOT_FOUND_COURT), rolledBack: true,
//     results: [{ index: 0, courtId: c1, rolledBack: true }, { index: 1, courtId: 'unknown', error }, { index: 2, courtId: c3, rolledBack: true }] }
// all three courts remain; nothing is delivered
```

#### When a rollback takes no snapshot

The snapshot is a deep copy of every loaded record, so its cost grows with the size of the records, not with the work
the call does. A call or a queue that is **one directive** of a factory method that refuses before it writes needs no
snapshot: its refusal leaves the records as they were. Such a call takes none. On a refusal it still restores the
selection, the buffered notices and the modification flag, and returns the same result as the snapshot path,
`rolledBack: true` included.

A snapshot is still taken for:

- a queue of two or more directives;
- a bulk method (`bulkMatchUpStatusUpdate`, `deleteCourts`, `resetAdHocMatchUps`, `bulkScheduleTournamentMatchUps`,
  `bulkScheduleMatchUps`), which commits item by item;
- a BYE placement (`assignDrawPositionBye`, and `assignDrawPosition` with `bye: true`);
- a custom method, whether imported with `importMethods` or passed to `execute`: the factory cannot know whether it
  writes before refusing.

A state provider that implements `makeDeepCopy` supplies its own rollback snapshot for every call or queue with rollback enabled.

The single-call BYE snapshot remains in place until all public placement paths, including the exit-walk fallback,
are verified to refuse before their first write. That verification is the prerequisite for removing the snapshot.

Every other factory method refuses before its first write. A public method takes ids, not resolved draw state: a call
that hands one the state or the checks the factory's own callers pass it (a BYE placement's `matchUpsMap`, a schedule
write's `playedOrderChecked`) is refused with `INVALID_VALUES` before anything is read or written.

Without a snapshot, nothing undoes a method that **throws** partway through a write, which is a defect rather than a
refusal. Its writes stay, and the result carries `rolledBack: false`, never a restore that did not happen.

```ts
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);

const result = tournamentEngine.automatedPositioning({
  drawId,
  structureId,
  rollbackOnError: true, // accepted on any method; restores from a snapshot on { error }
});

if (result.error) {
  // the refusal is the thing to surface; the records are as they were before the call
  console.error('Operation refused:', result.error);
}
```

### Transaction Pattern

**API Reference:** [generateDrawDefinition](/docs/governors/generation-governor#generatedrawdefinition)

`rollbackOnError` on separate calls is **not** one transaction: each call restores only its own
changes, so a failure in the third call leaves the first two applied.

The same holds **inside** an `executionQueue` submitted without rollback: when a directive fails, the writes of the
directives before it stay in the records. Committed work announces itself: the queue delivers the notices of the
directives before the refusal, so subscribers hear of every change that stayed written, and the `mutations` notice
names those directives. When the refusing directive is a bulk mutation that committed some of its items (it returns
`committed: true` beside its `error`), its committed items are announced with them. A refused directive buffers no
notices, so it is never announced, and a queue whose first directive refuses delivers nothing. A method that throws
announces nothing. The record is stamped as modified at the queue's own instant, and the result carries
`rolledBack: false` and `results`, the directives that were applied before the refusal. A refused bulk directive is
also listed in `results`, last, with its whole result: its own per-item `results` among it, as a direct call returns
them. A caller that persists
from notices, or that lent the engine its own objects (`setDeepCopy(false)`), must then discard the in-memory records
— for example by aborting its database transaction — because they no longer match what was announced. To make several mutations
succeed or fail together, submit them as one `executionQueue` with rollback enabled — the second
argument — and check the result:

```ts
declare function saveToDatabase(tournamentRecord: any): Promise<void>; // your application's own

const event = { eventId: 'u18-singles', eventName: 'U18 Singles', eventType: 'SINGLES' };
const policyDefinitions = fixtures.policies.POLICY_SCORING_DEFAULT;

tournamentEngine.setState(tournamentRecord);

const result = tournamentEngine.executionQueue(
  [
    { method: 'addEvent', params: { event } },
    { method: 'generateDrawDefinition', params: { eventId: event.eventId, drawSize: 32 } },
    // `pipe` copies drawDefinition from the previous directive's result into these params
    { method: 'addDrawDefinition', params: { eventId: event.eventId }, pipe: { drawDefinition: true } },
    { method: 'attachPolicies', params: { policyDefinitions } },
  ],
  true, // rollbackOnError: any { error } restores the records as they were before the queue
);

if (result.error) {
  // nothing in the queue was kept; result.rolledBack is true and the result carries no committed
  console.error('Transaction failed:', result.error);
} else {
  // result is { success, results } — one entry per directive
  const { tournamentRecord: updated } = tournamentEngine.getTournament();
  await saveToDatabase(updated);
}
```

To restore by hand from a saved state, keep in mind that `getState()` returns a wrapper,
`{ tournamentId, tournamentRecords }`, not a record. Passing that wrapper back to `setState` loads it
as one malformed record. Load the records and the active tournament separately:

```ts
const state = tournamentEngine.getState();
// ... later
tournamentEngine.setState(state.tournamentRecords);
tournamentEngine.setTournamentId(state.tournamentId);
```

### When to Use Rollback

**Use `rollbackOnError: true` when:**

- Several directives in one `executionQueue` must succeed or fail together
- Earlier directives in a queue must not survive a later one's refusal
- A persistence layer writes the whole record after the queue and must not store a half-applied batch

It is not a substitute for a method's own guarantee: a single method's error leaves the record
unchanged without it. A server that saves only a fully successful queue, and discards the request's records
otherwise, needs no snapshot either: the stored record is the rollback (see
[Hosting on a server](/docs/engines/hosting-on-a-server)).

**Skip rollback when:**

- In test suites (let failures be visible)
- Debugging (you want to see the failed state)
- A single bulk call where keeping the items that succeeded is acceptable (see [A call, a bulk call's items, and a queue](#a-call-a-bulk-calls-items-and-a-queue))
- Performance is critical and errors are rare

---

## Global State Provider

The read-only payload contract also applies to custom state providers. A provider may inspect the notice passed to `addNotice` and the payloads passed to `callListener`, including references to a draft draw. Writes through those references are unsupported. Keep provider bookkeeping in provider-owned state. See [Subscriptions](./subscriptions.md), which also describes the audit engine.

### Synchronous State (Default)

Synchronous engines maintain state in memory without special configuration:

**API Reference:** [addEvent](/docs/governors/event-governor#addevent)

```ts
import { tournamentEngine } from 'competition-factory';

// No setup required for sync engines
tournamentEngine.setState(tournamentRecord);
tournamentEngine.addEvent({ event: { eventName: 'Mixed Doubles', eventType: 'DOUBLES' } });
```

A sync engine holds **one** state for the whole process. That is correct for a client,
where there is one user and one tournament in view. On a server handling concurrent
requests it is not — every request would mutate the same records.

### Asynchronous State Provider

For a server, supply a state provider that gives each request its own engine state.

A provider is **not** a `getState`/`setState` pair. It implements the full internal
state surface the engines call into — `getTournamentRecords`, `setTournamentRecord`, `getPayloads`,
`addNotice`, `callListener`, `getMethods`, and so on.

The provider is **not exported from the package** — only `dist` is published, under a
single `"."` entry. Copy the reference implementation into your own server and register
it at startup, which is exactly what competition-factory-server does:

<!-- docs-fences:partial — a server module: the async provider (the application's copy) and the app are the application's own -->

```ts
// server.js
import { globalState, governors, tournamentEngineAsync } from 'competition-factory';
import asyncGlobalState from './asyncGlobalState'; // your copy of the reference implementation

// Configure once at app startup
globalState.setStateMethods(governors, /* traverse */ true, /* depth */ 1, /* global */ true);
globalState.setStateProvider(asyncGlobalState);
```

The provider is built on `AsyncLocalStorage`, which propagates deterministically across
every `await` shape. Bind a fresh state per request by wrapping the request in
`runWithInstanceState` — the store is scoped to the callback, so it cannot outlive the
request or bleed into a sibling:

<!-- docs-fences:partial — a server module: the async provider (the application's copy) and the app are the application's own -->

```ts
app.post('/api/event', async (req, res) => {
  const result = await asyncGlobalState.runWithInstanceState(async () => {
    const { error } = tournamentEngineAsync.setState(req.tournament);
    if (error) return { error };
    // methods registered globally above resolve by name in every request context
    return tournamentEngineAsync.executionQueue([{ method: 'addEvent', params: { event: req.body } }], true);
  });
  res.json(result);
});
```

:::caution Wrap every entry point
If engine state is touched outside `runWithInstanceState`, the provider lazily binds a
new state to the current async context and logs a warning — it never falls back to a
shared default and never throws.

That is a **safety net, not isolation**. Unwrapped siblings launched from a common
parent context still share state, because the first access binds a store to that shared
parent which the sibling then inherits. `asyncGlobalState.implicitContextCreations()`
returns how many times state was created implicitly; treat a non-zero count in
production as an unwrapped entry point to find, not as noise.
:::

:::warning Patterns that do not work
Two shapes were tried against real server traffic and rejected — do not reimplement them:

- **`getStore() || {}`** — returns a throwaway object when no context is bound. Reads
  and writes silently go nowhere, and it degrades to one shared process-wide state,
  which is the defect a provider exists to fix.
- **Throwing when no context is bound** — assumes every entry point is statically
  enumerable. It is not: governors are not uniformly pure, and
  `mocksGovernor.generateTournamentRecord()` dispatches notices, so a direct governor
  call touches instance state without going near an engine. A strict throw trades a
  silent correctness bug for a loud outage.

An earlier implementation keyed state by `executionAsyncId()` with an `init` hook
copying the parent's entry. That propagation is call-shape dependent — it isolates
under one `await` shape and leaks under another. `AsyncLocalStorage` does not have
this failure mode. See [competition-factory#4564](https://github.com/CourtHive/competition-factory/issues/4564).
:::

**Reference Implementation:**
`src/examples/asyncEngine/asyncGlobalState.ts` in the source code, which re-exports the
single implementation used by competition-factory-server.

---

## Debugging and Logging

Enable detailed logging for debugging and monitoring:

```ts
import { tournamentEngine, globalState } from 'competition-factory';

// Enable detailed logging
globalState.setDevContext({
  errors: true, // Log errors
  params: true, // Log method parameters
  result: true, // Log method results
  perf: 100, // Log methods taking 100ms or more (true: every method)
});

tournamentEngine.setState(tournamentRecord);
tournamentEngine.addEvent({ event: { eventName: 'Singles' } });
// Console: [addEvent] params: {...} result: {...} time: 5ms

tournamentEngine.generateDrawDefinition({ drawSize: 32 });
// Console: [generateDrawDefinition] params: {...} result: {...} time: 25ms
```

**Dev Context Options:**

- `errors: true` - Log all errors
- `params: true | ['methodName']` - Log parameters for all or specific methods
- `result: true | ['methodName']` - Log results for all or specific methods
- `perf: true | number` - Log elapsed time for every method (`true`) or for methods taking at least that many ms
- `exclude: ['methodName']` - Exclude specific methods from logging

---
