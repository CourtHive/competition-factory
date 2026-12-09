---
title: Custom Engines
---

Factory engines carry only their core methods (`setState`, `getState`, `executionQueue` and the
like) until you import the functionality you need. In a bundled client that lets the bundler drop
every governor you never import — see [Bundle Size](#bundle-size) for what that saves, and for the
import pattern that defeats it.

**Benefits:**

- Smaller client bundles, when governors are imported by name
- An explicit, auditable list of the methods an application calls

:::info
The `tournamentEngine` and `competitionEngine` exports are pre-configured engines provided for backwards compatibility with Competition Factory v1.x. They include all governors and methods.
:::

## Engine Lifetimes and Shared State

`syncEngine`, `askEngine` and `matchUpEngine` are each a **singleton**: importing one in several
files returns the same instance. Choosing a different engine type does **not** give you
independent state:

- `syncEngine` and `askEngine` read and write the **same** tournament state — the one installed
  global state provider — and the same method registry. A record loaded through one is visible
  to the other, and methods imported into either are registered for both.
- `askEngine` dispatches without notifications: it never notifies subscribers, takes no
  `rollbackOnError` snapshot and has no `executionQueue`. It does **not** restrict itself to
  queries — it runs whatever method you import or pass, so a mutation imported into it changes
  the shared state silently.
- `matchUpEngine` keeps its **own** matchUp state, separate from the tournament state, but shares
  the process-wide settings (`devContext`, deep-copy configuration).
- `asyncEngine` is a factory function, not a singleton. Each instance reads and writes the state
  the async provider binds to the current execution context — see
  [Mutation Engines](/docs/engines/mutation-engines#asynchronous-state-provider).

Methods imported into an engine accumulate for the life of the process. Configure your custom
engine once at application startup rather than importing methods into it from several places.

:::caution `tournamentEngine` is `syncEngine`
`tournamentEngine` and `competitionEngine` are the same instance as `syncEngine`, with every
governor imported when the module that defines them is evaluated. In Node, or anywhere the
package is loaded without a bundler, that happens on import, so `syncEngine` already carries
every method. A bundler that drops unused modules (the package declares `"sideEffects": false`)
leaves `syncEngine` bare only as long as nothing in the application imports `tournamentEngine`
or `competitionEngine`.
:::

---

## Creating Custom Engines

### Minimal Query Engine

Create an engine with just query methods. Import the governor by **name** from the package root —
see [Bundle Size](#bundle-size) for why `governors.queryGovernor` costs far more:

```ts
import { syncEngine, queryGovernor } from 'competition-factory';

// Import only query methods
syncEngine.importMethods(queryGovernor);
const queryEngine = syncEngine; // export it from the application's own engine module

queryEngine.setState(tournamentRecord);

// Query methods available
const { participants } = queryEngine.getParticipants();
const { matchUps } = queryEngine.allTournamentMatchUps();

// Not imported, and not otherwise loaded (see the caution above)
queryEngine.addEvent; // undefined
```

---

### Minimal Mutation Engine

Create an engine for specific operations. Import the method from its named governor:

```ts
import { syncEngine, matchUpGovernor, mocksEngine } from 'competition-factory';

// Import only scoring-related mutation methods
syncEngine.importMethods({
  setMatchUpStatus: matchUpGovernor.setMatchUpStatus,
});
const scoringEngine = syncEngine; // export it from the application's own engine module

scoringEngine.setState(tournamentRecord);

const result = scoringEngine.setMatchUpStatus({
  drawId,
  matchUpId,
  outcome: mocksEngine.generateOutcomeFromScoreString({ scoreString: '6-4 6-4', winningSide: 1 }).outcome,
});
if (result.error) {
  // errors are returned, not thrown
}
```

Use `syncEngine` rather than `askEngine` for mutations: only `syncEngine` (and `asyncEngine`)
notify subscribers and honour `rollbackOnError`.

---

### Importing Nested Methods

The `importMethods` function can traverse nested objects to import all methods:

```ts
import { governors, syncEngine } from 'competition-factory';

// Import all methods from all governors (full engine — every governor is bundled)
syncEngine.importMethods(governors, true, 1);
// Parameters: (object, traverse=true, maxDepth=1)

const fullEngine = syncEngine; // export it from the application's own engine module
```

**Traversal Parameters:**

- `traverse: false` - Only import methods at the current level
- `traverse: true, maxDepth: 1` - Import from nested objects (1 level deep)
- `traverse: true, maxDepth: 2` - Import from deeply nested objects

---

## Real-World Examples

### Client-Side Scoring App

Minimize bundle for browser-based live scoring. `setState` and `getState` are core engine
methods — every engine has them without importing anything:

```ts
// src/engines/clientEngine.ts
import { syncEngine, queryGovernor, matchUpGovernor } from 'competition-factory';

// Only import what's needed for live scoring UI
syncEngine.importMethods({
  // Queries for display
  allTournamentMatchUps: queryGovernor.allTournamentMatchUps,
  findMatchUp: matchUpGovernor.findMatchUp,

  // Score entry
  setMatchUpStatus: matchUpGovernor.setMatchUpStatus,
});

const clientEngine = syncEngine; // export it from the application's own engine module
```

Score validation needs no engine: `validateSetScore` and `validateMatchUpScore` take positional arguments, so call them
directly from `competition-factory/tools/scoring` (`validateMatchUpScore(sets, matchUpFormat)`). They are not
engine methods in 8.0.0.

---

### Server-Side Tournament Admin API

Full-featured engine for administrative operations:

```ts
// src/engines/adminEngine.ts
import { governors, syncEngine } from 'competition-factory';

// Import all governors for full admin capabilities
syncEngine.importMethods(governors, true, 1);

// Add custom admin-only methods
syncEngine.getAdminStats = function () {
  const { participants } = this.getParticipants();
  const { events } = this.getEvents();
  const { venues } = this.getVenuesAndCourts();
  return {
    participantCount: participants?.length || 0,
    eventCount: events?.length || 0,
    venueCount: venues?.length || 0,
  };
};

const adminEngine = syncEngine; // export it from the application's own engine module
```

---

### Microservice-Specific Engines

Create engines tailored to specific microservices:

```ts
// scheduling-service/engine.ts - Only scheduling methods
import { syncEngine, queryGovernor, scheduleGovernor } from 'competition-factory';

syncEngine.importMethods({
  // Queries
  allTournamentMatchUps: queryGovernor.allTournamentMatchUps,
  getVenuesAndCourts: queryGovernor.getVenuesAndCourts,

  // Scheduling mutations
  bulkScheduleTournamentMatchUps: scheduleGovernor.bulkScheduleTournamentMatchUps,
  scheduleMatchUps: scheduleGovernor.scheduleMatchUps,
  clearScheduledMatchUps: scheduleGovernor.clearScheduledMatchUps,
});

const schedulingEngine = syncEngine; // export it from the application's own engine module
```

```ts
// draw-generation-service/engine.ts - Only draw generation
// Use syncEngine singleton configured once at startup
import { syncEngine, eventGovernor, generationGovernor, drawsGovernor } from 'competition-factory';

syncEngine.importMethods({
  addEvent: eventGovernor.addEvent,
  generateDrawDefinition: generationGovernor.generateDrawDefinition,
  automatedPositioning: drawsGovernor.automatedPositioning,
});

const drawEngine = syncEngine; // export it from the application's own engine module
```

---

## Method Import Patterns

### Selective Import (Recommended)

Explicitly list needed methods for maximum control:

```ts
import { syncEngine, queryGovernor, eventGovernor } from 'competition-factory';

syncEngine.importMethods({
  getParticipants: queryGovernor.getParticipants,
  addEvent: eventGovernor.addEvent,
});
```

**Pros:**

- Retains at most the governors you name
- Clear dependencies
- Easy to audit what's included

**Cons:**

- More verbose
- Must update when adding features

### Governor Import

Import entire governor for related functionality:

```ts
import { syncEngine, queryGovernor, eventGovernor } from 'competition-factory';

// Import all query methods
syncEngine.importMethods(queryGovernor);

// Import all event methods
syncEngine.importMethods(eventGovernor);
```

**Pros:**

- Related methods grouped
- Less maintenance

**Cons:**

- Includes every method of each governor imported

### Full Import

Import everything for maximum flexibility:

```ts
syncEngine.importMethods(governors, true, 1);
```

**Pros:**

- All functionality available
- No method missing errors
- Fastest development

**Cons:**

- Largest bundle size
- Includes unused code

---

## TypeScript Support

`syncEngine` is typed `FactoryEngine`, which is an open record (`{ [key: string]: any }`). Importing
a subset of methods does not narrow that type: an unimported method is **not** a TypeScript error.
Nor does it necessarily fail when called. Whether the method is there depends on what the
application loads, not on what it imported (see the caution under
[Engine Lifetimes and Shared State](#engine-lifetimes-and-shared-state)): wherever
`tournamentEngine` or `competitionEngine` is loaded, which includes any import of the package
without a bundler, `syncEngine` already carries every governor method, and `syncEngine.addEvent(…)`
runs although nothing imported it. Only where a bundler has dropped those modules is the method
absent: a direct call then throws a `TypeError`, since the property is `undefined`, while a call by
name through `execute({ method })` returns `METHOD_NOT_FOUND`. To get typed signatures, cast to
`FactoryEngineTyped` — but that type describes the **full** engine surface, every method
`tournamentEngine` carries, so it does not reflect a selective import either.

```ts
import { syncEngine, queryGovernor } from 'competition-factory';
import type { FactoryEngineTyped } from 'competition-factory';

syncEngine.importMethods(queryGovernor);

export const queryEngine = syncEngine as FactoryEngineTyped;

queryEngine.getParticipants(); // typed
queryEngine.addEvent({}); // also typed — the type does not know what was imported (this call refuses: MISSING_EVENT_ID)
```

---

## Bundle Size

Measured together from the build at `133cbb00` (2026-10-17, post-7.15 dev), on Node 26.8.1, using
`pnpm verify:consumer-bundle`: esbuild bundle/minify/tree shaking, ESM output and gzip level 9.
KB below means 1,024 bytes. Exact fixture bodies and growth budgets are in
`scripts/verify/consumerBundle.mjs` and `scripts/verify/baseline/consumer-bundle.json`.

| What the application imports             | Bundle (gzip)            |
| ---------------------------------------- | ------------------------ |
| `syncEngine` alone                       | 16.1 KB (16,486 bytes)   |
| `syncEngine` + named `queryGovernor`     | 198.7 KB (203,466 bytes) |
| `syncEngine` + `governors.queryGovernor` | 523.0 KB (535,550 bytes) |
| `tournamentEngine`                       | 523.0 KB (535,528 bytes) |

It is an import-scenario measurement, not the size of an entire application. See
[performance](../concepts/performance.md).

The third row is the trap. `governors` is a namespace holding every governor, and whether a
bundler can drop the governors you do not read depends on the bundler and on how you read it:

| How the application reads a governor                                                        | esbuild   | rolldown (Vite) | rollup |
| ------------------------------------------------------------------------------------------- | --------- | --------------- | ------ |
| `import { queryGovernor } from 'competition-factory'`                                       | shakes    | shakes          | shakes |
| `import { governors } …` then `governors.queryGovernor`                                     | keeps all | shakes          | shakes |
| `import { governors } …` then `const { queryGovernor } = governors`                         | keeps all | keeps all       | shakes |
| `import * as governors from 'competition-factory/governors'` then `governors.queryGovernor` | shakes    | shakes          | shakes |

Measured with esbuild 0.28, rolldown 1.2 and rollup 4.65. esbuild turns a namespace that is imported
by name into an object with a getter for every member, so any use of `governors` keeps all of them;
nothing in the package can change that. rolldown keeps a destructured namespace whole. Import each
governor by name from the package root, which shakes in all three:

```ts
import { syncEngine, queryGovernor } from 'competition-factory'; // retains queryGovernor only
```

If you prefer to reach governors through a namespace, import the `governors` subpath with
`import * as`. That is a direct namespace import of the governors module, which all three bundlers
see through, so only the governors you read are kept. Read members off it; do not destructure it:

```ts
import { syncEngine } from 'competition-factory';
import * as governors from 'competition-factory/governors';

syncEngine.importMethods(governors.queryGovernor); // retains queryGovernor only
```

The subpath carries the same 24 governors as the package root, in ESM and CommonJS, with types.
`pnpm verify:consumer-bundle` measures this form and holds it under half of `tournamentEngine`.

**Recommendation:** Start with named governor imports and add methods as needed.

---

## Migration from v1.x

If migrating from Competition Factory v1.x:

```ts
// v1.x - Pre-built engine: import { tournamentEngine } from 'competition-factory';

// v2.x - Custom engine (same functionality)
import { governors, syncEngine } from 'competition-factory';
syncEngine.importMethods(governors, true, 1);
const fullEngine = syncEngine; // export it as the application's tournamentEngine
```

Or continue using the pre-built exports:

```ts
// Still works in v2.x for backward compatibility
import { tournamentEngine } from 'competition-factory';
```

---
