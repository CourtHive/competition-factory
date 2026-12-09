---
title: Block Types & Algorithms
---

This page covers the domain-specific technical details of the AvailabilityEngine: the inverted availability paradigm, block types, the sweep-line rail derivation algorithm, capacity curves, collision detection, time granularity, and the CODES bridge.

## The Inverted Paradigm

The AvailabilityEngine uses an **inverted model** — instead of tracking when courts are available, it tracks when they are _unavailable_. Available time is whatever remains after all blocks are accounted for.

| Aspect                | Traditional Model            | Availability Engine                           |
| --------------------- | ---------------------------- | --------------------------------------------- |
| Canonical state       | Available time slots         | Blocks (unavailable time)                     |
| Adding unavailability | Remove/split available slots | Add a block                                   |
| Querying availability | Read available slot list     | Derive rails (subtract blocks from day range) |
| Overlap resolution    | Merge available slots        | Precedence-based sweep line                   |
| Storage efficiency    | Grows with available time    | Grows with constraints                        |

This approach is particularly effective for tournament scheduling where courts start fully available and constraints are added incrementally — a few maintenance windows, practice blocks, and reserved periods define the day's shape more compactly than enumerating every free slot.

## Block Types

| Type          | Meaning                                      | Typical Source  | Category        |
| ------------- | -------------------------------------------- | --------------- | --------------- |
| `DRYING`      | Surface drying after rain — reactive         | User / System   | Hard constraint |
| `MAINTENANCE` | Court under maintenance — planned            | Template / User | Hard constraint |
| `PRACTICE`    | Reserved for practice                        | User            | Soft constraint |
| `RESERVED`    | Reserved for recreational/paying players     | User / System   | Soft constraint |
| `BLOCKED`     | Generic unavailable (miscellaneous)          | User            | Hard constraint |
| `CLOSED`      | Outside open hours, or explicitly closed     | System          | Hard constraint |
| `SCHEDULED`   | Tournament matches (read-only, by scheduler) | System (import) | Informational   |
| `SOFT_BLOCK`  | Soft block (can be overridden) — legacy      | User / Rule     | Soft constraint |
| `HARD_BLOCK`  | Hard block (cannot be overridden) — legacy   | User / Rule     | Hard constraint |
| `LOCKED`      | System-locked, immutable — legacy            | System          | Hard constraint |
| `AVAILABLE`   | Derived — time without any blocks            | Derived         | Free time       |
| `UNSPECIFIED` | No explicit status                           | Fallback        | Neutral         |

**Default `typePrecedence`:**

```ts
[
  'HARD_BLOCK',
  'LOCKED',
  'SCHEDULED',
  'DRYING', // above MAINTENANCE — see below
  'MAINTENANCE',
  'CLOSED',
  'BLOCKED',
  'PRACTICE',
  'RESERVED',
  'SOFT_BLOCK',
  'AVAILABLE',
  'UNSPECIFIED',
];
```

When multiple blocks overlap on the same court at the same time, the block with the highest precedence (leftmost in the array) wins.

`DRYING` sits **above** `MAINTENANCE` deliberately: drying is reactive and cannot be
deferred, whereas maintenance usually can — so when the two overlap, drying wins.

### Block Interface

```ts
interface Block extends TimeRange {
  id: BlockId;
  court: CourtRef;
  type: BlockType;
  reason?: string;
  priority?: number;
  hardSoft?: BlockHardness; // 'HARD' | 'SOFT'
  recurrenceKey?: string;
  source?: BlockSource; // 'USER' | 'TEMPLATE' | 'RULE' | 'SYSTEM'
  matchUpId?: string; // For SCHEDULED blocks
}
```

## Court bookings → block types

Court bookings on the tournament record carry a `bookingType` ([`bookingTypeConstants`](../constants.mdx)).
The engine maps each onto a block type:

| `bookingType` | Block type    |
| ------------- | ------------- |
| `SCHEDULED`   | `SCHEDULED`   |
| `PRACTICE`    | `PRACTICE`    |
| `MAINTENANCE` | `MAINTENANCE` |
| `DRYING`      | `DRYING`      |
| `RESERVED`    | `RESERVED`    |
| `BLOCKED`     | `BLOCKED`     |
| `CLOSED`      | `CLOSED`      |

