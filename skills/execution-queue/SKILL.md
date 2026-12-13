---
name: execution-queue
description: Run several competition-factory engine methods as one atomic batch with executionQueue([{ method, params }], rollbackOnError), so a refusal anywhere rolls the whole batch back; thread one method's result into the next with pipe; and send the same batch from a client to a server. Use when a user action needs more than one mutation, when building a client that sends method batches to a server (TMX is the worked client example, competition-factory-server the worked server), or when calling an engine method whose name is only known at runtime.
---

# Atomic method batches with executionQueue

`engine.executionQueue(directives, rollbackOnError)` runs a list of `{ method, params }` directives in order against
the loaded records.

- Every directive is checked before any runs; an unknown method refuses the whole queue with `NOT_FOUND_METHOD`.
- The queue **stops at the first refusal**; later directives never run.
- With `rollbackOnError: true` (the second argument) a refusal restores the records as they were before the queue,
  and nothing is announced to subscribers. The result is `{ error, rolledBack: true }`.
- Without it, the directives before the refusal stay written and are announced; the result is
  `{ error, rolledBack: false, results }`, `results` holding what was applied.
- Success is `{ success: true, results }`, one entry per directive, each carrying its `methodName`.

A single method call that is refused never writes anything; the queue is how several calls succeed or fail together.

## A batch that succeeds or fails together

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 8 }, setState: true });
const { participants = [] } = tournamentEngine.getParticipants();
const participantIds = participants.map((participant) => participant.participantId);

const result = tournamentEngine.executionQueue(
  [
    { method: 'addEvent', params: { event: { eventId: 'open', eventName: 'Open', eventType: 'SINGLES' } } },
    { method: 'addEventEntries', params: { eventId: 'open', participantIds } },
    { method: 'generateDrawDefinition', params: { eventId: 'open', drawId: 'open-main', drawSize: 8 } },
    // pipe copies drawDefinition from the previous directive's result into these params
    { method: 'addDrawDefinition', params: { eventId: 'open' }, pipe: { drawDefinition: true } },
  ],
  true,
);
assert.ok(result.success);
assert.deepEqual(
  // results are typed unknown[]: each method returns its own shape, so narrow what you read
  result.results?.map((entry) => (entry as { methodName?: string }).methodName),
  ['addEvent', 'addEventEntries', 'generateDrawDefinition', 'addDrawDefinition'],
);
assert.equal(tournamentEngine.getEvent({ drawId: 'open-main' }).drawDefinition?.drawId, 'open-main');

// the second directive is refused: with rollback the first is undone as well
const refused = tournamentEngine.executionQueue(
  [
    { method: 'addEvent', params: { event: { eventId: 'doubles', eventName: 'Doubles', eventType: 'DOUBLES' } } },
    { method: 'addEventEntries', params: { eventId: 'no-such-event', participantIds } },
  ],
  true,
);
assert.equal(refused.error?.code, 'ERR_NOT_FOUND_EVENT');
assert.equal('rolledBack' in refused && refused.rolledBack, true);
assert.equal(tournamentEngine.getEvent({ eventId: 'doubles' }).event, undefined);
```

## Calling a method named at runtime

`positionActions` and `matchUpActions` return an action's `method` as a string with a `payload`. A one-directive queue
runs it with the method's own validation and typing:

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 4,
      idPrefix: 'm',
      outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-2 6-2', winningSide: 2 }],
    },
  ],
  setState: true,
});

const { validActions = [] } = tournamentEngine.matchUpActions({ drawId, matchUpId: 'm-1-1' });
const clear = validActions.find((action) => action.type === 'CLEAR_SCORE');
assert.ok(clear?.method);

const directives = [{ method: clear.method, params: clear.payload }];
const result = tournamentEngine.executionQueue(directives, true);
assert.ok(result.success);
```

The same `directives` array is what a client sends to a server.

## Client and server: the same batch twice

The same `{ method, params }` batch runs on a server and in each client, and there are two ways to order that. Prefer
the first.

