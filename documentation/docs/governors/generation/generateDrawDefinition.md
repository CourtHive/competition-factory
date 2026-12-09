---
title: generateDrawDefinition
---

# generateDrawDefinition

`generateDrawDefinition()` is the primary method for creating complete draw structures. It handles the full lifecycle: validating entries, deriving draw parameters, generating structures and links, seeding, positioning participants, and optionally adding qualifying, consolation, and playoff structures — all in a single call.

## Basic Usage

```js
const { drawDefinition, success } = engine.generateDrawDefinition({
  tournamentRecord, // implicitly provided by engine state
  event, // implicitly provided when using eventId
  eventId: 'event-uuid',
  drawSize: 32,
  drawType: SINGLE_ELIMINATION,
  automated: true, // place participants automatically
});
```

## Parameters

### Required (when calling via engine)

| Parameter | Type     | Description                                                                                    |
| --------- | -------- | ---------------------------------------------------------------------------------------------- |
| `eventId` | `string` | Event to generate the draw for. The engine resolves `tournamentRecord` and `event` from state. |

### Draw Structure

| Parameter       | Type             | Default               | Description                                                                                                                                 |
| --------------- | ---------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `drawSize`      | `number`         | derived from entries  | Number of positions in the first-round structure                                                                                            |
| `drawType`      | `DrawTypeUnion`  | `SINGLE_ELIMINATION`  | Type of draw to generate (see [Draw Types](/docs/concepts/draw-types))                                                                      |
| `drawName`      | `string`         | derived from drawType | Custom name for the draw                                                                                                                    |
| `drawId`        | `string`         | auto-generated        | Explicit draw ID                                                                                                                            |
| `matchUpType`   | `EventTypeUnion` | from event            | `SINGLES`, `DOUBLES`, or `TEAM`                                                                                                             |
| `matchUpFormat` | `string`         | from policy/event     | Default [matchUpFormatCode](/docs/codes/matchup-format) for all matchUps                                                                    |
| `roundsCount`   | `number`         | —                     | For AD_HOC draws, number of rounds to pre-generate. Alongside a `pairingProfile` it instead truncates the schedule to a partial round robin |
| `structureName` | `string`         | —                     | Custom name for the main structure                                                                                                          |

### AD_HOC round generation

