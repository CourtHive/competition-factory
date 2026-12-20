---
name: building-a-client
description: Build a tournament management client on competition-factory the way TMX does. Covers keeping the engine as the only copy of the record, sending every change as one executionQueue batch (server first, or local first when offline), applying the methods the server acknowledged and the ones other clients made, generating ids and draws once on the client, building menus from positionActions and matchUpActions, re-querying after each mutation, reading refusals by error code, publishing for a read-only public client, and keeping venue wall-clock times apart from instants. Use when designing or reviewing a desk, admin or public client, a sync layer, or an offline mode on top of the factory.
---

# Building a client on the factory

A client built on the factory is mostly three things: a tournament record held in the engine, queries that read it for
each screen, and one function that sends changes. The practices here are the ones
[TMX](https://github.com/CourtHive/TMX), CourtHive's open-source tournament management client, settled on. Each is
shown with the factory calls it rests on; the files to read in TMX are listed at the end.

This skill is about the shape of a client. For the batch contract itself see the [execution-queue](../execution-queue/SKILL.md) skill.

## The engine holds the record; the client holds none

Load the record with `setState` and read it back through queries. Do not keep the record, or anything derived from it,
in your own store: a second copy is a second thing to keep right after every change, and after every change another
client makes.

- `setState(record)` copies the record in, and `getTournament()` copies it out. What a query returns is yours to
  shape for a view, and changing it changes nothing in the engine.
- `tournamentEngine` and `competitionEngine` are the same engine over the same state. Import them from one module of
  your own, so that there is one place to configure them.
- To try something without committing to it (a what-if schedule, a preview), work on a copy made with
  `tools.makeDeepCopy`, not on engine state.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({ tournamentName: 'Club Open' });
tournamentEngine.setState(tournamentRecord);

// a query hands back a copy: editing it is not a way to change the tournament
const copy = tournamentEngine.getTournament().tournamentRecord;
assert.ok(copy);
copy.tournamentName = 'Edited on screen';
assert.equal(tournamentEngine.getTournament().tournamentRecord?.tournamentName, 'Club Open');

// the record handed to setState was copied in as well
tournamentRecord.tournamentName = 'Edited after loading';
assert.equal(tournamentEngine.getTournament().tournamentRecord?.tournamentName, 'Club Open');
```

## One function sends every change

Give the client a single function that every screen calls to change the tournament. It takes a list of
`{ method, params }` directives and a callback, and nothing else in the client calls a mutating engine method. That one
place is then where permissions, the offline decision, error display and cache invalidation live.

The function chooses one of three orders:

| Order        | When                                            | What happens                                                                                                      |
| ------------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Server first | There is a server and it is reachable (default) | Send the batch. On the acknowledgement, run the methods the server says it applied on the local engine.           |
| Local first  | The user chose to work offline                  | Run the batch locally, save it, and queue the same batch to send. Keep the queue on disk so it survives a reload. |
| Local only   | The tournament has no server                    | Run the batch locally and save the record.                                                                        |

Server first is the server-master model, and the one to prefer wherever several people share a tournament: nothing a
client shows has been refused by the server. The other two are client-master, for a desk with no server or no
connection. The [execution-queue](../execution-queue/SKILL.md) skill sets the two models side by side.

Rules that hold in every order:

- Run the batch with `executionQueue(directives, true)`. The `true` is `rollbackOnError`: the batch is applied whole or
  not at all, so a refusal never leaves the screen half-changed.
- Copy the directives (`tools.makeDeepCopy`) before running them. The same array is about to be sent, and it must
  leave as it was written.
- Server first, apply what the acknowledgement carries, not what you sent, if the server returns its applied methods.
  If the server applied something different, or the local run of an acknowledged batch fails, do not try to repair the
  local copy: fetch the record again and `setState` it.
- Give each command an id made on the client. A command that is sent twice (a retry, a replay after signing in again)
  can then be recognised by the server and applied once.
- Hand the result to the caller's callback and let the caller redraw. The sending function does not know which screen
  is open.

The example plays both sides with one engine: `stored` stands for the record the server keeps, `open` for the copy
this client has loaded.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tools, tournamentEngine } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({ participantsProfile: { participantsCount: 8 } });
type TournamentRecord = typeof tournamentRecord;
type Directive = { method: string; params?: Record<string, unknown> };

// load a record, run a batch as one unit, hand back the record as it now is
function apply(record: TournamentRecord, methods: Directive[]) {
  tournamentEngine.setState(record);
  const result = tournamentEngine.executionQueue(tools.makeDeepCopy(methods), true);
  return { result, record: tournamentEngine.getTournament().tournamentRecord ?? record };
}

let stored: TournamentRecord = tools.makeDeepCopy(tournamentRecord);
let open: TournamentRecord = tools.makeDeepCopy(tournamentRecord);
const participantIds = (tournamentRecord.participants ?? []).map((participant) => participant.participantId);

// the client makes the id, so the server and every other client end up with the same event
const eventId = tools.UUID();
const batch: Directive[] = [
  { method: 'addEvent', params: { event: { eventId, eventName: 'Open', eventType: 'SINGLES' } } },
  { method: 'addEventEntries', params: { eventId, participantIds } },
];

// server first: the server runs the batch and acknowledges it…
const served = apply(stored, batch);
assert.ok(served.result.success);
stored = served.record;
const acknowledged = batch; // …and what it acknowledges is what the client runs
const applied = apply(open, acknowledged);
assert.ok(applied.result.success);
open = applied.record;

// a refused batch changes neither side, and the caller is told why
const refused = apply(stored, [
  { method: 'addEvent', params: { event: { eventId: tools.UUID(), eventName: 'Doubles', eventType: 'DOUBLES' } } },
  { method: 'addEventEntries', params: { eventId: 'no-such-event', participantIds } },
]);
assert.equal(refused.result.error?.code, 'ERR_NOT_FOUND_EVENT');
assert.equal(refused.record.events?.length, 1);
assert.equal(open.events?.[0]?.eventId, eventId);
```

## Decide anything random once, on the client

A batch is run at least twice: by the server and by each client. A method that picks something at random would pick
differently each time, and the copies would part. So resolve the random part with a query on the client, and send the
result:

- **Ids.** Make them with `tools.UUID()` (or `tools.UUIDS(n)`) and put them in the params: `eventId`, `participantId`,
  `courtId`, and so on.
- **Draws.** `generateDrawDefinition` builds a draw and returns it without adding it. Send the draw it returns with
  `addDrawDefinition`. Everyone then holds the same placements.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tools, tournamentEngine } from 'competition-factory';

