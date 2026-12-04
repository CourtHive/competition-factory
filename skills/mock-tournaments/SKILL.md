---
name: mock-tournaments
description: Generate complete, valid competition-factory tournament records for tests, demos and bug reproductions with mocksEngine.generateTournamentRecord — participants, events, draws of any type, TEAM events, venues, scored or partly scored matchUps, and deterministic seeds. Use when you need tournament data to exercise factory methods, write a test, or reproduce a reported defect from a profile instead of a database dump.
---

# Generating test tournaments with mocksEngine

`mocksEngine.generateTournamentRecord(profile)` builds a whole tournament record from a compact profile. The record is
plain JSON in the CODES data model and passes the same validation as a record built by hand, so it is the fastest way
to set up any other factory call.

## Rules that save time

- Import by name from the package root: `import { mocksEngine, tournamentEngine } from 'competition-factory'`.
- Pass `setState: true` to load the generated record into `tournamentEngine` in the same call.
- Engine methods do not throw. A refusal is returned as `{ error }`, so check `result.error` (or `result.success`).
- The generator refuses an unknown key with `INVALID_VALUES`; there is no silently ignored option.
- Pass `nonRandom: <seed>` when the test asserts on names, positions or scores: the same seed gives the same record.
- Every method resolves its own context from ids (`drawId`, `eventId`, `matchUpId`). Never pass a resolved object.

## A draw, loaded and queried

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
  eventIds: [eventId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 16 }], // SINGLES, SINGLE_ELIMINATION, 16 entered participants
  setState: true,
});

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps();
assert.equal(matchUps.length, 15);
assert.ok(matchUps.every((matchUp) => matchUp.drawId === drawId));

const { event } = tournamentEngine.getEvent({ eventId });
assert.equal(event?.entries?.length, 16);
```

`allTournamentMatchUps({ inContext: true })` returns hydrated matchUps: participant objects on each side, event, draw
and round names, schedule details. Ask for context only when you need it; it costs more.

## Draw types, event types, seeds and formats

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const { drawIds, eventIds } = mocksEngine.generateTournamentRecord({
  participantsProfile: { participantsCount: 64 },
  drawProfiles: [
    { drawSize: 32, drawType: 'FEED_IN_CHAMPIONSHIP', seedsCount: 8 },
    { drawSize: 8, drawType: 'ROUND_ROBIN' },
    { drawSize: 16, eventType: 'DOUBLES', matchUpFormat: 'SET3-S:6/TB7-F:TB10' },
  ],
  setState: true,
});
assert.equal(drawIds.length, 3); // one event per draw profile
assert.equal(eventIds.length, 3);

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { drawIds: [drawIds[2]] },
});
assert.ok(matchUps.every((matchUp) => matchUp.matchUpType === 'DOUBLES'));
```

Use `eventProfiles` instead of `drawProfiles` when one event needs several draws, a qualifying stage or event-level
attributes; see [Tournament Generation](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-tournament-generation).

## Scored matchUps

Complete everything, a number of matchUps, or exactly the ones a test needs:

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 8,
      idPrefix: 'm', // matchUpIds become m-1-1, m-1-2 … (round-position): readable in failures
      outcomes: [
        { roundNumber: 1, roundPosition: 1, scoreString: '6-4 6-2', winningSide: 1 },
        { roundNumber: 1, roundPosition: 2, matchUpStatus: 'WALKOVER', winningSide: 2 },
      ],
    },
    { drawSize: 4, completeAllMatchUps: true, randomWinningSide: true },
  ],
  setState: true,
});

const { completedMatchUps = [] } = tournamentEngine.tournamentMatchUps();
assert.equal(completedMatchUps.length, 2 + 3);

const { matchUp } = tournamentEngine.findMatchUp({ matchUpId: 'm-1-2', inContext: true });
assert.equal(matchUp?.matchUpStatus, 'WALKOVER');
assert.equal(matchUp?.winningSide, 2);
```

`completionGoal: 10` on a draw profile completes the first ten matchUps; `matchUpStatusProfile` (generation-wide or on a
draw profile) mixes in retirements, walkovers and defaults by percentage.

## Single outcomes for direct scoring

`mocksEngine.generateOutcome` makes a valid outcome for a format; `generateOutcomeFromScoreString` turns a score
string into one. Both return `{ outcome }` ready for `setMatchUpStatus`:

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 4 }], setState: true });
const { matchUps = [] } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { roundNumbers: [1] } });

const { outcome } = mocksEngine.generateOutcomeFromScoreString({
  matchUpFormat: 'SET3-S:6/TB7',
  scoreString: '6-3 3-6 7-6(4)',
  winningSide: 1,
});
const result = tournamentEngine.setMatchUpStatus({ matchUpId: matchUps[0].matchUpId, drawId, outcome });
assert.ok(result.success);

const { outcome: random } = mocksEngine.generateOutcome({ matchUpFormat: 'SET3-S:6/TB7', winningSide: 2 });
assert.equal(random.winningSide, 2);
```

## TEAM events

A TEAM draw profile takes a `tieFormat` object (collections, their values and the win criteria). Named formats live in
the companion `@courthive/competition-catalogue` package (`resolveTieFormat(name)`); the factory takes the object.

```ts
import assert from 'node:assert/strict';
import { mocksEngine, tournamentEngine } from 'competition-factory';

mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 4,
      eventType: 'TEAM',
      tieFormat: {
        winCriteria: { valueGoal: 2 },
        collectionDefinitions: [
          {
            collectionName: 'Singles',
            matchUpType: 'SINGLES',
            matchUpCount: 2,
            matchUpValue: 1,
            matchUpFormat: 'SET3-S:6/TB7',
          },
          {
            collectionName: 'Doubles',
            matchUpType: 'DOUBLES',
            matchUpCount: 1,
            matchUpValue: 1,
            matchUpFormat: 'SET3-S:6/TB7',
          },
        ],
      },
    },
  ],
  setState: true,
});

const { matchUps = [] } = tournamentEngine.allTournamentMatchUps();
const duals = matchUps.filter((matchUp) => matchUp.matchUpType === 'TEAM');
assert.equal(duals.length, 3);
assert.ok(duals.every((dual) => dual.tieMatchUps?.length === 3)); // each dual holds its lines
```

## Venues, dates and determinism

```ts
import assert from 'node:assert/strict';
import { mocksEngine } from 'competition-factory';

const profile = {
  startDate: '2026-06-01',
  endDate: '2026-06-07',
  drawProfiles: [{ drawSize: 16 }],
  venueProfiles: [{ venueName: 'Central', courtsCount: 6 }],
  nonRandom: 42,
};
const first = mocksEngine.generateTournamentRecord(profile);
const second = mocksEngine.generateTournamentRecord(profile);

assert.equal(first.venueIds.length, 1);
assert.equal(first.tournamentRecord.venues?.[0]?.courts?.length, 6);
assert.deepEqual(
  first.tournamentRecord.participants?.map((participant) => participant.participantName),
  second.tournamentRecord.participants?.map((participant) => participant.participantName),
);

const refused = mocksEngine.generateTournamentRecord({ tournamentAttributes: { localTimeZone: 'NOT_A_ZONE' } });
assert.ok(refused.error); // INVALID_TIME_ZONE: a refused profile returns no record
```

## Further reading

- [mocksEngine overview](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-overview)
- [Tournament generation options](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-tournament-generation)
- [Participant generation](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-participants)
- [Outcome generation](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-outcomes)
- [Testing patterns](https://courthive.github.io/competition-factory/docs/testing/mocks-engine-patterns)