| Parameter           | Type             | Default | Description                                                                                                                                                                          |
| ------------------- | ---------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pairingProfile`    | `PairingProfile` | —       | Apply a pairing **shape** to round generation: `{ shape: ROUND_ROBIN, encounters, mirrored }`. See [Round Robin Pairing](/docs/concepts/draw-types/round-robin-pairing)              |
| `enableDoubleRobin` | `boolean`        | `false` | Permit a `roundsCount` of up to `(entrants - 1) × 2`, replaying pairings a second time. Applies to DrawMatic pairing; a `pairingProfile` expresses repeats with `encounters` instead |
| `drawMatic`         | `DrawMaticArgs`  | —       | Rating-weighted pairing options. See [DrawMatic](/docs/governors/generation/drawMatic)                                                                                               |

`pairingProfile` supersedes `automated` for pairing purposes: a shape _is_ the pairing decision, so DrawMatic
is not consulted when one is supplied. A `pairingProfile` also supplies its own schedule length, so
`roundsCount` is optional when using one.

An AD_HOC draw generated with no entrants produces a structure with no matchUps — that is the legitimate
result of an empty draw, not an error. Errors raised during round generation (for example a `roundsCount`
larger than the entrants can pair) are returned to the caller rather than leaving a silently empty draw.

### Entries and Seeding

| Parameter              | Type                       | Default     | Description                                                                              |
| ---------------------- | -------------------------- | ----------- | ---------------------------------------------------------------------------------------- |
| `drawEntries`          | `Entry[]`                  | from event  | Entries for the draw; defaults to `event.entries`                                        |
| `automated`            | `boolean \| { seedsOnly }` | `true`      | Auto-place participants. `{ seedsOnly: true }` places only seeds and adjacent byes.      |
| `seedsCount`           | `number`                   | from policy | Number of seeds to generate                                                              |
| `seedingProfile`       | `SeedingProfile`           | —           | `{ positioning: CLUSTER \| SEPARATE \| WATERFALL }` and optional `groupSeedingThreshold` |
| `considerEventEntries` | `boolean`                  | `true`      | Use `event.entries` when `drawEntries` not provided                                      |
| `placeByes`            | `boolean`                  | `true`      | Automatically place byes                                                                 |
| `enforceGender`        | `boolean`                  | —           | Validate participant gender against event                                                |

### Qualifying

| Parameter               | Type      | Description                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `qualifyingProfiles`    | `any[]`   | Array of qualifying structure configurations: `[{ roundTarget, participantIds, structureProfiles: [{ drawType, drawSize, seedsCount, qualifyingPositions }] }]`; `roundTarget` optional, defaults to 1. Profiles sharing a `roundTarget` are parallel qualifying structures (see below); `participantIds` pre-assigns a parallel profile's structure            |
| `qualifyingGroupMethod` | `string`  | How parallel qualifying structures share the qualifying pool: `SEEDED`, `RANDOM` or `OPERATOR`. Default: `SEEDED` when `scaleAttributes` are given, otherwise `RANDOM`                                                                                                                                                                                          |
| `splitMethod`           | `string`  | `SEEDED`: `SPLIT_SHUTTLE` (default), `SPLIT_WATERFALL` or `SPLIT_LEVEL_BASED`, as flights are split                                                                                                                                                                                                                                                             |
| `scaleAttributes`       | `object`  | `SEEDED`: the scale the pool is ordered by. `RANDOM`: the scale whose top entries (the profiles' `seedsCount`) are kept apart                                                                                                                                                                                                                                   |
| `qualifyingPlaceholder` | `boolean` | Generate a placeholder qualifying structure when qualifiers count is set but no profiles provided                                                                                                                                                                                                                                                               |
| `qualifyingOnly`        | `boolean` | Generate only qualifying structures with a MAIN placeholder. When combined with `drawEntries` containing `entryStage: QUALIFYING` entries and `qualifyingProfiles`, creates populated qualifying structures and an empty MAIN structure. The MAIN can be generated later by calling `generateDrawDefinition` again with a `drawSize` and the existing `drawId`. |

### Parallel qualifying

Several qualifying profiles may feed the same MAIN round (the same resolved `roundTarget`): each becomes its own qualifying structure (named `Qualifying 1A-1`, `Qualifying 1B-1`, ...), and together they share the round's qualifying pool, for example two sites each playing their own qualifying draw. Who plays in which structure is who is positioned in it; nothing else records it, and a participant positioned in one is refused (`PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE`) in the others. Each structure reads the pool less those positioned in the others.

- `SEEDED`: the pool is ordered by `scaleAttributes` (unrated entries shuffled after the rated ones) and split with `splitMethod`, each structure taking up to its positions. Refused with `MISSING_VALUE` without `scaleAttributes`.
- `RANDOM`: the pool is shuffled with `random`; with `scaleAttributes` and `seedsCount` on the structure profiles, the top-rated entries are dealt across the structures first.
- `OPERATOR`: the structures are generated with nobody positioned; the operator places participants from the pool (`assignDrawPosition`), and a structure can be positioned automatically once the unplaced pool fits it.
- A profile's `participantIds` are the entries its structure is positioned with; the profiles without them share the rest. A `participantIds` entry that is not in the round's pool, or is named by two profiles, is refused with `INVALID_PARTICIPANT_IDS`; more than a structure holds, with `INSUFFICIENT_DRAW_POSITIONS`.

The structures' qualifiers together must fit the positions entering the MAIN round. A single profile into a round behaves as it always has.

### Consolation and Voluntary Consolation

| Parameter              | Type                                                       | Description                                                      |
| ---------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------- |
| `voluntaryConsolation` | `{ structureName?, structureAbbreviation?, structureId? }` | Add a voluntary consolation structure (requires `drawSize >= 4`) |

### Playoffs and Complex Topologies

| Parameter           | Type                | Description                                                                                                                                                                                                     |
| ------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `withPlayoffs`      | `WithPlayoffsArgs`  | Add playoff structures linked to the main structure via LOSER links. Supports arbitrary recursive nesting for COMPASS-like topologies. See [Recursive Playoff Generation](#recursive-playoff-generation) below. |
| `playoffAttributes` | `PlayoffAttributes` | Map of `exitProfile` or `finishingPositionRange` to `{ name, abbreviation }` for naming generated structures                                                                                                    |

### ID Management

| Parameter          | Type                | Description                                                                                                                                                                          |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `idPrefix`         | `string`            | Deterministic matchUpIds: `{prefix}-{roundNumber}-{roundPosition}` instead of random UUIDs; other IDs do not take the prefix                                                         |
| `uuids`            | `string[]`          | Pool of pre-generated UUIDs consumed via `pop()` for matchUpIds, structureIds, and other entities. **Order-dependent and shared** — see [ID Assignment](#id-assignment) for details. |
| `targetMatchUpIds` | `TargetMatchUpId[]` | Post-generation remap of specific matchUpIds by location fingerprint. See [Targeted MatchUp ID Assignment](#targeted-matchup-id-assignment) below.                                   |

### Policies and Options

| Parameter                | Type                | Description                                                                             |
| ------------------------ | ------------------- | --------------------------------------------------------------------------------------- |
| `policyDefinitions`      | `PolicyDefinitions` | Seeding, avoidance, or other policies                                                   |
| `enforceMinimumDrawSize` | `boolean`           | Default `true`. Set to `false` to allow multi-structure draws with only 2 participants. |
| `drawTypeCoercion`       | `boolean`           | Coerce multi-structure draw types to `SINGLE_ELIMINATION` when `drawSize: 2`            |
| `ignoreStageSpace`       | `boolean`           | Skip per-entry stage-space checks; overfull `drawEntries` are still refused             |
| `staggeredEntry`         | `boolean`           | Accept non-power-of-2 draw sizes; generates feed arms for extra positions               |
| `isMock`                 | `boolean`           | Mark generated entities as mock data                                                    |

### TEAM Events

| Parameter            | Type        | Description                                                       |
| -------------------- | ----------- | ----------------------------------------------------------------- |
| `tieFormat`          | `TieFormat` | `{ collectionDefinitions, winCriteria }` for team/dual matchUps   |
| `tieFormatName`      | `string`    | Selects, by label, a tie format the event holds                   |
| `hydrateCollections` | `boolean`   | Propagate event `category` and `gender` to collection definitions |

A `tieFormatName` is matched against the event's own tie formats (`event.tieFormats[]`, then `event.tieFormat`) by
their `tieFormatName`. The factory holds no named formats, so a name the event does not hold is refused with
`INVALID_VALUES`; pass a `tieFormat` object instead (the catalogue package, `@courthive/competition-catalogue`,
publishes named ones: `resolveTieFormat(name)`). Before 8.0.0 such a name was looked up among the factory's own
named formats.

## Return Value

```ts
{
  drawDefinition: DrawDefinition;     // The fully generated draw
  structureId: string;                // Main structure ID
  existingDrawDefinition: boolean;    // true if draw already existed
  qualifyingConflicts?: PositioningConflict[]; // Residual conflicts positioning each qualifying structure
  positioningReports?: any[];         // Details of automated positioning decisions
  conflicts?: PositioningConflict[];  // Residual conflicts positioning the MAIN structure
  warnings?: ResultWarning[];         // ENTRIES_NOT_PLACED per stage that left entries out (present when any)
  success: boolean;
}
```

`conflicts` and `qualifyingConflicts` report what automated positioning could not repair (an avoidance policy that
could not keep every pairing apart): one `PositioningConflict` per structure and kind with a non-zero count,
`{ conflictType: 'unseededConflicts' | 'qualifierConflicts', conflictsCount, structureId, stage, stageSequence }`. Both
are empty arrays when positioning left no conflicts. Before 8.0.0 both were always empty.

`warnings` is present when generation left entries out because their stage was full: generating from the event's
entries (or, when qualifying is added to an existing draw without `drawEntries`, from the event's `QUALIFYING`
entries) takes those that fit and leaves the surplus on the event. Each `ENTRIES_NOT_PLACED` warning is
`{ code, message, stage, participantIds, count, drawSize, drawId, entries: [{ participantId, entryStatus, reason }] }`.
Explicit `drawEntries` are never left out: entries that overfill the draw, or its qualifying structures (generated
with the main or added to an existing draw), are refused (`NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS`, or
`INSUFFICIENT_DRAW_POSITIONS` with `ignoreStageSpace`).
See [generateDrawDefinition](/docs/governors/generation-governor#generatedrawdefinition) for an example.

## Generation Pipeline

When called, `generateDrawDefinition` executes this pipeline:

1. **Validate and derive** — resolve draw size, type, policies, seeding profile from params and event context
2. **Resolve scoring format** — determine `matchUpFormat` and `tieFormat` from params, policies, or event defaults
3. **Generate or fetch existing** — create the base draw definition with structures, links, entries, and optionally seed and position participants
4. **Qualifying generation** — add qualifying structures and links if `qualifyingProfiles` specified
5. **Voluntary consolation** — add voluntary consolation structure if requested and `drawSize >= 4`
6. **Recursive playoff generation** — process `withPlayoffs` to add playoff/COMPASS structures (see below)
7. **Hydrate round names** — apply round naming policy if configured
8. **Remap matchUp IDs** — apply `targetMatchUpIds` if provided (see below)

## Recursive Playoff Generation

The `withPlayoffs` parameter enables building complex multi-structure topologies (COMPASS, OLYMPIC, or custom) in a single call. It supports arbitrary nesting through the `roundPlayoffs` field.

### How It Works

1. `addPlayoffStructures()` creates playoff structures for the specified `roundProfiles` against the source structure
2. New LOSER links are detected by diffing `drawDefinition.links` before and after the call
3. For each entry in `roundPlayoffs`, the matching link's target `structureId` is found
4. The process recurses into the child `WithPlayoffsArgs` using that target structure

### Simple Example — 3rd/4th Place Match

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 16,
  eventId,
  withPlayoffs: {
    roundProfiles: [{ 3: 1 }], // losers from semifinal (round 3 of 16) → 1-round playoff
    playoffAttributes: {
      '0-3': { name: 'Bronze Medal Match', abbreviation: 'BM' },
    },
  },
});
// Result: 2 structures (Main + Bronze), 1 LOSER link
```

