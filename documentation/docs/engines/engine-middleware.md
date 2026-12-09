---
title: Engine Middleware
---

Engine middleware automatically resolves tournament structures from identifiers, eliminating the need to manually pass `event`, `drawDefinition`, and `tournamentRecord` objects. This significantly simplifies API calls and reduces boilerplate code.

**Benefits:**

- Automatic resolution of tournament structures from IDs
- Cleaner, more concise method calls
- Reduced parameter verbosity
- Automatic tournament selection in multi-tournament scenarios
- Type-safe resolution with error handling

---

## Automatic Structure Resolution

Middleware resolves complex objects from simple identifiers:

### Resolving Events from Draw IDs

```ts
import { tournamentEngine } from 'competition-factory';

tournamentEngine.setState(tournamentRecord);

// The drawId alone is enough: middleware finds the draw, its event and its tournament record
const { event, drawDefinition } = tournamentEngine.getEvent({ drawId });

// A mutation needs no event or drawDefinition either
tournamentEngine.addDrawDefinitionExtension({ drawId, extension: { name: 'note', value: 'reviewed' } });
```

### Finding a MatchUp by its ID

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

**API Reference:** [deleteDrawDefinitions](/docs/governors/event-governor#deletedrawdefinitions)

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

```ts
// findMatchUp searches the loaded tournament for the matchUpId; it returns the matchUp alone
const { matchUp } = tournamentEngine.findMatchUp({ matchUpId });

// With inContext, the matchUp carries its own tournamentId, eventId, drawId and structureId
const { matchUp: contextMatchUp } = tournamentEngine.findMatchUp({ matchUpId, inContext: true });
```

`findMatchUp` does this search itself. The middleware does not resolve a `matchUpId` (see
[Resolution Chain](#resolution-chain)).

---

## Multi-Competition Management

When multiple tournaments are loaded, middleware requires tournament identification:

### Explicit Tournament ID

```ts
import { competitionEngine } from 'competition-factory';

const tournament1 = { tournamentId: 'tournament-1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'tournament-2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'tournament-3', tournamentName: 'Three' };

// Load multiple tournaments
competitionEngine.setState([tournament1, tournament2, tournament3]);

// Specify which tournament for the operation
const { participants } = competitionEngine.getParticipants({
  tournamentId: 'tournament-1',
});
```

### Setting Active Tournament

Avoid repeating `tournamentId` by setting an active tournament:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
import { tournamentEngine, globalState } from 'competition-factory';

// Method 1: Via globalState
globalState.setTournamentId(tournamentId);

// Method 2: Via engine
tournamentEngine.setTournamentId(tournamentId);

// Now all operations use this tournament
const { participants } = tournamentEngine.getParticipants(); // Uses tournamentId
const { events } = tournamentEngine.getEvents(); // Uses tournamentId
```

### Single Tournament (No ID Required)

When only one tournament is in state, middleware automatically uses it:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

**API Reference:** [getEvents](/docs/governors/query-governor#getevents)

```ts
import { tournamentEngine } from 'competition-factory';

// Load single tournament
tournamentEngine.setState(tournamentRecord);

// No tournamentId needed
const { participants } = tournamentEngine.getParticipants();
const { events } = tournamentEngine.getEvents();
```

---

## Resolution Examples

### Event Operations

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

**API Reference:** [getEvents](/docs/governors/query-governor#getevents)

```ts
// Operation with eventId - middleware resolves event object
tournamentEngine.addEventExtension({
  eventId,
  extension: { name: 'metadata', value: { key: 'value' } },
});

// Middleware handles:
// 1. Find event from eventId
// 2. Add extension to event
// 3. Trigger notifications
```

### Draw Operations

```ts
// Operation with drawId - middleware resolves drawDefinition
tournamentEngine.automatedPositioning({
  drawId,
  structureId, // required - the structure to position
  seedingScaleName: 'WTN', // optional - scale name used to seed
});

// Middleware handles:
// 1. Find drawDefinition from drawId
// 2. Find event containing this draw
// Then the method performs automated positioning and the engine notifies subscribers
```

### MatchUp Operations

**API Reference:** [automatedPositioning](/docs/governors/draws-governor#automatedpositioning)

```ts
// A matchUp operation names its draw: middleware resolves the draw, event and record from drawId
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-2 6-2', winningSide: 1 });
tournamentEngine.setMatchUpStatus({ drawId, matchUpId, outcome });

// Middleware handles:
// 1. Find drawDefinition from drawId
// 2. Find event containing draw
// The method then finds the matchUp in the draw, updates it and propagates the result
```

Without `drawId`, `setMatchUpStatus({ matchUpId, outcome })` is refused with `MISSING_DRAW_DEFINITION`: the
middleware does not search for a `matchUpId`.

---

## Middleware Behavior

### Resolution Priority

When both `drawId` and `eventId` are provided, the draw is found by `drawId` and the `eventId` must name that draw's
own event:

**API Reference:** [setMatchUpStatus](/docs/governors/matchup-governor#setmatchupstatus)

```ts
// Both drawId and eventId provided - they must agree
const { event: drawEvent } = tournamentEngine.getEvent({
  drawId,
  eventId, // the draw's own event
});
```

### Resolution Chain

Middleware resolves from three identifiers, each to its parents:

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

```text
drawId       → drawDefinition → event → tournamentRecord
eventId      → event → tournamentRecord
tournamentId → tournamentRecord
```

A `drawId` is also read from a passed `matchUp` object (`matchUp.drawId`). A `matchUpId` or `structureId` resolves
nothing by itself: methods that take one also take the `drawId`.

---

## Disabling Middleware

For debugging or special cases, middleware can be disabled:

### Per-Call Disable

```ts
// Bypass middleware for this call only
const result = tournamentEngine.getEvent({
  drawId,
  _middleware: false, // Middleware disabled
});
// result.error -> MISSING_EVENT (code ERR_MISSING_EVENT_ID): the middleware didn't resolve the event
```

### When to Disable

**Debugging scenarios:**

- Testing function behavior without middleware
- Verifying manual object passing
- Performance profiling middleware overhead

**Direct object passing:**

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

```ts
// Manually provide resolved objects
const { event, drawDefinition } = tournamentEngine.getEvent({ drawId });

const result = tournamentEngine.getEvent({
  event,
  drawDefinition,
  _middleware: false,
});
```

With `_middleware: false` the method works on exactly the objects passed. While deep copy is enabled (the default),
`getEvent` returns copies, so a mutation handed them changes the copies, not the records in state.

---

## Error Handling

Middleware provides clear error messages for resolution failures:

### Invalid IDs

```ts
const result = tournamentEngine.getEvent({ drawId: 'nonexistent-draw' });
// result.error -> MISSING_EVENT (code ERR_MISSING_EVENT_ID): a drawId found nowhere, given alone, resolves nothing
```

### Missing Tournament

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

```ts
const tournament1 = { tournamentId: 'tournament-1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'tournament-2', tournamentName: 'Two' };
competitionEngine.setState([tournament1, tournament2]);

// No tournamentId specified with multiple tournaments
const result = competitionEngine.getParticipants();
// result.error -> MISSING_TOURNAMENT_RECORD (code ERR_MISSING_TOURNAMENT): ambiguous which tournament to use
```

### Conflicting IDs

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
// Providing conflicting identifiers: another event's eventId beside the drawId
const result = tournamentEngine.getEvent({
  drawId,
  eventId: tournamentRecord.events[1].eventId, // Different event
});
// result.error -> INVALID_VALUES: the eventId does not name the draw's own event
```

---

## Performance Considerations

### Middleware Overhead

Middleware adds minimal overhead (~1ms per call):

**API Reference:** [getEvent](/docs/governors/query-governor#getevent)

```ts
// Without middleware (direct object access)
const time1 = performance.now();
tournamentEngine.getEvent({ event, drawDefinition, _middleware: false });
const time2 = performance.now();
// ~0.1ms

// With middleware (ID resolution)
const time3 = performance.now();
tournamentEngine.getEvent({ drawId });
const time4 = performance.now();
// ~1.1ms (includes resolution time)
```

### Optimization Tips

**Use specific IDs when available:**

```ts
// ❌ Less efficient - more resolution steps
tournamentEngine.findMatchUp({ matchUpId }); // Searches every draw

// ✅ More efficient - direct access
tournamentEngine.findMatchUp({
  matchUpId,
  eventId,
  drawId, // Helps narrow down search
  structureId, // Even more specific
});
```

---

## Best Practices

1. **Use middleware by default** - It handles complexity automatically
2. **Set active tournament early** - Avoid repeating tournamentId
3. **Pass specific IDs** - More specific = faster resolution
4. **Cache for bulk ops** - Resolve once, reuse objects
5. **Handle errors** - Middleware errors indicate data integrity issues
6. **Disable only when needed** - For debugging, not production

---