**Server-master (preferred).** The server's stored record is the tournament. A client builds one batch for each user
action and sends it. The server loads the stored record, runs the batch through its own engine, saves only when the
whole batch succeeded, and broadcasts the applied methods so every other client runs them too. The sending client runs
the batch on its own copy, with `executionQueue(batch, true)`, only once the server has acknowledged it. Nothing a
client shows has been refused by the server, two clients cannot diverge, and a client whose copy will not take an
acknowledged batch simply fetches the record again.

**Client-master (supported).** The client's copy is the tournament, and the client runs the batch first:

- A client with no server at all runs every batch locally and saves the record itself.
- A client that works offline runs each batch locally at once, keeps it in a queue on disk, and sends the queue when
  it is back in reach of the server.

The engine does not care which it is: the batch, the atomicity and the result are the same. What client-master costs
is the case where the server later refuses, or has meanwhile applied someone else's change: the client has already
shown a result that did not stand, and has to reconcile, usually by fetching the record again. Use it where there is
one desk and no connection to rely on; use server-master wherever several people share a tournament.

Because the batch is atomic on both sides, a refusal leaves both copies unchanged and consistent in either model.

The engine methods are the protocol: there is no separate API to keep in step with the factory. The
[building-a-client](../building-a-client/SKILL.md) skill covers the rest of a client: other clients' changes, menus,
queries, publishing and times.

### Client: TMX

[TMX](https://github.com/CourtHive/TMX) is CourtHive's open-source tournament management client, built on the
factory's engine methods. Files to read on its default branch:

- [`src/services/mutation/mutationRequest.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/mutation/mutationRequest.ts):
  the single entry point for every change. It takes `{ methods }` (an array of `{ method, params }`), sends them to
  the server with `rollbackOnError: true`, and runs them on the local engine with `executionQueue(directives, true)`
  once the server has acknowledged them. When there is no server it runs them only locally.
- [`src/components/drawers/addDraw/submitDrawParams.ts`](https://github.com/CourtHive/TMX/blob/main/src/components/drawers/addDraw/submitDrawParams.ts):
  a typical caller. It generates a structure with a query method, then submits `attachQualifyingStructure` and
  `addDrawEntries` as one batch, and reads each directive's result from `results` in its callback.
- [`src/services/messaging/transport/httpCommands.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/messaging/transport/httpCommands.ts):
  how a batch travels: an HTTP `POST /factory` carrying the methods and the tournament ids, whose answer is handled as
  the server's acknowledgement.

### Server: competition-factory-server

[competition-factory-server](https://github.com/CourtHive/competition-factory-server) receives those batches. Files
to read on its default branch:

- [`src/modules/factory/factory.controller.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/factory.controller.ts):
  the `POST /factory` route. It checks the caller may change each named tournament and run each named method, then
  hands the batch on.
- [`src/modules/factory/dto/executionQueue.dto.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/dto/executionQueue.dto.ts):
  the request body: `tournamentIds` and `methods`.
- [`src/modules/factory/functions/private/executionQueue.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/functions/private/executionQueue.ts):
  the core. Under a per-tournament lock it fetches the stored records, loads them into the factory's engine, runs
  `executionQueue(methods)`, and saves the records only when the whole queue succeeded. It runs the queue without
  rollback: a refused queue is never saved, so the stored record already is the rollback, and an in-memory snapshot
  would only cost a copy.
- [`src/modules/factory/factory-http-delivery.service.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/factory-http-delivery.service.ts):
  after a successful queue, broadcasts the applied methods to the tournament's other connected clients.

Both projects are moving to the 8.0 package; the batch contract shown above (`{ method, params }` directives, the
`rollbackOnError` second argument, `{ success, results }` / `{ error, rolledBack }`) is the same before and after.

## Further reading

- [A call, a bulk call's items, and a queue](https://courthive.github.io/competition-factory/docs/engines/mutation-engines#a-call-a-bulk-calls-items-and-a-queue)
- [Rollback on error](https://courthive.github.io/competition-factory/docs/engines/mutation-engines#rollback-on-error)
- [Hosting on a server](https://courthive.github.io/competition-factory/docs/engines/hosting-on-a-server)
- [State engines and executionQueue](https://courthive.github.io/competition-factory/docs/engines/state-engines)
- [Subscriptions](https://courthive.github.io/competition-factory/docs/engines/subscriptions)
