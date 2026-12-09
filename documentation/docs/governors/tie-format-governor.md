---
title: tieFormat Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`removeOrphanedTieFormats`](/docs/implementation/validation/removeOrphanedTieFormats). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0). [`tieFormatGenderValidityCheck`](/docs/implementation/validation/tieFormatGenderValidityCheck) keeps its engine route; its full reference moved to the implementation reference as well.

:::

```ts
import { tieFormatGovernor } from 'competition-factory';
```

:::info Also on tools

These tieFormatGovernor queries read no tournament state, so each is also on `tools`, the same function, called with the same params object: `tools.formats.compareTieFormats`, `tools.formats.tieFormatGenderValidityCheck`. See [tools by domain](/docs/tools/tools-overview#domains-stateless-functions-by-subject).

:::

The **tieFormatGovernor** manages the creation, modification, validation, and storage optimisation of `tieFormat` objects, which define the structure and scoring rules for TEAM matchUps.

## Introduction to tieFormats

In team competitions a single "tie" (or "dual match") consists of multiple individual matchUps — singles, doubles, and potentially mixed doubles — played between two teams. A `tieFormat` describes:

1. **What is played** — the collections of singles and doubles matchUps (`collectionDefinitions`)
2. **How value is assigned** — per-matchUp value, per-set value, per-collection value, or per-collection-position value profiles
3. **What it takes to win** — a `winCriteria` object specifying either a `valueGoal` (first to _n_) or `aggregateValue` (total score)
4. **Optional groupings** — `collectionGroups` that bundle collections for group-level value thresholds (e.g. Laver Cup day scoring)

### Structure

```ts
const tieFormat = {
  tieFormatId: 'uuid', // optional — present when centrally stored
  tieFormatName: 'My Format', // optional — human-readable label
  scoreSource: 'DERIVED', // optional — DERIVED (default) or REPORTED; see Score Source below
  winCriteria: {
    valueGoal: 5, // OR aggregateValue: true
  },
  collectionDefinitions: [
    {
      collectionId: 'singles-id',
      collectionName: 'Singles',
      matchUpType: 'SINGLES',
      matchUpCount: 6,
      matchUpValue: 1, // one of: matchUpValue, setValue, scoreValue, collectionValue, collectionValueProfiles
      matchUpFormat: 'SET3-S:6/TB7',
      gender: 'MALE', // optional
      category: {}, // optional
      collectionGroupNumber: 1, // optional — links to a collectionGroup
    },
    // ...more collections
  ],
  collectionGroups: [
    // optional
    { groupNumber: 1, groupName: 'Day 1', groupValue: 3 },
  ],
};
```

### Hierarchical Resolution

A `tieFormat` can be attached at four levels within a tournament record:

| Level              | Property                   | Purpose                                                     |
| ------------------ | -------------------------- | ----------------------------------------------------------- |
| **Event**          | `event.tieFormat`          | Default for all draws in the event                          |
| **DrawDefinition** | `drawDefinition.tieFormat` | Overrides event default for one draw                        |
| **Structure**      | `structure.tieFormat`      | Overrides draw default for one structure (e.g. consolation) |
| **MatchUp**        | `matchUp.tieFormat`        | Overrides all ancestors for one specific matchUp            |

When the factory resolves the active tieFormat for a matchUp it walks **matchUp → structure → draw → event**, returning the first one found. This means you only need to attach a tieFormat at a lower level when it _differs_ from the ancestor default — for instance, shortening formats for rain-delayed matches.

### Score Source

`scoreSource` states where a TEAM matchUp's score comes from, and resolves through the same hierarchy:

| Value      | Meaning                                                                           |
| ---------- | --------------------------------------------------------------------------------- |
| `DERIVED`  | Default. The tie score is computed from the collection matchUps ("lines")         |
| `REPORTED` | The aggregate result is authoritative and the lines are **unpopulated by design** |

`REPORTED` exists for competitions that publish only the team result — "3–2", or a games aggregate — and
never the per-line detail. It makes "no line data exists" distinguishable from "lines not entered yet", and
preserves the reported score and winningSide against recalculation from empty lines. Declared on the event
tieFormat, it applies to every tie in the event without touching them individually.

See [Score source — derived vs reported](/docs/concepts/tieFormat#score-source--derived-vs-reported) for the
full semantics and how it differs from [`disableTieAutoCalc`](/docs/governors/matchup-governor#disabletieautocalc).

### Named Tie Formats

Federation and league formats (`COLLEGE_DEFAULT`, `USTA_COLLEGE`, `COLLEGE_D3`, `LAVER_CUP`, …) are published by the
catalogue package, `@courthive/competition-catalogue`, not by the factory. The factory resolves no names: pass the
format as a `tieFormat` object, for example `resolveTieFormat('USTA_COLLEGE')` from the catalogue package.

`valueGoal` is the value at which a tie is **clinched**, so for a straightforward format it is the majority
of the value the format can award — one more than half. The college formats show why the distinction
matters:

| Fixture           | Structure                                    | Max value | `valueGoal` |
| ----------------- | -------------------------------------------- | --------- | ----------- |
| `COLLEGE_DEFAULT` | doubles collection worth 1 point + 6 singles | 7         | 4           |
| `USTA_COLLEGE`    | same doubles-point structure                 | 7         | 4           |
| `COLLEGE_D3`      | 3 doubles worth 1 each + 6 singles           | 9         | 5           |
| `COLLEGE_JUCO`    | same all-nine structure                      | 9         | 5           |

A goal set above the majority does not merely delay the clinch — it can leave a completed tie with **no
winner at all**. `COLLEGE_DEFAULT` carried `valueGoal: 5` against a seven-point structure until 2026-08-09,
so a dual won 4-3 reached no goal and produced no winning side.

Not every format is a bare majority: `USTA_OZAKI_CUP` (23 of 36) and `USTA_SECTION_BATTLE` (9 of 13)
deliberately set a higher bar, and `TEAM_DOUBLES_3_AGGREGATION`, `USTA_TOC` and `USTA_WTT_ITT` use
`aggregateValue` instead of a goal.

### Collection identity

The published formats carry **no `collectionId`** — and cannot. A `collectionId` identifies a collection
_instance_ within a record, and matchUps reference it; a shared fixture holding one would hand every record
that used it the same collection identities.

The factory therefore **mints collectionIds when a tieFormat is attached** — on a copy, so the object you
passed (often the shared fixture itself) is never stamped. Consuming a fixture directly is safe:

```ts
import { resolveTieFormat } from '@courthive/competition-catalogue';
const { event } = engine.addEvent({
  event: { eventName: 'Dual', eventType: TEAM, tieFormat: resolveTieFormat('USTA_COLLEGE') },
});
// event.tieFormat.collectionDefinitions each carry a freshly minted collectionId
```

Two records built from the same fixture get **distinct** collection identities, which is the point.

> Before 2026-08-09 this minting did not happen on that path: `addEvent` minted for a `tieFormatName` but
> only validated a supplied tieFormat object. Lines were then generated with `collectionId: null`, could not
> be attributed to their collection, and the tie never scored — a completed 4-3 dual stayed `TO_BE_PLAYED`.
> `validateTieFormat` still reports such a tieFormat valid unless called with `checkCollectionIds: true`.

### Centralised Storage with `tieFormatId`

Rather than duplicating identical tieFormat objects on every draw, structure, and matchUp, the factory supports **centralised storage**:

- Unique tieFormat objects are stored in `event.tieFormats[]` (an array on the event).
- Each entry has a `tieFormatId` (UUID).
- Draws, structures, and matchUps reference them via a `tieFormatId` property instead of an inline `tieFormat`.

This dramatically reduces storage for tournaments with many team matchUps sharing the same format. Use [`aggregateTieFormats`](#aggregatetieformats) to deduplicate inline tieFormats into centralised references, and [`removeOrphanedTieFormats`](#removeorphanedtieformats) to clean up entries that are no longer referenced.

### Value Assignment

Each `collectionDefinition` uses exactly one of these scoring mechanisms:

| Property                  | Meaning                                                                 |
| ------------------------- | ----------------------------------------------------------------------- |
| `matchUpValue`            | Fixed value awarded per matchUp win                                     |
| `setValue`                | Value awarded per set win                                               |
| `scoreValue`              | Value awarded per game/point won (typically used with `aggregateValue`) |
| `collectionValue`         | Value awarded for winning the majority of matchUps in the collection    |
| `collectionValueProfiles` | Per-position value array (e.g. `[{ collectionPosition: 1, value: 2 }]`) |

A `collectionGroup` can additionally define a `groupValue` threshold across multiple collections.

See the [tieFormat concepts page](../concepts/tieFormat.mdx) for detailed examples and the [type definitions](../types/typedefs.mdx#tieformat) for the full type.

---

## Examples on this page

The examples below that change a tieFormat work on a TEAM event added to the loaded tournament here: a draw of four
teams, each playing three DOUBLES and six SINGLES lines.

<!-- docs-fences:setup — the TEAM event the examples below change -->

```ts
const { tournamentRecord: record } = tournamentEngine.getTournament();
mocksEngine.modifyTournamentRecord({
  tournamentRecord: record,
  eventProfiles: [{ eventType: TEAM, eventId: 'team-event', drawProfiles: [{ drawId: 'team-draw', drawSize: 4 }] }],
});
tournamentEngine.setState(record);

const teamEventId = 'team-event';
const { tieFormat: eventTieFormat } = tournamentEngine.getTieFormat({ eventId: teamEventId });
const doublesId = eventTieFormat.collectionDefinitions.find((c) => c.matchUpType === DOUBLES).collectionId;
const singlesId = eventTieFormat.collectionDefinitions.find((c) => c.matchUpType === SINGLES).collectionId;
```

---

## addCollectionDefinition

Adds a `collectionDefinition` to the specified target, either `matchUp`, `structure`, `drawDefinition` or `event`.

```ts
const result = engine.addCollectionDefinition({
  updateInProgressMatchUps: true, // defaults to true; in progress matchUps have matchUpStatus: IN_PROGRESS
  // will be validated
  collectionDefinition: {
    collectionName: 'Mixed Doubles',
    matchUpType: DOUBLES,
    matchUpCount: 1,
    matchUpValue: 1,
    matchUpFormat: 'SET1-S:8/TB7',
  },
  tieFormatName: 'With mixed', // if not provided, existing tieFormatName will be deleted
  // structureId — optional - if provided only tieFormat on structure will be modified
  // matchUpId — optional - if provided only tieFormat on matchUp will be modified
  eventId: teamEventId, // optional - if provided only tieFormat on event will be modified
  // drawId — required if structureId is specified; if provided without structureId only tieFormat on drawDefinition will be modified
  // uuids — optional - array of UUIDs to use for newly created matchUps
});
```

**Notes:**

- Correctly handles both inline `tieFormat` and centralised `tieFormatId` references
- When the target uses a `tieFormatId`, the centralised entry in `event.tieFormats[]` is updated (or a new entry created if the ID is shared)

---

## addCollectionGroup

```ts
engine.addCollectionGroup({
  collectionIds: [doublesId, singlesId],
  tieFormatName: 'Swelled',
  groupDefinition: { groupName: 'Day 1', groupValue: 5 },
  // structureId — optional - if provided only tieFormat on structure will be modified
  // matchUpId — optional - if provided only tieFormat on matchUp will be modified
  eventId: teamEventId, // optional - if provided only tieFormat on event will be modified
  // drawId — required if structureId is specified; if provided without structureId only tieFormat on drawDefinition will be modified
});
```

---

## aggregateTieFormats

Deduplicates all tieFormats within a tournament by consolidating identical inline tieFormats into the `event.tieFormats[]` array and replacing them with `tieFormatId` references.

```ts
const { addedCount } = engine.aggregateTieFormats();
```

**Returns:**

```ts
{
  success: boolean;
  addedCount: number; // number of unique tieFormats added to event.tieFormats arrays
}
```

**Purpose:** Normalises tieFormat storage by moving duplicate inline tieFormats to the event-level registry and replacing them with `tieFormatId` references. This reduces data duplication and tournament record size.

**When to use:**

- After importing tournament data that may have duplicate tieFormats
- Before exporting tournament data to reduce file size
- After bulk modifications to tieFormats across multiple structures/matchUps
- To optimise tournament record storage

**Notes:**

- Scans all events in the tournament
- Compares tieFormats using `compareTieFormats()` to identify duplicates
- Converts event, drawDefinition, structure, and matchUp-level inline tieFormats to references
- Generates new `tieFormatId` UUIDs for newly aggregated formats
- Only processes TEAM matchUps
- Safe to run multiple times (idempotent)

---

## compareTieFormats

Compares two tieFormat objects to determine if they are functionally equivalent.

```ts
const renamed = {
  ...eventTieFormat,
  collectionDefinitions: eventTieFormat.collectionDefinitions.map((c) => ({ ...c, collectionName: 'Renamed' })),
};
const { different } = engine.compareTieFormats({
  considerations: { collectionName: false }, // optional { collectionName?: boolean; collectionOrder?: boolean };
  ancestor: eventTieFormat,
  descendant: renamed,
});

if (!different) {
  console.log('TieFormats are equivalent');
}
```

**Returns:**

```ts
{
  different: boolean; // true if tieFormats differ, false if equivalent
  matchUpFormatDifferences: string[]; // matchUpFormats found in only one of the two
  matchUpCountDifference: number; // descendant total matchUps minus ancestor total
  valueDifference: number; // descendant total value minus ancestor total
  nameDifference: boolean; // only when considerations.collectionName
  orderDifference: boolean; // only when considerations.collectionOrder
  descendantDifferences: { collectionIds; collectionsValue; groupsCount };
  ancestorDifferences: { collectionIds; collectionsValue; groupsCount };
  descendantDesc?: string;
  ancestorDesc?: string;
  invalid: 0 | { collectionId: string }[]; // collections without exactly one value assignment
  success: boolean;
}
```

**Parameters:**

- `ancestor` - The reference tieFormat to compare against
- `descendant` - The tieFormat to compare
- `considerations` - Optional comparison options:
  - `collectionName: boolean` - Whether to consider collection names in comparison (default: false)
  - `collectionOrder: boolean` - Whether order of collections matters (default: false)

**Notes:**

- Used internally by `aggregateTieFormats()` to identify duplicates
- Ignores `tieFormatName`; ignores collection names unless specified in considerations
- Ignores collection order unless specified in considerations
- Compares collection definitions, matchUp formats, scoring values, and gender constraints

---

## getTieFormat

Retrieves the tieFormat for a specific matchUp, structure, draw, or event, following the hierarchical resolution order.

```ts
const {
  tieFormat, // resolved tieFormat for the matchUp
  matchUp, // the matchUp object
  structure, // the structure object
} = engine.getTieFormat({
  matchUpId, // optional - matchUp to get tieFormat for
  structureId, // optional - structure to get tieFormat for
  drawId, // optional - draw to get tieFormat for
  eventId, // optional - if provided, returns event-level tieFormat only
});
```

**Returns:**

```ts
{
  tieFormat?: TieFormat;
  matchUp?: MatchUp;
  structure?: Structure;
  error?: ErrorType;
}
```

**Resolution hierarchy:**

1. MatchUp-level tieFormat (most specific)
2. Structure-level tieFormat
3. Draw-level tieFormat
4. Event-level tieFormat (least specific)

At each level, both inline `tieFormat` and `tieFormatId` references (resolved against `event.tieFormats[]`) are checked.

**Notes:**

- Only applies to TEAM matchUps
- Returns the first tieFormat found in the hierarchy
- Use `drawId` and `structureId` for performance optimisation

---

## modifyCollectionDefinition

Modifies the `collectionName` and/or `matchUpFormat` for targeted `collectionId` within the `tieFormat` specified by `eventId`, `drawId`, `structureId` or `matchUpId`.

```ts
engine.modifyCollectionDefinition({
  collectionName: 'Doubles', // optional
  matchUpFormat: 'SET1-S:8/TB7', // optional
  collectionId: doublesId, // required
  // structureId — required if modifying tieFormat for a structure
  // matchUpId — required if modifying tieFormat for a matchUp
  eventId: teamEventId, // required if modifying tieFormat for a event
  // drawId — required if modifying tieFormat for a drawDefinition or a structure
  // gender — optional
  // referenceGender — optional - checked against in place of the event's gender
  enforceGender: true, // optional - false skips the gender check

  // value assignment, only one is allowed to have a value
  // collectionValueProfiles — optional - [{ collectionPosition: 1, value: 2 }] - there must be a value provided for all matchUp positions
  collectionValue: 1, // optional - value awarded for winning more than half of the matchUps in the collection
  // matchUpValue — optional - value awarded for each matchUp won
  // scoreValue — optional - value awarded for each game or point won (points for tiebreak sets)
  // setValue — optional - value awarded for each set won
});
```

A changed `gender` is checked against the event's gender, as `addCollectionDefinition` checks an added collection: a `FEMALE` collection in a `MALE` event, or `MIXED` singles in a `MIXED` event, is refused with `INVALID_GENDER`. The check is skipped when `enforceGender` is false or the `matchUpActions` policy sets `participants.enforceGender: false`. A collection whose gender does not change is not checked again. `modifyTieFormat` changes each existing collection this way, so the same check applies to it.

### Encounter-specific type conversion and Captain's Choice

The
[Captain's Choice specification](../concepts/collectionMatchUpTypeChoice.mdx) describes `matchUpTypeOptions`,
unresolved placeholders, selection and `resetMatchUpTypeChoice: true`. Fixed SINGLES/DOUBLES collections
can also use the existing concrete-type conversion, without becoming choice collections.
A captain's choice is resolved to one concrete `SINGLES` or `DOUBLES` type for both sides of the collection
in one TEAM encounter. Different encounters can resolve the same event collection differently.

```ts
const encounter = engine
  .allDrawMatchUps({ drawId: 'team-draw', matchUpFilters: { matchUpTypes: [TEAM] } })
  .matchUps.find((m) => m.roundNumber === 1);

engine.modifyCollectionDefinition({
  drawId: 'team-draw',
  matchUpId: encounter.matchUpId, // the parent TEAM encounter, not a child rubber
  collectionId: doublesId,
  matchUpType: 'SINGLES',
  clearCollectionAssignments: true, // explicit: remove existing assignments in this collection only
  // tieFormatUuids: ['caller-supplied-new-id'], // required if a shared centralized format must fork
});
```

The mutation changes the encounter's effective collection definition and every affected child rubber.
It preserves matchUp IDs, collection positions, schedules (including placement locks), team membership,
other collection assignments and other encounters. It does not choose a remaining singles player or invent
a doubles partner. Without explicit clearing, existing assignments cause refusal. Clearing inherited
assignments writes a local lineup override; the draw's lineup and shared pair participant records remain.
The existing assignment methods can then populate the resolved singles/doubles rubbers.

Affected rubbers must be TO_BE_PLAYED, without a winner, entered set scores, scoredTime, or actual-play
timeItems. Overrides do not permit converting played rubbers. An untouched collection can change while
another collection is underway, but an encounter with a result cannot change. A type change rechecks
the resulting gender/type combination even when gender is unchanged. Schedule locks pin placement;
they do not prohibit a type change that preserves that placement.

The mutation preflights the whole affected collection and validates the proposed tieFormat before writing.
It announces each changed child and the final parent. A shared centralized format requires a caller-supplied
ID pool so independent executions create the same fork. Missing/colliding IDs are refused before writes.

Current boundaries: draw/event/structure-wide type conversion remains NOT_IMPLEMENTED; changing type
and count together is refused. Independent per-position choices, choice eligibility/deadlines, agreement
between captains, UI integration and migration of NOC extensions are not implemented. `modifyTieFormat`
checks every removal, collection change and addition before it writes the first of them.

---

## modifyTieFormat

Both modifies the `tieFormat` on the target `event`, `drawDefinition`, `structure` or `matchUp` and adds/deletes `tieMatchUps` as necessary.

```ts
// the event's tieFormat with one SINGLES line fewer
const modifiedTieFormat = {
  ...eventTieFormat,
  collectionDefinitions: eventTieFormat.collectionDefinitions.map((c) =>
    c.collectionId === singlesId ? { ...c, matchUpCount: 5 } : c,
  ),
};
engine.modifyTieFormat({
  considerations: { collectionName: true }, // optional { collectionName?: boolean; collectionOrder?: boolean };
  modifiedTieFormat, // will be compared to existing tieFormat that is targeted and differences calculated
  tournamentId, // required
  // structureId — required if modifying tieFormat for a structure
  // matchUpId — required if modifying tieFormat for a matchUp
  eventId: teamEventId, // required if modifying tieFormat for a event
  // drawId — required if modifying tieFormat for a drawDefinition or a structure
});
```

---

## orderCollectionDefinitions

Modify the array order of `tieFormat.collectionDefinitions` for an `event`, a `drawDefinition`, `structure`, or `matchUp`.

```ts
engine.orderCollectionDefinitions({
  orderMap: { [singlesId]: 1, [doublesId]: 2 }, // collectionId: position
  tournamentId, // required
  // structureId — required if modifying tieFormat for a structure
  // matchUpId — required if modifying tieFormat for a matchUp
  eventId: teamEventId, // required if modifying tieFormat for a event
  // drawId — required if modifying tieFormat for a drawDefinition or a structure
});
```

**Notes:**

- Correctly handles both inline `tieFormat` and centralised `tieFormatId` references

---

## removeCollectionDefinition

```ts
engine.removeCollectionDefinition({
  updateInProgressMatchUps: true, // optional; defaults to true
  tieFormatComparison: false, // optional; defaults to false; when true will not delete unique collections on unscored matchUps
  tieFormatName: 'Singles only', // any time a collectionDefinition is modified a new name must be provided
  tournamentId, // required
  collectionId: doublesId, // required - id of collectionDefinition to be removed
  // structureId — optional - if removing from tieFormat associated with a specific structure
  // matchUpId — optional - if removing from tieFormat associated with a specific matchUp
  eventId: teamEventId, // optional - if removing from tieFormat associated with an event
  // drawId — required if structureId is specified or if tieFormat associated with drawDefinition is to be modified
});
```

**Notes:**

- Correctly handles both inline `tieFormat` and centralised `tieFormatId` references
- Removes associated `tieMatchUps` and `collectionAssignments` from affected matchUps
- With `eventId` and no `drawId`, the collection is removed from the event's `tieFormat` and from the TEAM matchUps in
  every draw of the event; on an event with no draws only the event's `tieFormat` changes

---

## removeCollectionGroup

Removes a `collectionGroup` from the `tieFormat` found for the `event`, `drawDefinition`, `structure` or `matchUp`; recalculates `winCriteria`.

```ts
// a group to remove
engine.addCollectionGroup({
  collectionIds: [doublesId, singlesId],
  groupDefinition: { groupName: 'Day 1', groupValue: 5 },
  eventId: teamEventId,
});

engine.removeCollectionGroup({
  updateInProgressMatchUps: true, // optional - defaults to true
  tieFormatName: 'New tieFormat', // if no name is provided then there will be no name
  collectionGroupNumber: 1,
  tournamentId, // required
  // structureId — optional
  // matchUpId — optional
  eventId: teamEventId, // optional
  // drawId — optional; required if structureId is targeted
});
```

---

## removeOrphanedTieFormats

**Removed in 8.0.0.** This governor route has no public replacement. See the [`removeOrphanedTieFormats` reference](/docs/implementation/validation/removeOrphanedTieFormats).

## tieFormatGenderValidityCheck

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`tieFormatGenderValidityCheck`](/docs/implementation/validation/tieFormatGenderValidityCheck).

## validateCollectionDefinition

The governor export was removed in 8.0.0. Adding a collection definition still validates it. [Implementation reference](/docs/implementation/validation/validateCollectionDefinition)
