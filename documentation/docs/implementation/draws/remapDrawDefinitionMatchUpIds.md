---
title: remapDrawDefinitionMatchUpIds
---

# remapDrawDefinitionMatchUpIds

:::warning Removed engine route

This method was **removed from the public governors in 8.0.0**. Calling `remapDrawDefinitionMatchUpIds` on a tournament engine returns `ERR_METHOD_REMOVED`. To preserve external matchUp IDs while creating a draw, pass `targetMatchUpIds` to `generateDrawDefinition`. The generator applies the remapping before returning the draw.

:::

## Source-local contract

The declaration below is copied from the pinned source revision; referenced types are defined there. It is an implementation signature, not a package import example.

```text
/**
 * Remap matchUpIds on a drawDefinition using targeted assignments.
 *
 * Each target specifies a matchUpId to assign and a location fingerprint
 * (roundNumber + roundPosition + optional stage/stageSequence/exitProfile/structureId).
 * MatchUps that don't match any target are left unchanged.
 *
 * Cross-references (winnerMatchUpId, loserMatchUpId) are updated to reflect
 * any remapped IDs. tieMatchUp IDs are also remapped when targeted.
 */
export function remapDrawDefinitionMatchUpIds({
  targetMatchUpIds,
  drawDefinition,
}: RemapArgs): ResultType & { remappedCount?: number };
```

## Engine effects

The retired engine call returns the removal error before writing to the tournament record.

## Availability and ownership

