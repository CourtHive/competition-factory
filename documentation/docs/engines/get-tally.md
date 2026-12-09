---
title: getTally
---

`getTally({ positionAssignment })` is a shape-agnostic reader for the round-robin tally stored on a `PositionAssignment`. Callers should never branch on how the record was stored — use this helper.

```ts
import { mocksEngine, queryGovernor, tournamentEngine } from 'competition-factory';
const { getTally } = queryGovernor;

// a played round robin: each group's position assignments carry a tally
const {
  drawIds: [roundRobinDrawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 4, drawType: 'ROUND_ROBIN' }],
  completeAllMatchUps: true,
  setState: true,
});
const { drawDefinition } = tournamentEngine.getEvent({ drawId: roundRobinDrawId });
const group = drawDefinition.structures[0].structures[0];
const { positionAssignments = [] } = tournamentEngine.getPositionAssignments({
  drawId: roundRobinDrawId,
  structureId: group.structureId,
});
const { tally } = getTally({ positionAssignment: positionAssignments[0] });
// reads native records and records stored in the retired legacy shape
```

## Why it exists

CODES Phase 1 promoted the round-robin tally and `subOrder` to first-class attributes on `PositionAssignment`. Old code reads `findExtension({element: positionAssignment, name: 'tally'})`; new code reads `positionAssignment.tally` directly.

If consumers branched on the stored shape, every site would have to know whether the record was written natively or by an earlier engine in `legacy` mode. `getTally` removes the branch — it tries the first-class location, falls back to the extension envelope, and returns whichever is present.

## Where the value lives by stored shape

| Stored shape                                 | Read path                                                                  |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| `native` (the only shape 8.0.0 writes)       | `positionAssignment.tally`                                                 |
| `legacy` (4.x default; opt-in in 5.x to 7.x) | `positionAssignment.extensions[{name: 'tally'}].value`                     |
| `bridge` (opt-in in 5.x to 7.x)              | Both locations carry the same value — `getTally` reads the first-class one |

Under the hood the helper is a thin wrapper around `firstClassOrExtension({ element, attribute: 'tally', name: TALLY })`.

## Errors

```ts
type GetTallyArgs = { positionAssignment?: any };
```

| `error.code`                       | When                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------- |
| `ERR_MISSING_POSITION_ASSIGNMENTS` | `positionAssignment` argument was missing                                   |
| `ERR_NOT_FOUND`                    | Neither `positionAssignment.tally` nor the legacy extension carried a value |

Errors come back as the legacy `{ error: { code } }` envelope; wrap with [`unwrap()`](./unwrap.md) if you want them as typed exceptions.

## See also

- The [4.x to 5.0.0 migration guide](../migration-5.0.0) — the table of promoted attributes and their mode-agnostic readers.
- [`migrateTournamentRecord`](./migrate-tournament-record.md) — one-shot helper that lifts the legacy shape to native in place.
- [Round Robin tally policy](../policies/roundRobinTallyPolicy.md) — the policy that drives what the tally contains.

## Stored shapes

8.0.0 writes only the `native` shape. Records stored in the `bridge` and `legacy` shapes by earlier
engines are still read. Use the table above as the shared reference for
[migration](./migrate-tournament-record.md) and the [5.0 migration guide](../migration-5.0.0.md).
The read fallback depends on the record's fields, not on any setting: the first-class attribute wins
when present, otherwise the legacy extension is read.