`BLOCK_TYPES` is a superset of the booking vocabulary — `SOFT_BLOCK`, `HARD_BLOCK`,
`LOCKED`, `AVAILABLE` and `UNSPECIFIED` are engine-side only and have no booking
counterpart.

:::info Unrecognised booking types fail closed
An unmapped `bookingType` becomes **`BLOCKED`**, and the raw string is preserved on
`Block.reason` so nothing is lost.

`BLOCKED` is the generic "unavailable, reason unspecified" type, so an unknown booking
still removes the court from availability. The two alternatives are worse: `RESERVED`
asserts a specific meaning ("reserved for recreational/paying players") that the data
never claimed, and `UNSPECIFIED` is excluded from the capacity curve entirely — an
unknown booking would leave the court looking free and invite a double-booking.
:::

## Disabled venues and courts

Disabled venues and courts are **excluded** from availability entirely — they never
produce courts, blocks, or capacity.

`disabled` may be a blanket boolean or date-scoped:

```ts
const court = venue.courts[0];
court.disabled = true; // disabled outright
court.disabled = { dates: ['2026-08-11'] }; // disabled on those days only
```

Whether a date-scoped court is excluded depends on the day context:

- **With a day** (any per-day query), date-scoping is honoured — the court is excluded
  only on the listed dates.
- **Without a day**, only a blanket `disabled: true` excludes. This is conservative by
  design and matches `query/venues/venuesAndCourtsGetter` — the reader the scheduler
  uses — when no dates are supplied.

Both readers delegate to the same `getDisabledStatus`, so `disabled` has exactly one
semantic across the codebase. They previously diverged, which meant a disabled court
could be invisible to the scheduler while still visible to the availability engine —
two readers giving two answers from the same record.

## Rail Derivation Algorithm

The core algorithm transforms overlapping blocks into non-overlapping **rail segments** using a sweep-line approach. This runs every time you call `getCourtRail()`, `getDayTimeline()`, or `getVenueTimeline()`.

```mermaid
flowchart TD
    A[Blocks for court+day] --> B[Clamp to day range]
    B --> C[Build sorted edges]
    C --> D[Sweep line scan]
    D --> E[Resolve status by precedence]
    E --> F[Merge adjacent segments with the same status and blocks]
    F --> G[CourtRail with non-overlapping segments]
```

### Algorithm Steps

1. **Clamp** — Each block is clamped to the court's availability window for the day. Blocks entirely outside the window are discarded.

2. **Build edges** — Each block produces two edges: a `START` edge and an `END` edge. Edges are sorted by time, with `END` edges before `START` edges at the same time (to avoid zero-width overlaps).

3. **Sweep** — A scan pointer moves left-to-right through sorted edges. At each edge, the set of "active" blocks changes (a block is added at its START, removed at its END).

4. **Resolve** — At each transition point, the effective status is determined by finding the highest-precedence block type among active blocks, using the `typePrecedence` array.

5. **Merge** — Adjacent segments with the same status **and** the same contributing blocks are merged into a single segment, reducing the total segment count.

### Rail Derivation Interfaces

```ts
interface RailSegment extends TimeRange {
  status: BlockType; // Effective status after precedence resolution
  contributingBlocks: BlockId[]; // All blocks that overlap this segment
}

interface CourtRail {
  court: CourtRef;
  segments: RailSegment[]; // Non-overlapping, sorted by start time
}

interface VenueDayTimeline {
  day: DayId;
  venueId: VenueId;
  rails: CourtRail[]; // One rail per court
}
```

### Visualization Example

Given three overlapping blocks on a court:

```text
Block A (PRACTICE):    |████████████████|
Block B (MAINTENANCE):        |██████████████|
Block C (RESERVED):                 |████████████████|
Time:              08:00  09:00  10:00  11:00  12:00  13:00

Derived Rail Segments:
  [08:00–09:00] PRACTICE      (only A active)
  [09:00–10:00] MAINTENANCE   (A+B active, MAINTENANCE wins by precedence)
  [10:00–11:00] MAINTENANCE   (A+B+C active, MAINTENANCE still wins)
  [11:00–13:00] RESERVED      (A and B end at 11:00 → only C)
```

