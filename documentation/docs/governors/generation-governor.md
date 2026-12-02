---
title: Generation Governor
---

:::warning Governor API transition at 8.0.0

Some methods on this page are candidates for removal from production engine exports at the 8.0.0 boundary. Their implementation references have moved: [`generateDrawStructuresAndLinks`](/docs/implementation/draws/generateDrawStructuresAndLinks), [`generateStatCrew`](/docs/implementation/records/generateStatCrew). Existing 7.x routes remain available; final decisions and external-integrator confirmations are tracked in the [transition index](/docs/implementation/engine-api-transition-8).

:::

```js
import { generationGovernor } from 'competition-factory';
```

## Rotating Partner Pairings

`generateAmericanoPairings({ participantIds, seed, roundsCount })` returns a deterministic individual partnership rotation as doubles-side memberships. `generateMexicanoPairings({ standings, seed })` returns one round grouped by individual points scored. Both are pure generators; see [Rotating Partner Pairing](../concepts/draw-types/rotating-partner-pairing.md) for guarantees, inputs and integration limits.

## drawMatic

**[drawMatic](/docs/concepts/draw-types/drawmatic)** is a dynamic round generator for AD_HOC draws which produces participant pairings with previous opponent and team member avoidance.
When `{ scaleName, scaleAccessor }` values are present, participants will be paired for level-based play.

The number of rounds (`roundsCount`) that can be generated is limited to **# participants - 1**, which is the normal size of a Round Robin, unless `{ enableDoubleRobin: true }`, in which case the upper limit is **(# participants - 1) \* 2**.

The number of participants is determined by the number of **entries** or the number of valid `{ participantIds }` provided.

:::info
Inspired by the work of the Constantine who runs spectacular D3 College Tennis events using this format for flexible round generation when teams arrive and depart on different days.
:::

```js
const { matchUps, roundResults } = engine.drawMatic({
  restrictRoundsCount, // optional boolean defaults to true; set to false for unlimited roundsCount
  restrictEntryStatus, // optional - only allow STRUCTURE_SELECTED_STATUSES
  enableDoubleRobin, // optional - allows roundsCount <= (drawSize - 1) * 2
  generateMatchUps, // optional - defaults to true; when false only returns { participantIdPairings }
  minimizeDelta, // boolean - force minimum delta in ratings; good for first round
  participantIds, // optional array of [participantId] to restrict enteredParticipantIds which appear in generated round
  maxIterations, // optional - defaults to 5000; can be used to set a limit on processing overhead
  structureId, // optional; if no structureId is specified find the latest AD_HOC stage which has matchUps
  matchUpIds, // optional array of uuids to be used when generating matchUps
  eventType, // optional - override eventType of event within which draw appears; e.g. to force use of SINGLES ratings in DOUBLES events

  dynamicRatings, // optional boolean - generate dynamic ratings from previous round results
  refreshDynamic, // optional boolean - ignore previously generated dynamic values
  scaleAccessor, // optional - string to access value within scaleValue, e.g. 'wtnRating'
  scaleName, // optional - custom rating name to seed dynamic ratings

  roundsCount, // REQUIRED - number of rounds to generate; limited to (1 - drawSize) unless { enableDoubleRobin: true }
  drawId, // REQUIRED - drawId for which matchUps will be generated
});
for (const { ratingChanges } of roundResults ?? []) {
  if (ratingChanges) engine.addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true });
}
```

---

## generateAdHocMatchUps

Draws with `{ drawType: AD_HOC }` allow `matchUps` to be dynamically added. In this type of draw there is no automatic participant progression between rounds. Participant assignment to `matchUps` is done manually, or via **[drawMatic](/docs/concepts/draw-types/drawmatic)**. A playable round should use each individual at most once. `drawMatic` enforces this when choosing pairings. For compatibility, `generateAdHocMatchUps` treats caller-supplied `participantIdPairings` as explicit output: it uses their actual count, bypasses entry-count capacity estimates, and does not enforce cross-match participant uniqueness. Callers supplying ordinary AD_HOC pairings must enforce that themselves. Rotating-partner round application validates individual uniqueness before inserting matchUps. The default output cap remains 32; a conflicting explicit `matchUpsCount` is refused.

```js
const { matchUps } = engine.generateAdHocMatchUps({
  restrictMatchUpsCount, // optional boolean defaults to true; set to false for unlimited matchUpsCount
  participantIdPairings, // optional - array of array of pairings [['id1', 'id2'], ['id3', 'id4']]
  matchUpsCount, // optional - number of matchUps to generate; defaults to calc from entries
  roundNumber, // optional - specify round for which matchUps will be generated
  structureId, // required only if there is more than one structure
  matchUpIds, // optional - if matchUpIds are not specified UUIDs are generated
  newRound, // optional - boolean defaults to false - whether to auto-increment to next roundNumber
  drawId, // required - drawId of drawDefinition in which target structure is found
});
```

