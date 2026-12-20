---
title: Engine Methods
---

## Typed asynchronous engines

The public `asyncEngine`, `tournamentEngineAsync` and `competitionEngineAsync` exports expose
`AsyncFactoryEngine`. Registered governor methods, including read-only queries, return Promises.
Their argument and result types reuse the generated method signatures. An unresolved signature
returns `Promise<unknown>` rather than `any`, so a missing `await` remains visible to type-aware linting.

```ts
import { tournamentEngineAsync } from 'competition-factory';

// Setup and state snapshots are synchronous.
tournamentEngineAsync.setState(tournamentRecord);
const snapshot = tournamentEngineAsync.getState();

// Governor queries and mutations must be awaited.
const { events } = await tournamentEngineAsync.getEvents();
const result = await tournamentEngineAsync.setTournamentName({ tournamentName: 'Championship' });
```

Enable `@typescript-eslint/no-floating-promises` with type information in the consuming application's
ESLint configuration. TypeScript permits an ignored Promise by itself; the lint rule detects dropped
calls. Reading a result property before awaiting is a TypeScript error. Explicit `void` remains the
consumer's opt-out from the lint rule; it does not wait for completion.

`importMethods`, `setState`, `getState`, `getTournament`, configuration methods, `inspect` and event-bus
registration remain synchronous. `waitFor` already returns a Promise. State setters and configuration
setters retain their engine chaining behavior. `execute` and `executionQueue` return Promises; dynamic
`execute` results are `unknown` and should be narrowed before use.

For a custom governor assembly, configure the async state provider and create the engine inside its
request context, as in [Custom Engines](./custom-engines.md). Handle initialization refusal before
importing methods:

<!-- docs-fences:partial — runs only under the application's async state provider -->

```ts
import { asyncEngine, governors } from 'competition-factory';

const engine = asyncEngine();
if (!('importMethods' in engine)) {
  throw new Error('Async engine initialization failed', { cause: engine.error });
}
engine.importMethods(governors, true, 1);
const result = await engine.getEvents();
```

Register custom methods as before; dispatch names without generated signatures through
`await engine.execute({ method: 'customMethod', params })` and narrow the returned value.
The internal dynamic assemblies keep their implementation types; applications should use the root
package exports to receive the public async contract.

Use `await engine.dryRun(directives)` or `await engine.explain(method, params)` within the async provider's request scope. Previews return immediately for synchronous directives and settle after the last awaited directive when an imported method returns a Promise. For async queries and builders, use the awaited governor methods and `executionQueue`. [Preview behavior](./dry-run-explain.md)

## importMethods

Imports custom methods into the engine, making them available through the engine's invoke pattern with middleware, subscriptions, and logging support.

**Purpose:** Extend engine functionality with custom methods while leveraging the engine's built-in features like parameter middleware, result processing, subscriptions, logging, and error handling.

**When to Use:**

- Adding custom business logic to the engine
- Extending engine capabilities for specific use cases
- Integrating third-party functionality
- Creating reusable method collections
- Building domain-specific engines (see [Custom Engines](/docs/engines/custom-engines))

**Parameters:**

```ts
methods: {
  [key: string]: Function | object;  // Method name as key; an object is a collection, imported only when traversed
};
traverse?: boolean | string[];  // Traverse nested objects (true/false or array of keys)
maxDepth?: number;              // Maximum traversal depth (default: unlimited)
global?: boolean;               // Make methods globally available across all engines
```

**Returns:**

```ts
{
  success: true;
  [engineMember: string]: any; // the engine's own members, spread into the result
}
```

**Examples:**

<!-- doc-methods:ignore — a method the reader imported with importMethods -->

```ts
// Import simple methods
engine.importMethods({
  customValidation: (params) => {
    // Custom validation logic
    return { success: true, isValid: params.data !== undefined };
  },
  customCalculation: (params) => {
    return { result: params.a + params.b };
  },
});

// Use imported methods like any engine method
const result = engine.customValidation({ data: { value: 1 } });

// Import nested method collections
engine.importMethods(
  {
    reporting: {
      generateReport: (params) => ({ success: true }),
      exportData: (params) => ({ success: true }),
    },
  },
  true, // traverse: true to import nested methods
);

// Import globally (available to all engine instances)
engine.importMethods(
  {
    sharedUtility: (params) => ({ success: true }),
  },
  false,
  undefined,
  true, // global: true
);
```

**Notes:**

- Imported methods have access to engine middleware and subscriptions
- Methods can return standard `{ success, error, ...data }` result objects
- Traverse option allows importing nested method collections. Every method is imported under its own key: a
  non-function value is never a method (there is no `{ method, description }` metadata form), only a collection to
  traverse
- Global methods are shared across all engine instances (sync and async)
- Imported methods appear in engine method lists
- See [Custom Engines](/docs/engines/custom-engines) for building specialized engines
- Methods can use engine's devContext for conditional logging