### Full COMPASS Example — 8 Structures

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 32,
  drawType: SINGLE_ELIMINATION,
  drawName: 'East',
  eventId,
  withPlayoffs: {
    roundProfiles: [{ 1: 1 }, { 2: 1 }, { 3: 1 }],
    playoffAttributes: {
      '0-1': { name: 'West', abbreviation: 'W' },
      '0-2': { name: 'North', abbreviation: 'N' },
      '0-3': { name: 'Northeast', abbreviation: 'NE' },
    },
    roundPlayoffs: {
      1: {
        roundProfiles: [{ 1: 1 }, { 2: 1 }],
        playoffAttributes: {
          '0-1': { name: 'South', abbreviation: 'S' },
          '0-2': { name: 'Southwest', abbreviation: 'SW' },
        },
        roundPlayoffs: {
          1: {
            roundProfiles: [{ 1: 1 }],
            playoffAttributes: {
              '0-1': { name: 'Southeast', abbreviation: 'SE' },
            },
          },
        },
      },
      2: {
        roundProfiles: [{ 1: 1 }],
        playoffAttributes: {
          '0-1': { name: 'Northwest', abbreviation: 'NW' },
        },
      },
    },
  },
});
// Result: 8 structures, 7 LOSER links, 72 matchUps
```

Partial topologies work the same way — simply omit branches you don't need.

## ID Assignment

### uuids (Pool-Based)

The `uuids` parameter provides a shared pool of IDs consumed via `pop()` (LIFO) during generation. IDs are used for:

- **structureIds** — consumed first for each structure
- **matchUpIds** — consumed as matchUps are built round-by-round
- **drawIds, courtIds, eventIds** — in specific generation contexts

Because consumption order depends on draw type and structure count, `uuids` is not suitable for targeting specific matchUps. Use `targetMatchUpIds` instead.

### idPrefix (Deterministic)

With `idPrefix`, matchUpIds are generated deterministically as `{prefix}-{roundNumber}-{roundPosition}`. Only
matchUpIds take the prefix; structureIds, drawIds and other IDs are generated as without it.

Useful for testing and reproducibility, but IDs are synthetic — not suitable for preserving external IDs.

### targetMatchUpIds (Targeted) {#targeted-matchup-id-assignment}

The `targetMatchUpIds` parameter remaps specific matchUpIds **after** the draw is fully generated. Each target specifies:

```ts
type TargetMatchUpId = {
  matchUpId: string; // the ID to assign
  roundNumber: number; // required — which round
  roundPosition: number; // required — which position within the round
  stage?: string; // optional — 'MAIN', 'CONSOLATION', 'QUALIFYING', etc.
  stageSequence?: number; // optional — 1, 2, etc.
  exitProfile?: string; // optional — '0', '0-1', '0-1-2', etc. (see Exit Profiles)
  structureId?: string; // optional — target a known structure directly
};
```

This is the recommended approach for **preserving external matchUp IDs** when importing draws from other tournament management systems. The generator applies the supplied targets before returning the draw. [Matching rules](/docs/implementation/draws/remapDrawDefinitionMatchUpIds)

**Example:**

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 8,
  eventId,
  targetMatchUpIds: [
    { matchUpId: 'ext-101', roundNumber: 1, roundPosition: 1 },
    { matchUpId: 'ext-102', roundNumber: 1, roundPosition: 2 },
    { matchUpId: 'ext-201', roundNumber: 2, roundPosition: 1 },
    { matchUpId: 'ext-final', roundNumber: 3, roundPosition: 1 },
  ],
});
// Targeted matchUps get external IDs; untargeted matchUps get generated UUIDs
```

