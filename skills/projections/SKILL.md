---
name: projections
description: Build a read model from competition-factory tournament records - flat rows for SQL, search and cross-tournament queries. Covers readModel.cast for a whole record, the readModel row builders (matchUpRowSet, drawRow, eventRow, tournamentRow, entryRows and the rest) for one draw at a time, deciding what to re-project from notices, publishing visibility as a read-time gate, and applying rows idempotently and in order through an outbox so a consumer never opens a record. Describes the split CourtHive uses between competition-factory-server, which produces rows, and courthive-query, which applies and serves them. Use when adding search, a "my matches" page, rankings input, analytics, or any read that spans more than one tournament.
---

# Projections: a read model from the record

A tournament record is the right shape to change and the wrong shape to search. "Every match this person plays this
month" or "every tournament with an under-14 event near here" means opening every record. A **projection** is the
answer: flat rows, derived from the records, in tables a database can index and join. The record stays the truth; the
rows are a copy that can always be rebuilt from it.

The factory provides the flattening, as the `readModel` namespace, so every producer emits the same rows.

## A whole record: `cast`

`readModel.cast` projects one tournament record into rows, keyed by logical table name. It is pure: no engine state,
no I/O.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, readModel } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({
  tournamentName: 'Club Open',
  drawProfiles: [{ drawSize: 4, idPrefix: 'm' }],
});

const { rows } = readModel.cast({ tournamentRecord });
assert.ok(rows);

// one row per tournament, event and draw; one per matchUp; one per competitor on each side
assert.equal(rows.tournaments.length, 1);
assert.equal(rows.tournaments[0]?.tournament_name, 'Club Open');
assert.equal(rows.events.length, 1);
assert.equal(rows.draws.length, 1);
assert.equal(rows.match_ups.length, 3);
assert.equal(rows.entries.length, 4);

// a matchUp row is flat: ids to join on, the round by name, where its winner goes
const semifinal = rows.match_ups.find((row) => row.match_up_id === 'm-1-1');
assert.equal(semifinal?.round_name, 'Semifinal');
assert.equal(semifinal?.winner_match_up_id, 'm-2-1');
assert.equal(semifinal?.match_up_status, 'TO_BE_PLAYED');
```

The tables are listed in `readModel.READ_MODEL_TABLES` and their columns in `readModel.READ_MODEL_COLUMNS`:
`tournaments`, `tournament_discovery`, `events`, `draws`, `structures`, `seeds`, `entries`, `match_ups`,
`match_up_competitors`, `venues`, `courts`, `tournament_venues`, `order_of_play`, `scheduling_profile`,
`participant_publish` and `public_participants`. Generate your schema, or check it, from the column list, so a new
column in the factory is a failed check and not a silently missing field.

Use `cast` to fill a read model the first time, to rebuild one, and to repair one.

## One draw at a time: the row builders

Re-casting a whole record for every score is the cost a projection exists to avoid. `cast` is built from row builders
that are exported too, so a producer can re-project only what a mutation touched and still emit rows identical to a
full cast:

1. Collect what changed from the notices the mutation raised (see the [notifications](../notifications/SKILL.md)
   skill). `MODIFY_MATCHUP` carries the `drawId`.
2. After the queue has succeeded and the record is saved, flatten each changed draw once with
   `allDrawMatchUps({ drawId, inContext: true })`.
3. Turn each matchUp into rows with `readModel.matchUpRowSet`.
4. Upsert the rows by their key.

```ts
import assert from 'node:assert/strict';
import { globalState, mocksEngine, readModel, topicConstants, tournamentEngine } from 'competition-factory';

const {
  tournamentRecord,
  drawIds: [firstDrawId, secondDrawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    { drawSize: 4, idPrefix: 'a' },
    { drawSize: 4, idPrefix: 'b' },
  ],
});
assert.ok(firstDrawId && secondDrawId);
const { tournamentId } = tournamentRecord;

// the read model, filled once from a full cast
type MatchUpRow = ReturnType<typeof readModel.matchUpRowSet>['matchUpRows'][number];
const matchUpTable = new Map<string, MatchUpRow>();
for (const row of readModel.cast({ tournamentRecord }).rows?.match_ups ?? []) {
  matchUpTable.set(row.match_up_id, row);
}
assert.equal(matchUpTable.size, 6);

// a mutation, with the draws it touched collected from its notices
const staleDrawIds = new Set<string>();
globalState.setSubscriptions({
  subscriptions: {
    [topicConstants.MODIFY_MATCHUP]: (notices: { drawId: string }[]) =>
      notices.forEach((notice) => staleDrawIds.add(notice.drawId)),
  },
});
tournamentEngine.setState(tournamentRecord);
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-1 6-1', winningSide: 1 });
const batch = [{ method: 'setMatchUpStatus', params: { drawId: secondDrawId, matchUpId: 'b-1-1', outcome } }];
assert.ok(tournamentEngine.executionQueue(batch, true).success);
globalState.setSubscriptions({ subscriptions: { [topicConstants.MODIFY_MATCHUP]: () => undefined } });
assert.deepEqual([...staleDrawIds], [secondDrawId]);

// re-project only that draw
let upserts = 0;
for (const drawId of staleDrawIds) {
  const { matchUps = [] } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
  for (const matchUp of matchUps) {
    const context = { tournamentId, providerId: undefined, published: false, embargo: null };
    for (const row of readModel.matchUpRowSet(matchUp, context).matchUpRows) {
      matchUpTable.set(row.match_up_id, row);
      upserts += 1;
    }
  }
}
assert.equal(upserts, 3); // one draw's matchUps, not the tournament's
assert.equal(matchUpTable.get('b-1-1')?.winning_side, 1);
assert.equal(matchUpTable.get('b-1-1')?.score_string, '6-1 6-1');