const {
  tournamentRecord,
  eventIds: [eventId],
} = mocksEngine.generateTournamentRecord({
  eventProfiles: [{ eventName: 'Open', drawProfiles: [{ drawSize: 8, generate: false }] }],
});
assert.ok(eventId);

// this client draws once…
tournamentEngine.setState(tournamentRecord);
const { drawDefinition } = tournamentEngine.generateDrawDefinition({ eventId, drawId: tools.UUID(), drawSize: 8 });
assert.ok(drawDefinition);
const batch = [{ method: 'addDrawDefinition', params: { eventId, drawDefinition } }];

// …and two holders of the record that run the batch hold the same draw
const placements = [0, 1].map(() => {
  tournamentEngine.setState(tournamentRecord);
  assert.ok(tournamentEngine.executionQueue(tools.makeDeepCopy(batch), true).success);
  const { drawId } = drawDefinition;
  const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition?.structures?.[0]?.structureId ?? '';
  return tournamentEngine.getPositionAssignments({ drawId, structureId }).positionAssignments;
});
assert.equal(placements[0]?.length, 8);
assert.deepEqual(placements[0], placements[1]);
```

## Apply what other clients did

When the server broadcasts the methods another client applied, run them through the same `executionQueue(methods, true)`
and then refresh whatever is on screen.

- Skip your own echo. Stamp each command with an id for this client and ignore a broadcast that carries it.
- If a broadcast will not apply, the local copy has fallen behind. Stop accepting changes, fetch the record, `setState`
  it, and carry on. Do not guess at the difference.
- If a dialog is open, hold the redraw until it closes and show that an update is waiting. Redrawing under someone
  who is typing loses their place.

## Build menus from what the engine offers

Do not work out in the client what may be done at a draw position or to a matchUp. Ask: `positionActions` and
`matchUpActions` return the actions that are valid now, each with the `method` to call and a `payload` that is
already most of its params. A menu is that list. Choosing an item sends `{ method, params: payload }`, with the user's
choice merged in where the action asks for one.

Always pass `drawId` with a `matchUpId` or a `drawPosition`.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, automated: false }], setState: true });
assert.ok(drawId);
const structureId = tournamentEngine.getEvent({ drawId }).drawDefinition?.structures?.[0]?.structureId ?? '';

const { validActions = [] } = tournamentEngine.positionActions({ drawId, structureId, drawPosition: 1 });
// the menu: what may be done at this position now
assert.ok(validActions.some((action) => action.type === 'BYE'));

// ASSIGN also carries the choices to offer; the one picked is merged into the payload
const assign = validActions.find((action) => action.type === 'ASSIGN');
assert.ok(assign?.method);
const [participantId] = (assign as { availableParticipantIds?: string[] }).availableParticipantIds ?? [];
assert.ok(participantId);

const result = tournamentEngine.executionQueue(
  [{ method: assign.method, params: { ...assign.payload, participantId } }],
  true,
);
assert.ok(result.success);
```