- **Former governor exports:** `drawsGovernor`.
- **Standalone package API after 8.0.0:** internal to Factory; there is no supported import. Pass `targetMatchUpIds` to `generateDrawDefinition` when importing a draw.
- **Implementation:** [`src/mutate/drawDefinitions/remapDrawDefinitionMatchUpIds.ts` — `remapDrawDefinitionMatchUpIds`](https://github.com/CourtHive/competition-factory/blob/8c2aaca6801734223ef1e0a8127872344373fbd5/src/mutate/drawDefinitions/remapDrawDefinitionMatchUpIds.ts). Source paths and aliases are not package import paths.
- To preserve external matchUp IDs while creating a draw, pass `targetMatchUpIds` to `generateDrawDefinition`. The generator applies the remapping before returning the draw.

## Preserved 7.x reference

The following examples describe the 7.x API.

### From governors/generation/remapDrawDefinitionMatchUpIds.md

Remap specific matchUpIds on a fully generated draw definition using targeted location fingerprints. In 8.0.0, supply these targets when generating the draw.

## The Problem

When converting draws from external tournament management platforms into the CODES data format, each matchUp already has an ID assigned by the source system. These IDs are important to preserve because:

- **External references** — scoring apps, public-facing brackets, and reporting systems reference matchUps by their original IDs
- **Data synchronization** — ongoing sync between systems requires stable ID mappings
- **Audit trail** — preserving the original ID maintains traceability to the source system

A wholesale mapping approach (building the CODES structure by hand and inserting IDs directly) is fragile because it requires exact knowledge of the internal structure layout, draw position assignments, bye placement, and cross-reference wiring. Any mismatch produces an invalid draw.

## The Solution

The safer approach is to let the factory generate the draw through its normal pipeline — which handles all the structural complexity, bye placement, link wiring, and cross-references — then remap the matchUpIds afterward using location fingerprints.

```text
Source System                Factory Generation              Remap
┌───────────┐    extract     ┌──────────────────┐   target   ┌────────────────┐
│ External  │───matchUps────▶│ generateDraw     │──matchUp──▶│ remap IDs by   │
│ Draw Data │   + metadata   │ Definition()     │   Ids      │ round/position │
└───────────┘                └──────────────────┘            └────────────────┘
                             normal pipeline:                preserves external
                             structures, links,              IDs while factory
                             byes, seeding                   handles structure
```

## Usage

### 7.x engine route

In 7.x the following code obtained the method from the tournament engine.

<!-- docs-fences:partial — 7.x API, release history: the engine route returns METHOD_REMOVED in 8.0 -->

```ts
import { tournamentEngine } from 'competition-factory';
const { remapDrawDefinitionMatchUpIds } = tournamentEngine;

const result = remapDrawDefinitionMatchUpIds({
  drawDefinition,
  targetMatchUpIds: [
    { matchUpId: 'ext-101', roundNumber: 1, roundPosition: 1 },
    { matchUpId: 'ext-102', roundNumber: 1, roundPosition: 2 },
    { matchUpId: 'ext-201', roundNumber: 2, roundPosition: 1 },
    { matchUpId: 'ext-final', roundNumber: 3, roundPosition: 1 },
  ],
});

console.log(result.remappedCount); // 4
```

### Via generateDrawDefinition

Pass `targetMatchUpIds` directly — the remap runs automatically at the end of the generation pipeline:

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 16,
  eventId,
  targetMatchUpIds: [
    { matchUpId: 'ext-101', roundNumber: 1, roundPosition: 1 },
    { matchUpId: 'ext-102', roundNumber: 1, roundPosition: 2 },
    // ... remaining targets
  ],
});
```

## TargetMatchUpId

Each target identifies a matchUp by its location within the draw:

```ts
type TargetMatchUpId = {
  matchUpId: string; // the external ID to assign
  roundNumber: number; // round within the structure (1-based)
  roundPosition: number; // position within the round (1-based, left to right)

  // Structure targeting (use one of these for multi-structure draws):
  stage?: string; // 'MAIN' | 'CONSOLATION' | 'QUALIFYING' | 'VOLUNTARY_CONSOLATION'
  stageSequence?: number; // 1, 2, etc. (distinguishes multiple structures in same stage)
  exitProfile?: string; // '0', '0-1', '0-1-2', etc. (for playoff/compass structures)
  structureId?: string; // direct structure targeting by known ID
};
```

### Matching Rules

Targets are matched against matchUps in order of specificity:

1. `roundNumber` and `roundPosition` are **always required** and must match exactly
2. If `structureId` is specified, the matchUp must be in that structure (or its parent for round-robin groups)
3. If `exitProfile` is specified, the structure must have that exit profile (computed from the draw's link topology)
4. If `stage` is specified, the structure's stage must match
5. If `stageSequence` is specified, it must also match
6. If none of the optional fields are specified, the target matches the **first** structure where `roundNumber` and `roundPosition` match

Each target is assigned to **one** matchUp: the first, in the order of `drawDefinition.structures`, that its fields match. A target with only `roundNumber` and `roundPosition` in a COMPASS draw therefore remaps the East matchUp and none of the other seven structures; use `exitProfile`, `stage` or `structureId` to reach a later structure.

:::note Corrected behavior

Releases before this correction applied an unscoped target to **every** structure with a matchUp at that position, which put one external matchUpId on several matchUps of the same draw (eight in a 32-draw COMPASS). The rule above is now enforced by the source; the pinned source-local contract above predates it.

:::

### Refused remaps

A matchUpId must identify exactly one matchUp. The remap is refused with `INVALID_VALUES`, and **no matchUpId is changed**, when:

- the same `matchUpId` appears in more than one target
- two targets resolve to the same matchUp (for example an unscoped target and a `stage: 'MAIN'` target at the same position)
- a target's `matchUpId` is already held by a matchUp that no target remaps

`generateDrawDefinition` returns the same error when its `targetMatchUpIds` are refused.

### Partial Targeting

You don't need to target every matchUp. Untargeted matchUps keep their generated IDs. This is useful when importing partial data or when only some matchUps have external IDs.

## Multi-Structure Draws

### Consolation Draws (FMLC, Curtis, etc.)

Use `stage` to distinguish MAIN from CONSOLATION matchUps:

```ts
const targetMatchUpIds = [
  // Main draw matchUps
  { matchUpId: 'ext-main-r1p1', roundNumber: 1, roundPosition: 1, stage: 'MAIN' },
  { matchUpId: 'ext-main-r1p2', roundNumber: 1, roundPosition: 2, stage: 'MAIN' },

  // Consolation matchUps
  { matchUpId: 'ext-con-r1p1', roundNumber: 1, roundPosition: 1, stage: 'CONSOLATION' },
  { matchUpId: 'ext-con-r1p2', roundNumber: 1, roundPosition: 2, stage: 'CONSOLATION' },
];
```

### Compass and Playoff Draws

Use `exitProfile` to target specific structures in the playoff topology. Exit profiles are stable fingerprints derived from the link structure:

| Exit Profile | Structure   | Description                   |
| ------------ | ----------- | ----------------------------- |
| `'0'`        | East (Main) | Primary elimination structure |
| `'0-1'`      | West        | Losers from round 1 of Main   |
| `'0-2'`      | North       | Losers from round 2 of Main   |
| `'0-3'`      | Northeast   | Losers from round 3 of Main   |
| `'0-1-1'`    | South       | Losers from round 1 of West   |
| `'0-1-2'`    | Southwest   | Losers from round 2 of West   |
| `'0-1-1-1'`  | Southeast   | Losers from round 1 of South  |
| `'0-2-1'`    | Northwest   | Losers from round 1 of North  |

```ts
const targetMatchUpIds = [
  // Main (East) structure
  { matchUpId: 'east-r1p1', roundNumber: 1, roundPosition: 1, exitProfile: '0' },

  // West structure (losers from East R1)
  { matchUpId: 'west-r1p1', roundNumber: 1, roundPosition: 1, exitProfile: '0-1' },

  // South structure (losers from West R1)
  { matchUpId: 'south-r1p1', roundNumber: 1, roundPosition: 1, exitProfile: '0-1-1' },
];
```

See [Exit Profiles](/docs/concepts/exit-profiles) for a full explanation of how profiles are computed.

### Round Robin with Playoffs

For round-robin structures (`structureType: CONTAINER`), matchUps live on child group structures, and the `stage` and `stageSequence` of the parent container are used for matching. **Round-robin group matchUps cannot be remapped by this method:** they carry a `roundNumber` and a pair of `drawPositions` but no `roundPosition`, so no target matches them, with or without a structure selector. Group matchUps keep their generated IDs.

The playoff structures that follow the groups are elimination structures and are targeted as usual:

```ts
const targetMatchUpIds = [
  // Playoff matchUps from group winners (stage: PLAY_OFF)
  { matchUpId: 'playoff-r1p1', roundNumber: 1, roundPosition: 1, stage: 'PLAY_OFF' },
];
```

An earlier version of this page showed a group target (`{ roundNumber: 1, roundPosition: 1, stage: 'MAIN', stageSequence: 1 }`); it matches nothing and returns `remappedCount: 0`.

## Cross-Reference Updates

When a matchUpId is remapped, all `winnerMatchUpId` and `loserMatchUpId` references across the draw are automatically updated to reflect the new ID. This ensures the progression chain remains consistent.

For example, if semi-final matchUp `old-sf1` has `winnerMatchUpId: 'old-final'`, and you remap the final to `ext-final`, the semi-final's `winnerMatchUpId` is updated to `ext-final`.

## Import Workflow Example

A typical workflow for importing a draw from an external system:

```ts
import { tournamentEngine } from 'competition-factory';