The segments at `[09:00–10:00]` and `[10:00–11:00]` both have status `MAINTENANCE` but are **not** merged: their
contributing blocks differ (A+B and A+B+C). A merge needs the same status and the same contributing blocks.

### Rail Derivation Functions

```ts
// Core derivation — called by AvailabilityEngine.getCourtRail()
deriveRailSegments(blocks: Block[], dayRange: TimeRange, config: EngineConfig): RailSegment[]

// Supporting utilities
clampToDayRange(block: Block, dayRange: TimeRange): Block | null
buildEdges(blocks: Block[]): Edge[]
sortEdges(edges: Edge[]): Edge[]
resolveStatus(contributingIds: BlockId[], blocksById: Map<BlockId, Block>, precedence: BlockType[]): BlockType
mergeAdjacentSegments(segments: RailSegment[]): RailSegment[]
```

## Capacity Curves

Capacity curves aggregate rail data across all courts to show total availability over time — how many courts are available, soft-blocked, or hard-blocked at each time point.

### Capacity Curve Interfaces

```ts
interface CapacityPoint {
  time: string;
  courtsAvailable: number;
  courtsSoftBlocked: number;
  courtsHardBlocked: number;
}

interface CapacityCurve {
  day: DayId;
  points: CapacityPoint[];
}

interface CapacityStats {
  peakAvailable: number;
  peakTime: string;
  minAvailable: number;
  minTime: string;
  avgAvailable: number;
  totalCourtHours: number;
  utilizationPercent: number;
  totalCourts?: number;
  totalAvailableHours?: number;
  totalUnavailableHours?: number;
  availablePercent?: number;
  avgBlockedHoursPerCourt?: number;
}
```

### Usage

```ts
import { availability } from 'competition-factory';
const { calculateCapacityStats, filterCapacityCurve, compareCapacityCurves } = availability;

const curve = engine.getCapacityCurve('2026-06-01');

// Compute statistics
const stats = calculateCapacityStats(curve);
console.log(`Peak: ${stats.peakAvailable} courts at ${stats.peakTime}`);
console.log(`Utilization: ${stats.utilizationPercent}%`);

// Filter to a time window
const morning = filterCapacityCurve(curve, {
  start: '2026-06-01T08:00:00',
  end: '2026-06-01T12:00:00',
});

// Compare before/after
const baselineCurve = curve;
// ... blocks are added, moved or removed ...
const modifiedCurve = engine.getCapacityCurve('2026-06-01');
const diffs = compareCapacityCurves(baselineCurve, modifiedCurve);
```

### Additional Capacity Functions

```ts
// Resample a curve at a different interval
sampleCapacityCurve(curve: CapacityCurve, intervalMinutes: number): CapacityCurve

// Compare two curves point by point
compareCapacityCurves(baseline: CapacityCurve, modified: CapacityCurve): CapacityDiff[]
```

## Collision Detection

Collision detection prevents blocks from overlapping during interactive drag-and-drop operations. The engine uses **half-open intervals** `[start, end)` — a block occupying `[09:00, 10:00)` does NOT overlap with a block at `[10:00, 11:00)`. Adjacency is not overlap.

### Collision Detection Functions

```ts
// Check if two time ranges overlap (half-open interval semantics)
intervalsOverlap(a: TimeRange, b: TimeRange): boolean

// Check if a time point falls inside a block
timeInsideBlock(time: number, block: Block): boolean

// Find all blocks containing a specific time point
findBlocksContainingTime(time: number, blocks: Block[]): Block[]

// Clamp a drag gesture to avoid collisions with existing blocks; times are epoch milliseconds
clampDragToCollisions(
  anchorTime: number,
  cursorTime: number,
  blocks: Block[],
): {
  start: number;
  end: number;
  clamped: boolean;
  clampedBy?: Block;
  direction: 'forward' | 'backward';
}
```

### clampDragToCollisions

This is the primary function used during interactive block creation (paint mode). Given an anchor point (where the drag started) and a cursor position (where the drag currently is), it computes the largest valid time range that doesn't overlap any existing blocks. Both times are epoch milliseconds, compared with block times read as UTC (a block's zoneless `start` and `end` are given a `Z`):