Which actions are offered is governed by policy. A client that should offer more or less (a referee's desk, a
restricted role) passes `policyDefinitions` to the action query; it does not filter the list itself.

## After a mutation, ask again

Each view has one function that queries the engine and draws. After any applied batch, local or remote, call it. This
is cheaper to get right than patching what is on screen, and the engine's queries are built for it.

- Have one place that every applied change passes through (your own batches, other clients', a full reload) and let
  views and caches register with it. A cache that is not cleared there will show stale data.
- Cache a query's result only where it is measurably slow, and clear the cache at that one place.
- Subscriptions tell you what changed (`MODIFY_MATCHUP`, `PUBLISH_EVENT`, `MUTATIONS` and others), and suit logging,
  auditing and pushing changes outward. Their coverage of every write is not yet complete, so do not let a notice be
  the only thing that keeps a screen right: re-query.

The queries TMX's main screens are built on:

| Screen            | Query                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| Participants      | `getParticipants` with `withEvents`, `withScaleValues`, `withSignInStatus`                          |
| A draw            | `getEventData` with `includePositionAssignments` and a `participantsProfile`                        |
| All matchUps      | `allTournamentMatchUps` (matchUps come back in context: with their sides, round names and schedule) |
| The schedule grid | `competitionScheduleMatchUps` for one `scheduledDate`, with `withCourtGridRows`                     |

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, topicConstants, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });
assert.ok(drawId);

// what the "all matchUps" screen draws from
const completed = () =>
  tournamentEngine.allTournamentMatchUps().matchUps?.filter((matchUp) => matchUp.winningSide).length;
assert.equal(completed(), 0);

// a notice says which matchUps a method wrote; it is not what the screen is drawn from
const written: string[] = [];
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MODIFY_MATCHUP]: (notices: { matchUp: { matchUpId: string } }[]) =>
      written.push(...notices.map((notice) => notice.matchUp.matchUpId)),
  },
});

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const result = tournamentEngine.executionQueue(
  [{ method: 'setMatchUpStatus', params: { drawId, matchUpId: 'm-1-1', outcome } }],
  true,
);
assert.ok(result.success);

// the scored matchUp, and the final its winner moved into
assert.ok(written.includes('m-1-1') && written.includes('m-2-1'));
// the screen asks again
assert.equal(completed(), 1);

globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
```

## Read a refusal by its code

A refused call returns `{ error: { code, message }, info? }` and writes nothing. Show the message, and `info` where
there is one, since it usually says what to do about it. Where the client does something particular for a refusal
(asks a follow-up question, offers another route), compare `error.code` with the constant. Never match on the message
text.

```ts
import assert from 'node:assert/strict';
import { errorConditionConstants, mocksEngine, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({ setState: true });

const result = tournamentEngine.addEventEntries({ eventId: 'no-such-event', participantIds: [] });
assert.equal(result.error?.code, errorConditionConstants.EVENT_NOT_FOUND.code);
assert.equal(result.error?.message, 'Event not found');
```

Use the factory's constants for statuses, draw types, entry statuses and the like in the same way, rather than
writing the strings out.

## Publishing, and a client that only reads

What the public sees is decided in the record, by the publishing methods (`publishEvent`, `publishOrderOfPlay`,
`publishParticipants`, `publishTournamentInfo` and their `unPublish…` pairs), sent through the same sending function as
any other change. A public client does not hold the rules: it asks the same queries with `usePublishState: true` and
shows what comes back.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  eventIds: [eventId],
  drawIds: [drawId],
  venueIds: [venueId],
  tournamentRecord,
} = mocksEngine.generateTournamentRecord({
  startDate: '2026-06-01',
  endDate: '2026-06-03',
  drawProfiles: [{ drawSize: 4, idPrefix: 'm' }],
  venueProfiles: [{ courtsCount: 2 }],
  setState: true,
});
assert.ok(eventId && drawId && venueId);
const courtId = tournamentRecord.venues?.[0]?.courts?.[0]?.courtId ?? '';
const scheduledDate = '2026-06-01';
tournamentEngine.addMatchUpScheduleItems({
  schedule: { scheduledDate, scheduledTime: '09:00', venueId, courtId },
  matchUpId: 'm-1-1',
  drawId,
});

// what a public client asks for
const publicDraws = () => tournamentEngine.getEventData({ eventId, usePublishState: true }).eventData?.drawsData;
const publicSchedule = () =>
  tournamentEngine.competitionScheduleMatchUps({ matchUpFilters: { scheduledDate }, usePublishState: true })
    .dateMatchUps;

// nothing is published: the desk sees the draw and the schedule, the public sees neither
assert.equal(tournamentEngine.getEventData({ eventId }).eventData?.drawsData?.length, 1);
assert.equal(publicDraws(), undefined);
assert.equal(publicSchedule()?.length, 0);

const published = tournamentEngine.executionQueue(
  [{ method: 'publishEvent', params: { eventId } }, { method: 'publishOrderOfPlay' }],
  true,
);
assert.ok(published.success);
assert.equal(publicDraws()?.length, 1);
assert.equal(publicSchedule()?.[0]?.schedule?.scheduledTime, '09:00');
const status = tournamentEngine.getPublishState({ eventId }).publishState?.status;
assert.ok(status && 'published' in status && status.published);
```

A read-only client usually has no engine of its own: it calls a server that runs these queries (see
[Hosting on a server](https://courthive.github.io/competition-factory/docs/engines/hosting-on-a-server)).

## Two kinds of time

Keep these apart everywhere in the client:

- **Venue wall-clock times**: `scheduledTime`, `startTime`, `endTime`, a court's opening hours. They are stored as
  `HH:MM` with no zone and mean the clock on the wall at the venue. Write them as 24-hour `HH:MM`, show them as they
  are, and never convert them.
- **Instants**: when a matchUp was called, when a score was entered. These are points in time, and are shown in the
  tournament's zone.

The tournament's zone is `localTimeZone` on the record, or failing that what `getTournamentTimeZone` can infer from the
venues; it returns no zone when neither says. Say on screen which zone the times are in. Do not fall back to the
viewer's own zone without saying so: a director or a spectator somewhere else would read every time wrongly.

## The worked client: TMX

Files to read on TMX's default branch:

- [`src/services/factory/engine.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/factory/engine.ts): the one
  module the engines are imported from.
- [`src/services/mutation/mutationRequest.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/mutation/mutationRequest.ts):
  the sending function. It decides the order (server first, local first, local only), runs
  `executionQueue(directives, true)`, and hands the result to the caller's callback.
- [`src/services/messaging/remoteMutations.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/messaging/remoteMutations.ts):
  applying another client's methods, skipping its own echo, and falling back to a full fetch.
- [`src/services/mutation/mutationObservers.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/mutation/mutationObservers.ts):
  the one place every applied change passes through.
- [`src/components/drawers/addDraw/generateDraw.ts`](https://github.com/CourtHive/TMX/blob/main/src/components/drawers/addDraw/generateDraw.ts):
  generating a draw with a query and sending the result.
- [`src/components/popovers/selectPositionAction.ts`](https://github.com/CourtHive/TMX/blob/main/src/components/popovers/selectPositionAction.ts):
  a menu built from `positionActions`, each item sent as its `method` and `payload`.
- [`src/pages/tournament/tabs/eventsTab/renderDraws/drawViewData.ts`](https://github.com/CourtHive/TMX/blob/main/src/pages/tournament/tabs/eventsTab/renderDraws/drawViewData.ts):
  a view's query, asked again on every redraw.
- [`src/pages/tournament/tabs/scheduleViews/schedule2DataCache.ts`](https://github.com/CourtHive/TMX/blob/main/src/pages/tournament/tabs/scheduleViews/schedule2DataCache.ts):
  the one cached query, and where it is cleared.
- [`src/services/storage/saveTournamentRecord.ts`](https://github.com/CourtHive/TMX/blob/main/src/services/storage/saveTournamentRecord.ts):
  saving the record to the browser's database, which for a tournament with a server is a cache and not the source.
- [`src/functions/venueTimeFrame.ts`](https://github.com/CourtHive/TMX/blob/main/src/functions/venueTimeFrame.ts): the
  rule for the two kinds of time.

A read-only public client: [courthive-public](https://github.com/CourtHive/courthive-public), whose
[`src/services/api/tournamentsApi.ts`](https://github.com/CourtHive/courthive-public/blob/master/src/services/api/tournamentsApi.ts)
is every request it makes.

## Further reading

- [Mutation engines](https://courthive.github.io/competition-factory/docs/engines/mutation-engines)
- [Engine methods: setState, getState, executionQueue](https://courthive.github.io/competition-factory/docs/engines/engine-methods)
- [Hosting on a server](https://courthive.github.io/competition-factory/docs/engines/hosting-on-a-server)
- [Subscriptions](https://courthive.github.io/competition-factory/docs/engines/subscriptions)
- [Position actions](https://courthive.github.io/competition-factory/docs/policies/positionActions)
- [MatchUp actions](https://courthive.github.io/competition-factory/docs/policies/matchUpActions)
- [Factory errors](https://courthive.github.io/competition-factory/docs/engines/factory-errors)
- [Publishing governor](https://courthive.github.io/competition-factory/docs/governors/publishing-governor)
- [Date and time handling](https://courthive.github.io/competition-factory/docs/concepts/date-time-handling)