**Advanced Usage:**

<!-- doc-methods:ignore — a method the reader imported with importMethods -->

```ts
import { syncEngine } from 'competition-factory';

// Add domain-specific methods to an engine
syncEngine.importMethods(
  {
    tennis: {
      calculateUTR: (params) => ({ success: true, utr: 0 }),
      validateScore: (params) => ({ success: true }),
      computeRankingPoints: (params) => ({ success: true }),
    },
  },
  true,
);

// Enable logging for custom methods
syncEngine.devContext({
  params: ['calculateUTR'],
  result: ['calculateUTR'],
});

// Use custom methods
const { utr } = syncEngine.calculateUTR({ matchHistory: [] });
```

---

## getTournament

Returns a deep copy of a specific tournament record from engine state (while deep copy is enabled, the default).

**Purpose:** Retrieve a tournament record without modifying the internal engine state. While deep copy is enabled the returned copy is safe to modify without affecting the engine's internal state.

**When to Use:**

- When you need to inspect tournament data
- When you want to export a tournament for storage
- When you need a snapshot of tournament state at a specific point

**Parameters:**

```ts
{
  tournamentId?: string;       // Optional - specific tournament ID (defaults to current active tournament)
  convertExtensions?: boolean; // Optional - replace `extensions` with `_<name>: value` attributes
  removeExtensions?: boolean;  // Optional - strip all extensions from the copy
  readOnly?: boolean;          // Optional - the record the engine holds, without a copy (see below)
}
```

**Returns:**

```ts
{
  tournamentRecord?: object;   // Tournament record object (undefined if tournamentId not found)
}
```

**Example:**

```ts
// Get the currently active tournament
const { tournamentRecord: active } = engine.getTournament();

// Get a specific tournament by ID
const { tournamentRecord: byId } = engine.getTournament({
  tournamentId: active.tournamentId,
});

// Get tournament without extensions (useful for storage/transmission)
const { tournamentRecord: withoutExtensions } = engine.getTournament({
  removeExtensions: true,
});
```

**Notes:**

- Returns `{}` if no tournamentId is provided and no tournament is active
- The returned object is a deep copy only while deep copy is enabled. With `setDeepCopy(false)` (or `setState(records, false)`) it is the live record held in state, and modifying it modifies engine state (`convertExtensions` / `removeExtensions` then have no effect)
- Use `removeExtensions: true` when serializing for storage to reduce size

### Reading without a copy: `readOnly`

A deep copy of a whole tournament is the most expensive thing a read does: on a tournament of a few hundred matchUps
it costs milliseconds, and a client that reads the record to look up one value pays it every time. With
`readOnly: true` the engine hands back **the record it holds**, with no copy:

```ts
const { tournamentRecord } = engine.getTournament({ readOnly: true });
const venues = tournamentRecord?.venues ?? []; // read, never write
```

- **Never write into it.** It is engine state: a write would change the record behind the notifications, the caches,
  persistence and any server. Copy first (`makeDeepCopy`) if you need an object to change.
- **It is live.** It shows later mutations, so read what you need when you need it, and do not keep it as a snapshot.
- `convertExtensions` and `removeExtensions` transform the record, so with either of them the record is copied as
  without `readOnly`.
- Type it as `ReadonlyTournament` (exported, a deeply read-only `Tournament`) so the compiler refuses writes in your
  own code.
- **The guard.** With the `readOnlyGuard` dev context, a `readOnly` read returns a view that throws on any write at
  any depth (a set, a delete, a push, an in-place sort), while reads pass through. Turn it on in development and
  tests to prove that your readers only read; leave it off in production, where the record comes back as it is:

```ts
engine.devContext({ readOnlyGuard: true });
const { tournamentRecord } = engine.getTournament({ readOnly: true });
try {
  tournamentRecord.tournamentName = 'x';
} catch (error) {
  console.log(error.message); // read-only engine state: cannot set 'tournamentName'; copy it first (makeDeepCopy)
}
engine.devContext(false);
```

Copying stays the default. `readOnly` is the step toward records that are never edited in place, planned for 9.0.0,
where a read can share the record safely by construction.

---

## getState

Returns all tournament records currently loaded in engine state along with the active tournament ID.

**Purpose:** Get a complete snapshot of the engine's current state, including all loaded tournaments and which one is currently active.

**When to Use:**

- When managing multiple tournaments simultaneously
- When you need to save/restore the complete engine state
- When debugging to see all loaded tournaments
- Before clearing state to create a backup

**Parameters:**

```ts
{
  convertExtensions?: boolean; // Optional - replace `extensions` with `_<name>: value` attributes
  removeExtensions?: boolean;  // Optional - strip all extensions from copies
  readOnly?: boolean;          // Optional - the records the engine holds, without copies (as getTournament)
}
```

**Returns:**

```ts
{
  tournamentId?: string;              // Currently active tournament ID (undefined if none set)
  tournamentRecords: {                // Object containing all loaded tournaments
    [tournamentId: string]: object;  // Keyed by tournament ID
  };
}
```