---

## generateAdHocRounds

```js
const { matchUps } = engine.generateAdHocRounds({
  restrictMatchUpsCount, // optional boolean defaults to true; set to false for unlimited matchUpsCount
  restrictRoundsCount, // optional boolean defaults to true; set to false for unlimited roundsCount
  enableDoubleRobin, // optional - allows roundsCount <= (drawSize - 1) * 2
  matchUpsCount, // optional - number of matchUps to generate per round; defaults to calc from entries
  roundNumber, // optional - specify round for which matchUps will be generated
  structureId, // required only if there is more than one structure
  roundsCount, // defaults to 1
  matchUpIds, // optional - if matchUpIds are not specified UUIDs are generated
  newRound, // optional - boolean defaults to false - whether to auto-increment to next roundNumber
  drawId, // required - drawId of drawDefinition in which target structure is found
});
```

---

## generateConsolationStructure

Generates a consolation structure with matchUps using the factory's standard generator pipeline, without modifying any draw definition. The resulting structure can then be attached to a draw via `attachConsolationStructures`.

This separation is important for client/server architectures where the structure must be generated locally (pure computation) and attached via the execution queue (server-first mutation).

```js
const { structures } = engine.generateConsolationStructure({
  structureType, // optional - defaults to AD_HOC; any valid draw type
  structureName, // optional - defaults to 'Consolation'
  drawSize, // optional - defaults to 2
  matchUpFormat, // optional - scoring format
  matchUpType, // optional - SINGLES, DOUBLES, TEAM
});

// The returned structure has stage: CONSOLATION and a generated structureId.
// For AD_HOC, matchUps is empty (added dynamically).
// For elimination types, matchUps contains the full bracket.

// Attach to a draw with LOSER links:
engine.attachConsolationStructures({
  drawId,
  structures,
  links: [
    {
      linkType: 'LOSER',
      source: { roundNumber: 1, structureId: mainStructureId },
      target: { roundNumber: 1, feedProfile: 'TOP_DOWN', structureId: structures[0].structureId },
    },
  ],
});
```

**Returns:**

```ts
{
  structures?: Structure[];  // Generated consolation structure(s)
  success?: boolean;
  error?: ErrorType;
}
```

---

## generateAndPopulatePlayoffStructures

Generates values but does not attach them to the `drawDefinition`. Used in conjunction with `attachPlayoffStructures`.

```js
const { structures, links, matchUpModifications } = engine.generateAndPopulatePlayoffStructures({
  requireSequential, // boolean defaults to true; only applies to Round Robin; require finishingPositions to be sequential
  roundNumbers: [3], // optional if playoffPositions not provided; roundNumbers of structure to be played off.
  roundProfiles, // optional - source roundNumbers as Object.keys with depth as Object.values, e.g. [{ 1: 2}, {2: 1}]
  playoffPositions: [3, 4], // optional if roundNumbers not provided; finishing positions to be played off.
  playoffStructureNameBase, // optional - Root word for default playoff naming, e.g. 'Playoff' for 'Playoff 3-4'
  exitProfileLimit, // limit playoff rounds generated by the attributes present in playoffAttributes
  playoffAttributes, // optional - mapping of either exitProfile or finishingPositionRange to structure names (see Finishing Positions concept)
  playoffGroups, // optional - only applies to Playoffs from ROUND_ROBIN: { structureNameMap: {}, finishingPositions: [], drawType }; a drawType a playoff group cannot be built as is refused (UNRECOGNIZED_DRAW_TYPE)
  roundLimit: 2, // optional - cap the rounds of each generated structure; recorded as structure.roundLimit
  roundLimits: { 1: 1 }, // optional - per SOURCE roundNumber cap; overrides roundLimit for that structure
  structureId,
  drawId,
});
```

---

## generateDrawDefinition

