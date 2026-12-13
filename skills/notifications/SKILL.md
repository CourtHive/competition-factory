---
name: notifications
description: React to changes in a competition-factory tournament record with subscriptions. Register handlers by topic with globalState.setSubscriptions (MODIFY_MATCHUP, ADD_MATCHUPS, MODIFY_DRAW_DEFINITION, MODIFY_PARTICIPANTS, PUBLISH_EVENT, MUTATIONS and the rest), know when notices are delivered and when a refusal or a rolled-back executionQueue delivers none, batch them with delayNotify, route by the ids on a notice's envelope, and replicate changes from the MUTATIONS topic. Use when broadcasting changes to other clients, evicting a cache, writing an audit log, feeding a read model or a public site, or working out why a handler did or did not fire.
---

# Notices and subscriptions

While an engine method changes a record it raises **notices**: "this matchUp was modified", "this event was
published". A **subscription** is a function you register for a topic; the engine calls it with that topic's notices
once the method has finished. Subscriptions are how everything outside the engine learns that something changed: a
socket broadcast, a cache, an audit log, a read model.

## Subscribe once, by topic

Subscriptions are registered on `globalState`, for every engine, and each handler receives an **array**: all the
notices of its topic that one engine call raised.

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, topicConstants, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });
assert.ok(drawId);

const modified: string[][] = [];
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MODIFY_MATCHUP]: (notices: { matchUp: { matchUpId: string } }[]) =>
      modified.push(notices.map((notice) => notice.matchUp.matchUpId).sort()),
  },
});

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });

// one call, one delivery: the matchUp that was scored and the final its winner moved into
assert.ok(tournamentEngine.setMatchUpStatus({ drawId, matchUpId: 'm-1-1', outcome }).success);
assert.deepEqual(modified, [['m-1-1', 'm-2-1']]);

// a refused call changes nothing and announces nothing
const refused = tournamentEngine.setMatchUpStatus({ drawId, matchUpId: 'no-such-matchUp', outcome });
assert.equal(refused.error?.code, 'ERR_NOT_FOUND_MATCHUP');
assert.equal(modified.length, 1);

globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
```

Registering a topic again replaces its handler; other topics keep theirs. The last line above is how an example, or a
test, leaves no handler behind.

## What you can rely on

- **After, never during.** Handlers run when the engine method has completed, with the record in its final state.
- **Nothing on refusal.** A call that returns an error delivers no notices.
- **One notice per thing.** Within one engine call a matchUp, draw or participant that was written several times is
  announced once, as it ended up.
- **No order within a topic.** Index a delivery by the entity's id; do not rely on its position in the array.
- **Read-only.** A payload may be the live record object. Never write to it: take the id from the notice and make the
  change with an engine method.
- **Not yet complete.** The aim is that every write is covered by a notice, and a conformance suite checks the
  catalogue of cases it knows. Some writes are still not announced (parts of exit propagation, some court and venue
  changes). Where missing a change would be wrong, re-read what you hold after a mutation, or keep the whole record.

## Batches: all, some, or none

In an `executionQueue`, what is delivered follows what was kept:

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, topicConstants, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });
assert.ok(drawId);

let deliveries = 0;
globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => (deliveries += 1) } });

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const batch = [
  { method: 'setMatchUpStatus', params: { drawId, matchUpId: 'm-1-1', outcome } },
  { method: 'addEventEntries', params: { eventId: 'no-such-event', participantIds: [] } },
];

// with rollback the refused batch is undone, and nothing it did is announced
const rolledBack = tournamentEngine.executionQueue(batch, true);
assert.equal(rolledBack.error?.code, 'ERR_NOT_FOUND_EVENT');
assert.equal(deliveries, 0);

// without rollback the first directive stands, and is announced
const partial = tournamentEngine.executionQueue(batch);
assert.equal(partial.error?.code, 'ERR_NOT_FOUND_EVENT');
assert.equal(deliveries, 1);

globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
```

A server that runs queues without rollback and saves only whole successes must therefore drop the notices of a refused
queue: they describe changes it is about to discard. Act on notices (broadcast, audit, evict) only after the save.

To gather several calls into one delivery, pass `delayNotify: true` to each call you want held. Their notices go out
with the next call that does not carry it:

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, topicConstants, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }], setState: true });
assert.ok(drawId);

const deliveries: number[] = [];
globalState.setSubscriptions({
  subscriptions: { [topicConstants.MODIFY_MATCHUP]: (notices: unknown[]) => deliveries.push(notices.length) },
});

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
// delayNotify is read by the engine for any method; it is not among the method's own typed params
const held = { drawId, matchUpId: 'm-1-1', outcome, delayNotify: true };
tournamentEngine.setMatchUpStatus(held);
assert.deepEqual(deliveries, []); // held

tournamentEngine.setMatchUpStatus({ drawId, matchUpId: 'm-1-2', outcome });
// one delivery for both calls: the two semifinals, and the final they feed, announced once
assert.deepEqual(deliveries, [3]);

globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
```

## Route by the envelope

A `MODIFY_MATCHUP` notice carries `tournamentId`, `eventId`, `drawId` and `structureId` beside the `matchUp`. That is
enough to decide where a change goes (which socket room, which cache key, which rows of a read model) without looking
the matchUp up. A common shape is to collect what is now out of date, and deal with it afterwards:

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, topicConstants, tournamentEngine } from 'competition-factory';

const {
  drawIds: [firstDrawId, secondDrawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    { drawSize: 4, idPrefix: 'a' },
    { drawSize: 4, idPrefix: 'b' },
  ],
  setState: true,
});
assert.ok(firstDrawId && secondDrawId);

type MatchUpNotice = { tournamentId: string; eventId: string; drawId: string; matchUp: { matchUpId: string } };
const staleDraws = new Set<string>();
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MODIFY_MATCHUP]: (notices: MatchUpNotice[]) =>
      notices.forEach((notice) => staleDraws.add(`${notice.tournamentId}:${notice.drawId}`)),
  },
});

const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
tournamentEngine.setMatchUpStatus({ drawId: secondDrawId, matchUpId: 'b-1-1', outcome });

// only the second draw is out of date
const { tournamentId } = tournamentEngine.getTournament().tournamentRecord ?? {};
assert.deepEqual([...staleDraws], [`${tournamentId}:${secondDrawId}`]);

globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
```

## Topics

All are in `topicConstants`.

| About              | Topics                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MatchUps           | `ADD_MATCHUPS`, `MODIFY_MATCHUP`, `DELETED_MATCHUP_IDS`, `UPDATE_INCONTEXT_MATCHUP`                                                                                           |
| Draws              | `ADD_DRAW_DEFINITION`, `MODIFY_DRAW_DEFINITION`, `DELETED_DRAW_IDS`, `MODIFY_POSITION_ASSIGNMENTS`, `MODIFY_SEED_ASSIGNMENTS`, `MODIFY_DRAW_ENTRIES`                          |
| Events             | `ADD_EVENT`, `MODIFY_EVENT`, `DELETE_EVENT`, `MODIFY_EVENT_ENTRIES`                                                                                                           |
| Participants       | `ADD_PARTICIPANTS`, `MODIFY_PARTICIPANTS`, `DELETE_PARTICIPANTS`, `ADD_SCALE_ITEMS`                                                                                           |
| Venues, scheduling | `ADD_VENUE`, `MODIFY_VENUE`, `DELETE_VENUE`, `MODIFY_SCHEDULING_PROFILE`                                                                                                      |
| The tournament     | `MODIFY_TOURNAMENT_DETAIL`                                                                                                                                                    |
| Publishing         | `PUBLISH_EVENT`, `PUBLISH_EVENT_SEEDING`, `PUBLISH_ORDER_OF_PLAY`, `PUBLISH_PARTICIPANTS`, `PUBLISH_TOURNAMENT_INFO`, each with its `UNPUBLISH_…`, and `UNPUBLISH_TOURNAMENT` |
| Everything         | `MUTATIONS` (the methods and params that were run), `AUDIT`, `DATA_ISSUE`                                                                                                     |

Three are worth knowing apart from the rest:

- **`UPDATE_INCONTEXT_MATCHUP`** carries each written matchUp in context: with its sides' participants, round name
  and schedule, ready to display. Building that costs a hydration, so it is built only while the topic is subscribed.
  Subscribe to it where the matchUp is going straight to a screen or a public site; otherwise take ids from
  `MODIFY_MATCHUP`.
- **`PUBLISH_EVENT`** carries the event's public data as it was published, which is what a public site stores.
- **`MUTATIONS`** carries the methods and params of the call, not what they changed. It is the topic to replicate
  from: another holder of the same record that runs the same directives arrives at the same record. Make the changes
  through `executionQueue` if you replicate from it: a queue is announced as the `{ method, params }` list it was sent,
  which can be stored and sent on, while a method called directly is not announced in that form.

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, tools, topicConstants, tournamentEngine } from 'competition-factory';

const {
  tournamentRecord,
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }] });
assert.ok(drawId);
const replica = tools.makeDeepCopy(tournamentRecord);

type Directive = { method: string; params?: Record<string, unknown> };
const log: Directive[] = [];
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MUTATIONS]: (notices: { directives: Directive[] }[]) =>
      notices.forEach((notice) => log.push(...tools.makeDeepCopy(notice.directives))),
  },
});

tournamentEngine.setState(tournamentRecord);
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const batch = [{ method: 'setMatchUpStatus', params: { drawId, matchUpId: 'm-1-1', outcome } }];
assert.ok(tournamentEngine.executionQueue(batch, true).success);
// a queue is logged as it was sent
assert.deepEqual(log, batch);
globalState.setSubscriptions({ subscriptions: { [topicConstants.MUTATIONS]: () => undefined } });

// the replica runs what was logged, and holds the same result
tournamentEngine.setState(replica);
assert.ok(tournamentEngine.executionQueue(log, true).success);
const final = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpIds: ['m-2-1'] } }).matchUps?.[0];
assert.equal(final?.sides?.filter((side) => side.participantId).length, 1);
```

## On a server

Under an async state provider, subscriptions belong to a request's state. Set them inside the request's scope, or once
for every request with `globalState.setGlobalSubscriptions`. The [hosting-on-a-server](../hosting-on-a-server/SKILL.md)
skill has the request pattern; the [projections](../projections/SKILL.md) skill builds a read model from notices.

## Further reading

- [Subscriptions](https://courthive.github.io/competition-factory/docs/engines/subscriptions): every topic, the
  payloads, the completeness guarantee and how to audit a subscriber for writes
- [Mutation engines: the transaction pattern](https://courthive.github.io/competition-factory/docs/engines/mutation-engines)
- [Hosting on a server: notices and fan-out](https://courthive.github.io/competition-factory/docs/engines/hosting-on-a-server)