**Example:**

```ts
const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'id3', tournamentName: 'Three' };

// Load multiple tournaments
engine.setState([tournament1, tournament2, tournament3]);

// Get complete state
const { tournamentId, tournamentRecords } = engine.getState();

console.log(tournamentId); // undefined: with several records loaded, none is active until setTournamentId
console.log(Object.keys(tournamentRecords)); // ['id1', 'id2', 'id3']

// Get state without extensions for serialization
const state = engine.getState({ removeExtensions: true });
const serialized = JSON.stringify(state); // e.g. for localStorage.setItem('engineState', serialized)
```

**Notes:**

- Returns deep copies of all tournament records while deep copy is enabled; with `setDeepCopy(false)` it returns the live records, and `convertExtensions` / `removeExtensions` have no effect
- With `readOnly: true` it returns the records the engine holds, without copies, under the same rules and guard as [`getTournament`'s `readOnly`](#reading-without-a-copy-readonly)
- Useful for implementing undo/redo functionality
- See [Global State](/docs/engines/global-state) for more on multi-tournament management

---

## reset

Clears all tournament records from engine state and resets the active tournament ID.

**Purpose:** Completely clear the engine state, removing all loaded tournaments. This is a destructive operation that cannot be undone.

**When to Use:**

- Starting fresh with new tournament data
- Cleaning up after tests
- Freeing memory after tournament processing is complete
- Before loading a completely different set of tournaments

**Parameters:** None

**Returns:**

```ts
{
  success: boolean;            // set on the engine object, which is what is returned
  error?: ErrorType;
  [engineMember: string]: any; // the engine itself (so calls chain)
}
```

**Example:**

```ts
// Load a tournament
engine.setState(tournamentRecord);

// Process tournament...

// Clear all data when done
engine.reset();

// Engine state is now empty
const { tournamentRecords } = engine.getState();
console.log(tournamentRecords); // {}
```

**Notes:**

- This operation cannot be undone
- All tournament records are removed from memory
- Consider using `getState()` to backup data before calling `reset()`
- After `reset()`, you must load tournaments again before using governor methods

---

## devContext

Sets the development context for controlling engine logging and debugging behavior.

**Purpose:** Enable detailed logging of engine operations for debugging and development. Control what gets logged (parameters, results, errors) on a global or per-method basis.

**When to Use:**

- Debugging engine behavior during development
- Tracking parameter values passed to methods
- Monitoring results from specific operations
- Identifying performance bottlenecks
- Understanding method execution flow

**Parameters:**

```ts
contextCriteria: boolean | {
  errors?: boolean | string[];   // Log errors for all methods or specific methods
  params?: boolean | string[];   // Log parameters for all methods or specific methods
  result?: boolean | string[];   // Log results for all methods or specific methods
  exclude?: string[];            // Exclude specific methods from logging
  [key: string]: any;            // Custom context properties
}
```

**Returns:**

```ts
{
  success: boolean;            // set on the engine object, which is what is returned
  error?: ErrorType;
  [engineMember: string]: any; // the engine itself (so calls chain)
}
```

**What gets printed.** Only an **object** context prints anything. `devContext(true)` prints nothing on its own: it
switches the engine into development behaviour — a method that throws is no longer caught and turned into an error
result, so the exception surfaces where it happened, and a few methods return extra diagnostics (for example
`generateFlightProfile` returns `splitEntries`). To log, pass an object; any truthy context also enables the
development behaviour.

**Cost.** A call's params are deep-copied before the method runs, so the log shows them as the caller passed them,
only when something will read the copy: a context that prints this method's params (`params`) or its errors
(`errors`), or an attached invoke observer. With logging off, or with `{ perf }` / `{ result }` only, no copy is taken.
The copy is most of the cost of a query handed a large hydrated array.

**Examples:**

```ts
// Development behaviour (thrown errors surface; extra diagnostics) — prints nothing by itself
engine.devContext(true);

// Log only errors, with the params each erring call was given
engine.devContext({ errors: true });

// Log params and results for specific methods
engine.devContext({
  params: ['addMatchUpScheduledTime', 'bulkScheduleTournamentMatchUps'],
  result: ['addMatchUpScheduledTime'],
  errors: true, // Log all errors
});

// Custom context for conditional logging
engine.devContext({
  WOWO: true, // Custom flag
  verbose: true,
});

// Disable all logging
engine.devContext(false);
```

**Notes:**

- Logging goes to console by default
- Can significantly impact performance when enabled
- Use `exclude` array to prevent logging for high-frequency methods
- Custom properties can be checked with `getDevContext(criteria)`
- See [Engine Logging](/docs/engines/engine-logging) for more details

---

## getDevContext

Returns the current development context, optionally checking if it matches specified criteria.

**Purpose:** Inspect the current dev context settings or conditionally check if specific context properties are set. Useful for conditional logging or debugging logic.

**When to Use:**

- Checking if dev mode is enabled before expensive logging operations
- Conditional behavior based on context flags
- Debugging to see what logging is currently enabled
- Verifying context matches expected state

**Parameters:**

```ts
contextCriteria?: {  // Optional - if provided, checks if all criteria match
  [key: string]: any;
}
```

**Returns:**

```ts
// If no criteria provided:
boolean | object; // Current devContext value

// If criteria provided:
boolean | object; // Returns devContext if all criteria match, otherwise false
```

**Examples:**

```ts
// Set some context
engine.devContext({ WOWO: true, debug: true });

// Get current context
const context = engine.getDevContext();
console.log(context); // { WOWO: true, debug: true }

// Check if specific criteria match
const matches = engine.getDevContext({ WOWO: true });
console.log(matches); // { WOWO: true, debug: true } - returns full context if match

const noMatch = engine.getDevContext({ FOO: true });
console.log(noMatch); // false - criteria don't match

// Use in conditional logic
if (engine.getDevContext({ verbose: true })) {
  // Only execute expensive logging when verbose mode is on
  console.log('Detailed state:', JSON.stringify(state, null, 2));
}
```

**Notes:**

- Returns `false` if context is not set or doesn't match criteria
- Returns the full devContext object if criteria match
- When no criteria provided, returns current devContext value (boolean or object)
- Useful for implementing conditional debugging behavior

---

## newTournamentRecord

Creates a new, empty tournament record, loads it into engine state, and sets it as the active tournament.

**Purpose:** Quickly create and load a new tournament with basic attributes. The tournament is automatically loaded and set as active, ready for adding events, participants, and other data.

**When to Use:**

- Starting a new tournament from scratch
- Creating a tournament programmatically
- Initializing a tournament before manual data entry
- Testing with fresh tournament instances

**Parameters:**

```ts
{
  tournamentName?: string;      // Tournament name (no default: left unset)
  startDate?: string;           // ISO date string (no default: left unset)
  endDate?: string;             // ISO date string (no default: left unset)
  tournamentId?: string;        // Custom ID (default: auto-generated UUID)
  [key: string]: any;           // Additional tournament attributes
}
```

**Returns:**

```ts
{
  success: true;
  tournamentId: string; // The new tournament's ID
}
```

**Example:**

```ts
// Create tournament with defaults
const result = engine.newTournamentRecord();
console.log(result.tournamentId); // Auto-generated UUID

// Create tournament with specific details
const detailed = engine.newTournamentRecord({
  tournamentName: 'Summer Open 2024',
  startDate: '2024-07-01',
  endDate: '2024-07-07',
  tournamentRank: 'INTERNATIONAL',
  indoorOutdoor: 'OUTDOOR',
});

// Tournament is now loaded and active
const { tournamentRecord } = engine.getTournament();
console.log(tournamentRecord.tournamentName); // 'Summer Open 2024'

// Add events and other data
engine.addEvent({
  event: {
    eventName: 'Singles',
    eventType: 'SINGLES',
  },
});
```

**Notes:**

- The new tournament is automatically loaded into engine state
- The new tournament becomes the active tournament (no need to call `setTournamentId`)
- Other loaded tournaments stay loaded: the record is added (as `setTournamentRecord` adds one) and made active, where
  `setState()` would replace them
- Returns error if tournament creation fails
- See `createTournamentRecord` in Tournament Governor for more creation options

---

## setState

See [Global State](/docs/engines/global-state#setstate)

```ts
setState(tournamentRecords: any, deepCopyOption?: boolean, deepCopyAttributes?: object): any;
```

---

## setTournamentId

Sets the active tournament ID, making that tournament the target for all subsequent engine operations.

**Purpose:** Switch between multiple loaded tournaments. When you have multiple tournament records loaded in engine state, this method specifies which one engine methods will operate on.

**When to Use:**

- Managing multiple tournaments simultaneously
- Switching context between tournaments
- After loading multiple tournaments with `setState([tournament1, tournament2])`
- Before performing operations on a specific tournament

**Parameters:**

```ts
tournamentId?: string  // Tournament ID to make active (undefined clears active tournament)
```

**Returns:**

```ts
{
  success?: true;
  error?: ErrorType; // MISSING_TOURNAMENT_RECORD when no loaded record has that tournamentId
}
```

**Examples:**

```ts
const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'id3', tournamentName: 'Three' };
const person = { standardGivenName: 'Ann', standardFamilyName: 'Lee' };
const participant = { participantType: 'INDIVIDUAL', participantRole: 'COMPETITOR', person };

// Load multiple tournaments
engine.setState([tournament1, tournament2, tournament3]);

// Switch to first tournament
engine.setTournamentId(tournament1.tournamentId);

// Add participants to tournament1
engine.addParticipants({ participants: [participant] });

// Switch to second tournament
engine.setTournamentId(tournament2.tournamentId);

// Add participants to tournament2
engine.addParticipants({ participants: [{ ...participant }] });

// Clear active tournament (operations will fail until tournamentId is set)
engine.setTournamentId();

// Check which tournament is active
const activeId = engine.getTournamentId();
```

**Notes:**

- Returns `MISSING_TOURNAMENT_RECORD` when no loaded record has that tournamentId
- Passing `undefined` clears the active tournament
- All governor methods operate on the active tournament
- When loading a single tournament with `setState(record)`, it's automatically set as active
- See [Global State](/docs/engines/global-state) for multi-tournament patterns

---

## getTournamentId

Returns the currently active tournament ID.

**Purpose:** Determine which tournament is currently active in engine state. Useful for debugging or implementing multi-tournament logic.

**When to Use:**

- Verifying which tournament is active
- Implementing multi-tournament UI logic
- Debugging state management issues
- Conditional logic based on active tournament

**Parameters:** None

**Returns:**

**API Reference:** [addParticipants](/docs/governors/participant-governor#addparticipants)

```ts
string | undefined; // Active tournament ID, or undefined if none set
```

**Examples:**

```ts
// Load a tournament
engine.setState(tournamentRecord);

// Get active tournament ID
const activeId = engine.getTournamentId();
console.log(activeId); // tournamentRecord.tournamentId

// When managing multiple tournaments
const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
engine.setState([tournament1, tournament2]);
engine.setTournamentId(tournament1.tournamentId);

const currentId = engine.getTournamentId();
if (currentId === tournament1.tournamentId) {
  // Perform tournament1-specific operations
}

// After reset
engine.reset();
console.log(engine.getTournamentId()); // undefined
```

**Notes:**

- Returns `undefined` if no tournament is active
- The active tournament is set automatically when loading a single tournament with `setState(record)`
- Use `setTournamentId()` to change the active tournament

---

## setTournamentRecord

Loads a single tournament record into engine state, replacing any existing tournament with the same ID.

**Purpose:** Load or update a tournament record in engine state. Unlike `setState()` which can load multiple tournaments, this method handles a single tournament record.

**When to Use:**

- Loading a tournament from storage
- Updating an existing tournament record
- Adding a new tournament to already-loaded tournaments
- Replacing a specific tournament while keeping others loaded

**Parameters:**

```ts
tournamentRecord: object  // Tournament record to load
deepCopyOption?: boolean  // Whether to deep copy (default: true)
deepCopyAttributes?: object  // Fine-tune copy behavior
```

**Returns:**

```ts
{
  success?: true;
  error?: string;  // If record is invalid
}
```

**Examples:**

```ts
// Load a tournament
const result = engine.setTournamentRecord(tournamentRecord);
if (result.success) {
  console.log('Tournament loaded');
}

// Update an existing tournament
const { tournamentRecord: copy } = engine.getTournament({ tournamentId: tournamentRecord.tournamentId });
copy.tournamentName = 'Updated Name';
engine.setTournamentRecord(copy);

const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'id3', tournamentName: 'Three' };

// Load additional tournament while keeping existing ones
engine.setTournamentRecord(tournament1); // Load first
engine.setTournamentRecord(tournament2); // Add second (tournament1 still loaded)
engine.setTournamentRecord(tournament3); // Add third (both previous still loaded)

// Replace a tournament (same ID overwrites)
const updatedTournament = { ...tournament1, tournamentName: 'New Name' };
engine.setTournamentRecord(updatedTournament); // Replaces tournament1

// Avoid deep copy for performance (use carefully)
engine.setTournamentRecord(tournamentRecord, false);
```

**Notes:**

- Requires `tournamentRecord.tournamentId` to be present
- Returns error if record is not an object or missing `tournamentId`
- By default creates a deep copy (safe but slower)
- Set `deepCopyOption: false` for performance when you control the record's lifecycle
- Does NOT automatically set the tournament as active - use `setTournamentId()` if needed
- Overwrites any existing tournament with the same ID

---

## removeTournamentRecord

Removes a specific tournament record from engine state by its ID.

**Purpose:** Delete a tournament from engine state when it's no longer needed, freeing memory and cleaning up state.

**When to Use:**

- Removing tournaments that are no longer needed
- Cleaning up after processing
- Managing memory in long-running applications
- Removing tournaments selectively while keeping others

**Parameters:**

```ts
tournamentId: string; // ID of tournament to remove
```

**Returns:**

```ts
{
  success: boolean;            // set on the engine object, which is what is returned
  error?: ErrorType;           // NOT_FOUND when no loaded record has that tournamentId; INVALID_VALUES for a non-string
  [engineMember: string]: any;
}
```

**Examples:**

```ts
const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'id3', tournamentName: 'Three' };

// Load multiple tournaments
engine.setState([tournament1, tournament2, tournament3]);

// Remove one tournament
const result = engine.removeTournamentRecord(tournament2.tournamentId);
if (result.success) {
  console.log('Tournament removed');
}

// Verify it's gone
const { tournamentRecords } = engine.getState();
console.log(Object.keys(tournamentRecords).length); // 2 (was 3)

// Remove all tournaments one by one
Object.keys(engine.getState().tournamentRecords).forEach((id) => {
  engine.removeTournamentRecord(id);
});
```

**Notes:**

- If the removed tournament was active and one tournament remains, that one becomes active; with two or more remaining, no
  tournament is active until `setTournamentId` names one
- When one tournament remains it becomes active, whichever tournament was removed
- Does not affect other loaded tournaments
- Use `reset()` to remove all tournaments at once
- A tournamentId that is not loaded returns `success: false` with `error: NOT_FOUND`
- See `removeUnlinkedTournamentRecords()` for removing based on links

---

## removeUnlinkedTournamentRecords

Removes all tournament records that are not linked: a record stays only when its tournamentId appears in some loaded
record's `linkedTournamentIds`.

**Purpose:** Clean up tournaments that are not part of a linked tournament group. Useful for managing related tournaments (like qualification and main events) where only linked tournaments should be retained.

**When to Use:**

- Managing linked tournament groups (qualifications, main draws, consolations)
- Cleaning up after importing tournament data
- Removing orphaned tournament records
- Maintaining only tournaments that are part of a defined relationship

**Parameters:** None

**Returns:** the engine, with `success` set on it (as `reset` returns)

**Background:**
[CODES](/docs/data-standards#codes) (Competition Open Data Exchange Standards) links related tournaments with the
first-class `tournamentRecord.linkedTournamentIds` attribute, which `linkTournaments` writes into every linked record
(each record's list names every linked tournament, itself included). A record that carries only the legacy
`LINKED_TOURNAMENTS` extension (`extension.value.tournamentIds`) is still read.

**Example:**

```ts
const tournament1 = { tournamentId: 'id1', tournamentName: 'One' };
const tournament2 = { tournamentId: 'id2', tournamentName: 'Two' };
const tournament3 = { tournamentId: 'id3', tournamentName: 'Three' };
const tournament4 = { tournamentId: 'id4', tournamentName: 'Four' };

// Load multiple tournaments
engine.setState([tournament1, tournament2, tournament3, tournament4]);

// Link the first three; tournament4 is not linked
engine.linkTournaments({ tournamentIds: ['id1', 'id2', 'id3'] });

// Remove unlinked tournaments
engine.removeUnlinkedTournamentRecords();

// Only the linked tournaments remain
const { tournamentRecords } = engine.getState();
console.log(Object.keys(tournamentRecords)); // ['id1', 'id2', 'id3']
```

**Notes:**

- Collects `linkedTournamentIds` across all loaded tournaments
- Keeps only tournaments whose IDs appear in one of those lists
- With no links at all, every tournament is removed
- Useful for multi-stage tournament systems (qualifying → main draw)
- Does not remove individual tournaments - use `removeTournamentRecord()` for that

**Related:**

- See [Global State](/docs/engines/global-state) for state management patterns

---

## version

Returns NPM package version. Can be used in configurations that utilize Competition Factory engines on both client and server to ensure equivalency.

```ts
const version = engine.version();
```

---

## setRandomSource

Makes a run reproducible. Every place the engine draws randomness (ids from `UUID`, BYE and qualifier placement, draw positions, lucky-draw advancement, draft resolution, drawMatic pairings, the mocks' scores) reads from one process-wide source. A call's own `random` parameter (what `nonRandom: <seed>` on a directive supplies) still wins; the configured source is the fallback; `Math.random` is the default.

Pass a seed (a finite number) or a `() => number` in `[0, 1)`. A function must vary: ids are drawn from it too, so a source that repeats an id within its stream, or returns a value outside `[0, 1)`, is refused with an error starting `DEGENERATE_RANDOM_SOURCE` (an engine call returns it as `{ error }`). Setting the source again starts a new stream. See [a source that repeats is refused](/docs/concepts/randomness#a-source-that-repeats-is-refused). No argument restores `Math.random`. Process-wide: a run configuration, not request state.

```ts
engine.setRandomSource(7); // seeded mulberry32
engine.setRandomSource(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32); // any varying function
engine.setRandomSource(); // back to Math.random
```

`nonRandom: <seed>` on a single call, or in a directive, is honoured by every engine entry point, synchronous and asynchronous, so a server and a client replaying the same directive agree. See [Randomness and Reproducible Draws](/docs/concepts/randomness#worked-examples) for worked examples.

Two generations of a mocks tournament under the same seed are byte-identical, ids included. This is what the [golden corpus](/docs/concepts/outcome-pipeline#8-what-the-corpus-pins) relies on to regenerate itself.

---

## setClock

Fixes the engine's notion of "now" for every timestamp a mutation writes into a record: `schedule.scoredTime` on a first score, `timeItem.createdAt`, `extension.createdAt`, a draft's `resolvedAt`, a point's `timestamp`, a mutation lock's `lockedAt`. Timing and notification timestamps that never reach a stored record are not affected. This is **record time**; see [Clocks and Competition Time](/docs/concepts/competition-clock) for how it relates to competition and operational time.

Process-wide: one configuration covers every tournament and request the process holds.

Pass an ISO string, epoch milliseconds, a `Date`, or a function returning any of those. No argument restores the wall clock. An unparseable instant, or one outside the range a `Date` can represent, is refused with `INVALID_DATE`; a value of any other type with `INVALID_VALUES`. A fixed instant is copied: mutating the `Date` you passed, or one the clock returned, does not move it.

Each engine call reads the clock **once**, before any method runs: every stamp the call writes, in nested calls and in the notification `timeStamp` too, carries that one instant. A function that throws or returns an invalid instant is refused there, with `{ error: INVALID_DATE }`, before anything is written. It is no longer replaced by the wall clock. A server supplying its own async state provider scopes the instant per request through the provider's optional `getCapturedClock`/`setCapturedClock` hooks; without them, nested reads go to the clock each time.

```ts
engine.setClock('2026-10-01T12:00:00.000Z'); // frozen
engine.setClock(() => new Date()); // explicit wall clock
engine.setClock(); // default
```

---

## setCompetitionClock

Installs a **competition clock**: the source of "now" for the reads that decide something against it, such as whether an embargo has lifted, the live duration of a matchUp, and "today" for age-category and certification eligibility. Record stamps are not affected; they stay on [`setClock`](#setclock). [Clocks and Competition Time](/docs/concepts/competition-clock) lists every read that uses it and explains the roles.

Pass `{ nowMs: () => number }`; no argument removes it. Anything without a `nowMs` function is refused with `INVALID_VALUES`. With none installed, competition time **is** record time, so nothing changes until a host installs one. A demo binds both to one source. Process-wide: one provider covers every tournament the process holds, so a simulated day needs its own process.

Like `setClock`, each engine call reads it once before any method runs. A provider is refused with `{ error: INVALID_DATE }`, before anything is written, if it:

- throws;
- returns something that is not a number, or `NaN` or `±Infinity`;
- returns a finite number outside the range a `Date` can represent (beyond ±8.64e15 ms, such as `1e20`).

Outside an engine call the same failures throw. A server with its own async state provider scopes the captured competition instant per request through the optional `getCapturedCompetitionClock`/`setCapturedCompetitionClock` hooks.

"Today" is the tournament's calendar day, in the zone [`getTournamentTimeZone`](/docs/governors/tournament-governor#gettournamenttimezone) resolves. It is the UTC day when no zone resolves, and a zone error is returned as the error. An explicit `consideredDate` / `asOf` still wins.

```ts
engine.setCompetitionClock({ nowMs: () => demoClock.now() });
engine.setCompetitionClock(); // competition time follows setClock again
```

---

## outcomePipeline

**Removed in 8.0.0.** 8.0.0 has one outcome pipeline, so there is nothing to choose: the method stays on the engine
only to say so. A call returns an error result, `METHOD_REMOVED` (code `ERR_METHOD_REMOVED`), whose context names the
method and links the [migration guide](/docs/migration-8.0.0#the-outcome-pipeline-selector-is-removed); it selects
nothing and never throws. Remove the call. Through 7.51.0, the final 7.x release, it chose between `'v2'` (the default), `'v1'` and `'differential'`.

```ts
const { error, context } = engine.outcomePipeline('v2'); // METHOD_REMOVED, context.method 'outcomePipeline'
```

---

## getOutcomePipeline

**Removed in 8.0.0**, with [`outcomePipeline`](#outcomepipeline): a call returns `METHOD_REMOVED`. In 7.x it returned the
current mode.

```ts
const { error } = engine.getOutcomePipeline(); // METHOD_REMOVED
```

---

## stampScope

Where the engine stamps the factory `{ version, timeStamp }` after a mutation. `'modified'` (the default from 8.0.0)
stamps what changed:

- each drawDefinition the call modified, on its own `factory` attribute;
- the tournament, only when something outside its draws changed as well (an event, a participant, a venue, the
  tournament's own details), or when nothing names a draw as the change.

A score entry then changes one draw and leaves the tournament shell as it was: what a storage layer that keeps a
tournament in parts needs in order to write one draw row for it. A state provider that does not record its notices'
topics (the optional `cycleModifiedTopics`) stamps the tournament too, as under `'tournament'`.

`'tournament'` stamps the tournament record whatever changed, and no draw: the default before 8.0.0. Choose it to keep
reading `tournament.factory` as the last write anywhere in the record.

No argument restores the default, `'modified'`; any other value is refused with `INVALID_VALUES`. Process-wide: a run
configuration, not request state.

```ts
engine.stampScope('tournament'); // the 7.x behaviour
engine.stampScope(); // back to 'modified'
```

---

## getStampScope

Returns the current stamp scope: `'tournament'` or `'modified'`.

```ts
const scope = engine.getStampScope(); // 'modified'
```

## loadedFootprint

Partial-record mode, for a storage layer that loaded only part of a tournament record: it tells the engine which part
the record in state holds, as returned by [`tools.getMutationFootprint`](/docs/tools/tools-api#getmutationfootprint) or
[`tools.getQueryFootprint`](/docs/tools/tools-api#getqueryfootprint).
From then on the engine **refuses**, with `FOOTPRINT_NOT_LOADED` and before reading or writing, any method whose
declared footprint needs more than was loaded. That includes every method with no declared footprint, queries among
them, because on a partial record a read of missing data gives a wrong answer rather than an error. An
`executionQueue` is checked whole, before its first directive runs.

Off unless called. The mark belongs to the record object in state, so installing a record again (`setState`) clears
it, and it is never saved with the record. No footprint clears it. The second argument names the tournament when more
than one is loaded: mark each with its own footprint (`getMutationFootprint` with that `tournamentId`). Every marked
record is checked against what the method needs of that tournament, so a method that reaches beyond the one it runs
against (bulk outcomes across linked tournaments) is refused if any of them lacks its part. A missing record is refused with `MISSING_TOURNAMENT_RECORD`, and a footprint without a `shards`
array with `INVALID_VALUES`.

```ts
const { outcome } = mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-3 6-3', winningSide: 1 });
const methods = [{ method: 'setMatchUpStatus', params: { drawId, matchUpId, outcome } }];

const footprint = tools.getMutationFootprint({ methods });
const partialRecord = tournamentRecord; // a storage layer loads the shell, the footprint's draws and participants
engine.setState(partialRecord);
engine.loadedFootprint(footprint);
engine.executionQueue(methods); // refused with FOOTPRINT_NOT_LOADED if any method needs more
```

The draws a method needs are checked against the record itself. The event's draws and the participants are checked
against the mark, because the record cannot show that they are missing. Query declarations for `matchUpActions` and
`positionActions` additionally check the target draw's event binding. Unclassified queries still need a whole record;
a successful load plan does not grant permission or minimize returned fields. The mark is a trusted loader assertion,
never client input. Direct governor calls bypass the engine guard.

---

## getLoadedFootprint

The footprint the record in state was marked with by `loadedFootprint`, or `undefined` for a whole record.

```ts
const footprint = engine.getLoadedFootprint(); // undefined unless marked
```

---

### Experimental operator match detail

The optional `venueTimeZone` identifies the assigned venue’s unambiguous IANA zone on the committed record. An unknown or conflicting venue zone is omitted.

For thin clients, `matchUpActions` accepts an explicit `operatorAudience` of `recorder` or `director`. A server verifies the caller's live grant and supplies tournament, event, draw and match IDs.
The engine checks its loaded footprint before invoking the action computation. It resolves the four IDs within
the named tournament, refusing an inconsistent target and caller-supplied context or policy. The canonical
action computation runs once; its formatter consumes those same hydrated sides, score and offers.
The guarded query returns one `operatorMatch` for singles or doubles. The result includes display names, the
scoring format, the reviewed score, first-entry or correction intent when scoring is offered, clear permission,
disabled statuses and the observed round of advancement when the winner occupies the target match.
Both audiences use the same field list in this slice. TEAM and collection lines are outside its supported scope.
Omitting the option preserves the usual factory action response. The factory adapter supplies no authorization or
storage revision. The server owns both.

When the caller can view player check-in, pass `includeCheckIn: true` with the audience to
receive `checkInAllowed`. Omit it to leave the field out. The separate
`getMatchUpCheckInState` result includes `checkOutAllowed` for the current match.

### Scheduling and attendance for thin clients

The following named exports read a supplied tournament record. The server authorizes the
operator and repeats the relevant checks against the locked record before saving a change.

- `operatorPlacementOptions({ tournamentRecord, target, now, proposedTime })` returns
  available court positions. Use `reviewAssignment: true` on a future uncalled match to
  review its current position, same-venue moves and eligible adjacent queue exchanges.
- `operatorDispatch({ tournamentRecord, target, now })` checks the assigned court, order,
  players and scheduled time. A ready result is an offer to call the match. It changes no
  schedule or score. Both scheduling helpers take `now` in epoch milliseconds and a
  `target` containing `tournamentId`, `eventId`, `drawId` and `matchUpId`.
- `operatorArrival({ tournamentRecord, venueId, occurredAt, participantIds })` returns the
  local date and each player's tournament attendance for that date. Supply an ISO instant.
  The venue clock takes precedence. When absent, the tournament time zone applies.
  To record a new day's arrival even without a previous departure, pass the reviewed
  `arrivalDay: { venueId, date }` to `modifyParticipantsSignInStatus`. This leaves
  individual match check-in unchanged.