This is a convenience method which handles most use cases for draw generation. See examples in [Basic Usage](../concepts/draws-overview.mdx#basic-usage), [Avoidance Policies](../concepts/accessors.mdx#avoidance-policies), [Nationality-Based Draws](../concepts/accessors.mdx#nationality-based-draws), [Pre-Defined Draw Types](../concepts/draw-types.md#pre-defined-draw-types), [Manual Entry Selection](../concepts/events/entries.mdx#manual-entry-selection), and 4 more.

The `automated` parameter is "truthy" and supports placing only seeded participants and any byes which are adjacent to seeded positions.
Support for this scenario is provided to enable some unique positioning strategies where unseeded participants have some agency in the selection process.

A draw is generated from its MAIN stage. A `stage` other than `MAIN` is refused with `INVALID_STAGE` (7.32.0; before, it
was refused as `STRUCTURE_NOT_FOUND`). Generate a qualifying-only draw with `qualifyingOnly: true` and `qualifyingProfiles`:
see [Qualifying first](../concepts/draws-overview.mdx#qualifying-first).

```js
const drawDefinitionValues = {
  eventId, // optional - used to find any avoidance policies to be applied
  drawSize, // number of drawPositions in the first draw structure
  drawType, // optional - defaults to SINGLE_ELIMINATION
  drawName, // cutom name for generated draw structure(s)
  drawEntries, // array of entries, equal to or a subset of event.entries
  automated, // optional - whether or not to automatically place participants in structures; true/false or 'truthy' { seedsOnly: true }
  matchUpType, // optional - SINGLES, DOUBLES, or TEAM
  matchUpFormat, // optional - default matchUpFormatCode for all contained matchUps
  playoffMatchUpFormat, // optional - relevant for ROUND_ROBIN_WITH_PLAYOFF
  hydrateCollections, // optional - propagate { category, gender } for event to collectionDefinitions in tieFormats
  tieFormat, // optional - { collectionDefinitions, winCriteria } for 'dual' or 'tie' matchUps
  seedsCount, // optional - number of seeds to generate if no seededParticipants provided
  seededParticipants, // optional - { participantId: 'id', seedNumber: 1, seedValue, '1' }
  seedingScaleName, // optional - custom scale for determining seeded participants

  // { positioing: WATERFALL } seeding for ROUND_ROBIN structures
  // { positioning: CLUSTER } or { positioning: SEPARATE } seeding for elimination structures
  // { groupSeedingThreshold: 5 } will set seedValue to lowest value within all groups where seedNumber is > 5
  seedingProfile, // optional { positioning, groupSeedingThreshold }

  qualifyingPlaceholder, // optional boolean - generate a placeholder qualifying structure if qualifiersCount and no qualifyingProfiles
  qualifiersCount, // optional - how many positionsAssignments will have { qualifier: true }; with qualifying or a placeholder, a MAIN with no entries places them when it is positioned
  qualifyingOnly, // optional boolean - generate only qualifying structures with MAIN placeholder; drawEntries with entryStage: QUALIFYING are included
  qualifyingProfiles, // optional array [{ roundTarget, structureProfiles: [{ drawSize, seedsCount, seedingScaleName, qualifyingPositions }]}]

  pairingProfile: {
    // optional - for AD_HOC - applies a pairing SHAPE to round generation
    shape: ROUND_ROBIN, // every entrant meets every other entrant
    encounters: 2, // optional - 2 = double round robin, 3 = triple; defaults to 1
    mirrored: true, // optional - alternating encounters swap side order (home-and-home); defaults to true
  },
  enableDoubleRobin, // optional boolean - for AD_HOC/DrawMatic - allow roundsCount up to (entrants - 1) * 2

  structureOptions: {
    // optional - for ROUND_ROBIN - { groupSize, playoffGroups }
    groupSize, // e.g. 4 participants per group; an explicit groupSize raises groupSizeLimit to match
    groupSizeLimit: 8, // optional - explicit limit wins over the groupSize-implied one
    playoffGroups: [
      { finishingPositions: [1], structureName: 'Gold Flight', drawType }, // drawType defaults to SINGLE_ELIMINATION
      { finishingPositions: [2], structureName: 'Silver Flight', drawType }, // drawType can also be COMPASS or FIRST_MATCH_LOSER_CONSOLATION
    ],
    // a playoff group's drawType must be one the factory can build as a playoff; any other value refuses the whole
    // draw with UNRECOGNIZED_DRAW_TYPE, naming the group in context.playoffGroupIndex. The accepted drawTypes are listed
    // in /docs/concepts/draw-types/round-robin-with-playoff#playoff-group-draw-types

    // optional - for FEED_IN - the size of each fed round, when not the default. A FEED_IN draw is a base draw (the
    // largest power of 2 within drawSize) plus fed positions; by default they enter as early as their count allows
    // (a 48 enters 16 at R2). [8, 8] enters 8 at R3 and 8 at R4: seeds take the latest round, so qualifiers routed to
    // R3 (roundTarget: 3) keep the round before it. Each size must be one of the base draw's round sizes and they must
    // add up to drawSize minus the base, or the draw is refused with INVALID_VALUES.
    feedRoundsProfile: [8, 8],
  },

  withPlayoffs, // optional - add playoff structures from the MAIN structure; supports recursive nesting (see below)

  staggeredEntry, // optional - accepts non-base-2 drawSizes and generates feed arms for "extra" drawPositions
  policyDefinitions, // optional - seeding or avoidance policies to be used when placing participants
  qualifyingPositions, // optional - number of positions in draw structure to be filled by qualifiers
  playoffAttributes, // optional - map of { [finishingPositionRange || exitProfile]: { name: 'customName', abbreviation: 'A' } }
  enforcePolicyLimits, // optional boolean - defaults to true - constrains seedsCount to policyDefinition limits
  voluntaryConsolation, // optional { structureName, structureAbbreviation } - causes voluntary consolation structure to be added
  enforceMinimumDrawSize, // optional boolean - defaults to true - false will allow generation of multi-structure drawTypes with only 2 participants
  drawTypeCoercion, // optional boolean - coerce multi-structure drawTypes to SINGLE_ELIMINATION for drawSize: 2
  ignoreStageSpace, // optional boolean - ignore wildcards count & etc.

  compassAttributes, // optional - provide translations for name mappings
  olympicAttributes, // optional - provide translations for name mappings
};

const { drawDefinition } = engine.generateDrawDefinition(drawDefinitionValues);
```

**Sanctioning limits.** When the tournament's sanctioned event constraints (`sanction.constraints`, else the legacy
`sanctioningConstraints` extension) match the event, generation
refuses, before anything is built, entries that would take a draw stage past its `maxWildcards` (`WILDCARD`
entries) or `maxAlternates` (`ALTERNATE` entries), counting the entries an existing draw (`drawId`) already holds.
The refusal names the excess:

```js
const result = engine.generateDrawDefinition({ eventId, drawSize: 8 });
// result.error: NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS
// result.context: { entryStatus: 'WILDCARD', stage: 'MAIN', limit: 2, count: 3, participantIds: ['...'] }
```

`participantIds` are the entries beyond the limit, in entry order. The same check applies to the `QUALIFYING`
`drawEntries` when qualifying is added to an existing main draw. A sanctioned `WILDCARD` or `ALTERNATE` entry
that cannot be added for any other reason (no open place) is also refused, never dropped. Generating from the
event's entries takes only the entries selected for the structure, so `ALTERNATE` entries are checked when
`drawEntries` carry them. An explicit `ignoreStageSpace: true` and `AD_HOC` draws are exempt; an unsanctioned
event, or one the constraints do not match, is unaffected. Until 2026-11 generation did not apply the limits.

**Entries not placed.** Generating from the event's entries (no `drawEntries`) takes the entries that fit each
stage, in entry order, and leaves the surplus on the event: a `drawSize: 16` from 20 accepted entries holds the
first 16. Generation goes on, and the result carries one `ENTRIES_NOT_PLACED` warning per stage that left entries
out. Adding qualifying to an existing draw (`drawId`) with no `drawEntries` does the same with the event's
`QUALIFYING` entries: the first that fit the qualifying structures, in entry order, and a warning for the rest. A
draw that already holds `QUALIFYING` entries (`drawEntries` carried when its main was generated) keeps those and
takes none from the event. `drawEntries` are the entries the caller chose and are never trimmed: entries that overfill
a new draw are refused, `QUALIFYING` `drawEntries` included when the qualifying structures are generated with the
main, and so are `QUALIFYING` `drawEntries` that overfill the qualifying structures when qualifying is added to an
existing draw, before anything is generated.

**Overfull `drawEntries`.** The refusal is `NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS`, or
`INSUFFICIENT_DRAW_POSITIONS` with `ignoreStageSpace: true`. `ignoreStageSpace` skips the per-entry stage-space
check (and the sanctioned limits); it never admits more entries than the draw has positions. On a new draw with a
main, `QUALIFYING` `drawEntries` skip that check unless `ignoreStageSpace: false` is passed, so overfull ones are
refused with `INSUFFICIENT_DRAW_POSITIONS` when it is unset, and with `NO_STAGE_SPACE_AVAILABLE_FOR_ENTRY_STATUS` when
it is `false`. `QUALIFYING` `drawEntries` that overfill the qualifying structures, on a new draw or one qualifying is
added to, name the counts:

```js
const result = engine.generateDrawDefinition({
  ignoreStageSpace: true,
  qualifyingProfiles,
  drawEntries, // 12 QUALIFYING entries
  eventId,
  drawId, // an existing draw; its qualifying structure has 8 positions
});
// result.error: INSUFFICIENT_DRAW_POSITIONS
// result.context: { stage: 'QUALIFYING', entriesCount: 12, drawPositionsCount: 8 }
```

```js
const result = engine.generateDrawDefinition({ eventId, drawSize: 16 });
// result.success: true
// result.warnings: [{
//   code: 'ENTRIES_NOT_PLACED',
//   message: 'Entries were not placed in the draw: the stage had no place left for them.',
//   stage: 'MAIN', // one warning per stage: MAIN or QUALIFYING
//   participantIds: ['...'], // the entries left out, in entry order
//   count: 4,
//   drawSize: 16, // the stage's draw positions in the generated draw
//   drawId: '...',
//   entries: [{ participantId: '...', entryStatus: 'DIRECT_ACCEPTANCE', reason: 'ERR_UNCHANGED_NO_AVAILABLE_STAGE_SPACE' }],
// }]
```

An exact fit carries no `warnings`. The warning is on the generation result only: `addDrawDefinition` stores the
generated draw, whose entries are the ones placed.

### withPlayoffs — Recursive Playoff Generation {#withplayoffs}

The `withPlayoffs` parameter adds PLAY_OFF structures linked to the MAIN structure via LOSER links.
It supports arbitrary nesting through the `roundPlayoffs` field, enabling custom topologies like COMPASS draws
to be built in a single `generateDrawDefinition()` call.

**Type: `WithPlayoffsArgs`**

```ts
type WithPlayoffsArgs = {
  roundProfiles?: { [key: number]: number }[]; // source round → depth, e.g. [{ 1: 1 }, { 2: 1 }]
  playoffAttributes?: PlayoffAttributes; // naming for generated structures
  playoffStructureNameBase?: string;
  addNameBaseToAttributeName?: boolean;
  finishingPositionNaming?: any;
  finishingPositionLimit?: number;
  playoffPositions?: number[];
  roundOffsetLimit?: number;
  exitProfileLimit?: boolean;
  roundNumbers?: number[];

  // Recursive child playoffs keyed by source round number.
  // Each entry defines sub-playoffs for the structure created
  // from that round's losers at the current level.
  roundPlayoffs?: {
    [roundNumber: number]: WithPlayoffsArgs;
  };
};
```

**Simple example** — 3rd/4th place playoff from semifinal losers:

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 16,
  withPlayoffs: {
    roundProfiles: [{ 4: 1 }],
    playoffAttributes: {
      '0-4': { name: 'Bronze Medal Match', abbreviation: 'BM' },
    },
  },
});
```

**Recursive example** — full COMPASS topology (8 structures, 7 LOSER links) in one call:

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 32,
  drawType: 'SINGLE_ELIMINATION',
  drawName: 'East',
  withPlayoffs: {
    roundProfiles: [{ 1: 1 }, { 2: 1 }, { 3: 1 }],
    playoffAttributes: {
      '0-1': { name: 'West', abbreviation: 'W' },
      '0-2': { name: 'North', abbreviation: 'N' },
      '0-3': { name: 'Northeast', abbreviation: 'NE' },
    },
    roundPlayoffs: {
      1: {
        // West's children
        roundProfiles: [{ 1: 1 }, { 2: 1 }],
        playoffAttributes: {
          '0-1': { name: 'South', abbreviation: 'S' },
          '0-2': { name: 'Southwest', abbreviation: 'SW' },
        },
        roundPlayoffs: {
          1: {
            // South's children
            roundProfiles: [{ 1: 1 }],
            playoffAttributes: {
              '0-1': { name: 'Southeast', abbreviation: 'SE' },
            },
          },
        },
      },
      2: {
        // North's children
        roundProfiles: [{ 1: 1 }],
        playoffAttributes: {
          '0-1': { name: 'Northwest', abbreviation: 'NW' },
        },
      },
    },
  },
});

// Result: 8 structures (East, West, North, South, NE, NW, SE, SW)
//         7 LOSER links connecting them
//         72 total matchUps for a 32-draw COMPASS
```