```ts
import { availability } from 'competition-factory';
const { clampDragToCollisions } = availability;

const ms = (iso: string) => new Date(`${iso}Z`).getTime();
const court = { tournamentId, venueId, courtId };
// There's a block from 10:00-10:30
const existingBlocks = [
  { id: 'b1', court, type: 'MAINTENANCE', start: '2026-06-15T10:00:00', end: '2026-06-15T10:30:00' },
];

// User started dragging at 09:00, cursor is now at 11:00
const result = clampDragToCollisions(ms('2026-06-15T09:00:00'), ms('2026-06-15T11:00:00'), existingBlocks);
// result: { start: ms('2026-06-15T09:00:00'), end: ms('2026-06-15T10:00:00'), clamped: true,
//           clampedBy: existingBlocks[0], direction: 'forward' }
// The drag is clamped to 09:00–10:00 (stops at the block boundary)
```

## Time Granularity

All times in the engine snap to a configurable granularity (default 15 minutes). The `timeGranularity` module provides utilities for snapping and iterating.

### Time Granularity Functions

```ts
// Convert 'HH:MM' to minutes since midnight
hhmmToMinutes(hhmm: string): number
// hhmmToMinutes('09:30') → 570

// Convert minutes since midnight to 'HH:MM'
minutesToHhmm(minutes: number): string
// minutesToHhmm(570) → '09:30'

// Snap a minute value to the nearest granularity boundary
snapToGranularity(minutes: number, granularity: number, mode?: 'floor' | 'ceil' | 'round'): number
// snapToGranularity(38, 15) → 45   (round, default)
// snapToGranularity(38, 15, 'floor') → 30
// snapToGranularity(37, 15, 'ceil') → 45

// Snap an ISO datetime string to granularity
snapIsoToGranularity(iso: string, granularity: number, mode?: 'floor' | 'ceil' | 'round'): string

// Iterate time ticks at granularity intervals (the end is exclusive)
iterateDayTicks(startHhmm: string, endHhmm: string, granularity: number): Generator<string>
// [...iterateDayTicks('08:00', '10:00', 30)] → ['08:00', '08:30', '09:00', '09:30']
```

## CODES Bridge

The bridge module provides bidirectional translation between AvailabilityEngine structures and [CODES](/docs/data-standards#codes) (Competition Open Data Exchange Standards) tournament record structures.

### Engine → CODES

```ts
// Convert derived rails to CODES dateAvailability entries
railsToDateAvailability(
  timelines: VenueDayTimeline[],
  config?: BridgeConfig,
): VenueDateAvailability[]

// Write engine availability back into a tournament record
applyAvailabilityToTournamentRecord(params: {
  tournamentRecord: any;
  timelines: VenueDayTimeline[];
  config?: BridgeConfig;
  engine?: AvailabilityEngine;
}): any
```

### Scheduling Profile Bridge

```ts
// Convert UI scheduling selections to a factory scheduling profile
buildSchedulingProfileFromUISelections(
  selections: SchedulingSelection[],
): SchedulingProfile

// Validate a scheduling profile's structural format
validateSchedulingProfileFormat(profile: SchedulingProfile): {
  valid: boolean;
  errors: string[];
}
```

### BridgeConfig

```ts
interface BridgeConfig {
  courtToCourtId?: (courtRef: CourtRef) => string;
  isSchedulableStatus?: (status: BlockType) => boolean;
  aggregateByVenue?: boolean;
}
```

### Utility Functions

```ts
// Validate date availability entries
validateDateAvailability(entries: VenueDateAvailability[]): { valid: boolean; errors: string[] }

// Merge overlapping availability entries
mergeOverlappingAvailability(entries: VenueDateAvailability[]): VenueDateAvailability[]

// Calculate total court-hours from availability entries
calculateCourtHours(entries: VenueDateAvailability[]): number
```

---

## Related Documentation

- **[Overview](./availability-engine-overview.md)** — Introduction and architecture
- **[Core API Reference](./availability-engine-api.md)** — Complete method reference
- **[Event System & Validation](./event-system-and-validation.md)** — Events, conflict evaluators, and validation pipeline
- **[UI Integration Scenarios](./ui-integration-scenarios.md)** — Building UIs with engine data
