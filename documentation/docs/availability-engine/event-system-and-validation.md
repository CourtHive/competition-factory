---
title: Event System & Validation
---

The AvailabilityEngine provides two complementary feedback mechanisms: an **event subscription system** for reacting to state changes in real-time, and a **validation pipeline** for verifying plan state consistency.

## Event Subscription

### subscribe

```ts
subscribe(listener: (event: EngineEvent) => void): () => void
```

Register a listener for engine events. Returns an unsubscribe function.

```ts
const unsubscribe = engine.subscribe((event) => {
  switch (event.type) {
    case 'STATE_CHANGED':
      console.log('State changed:', event.payload.reason);
      break;
    case 'BLOCKS_CHANGED':
      renderTimeline(event.payload.mutations);
      break;
    case 'CONFLICTS_CHANGED':
      showConflictOverlays(event.payload.conflicts);
      break;
    case 'AVAILABILITY_CHANGED':
      updateTimelineWindow();
      break;
    case 'PLAN_CHANGED':
      refreshSchedulingProfile();
      break;
  }
});
```

### EngineEvent Interface

```ts
interface EngineEvent {
  type: EngineEventType;
  payload: any;
}
```

### Event Types

| Event Type             | Payload                                                                   | Emitted When                                                                     |
| ---------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `STATE_CHANGED`        | `{ reason: string }`                                                      | Any state change — init, block mutations, plan changes, tournament record update |
| `BLOCKS_CHANGED`       | `{ mutations: BlockMutation[] }`                                          | Blocks added, updated, or removed                                                |
| `CONFLICTS_CHANGED`    | `{ conflicts: EngineConflict[] }`                                         | Conflicts detected after a mutation                                              |
| `AVAILABILITY_CHANGED` | `{ court?, day?, tournamentId?, venueId?, scope?, avail? }`               | Court or venue availability window changed                                       |
| `PLAN_CHANGED`         | `{ action: 'ADD' \| 'REMOVE' \| 'UPDATE' \| 'MOVE', planItem, fromDay? }` | Plan items added, removed, updated, or moved (`fromDay` on a move)               |

**`STATE_CHANGED` reasons:**

| Reason                        | Trigger                                                           |
| ----------------------------- | ----------------------------------------------------------------- |
| `'INIT'`                      | `init()` completed                                                |
| `'TOURNAMENT_RECORD_UPDATED'` | `updateTournamentRecord()` called                                 |
| `'BLOCKS_MUTATED'`            | Any block CRUD operation                                          |
| _(from plan methods)_         | `addPlanItem`, `removePlanItem`, `updatePlanItem`, `movePlanItem` |

:::note
Event handlers are called **synchronously**. A failing handler will not break the engine — errors are caught and logged to `console.error` — but long-running handlers will block the mutation return. Keep handlers fast and delegate heavy work (like DOM updates) to the next microtask.
:::

---

## Conflict Evaluators

Conflict evaluators are pluggable functions that inspect block mutations and report conflicts. They run during every block CRUD operation (`applyBlock`, `moveBlock`, `resizeBlock`).

### ConflictEvaluator Interface

```ts
interface ConflictEvaluator {
  id: string;
  description: string;
  evaluate: (ctx: EngineContext, mutations: BlockMutation[]) => EngineConflict[];
}
```

### EngineConflict Interface

```ts
interface EngineConflict {
  code: string;
  message: string;
  severity: ConflictSeverity; // 'ERROR' | 'WARN' | 'INFO'
  timeRange: TimeRange;
  courts: CourtRef[];
  relatedMatches?: string[];
}
```

### Severity Behavior

| Severity | Behavior                                                                  |
| -------- | ------------------------------------------------------------------------- |
| `ERROR`  | Mutation is **rejected** — appears in `result.rejected`                   |
| `WARN`   | Mutation is **applied** but the warning is included in `result.conflicts` |
| `INFO`   | Mutation is **applied** with informational note in `result.conflicts`     |

### Built-in Evaluators

| Evaluator                    | ID                   | Description                                                                                           |
| ---------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------- |
| `courtOverlapEvaluator`      | `COURT_OVERLAP`      | Detects when blocks overlap on the same court                                                         |
| `dayBoundaryEvaluator`       | `DAY_BOUNDARY`       | Rejects (ERROR, `SPANS_MULTIPLE_DAYS`) a block that spans more than one day                           |
| `blockDurationEvaluator`     | `BLOCK_DURATION`     | Validates block duration against minimum/maximum thresholds                                           |
| `matchWindowEvaluator`       | `MATCH_WINDOW`       | Warns (`MATCH_WINDOW_TOO_SMALL`) when a gap between unavailable blocks is under 60 minutes            |
| `adjacentBlockEvaluator`     | `ADJACENT_BLOCK`     | Warns about blocks with no gap between them (back-to-back scheduling)                                 |
| `lightingEvaluator`          | `LIGHTING`           | Warns when an AVAILABLE or RESERVED block ends after a fixed 19:00 sunset; court lighting is not read |
| `maintenanceWindowEvaluator` | `MAINTENANCE_WINDOW` | Notes (INFO) maintenance blocks during peak hours (09:00–17:00) or shorter than 30 minutes            |

### Registering Evaluators

Pass evaluators during initialization:

```ts
import { AvailabilityEngine, availability } from 'competition-factory';
const { defaultEvaluators } = availability;

const engine = new AvailabilityEngine();
engine.init(tournamentRecord, {
  conflictEvaluators: defaultEvaluators,
});
```