**How it works internally:**

1. `addPlayoffStructures()` is called for the top-level `withPlayoffs` against the MAIN structure
2. The algorithm snapshots existing LOSER links from the source structure before the call
3. After `addPlayoffStructures()` returns, the newly created LOSER links are identified by diffing
4. For each entry in `roundPlayoffs`, the matching new link's target `structureId` is found
5. The process recurses into the child `WithPlayoffsArgs` using that target structureId

This approach works because `addPlayoffStructures()` mutates `drawDefinition.links` in place
(via `attachPlayoffStructures`), so each recursive level can discover what was just created.

Custom topologies are also supported — you don't need to build a full COMPASS. For example,
a 6-structure partial COMPASS (no Southwest or Southeast) is simply a tree without those branches:

```js
withPlayoffs: {
  roundProfiles: [{ 1: 1 }, { 2: 1 }, { 3: 1 }],
  playoffAttributes: {
    '0-1': { name: 'West', abbreviation: 'W' },
    '0-2': { name: 'North', abbreviation: 'N' },
    '0-3': { name: 'Northeast', abbreviation: 'NE' },
  },
  roundPlayoffs: {
    1: {
      roundProfiles: [{ 1: 1 }],
      playoffAttributes: { '0-1': { name: 'South', abbreviation: 'S' } },
    },
    2: {
      roundProfiles: [{ 1: 1 }],
      playoffAttributes: { '0-1': { name: 'Northwest', abbreviation: 'NW' } },
    },
  },
}
```