// the table now holds what a full cast of the changed record would
const recast = readModel.cast({ tournamentRecord: tournamentEngine.getTournament().tournamentRecord }).rows;
for (const row of recast?.match_ups ?? []) {
  assert.equal(matchUpTable.get(row.match_up_id)?.match_up_status, row.match_up_status);
  assert.equal(matchUpTable.get(row.match_up_id)?.score_string, row.score_string);
}
```

The other builders follow the same pattern for their own tables: `tournamentRow`, `eventRow`, `drawRow`,
`structureRow`, `seedRow`, `entryRows`, `venueRow`, `courtRow`, `orderOfPlayRow`, `schedulingProfileRows`. For a
result alone there is `matchUpResultRow`, a narrow row with just the status, score and winner, for the update that
happens most.

## Publishing is a gate at read time

Project **every** matchUp, published or not, and carry the publishing decision on the row: `published` (the intent,
resolved through the structure, stage and draw) and `embargo` (when it becomes visible). A public read then filters:

```text
WHERE published AND (embargo IS NULL OR embargo <= now())
```

Do not leave unpublished rows out of the projection, and do not store "visible" as a fact. An embargo passes without
any mutation happening, and a stored boolean would be wrong from that moment. `readModel.resolveMatchUpPublishState`
and `readModel.isEventPublished` resolve the intent the same way the factory's own queries do.

## Between the producer and the consumer: an outbox

Keep the two halves apart:

- The **producer** has the record and the factory. It turns a mutation into rows.
- The **consumer** has the read tables and no factory. It applies rows and answers queries with SQL.

Join them with an outbox: a queue table the producer appends to, in the same transaction as the save, and the consumer
drains. Each entry is a row ready to apply (`upsert`, `update` or `delete`, a logical table, a key, the row), with a
sequence number. That gives the properties a read model needs:

- **Nothing is lost.** The entry commits with the record or not at all.
- **Replays are safe.** Applying an upsert twice leaves the same row, so a consumer that restarts re-applies from its
  last recorded position.
- **Order is kept.** The consumer applies in sequence order, and waits at a gap until it knows no open transaction can
  still fill it.
- **A rebuild is the same mechanism.** A full `cast` goes through the queue as a span: remove the tournament's rows,
  apply the span, commit, as one step.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, readModel } from 'competition-factory';

const { tournamentRecord } = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4, idPrefix: 'm' }] });
const matchUpRows = readModel.cast({ tournamentRecord }).rows?.match_ups ?? [];

// the producer's side: entries ready to apply, in sequence
type Entry = { seq: number; op: 'upsert' | 'delete'; table: string; key: string; row?: object };
const outbox: Entry[] = matchUpRows.map((row, index) => ({
  seq: index + 1,
  op: 'upsert',
  table: 'match_ups',
  key: row.match_up_id,
  row,
}));

// the consumer's side: no factory, just rows and a position
const table = new Map<string, object>();
let position = 0;
function drain(entries: Entry[]) {
  for (const entry of entries.filter((candidate) => candidate.seq > position).sort((a, b) => a.seq - b.seq)) {
    if (entry.op === 'upsert' && entry.row) table.set(entry.key, entry.row);
    if (entry.op === 'delete') table.delete(entry.key);
    position = entry.seq;
  }
}

drain(outbox);
assert.equal(table.size, 3);
assert.equal(position, 3);

// a replay changes nothing, even from the start
position = 0;
drain(outbox);
assert.equal(table.size, 3);

// a later entry is applied once, from the recorded position
drain([...outbox, { seq: 4, op: 'delete', table: 'match_ups', key: 'm-2-1' }]);
assert.equal(table.size, 2);
assert.equal(position, 4);
```

## How CourtHive does it

- **The producer is [competition-factory-server](https://github.com/CourtHive/competition-factory-server).** Its
  notice handlers record what a mutation touched; after the save, in the same transaction, it builds rows with the
  `readModel` builders and appends them to its outbox. Read
  [`src/modules/factory/projection/buildProjectionDeltas.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/projection/buildProjectionDeltas.ts)
  (a mutation to rows),
  [`src/modules/factory/projection/deltaBuffer.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/modules/factory/projection/deltaBuffer.ts)
  (what the notices collect) and
  [`src/storage/postgres/postgres-projection-outbox.storage.ts`](https://github.com/CourtHive/competition-factory-server/blob/main/src/storage/postgres/postgres-projection-outbox.storage.ts)
  (the outbox).
- **The consumer is courthive-query**, CourtHive's read-side service (not yet public). It drains the outbox in
  sequence, applies each row as one parameterized statement to its own tables, and serves search, a person's matches
  and a team's season as plain SQL joins. It never opens a tournament record and does not run the factory: it takes
  from the package only the column list, to check its schema against.

## Further reading

- [Query governor: cast and the readModel toolkit](https://courthive.github.io/competition-factory/docs/governors/query-governor)
- [Tournament discovery](https://courthive.github.io/competition-factory/docs/concepts/tournament-discovery)
- [Subscriptions](https://courthive.github.io/competition-factory/docs/engines/subscriptions)
- [Publishing governor](https://courthive.github.io/competition-factory/docs/governors/publishing-governor)