Each target is assigned to the first matchUp, in structure order, that it matches, so a target without `stage`, `stageSequence`, `exitProfile` or `structureId` lands in the first structure only. When the targets would leave one matchUpId on more than one matchUp, generation returns `INVALID_VALUES` instead of a draw; see [Refused remaps](/docs/implementation/draws/remapDrawDefinitionMatchUpIds#refused-remaps).

## Replacing an existing draw (recovery)

Calling `addDrawDefinition` with an **existing `drawId`** and `allowReplacement: true`
overwrites the current draw with a newly generated one — this is how a regenerate/reset flow
reshapes a draw in place. `generateDrawDefinition` does not replace: given the `drawId` of a
draw whose MAIN stage already exists, it is refused with `EXISTING_STAGE`.

If the **outgoing** draw has matchUps, the replace now emits a recoverable **`AUDIT`
snapshot** of that draw before it is discarded, using the same `DELETE_DRAW_DEFINITIONS`
contract as [`deleteDrawDefinitions`](/docs/governors/event-governor). A subscriber (notably
the server's `AuditService`) records it as `metadata.deletedDrawSnapshot`, so an
overwritten scored draw is recoverable via `/audit/deleted-draws` and `restore-draw` rather
than being lost silently. Empty-scaffold regenerations (no matchUps on the outgoing draw)
do not emit a snapshot.

> Replacing a draw that carries scores is destructive. Prefer
> [`deleteDrawDefinitions`](/docs/governors/event-governor) (which refuses on `SCORES_PRESENT`
> unless forced) when the intent is to remove a draw, and confirm intent in the UI before
> regenerating over completed matchUps.

For recovering draws that were overwritten **before** this snapshot behavior existed — or to
rebuild from the full mutation history — a draw-recovery utility replays the `audit_log` generation
payload plus the recorded `assignDrawPosition`/`setMatchUpStatus` events through the engine to
reconstruct a schema-valid `drawDefinition`. It is not part of this package;
[open an issue](https://github.com/CourtHive/competition-factory/issues) if you need a draw
reconstructed.

## Related

- [Draw Types](/docs/concepts/draw-types) — all supported draw type configurations
- [Exit Profiles](/docs/concepts/exit-profiles) — how structures are fingerprinted in multi-structure draws
- [remapDrawDefinitionMatchUpIds](/docs/governors/generation/remapDrawDefinitionMatchUpIds) — matching rules for external IDs
- [Policies](/docs/concepts/policies) — seeding, avoidance, and positioning policies
- [Flights](/docs/concepts/events/flights) — splitting entries across multiple draws