// 1. Create tournament and event with participants from external data
//    (participants, entries, event metadata)

// The external draw, as read from the source system
const externalDraw = { type: 'SINGLE_ELIMINATION', size: 16 };
const externalMatchUps = [
  { id: 'ext-101', round: 1, position: 1, isConsolation: false },
  { id: 'ext-final', round: 4, position: 1, isConsolation: false },
];
const mapExternalDrawType = (type: string) => type; // the source system's draw type names → CODES drawType

// 2. Build targetMatchUpIds from the external draw's matchUp data
const targetMatchUpIds = externalMatchUps.map((ext) => ({
  matchUpId: ext.id,
  roundNumber: ext.round,
  roundPosition: ext.position,
  stage: ext.isConsolation ? 'CONSOLATION' : 'MAIN',
}));

// 3. Generate the draw — factory handles structure, byes, links, seeding
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  drawType: mapExternalDrawType(externalDraw.type),
  drawSize: externalDraw.size,
  targetMatchUpIds,
  eventId,
});

// 4. The draw now has factory-correct structure with external matchUpIds preserved
// 5. Scores and results can be applied using the original external IDs
```

## Return Value

```ts
{
  success: boolean;
  remappedCount: number;  // how many matchUpIds were changed
  error?: ErrorType;      // MISSING_DRAW_DEFINITION or INVALID_VALUES (see Refused remaps)
}
```

## Related

- [generateDrawDefinition](/docs/governors/generation/generateDrawDefinition) — primary draw generation method
- [Exit Profiles](/docs/concepts/exit-profiles) — structure fingerprinting in multi-structure draws
- [Draw Types](/docs/concepts/draw-types) — all supported draw type configurations

## Related documentation

- [governors/generation/generateDrawDefinition.md](/docs/governors/generation/generateDrawDefinition)
- [governors/generation/remapDrawDefinitionMatchUpIds.md](/docs/governors/generation/remapDrawDefinitionMatchUpIds)
- [migration-3.0.0.md](/docs/migration-3.0.0)