Or pick specific evaluators:

```ts
import { availability } from 'competition-factory';
const { blockDurationEvaluator, courtOverlapEvaluator, dayBoundaryEvaluator } = availability;

engine.init(tournamentRecord, {
  conflictEvaluators: [courtOverlapEvaluator, dayBoundaryEvaluator, blockDurationEvaluator],
});
```

### Custom Evaluator Example

```ts
const noWeekendMatchesEvaluator = {
  id: 'NO_WEEKEND_MATCHES',
  description: 'Prevents scheduling matches on weekends',
  evaluate: (ctx, mutations) => {
    const conflicts = [];
    for (const mut of mutations) {
      if (mut.kind !== 'ADD_BLOCK' || mut.block.type !== 'SCHEDULED') continue;
      const date = new Date(mut.block.start);
      const dayOfWeek = date.getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        conflicts.push({
          code: 'NO_WEEKEND_MATCHES',
          message: `Match scheduled on ${dayOfWeek === 0 ? 'Sunday' : 'Saturday'}`,
          severity: 'ERROR',
          timeRange: { start: mut.block.start, end: mut.block.end },
          courts: [mut.block.court],
        });
      }
    }
    return conflicts;
  },
};
```

### Utility Functions

```ts
// Group conflicts by severity level
groupConflictsBySeverity(conflicts: EngineConflict[]): {
  errors: EngineConflict[];
  warnings: EngineConflict[];
  info: EngineConflict[];
}

// Get the highest severity in a set of conflicts
getHighestSeverity(conflicts: EngineConflict[]): 'ERROR' | 'WARN' | 'INFO' | null

// Format conflicts as human-readable strings
formatConflicts(conflicts: EngineConflict[]): string[]
```

---

## Validation Pipeline

The validation pipeline validates **plan state** (round assignments to days/venues) — not block mutations (those use conflict evaluators). It runs a series of rule checks across four phases, stopping only on a `PRECHECK` error.

:::note
The validation pipeline operates on plan state created via `addPlanItem()`, `updatePlanItem()`, and `movePlanItem()`. It does **not** validate block CRUD operations — that is the job of [conflict evaluators](#conflict-evaluators).
:::

### Phases

| Phase       | Purpose                                                                                                | Error Behavior                 |
| ----------- | ------------------------------------------------------------------------------------------------------ | ------------------------------ |
| `PRECHECK`  | Validates preconditions — day within the tournament, known venue, `notBeforeTime` format, round number | Stops pipeline if errors found |
| `INTEGRITY` | Checks for duplicate plan items                                                                        | Continues to next phase        |
| `ORDERING`  | Validates round ordering constraints — earlier rounds before later rounds                              | Continues to next phase        |
| `CAPACITY`  | Checks whether day capacity can accommodate planned rounds                                             | Always runs (final phase)      |

### Running the Pipeline

```ts
import { availability } from 'competition-factory';
const { runValidationPipeline } = availability;

const result = runValidationPipeline({
  engine, // AvailabilityEngine instance
  day: '2026-06-15', // Optional: validate specific day only
  phases: ['PRECHECK', 'INTEGRITY', 'ORDERING', 'CAPACITY'], // Optional: default all
});

console.log('Issues:', result.results.length);
console.log('Index:', result.issueIndex);
```

### ValidationPipelineParams

```ts
interface ValidationPipelineParams {
  engine: AvailabilityEngine;
  day?: DayId; // Filter to specific day
  phases?: ValidationPhase[]; // Subset of phases to run
}
```

### RuleResult Interface

```ts
interface RuleResult {
  ruleId: string;
  phase: ValidationPhase; // 'PRECHECK' | 'INTEGRITY' | 'ORDERING' | 'CAPACITY'
  severity: ValidationSeverity; // 'ERROR' | 'WARN' | 'INFO'
  message: string;
  context?: {
    day?: string;
    venueId?: string;
    planItemId?: string;
  };
  fixAction?: FixAction;
}
```

### ValidationPipelineResult

```ts
interface ValidationPipelineResult {
  results: RuleResult[];
  issueIndex: IssueIndex; // Map<string, RuleResult[]> — indexed for fast lookup
}
```

### Fix Actions

Some rule results include a `fixAction` that describes a corrective action:

```ts
interface FixAction {
  type: string; // the built-in rules emit 'MOVE_PLAN_ITEM'
  description: string;
  payload?: any;
}
```

**Built-in fix action types:**

| Type             | Payload                        | Description                                                    |
| ---------------- | ------------------------------ | -------------------------------------------------------------- |
| `MOVE_PLAN_ITEM` | `{ planItemId, suggestedDay }` | Move a later round to the day of the round before it, or later |

```ts
import { availability } from 'competition-factory';
const { runValidationPipeline } = availability;

// Example: applying a fix action
const pipelineResult = runValidationPipeline({ engine });
for (const result of pipelineResult.results) {
  if (result.fixAction?.type === 'MOVE_PLAN_ITEM') {
    const { planItemId, suggestedDay } = result.fixAction.payload;
    engine.movePlanItem(planItemId, suggestedDay);
  }
}
```

---

## Related Documentation

- **[Overview](./availability-engine-overview.md)** — Introduction and architecture
- **[Core API Reference](./availability-engine-api.md)** — Complete method reference
- **[Block Types & Algorithms](./block-types-and-algorithms.md)** — Block types, rail derivation, collision detection
- **[UI Integration Scenarios](./ui-integration-scenarios.md)** — Building UIs with engine data