See also: [Custom Playoff Topologies](../concepts/draw-links.mdx#custom-playoff-topologies), [addPlayoffStructures](/docs/governors/draws-governor#addplayoffstructures)

With the `drawId` of a draw already in the event (adding qualifying to a generated main), the draw is built on a
**copy** and the record is left as it was: commit the result with
`addDrawDefinition({ drawDefinition, allowReplacement: true })`, which announces it.

---

## generateDrawMaticRound

Typically not called directly. [`engine.drawMatic`](/docs/concepts/draw-types/drawmatic) is a higher level wrapper which automates derivation of `adHocRatings`.

```js
const {
  participantIdPairings,
  candidatesCount,
  iterations,
  matchUps,
  success,
} = generateDrawMaticRound({
  maxIterations,// optional - defaults to 5000
  generateMatchUps = true, // optional - defaults to true; when false only returns { participantIdPairings }
  participantIds, // required
  adHocRatings, // optional { ['participantId']: numericRating }
  structureId, // required
  matchUpIds, // optional array of uuids to be used when generating matchUps
  eventType, // optional - override eventType of event within which draw appears; e.g. to force use of SINGLES ratings in DOUBLES events
  drawId, // required
});
```

---

## generateDrawStructuresAndLinks

**8.0.0 engine-removal candidate.** This 7.x route remains available pending review. The full reference has moved to [`generateDrawStructuresAndLinks`](/docs/implementation/draws/generateDrawStructuresAndLinks). Package-export status is a separate decision.

## generateDrawTypeAndModifyDrawDefinition

Generates draw structures and directly modifies the drawDefinition. Higher-level than `generateDrawStructuresAndLinks`.

```js
const { drawDefinition, matchUpsMap } = engine.generateDrawTypeAndModifyDrawDefinition({
  drawDefinition, // required - drawDefinition to modify
  drawType, // required - draw type to generate
  drawSize, // required - number of draw positions
  matchUpType, // optional - SINGLES, DOUBLES, TEAM
  matchUpFormat, // optional - default matchUpFormat
  tieFormat, // optional - for TEAM matchUps
  structureOptions, // optional - { groupSize, playoffGroups } for ROUND_ROBIN; { feedRoundsProfile } for FEED_IN
  qualifiersCount, // optional - number of qualifier positions
  qualifyingOnly, // optional boolean - generate only qualifying structures with MAIN placeholder
  stageSequence, // optional - target specific stage (1=QUALIFYING, 2=MAIN)
  drawTypeCoercion, // optional boolean - coerce to SINGLE_ELIMINATION for small draws
  modifyOriginal, // optional boolean - defaults to true
  policyDefinitions, // optional - seeding/avoidance policies
  isMock, // optional boolean - for testing
});
```

**Returns:**

```ts
{
  drawDefinition: DrawDefinition;      // Modified drawDefinition
  inContextDrawMatchUps?: MatchUp[];  // All matchUps with context
  matchUpsMap?: MatchUpsMap;          // Map of matchUpIds to matchUp objects
  error?: ErrorType;
}
```

**Difference from generateDrawStructuresAndLinks:**

- `generateDrawTypeAndModifyDrawDefinition` modifies the drawDefinition directly
- `generateDrawStructuresAndLinks` returns structures/links for manual attachment
- This method also generates tieMatchUps for TEAM events
- Handles stage-specific modifications (QUALIFYING vs MAIN)
- Returns complete matchUpsMap and inContext matchUps

**When to Use:**

- Modifying existing draws (changing draw type)
- Regenerating structures after entry changes
- Testing draw modifications
- Building custom draw generation workflows

**Notes:**

- Validates tieFormat for TEAM matchUps
- Generates links between structures automatically
- Notifies subscribers of draw modifications
- Use `modifyOriginal: false` to get modified copy without changing input

---

## generateFlightProfile

Splits event entries into `flightsCount` (# of draws). The `flightProfile` lives on the event (`event.flightProfile`) and holds the attributes `generateDrawDefinition` uses for each flight's draw.

By default every entry with a direct-acceptance status is split. `entriesScope: ENTRIES_SCOPE_UNFLIGHTED` splits only participants who are in no flight and no draw; every draw counts as a flight, including a draw stored without one. `participantIds` and `excludeParticipantIds` narrow the split further. `scaleRange: { min, max }` splits only entries rated within the band (inclusive, on `scaleAttributes`); unrated entries are left out when a band is given. With `appendFlights` it builds flights by rating band: a top flight of everyone rated 4 or better, then the remaining participants. `scaledEntries` orders the split; it does not narrow it.

`appendFlights` adds the new flights after the event's existing flights without touching them or their draws, so flights can be generated while other flights already have draws. New flights are numbered after the highest existing flight number, and default names follow those numbers. A draw stored without a flight is given a `manuallyAdded` flight in the same write. Appending is refused with `EXISTING_FLIGHT` (its `context.participantIds` lists them) if a split participant is already in a flight or a draw. See examples: [Generating Flight Profiles](../concepts/events/flights.mdx#generating-flight-profiles), [Update Existing Profile](../concepts/events/flights.mdx#update-existing-profile), [Complete Example](../concepts/events/flights.mdx#complete-example).

NOTE: The method returns `{ flightProfile, splitEntries }` for testing; `splitEntries` provides a breakdown on how `event.entries` were split across each `flight` within the `event`.

For an explanation of `scaleAttributes` see [Scale Items](../concepts/scaleItems.md).

```js
const scaleAttributes = {
  scaleType: RATING,
  eventType: SINGLES,
  scaleName: 'WTN',
  accessor, // optional - string determining how to access attribute if scaleValue is an object
};

const { flightProfile, splitEntries } = engine.generateFlightProfile({
  eventId, // event for which entries will be split
  attachFlightProfile, // boolean - also attach to event after generation
  scaledEntries, // optional - overrides the use of scaleAttributes, scaleSortMethod, and sortDescending
  scaleAttributes, // defines participant sort method prior to split
  scaleSortMethod, // optional - function(a, b) {} sort method, useful when scaleValue is an object or further proessing is required
  sortDescending, // optional - default sorting is ASCENDING; only applies to default sorting method.
  flightsCount: 3, // number of draws to be created
  deleteExisting: true, // optional - remove existing flightProfile
  splitMethod: SPLIT_WATERFALL, // optional - defaults to SPLIT_LEVEL_BASED
  drawNames: ['Green Flight', 'Blue Flight'], // optional
  drawNameRoot: 'Flight', // optional - used to generate drawNames, e.g. 'Flight 1', 'Flight 2'
  entriesScope, // optional - ENTRIES_SCOPE_ALL (default) or ENTRIES_SCOPE_UNFLIGHTED (flightConstants)
  participantIds, // optional - split only these participants' entries
  excludeParticipantIds, // optional
  appendFlights, // optional - add after the existing flights; with attachFlightProfile, writes them to the event
  scaleRange, // optional - { min, max }: split only entries rated within the band; unrated entries are left out
});

const {
  flights: [
    {
      drawId, // unique identifier for generating drawDefinitions
      drawName, // custom name for generated draw
      drawEntries, // entries allocated to target draw
    },
  ],
} = flightProfile;

// use flight information to generate drawDefinition
const {
  flights: [flight],
} = flightProfile;

Object.assign(drawDefinitionValues, flight);
const { drawDefinition } = engine.generateDrawDefinition(drawDefinitionValues);
```

---

## generateLineUps

Generates lineUps for TEAM events which have selected teams with ranked or rated individualParticipants. Individual TEAM participants are assigned line positions based on the scale specified.

```js
const scaleAccessor = {
  scaleName: categoryName,
  scaleType: RANKING,
  sortOrder, // optional - ASCENDING or DESCENDING - defaults to ASCENDING
};
const { lineUps, participantsToAdd } = engine.generateLineUps({
  useDefaultEventRanking, // optional boolen; when true scaleAccessor is not required
  scaleAccessor, // see above
  singlesOnly, // optional boolean - when true SINGLES rankings will be used for DOUBLES position assignment
  attach, // optional boolean - when true the lineUps will be attached to the drawDefinition specified by drawId
  exclusiveSingles, // optional boolean - a player fills at most one SINGLES position: two SINGLES collections get two players
  drawId,
});
```

Players are chosen from each team's own roster, by the collection's gender where it has one. A player who also belongs to another team of the event (on its roster, or in its lineUp in any of the event's draws) is placed in neither: one player, one team, per event. Without `exclusiveSingles` a player may fill a position in each of two SINGLES collections; across DOUBLES collections (men's and mixed, say) a player may always play in each.

---

## generateQualifyingStructure

```js
let { structure, link } = engine.generateQualifyingStructure({
  targetStructureId, // required: structure for which participants will qualify
  qualifyingPositions, // optional: specify the # of qualifyingPositions
  qualifyingRoundNumber, // optional: determine qualifyingPositions by # of matchUps in specified round; does not apply to ROUND_ROBIN
  structureOptions, // optional: specific to ROUND_ROBIN generation
  structureName, // optional
  roundTarget, // optional: round of the target structure the qualifiers enter; defaults to 1; carried on link.target.roundNumber
  drawSize,
  drawType, // optional: SINGLE_ELIMINATION (default), ROUND_ROBIN or FEED_IN
  drawId, // required: draw within which target structure appears
});
```

A `FEED_IN` (staggered entry) qualifying structure takes any `drawSize`. It produces `qualifyingPositions`
qualifiers only when they divide `drawSize` at least twice over, so its final round is never before its last fed
round: 12 positions give 4 qualifiers (8 in round 1, 4 fed into round 2), 13 give only 1, and 10 give 5. Anything
else is refused with `INVALID_VALUES`. Qualifying seeds take the fed positions first, the lowest seed numbers in the
latest fed round, and the remaining seeds are spread across round 1. See
[getFeedInQualifyingPositions](./draws-governor.md#getfeedinqualifyingpositions). The same applies to
`structureProfiles` in `qualifyingProfiles` passed to `generateDrawDefinition`.

---

## generateSeedingScaleItems

Used in conjunction with `getEntriesAndSeedsCount` when it is necessary to make use of a custom function for generating `scaledEntries`. See examples: [Client-Implemented Seeding](../concepts/scaleItems.md#client-implemented-seeding), [Using Factory getScaledEntries()](../concepts/scaleItems.md#using-factory-getscaledentries).

```js
const { scaleItemsWithParticipantIds } = engine.generateSeedingScaleItems({
  scaleAttributes,
  scaledEntries,
  stageEntries,
  seedsCount,
  scaleName,
});
```

**Returns:**

```ts
{
  scaleItemsWithParticipantIds: Array<{
    participantId: string;
    scaleItem: ScaleItem;
  }>;
}
```

**Use Cases:**

- Custom seeding logic that requires manual scale generation
- Converting external rating systems to CODES scale format
- Testing seeding scenarios with specific scale values

---

## generateStatCrew

**8.0.0 engine-removal candidate.** This 7.x route remains available pending review. The full reference has moved to [`generateStatCrew`](/docs/implementation/records/generateStatCrew). Package-export status is a separate decision.

## generateVoluntaryConsolation

Generates a voluntary consolation structure for a draw without modifying the draw; attach the result with
`attachConsolationStructures`. Voluntary consolations allow first-round losers to opt into a secondary draw. The
structure is sized from the draw's VOLUNTARY_CONSOLATION stage entries.

```js
const { structures, links } = engine.generateVoluntaryConsolation({
  drawId, // required - draw for which the consolation is generated
  drawType, // optional - defaults to SINGLE_ELIMINATION
  structureName, // optional - custom name (default: 'Voluntary Consolation')
  automated, // optional boolean - auto-position participants
  applyPositioning, // optional boolean - apply positioning policies
  placeByes, // optional boolean - place byes automatically
  matchUpType, // optional - SINGLES, DOUBLES, TEAM
  matchUpFormat, // optional
  tieFormat, // optional - for TEAM matchUps
  seedingProfile, // optional - seeding strategy for consolation
  playoffAttributes, // optional - playoff structure naming
  staggeredEntry, // optional boolean - allow non-power-of-2 sizes
  isMock, // optional boolean - for testing
});
```

**Returns:**

```ts
{
  structures?: Structure[];  // Generated consolation structures
  links?: DrawLink[];        // Links to main structure
  error?: ErrorType;
}
```

The draw is not modified. Attach what was generated:

```js
engine.attachConsolationStructures({ drawId, structures, links });
```

**Purpose:** Creates a consolation draw for first-round losers who opt in voluntarily. Unlike automatic consolations, this requires manual participant selection.

**When to Use:**

- Tournaments with optional consolation draws
- Giving first-round losers a chance to continue playing
- Recreational or participation-focused tournaments
- Testing consolation scenarios

**Notes:**

- Participants must voluntarily opt into the consolation
- Only first-round losers are eligible
- `links` are those within the generated consolation (e.g. for a multi-structure `drawType`); none link it to the main
  structure
- Never attaches; pass `{ structures, links }` to `attachConsolationStructures`
- Separate from `addVoluntaryConsolationStructure` which manages existing consolations

---

## roundRobinGroups

Utility function for generating round robin matchUp pairings within a group.

```js
const { groupMatchUps, uniqueMatchUpGroupings } = roundRobinGroups({
  drawPositions, // array of draw positions in group (e.g., [1, 2, 3, 4])
});

// Example for 4-person group:
// groupMatchUps: [[1,2], [1,3], [1,4], [2,3], [2,4], [3,4]]
```

**Returns:**

```ts
{
  groupMatchUps: number[][];        // All matchUp pairings
  uniqueMatchUpGroupings: number[][]; // Deduplicated pairings
}
```

**Purpose:** Generate all possible matchUp pairings for round robin groups, ensuring each participant plays every other participant once.

**Internal Use:**

- Called by round robin structure generators
- Used in group stage creation
- Ensures complete round robin schedules

**Notes:**

- Returns all pairings (each matchUp appears twice, once for each participant)
- `uniqueMatchUpGroupings` provides deduplicated list
- Used internally by `generateDrawDefinition` for ROUND_ROBIN draws
- Can be used for custom round robin scheduling logic

---
