---
title: Generation Governor
---

:::info[Governor API at 8.0.0]

Removed from this governor in 8.0.0: [`generateDrawStructuresAndLinks`](/docs/implementation/draws/generateDrawStructuresAndLinks). Each link keeps the method's full reference, and the [transition index](/docs/implementation/engine-api-transition-8) names its replacement; see [Migration to 8.0.0](/docs/migration-8.0.0). [`generateStatCrew`](/docs/implementation/records/generateStatCrew) keeps its engine route; its full reference moved to the implementation reference as well.

:::

```ts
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

```ts
const { matchUps, roundResults } = engine.drawMatic({
  restrictRoundsCount: true, // optional boolean defaults to true; set to false for unlimited roundsCount
  restrictEntryStatus: false, // optional - only allow STRUCTURE_SELECTED_STATUSES
  enableDoubleRobin: false, // optional - allows roundsCount <= (drawSize - 1) * 2
  generateMatchUps: true, // optional - defaults to true; when false only returns { participantIdPairings }
  minimizeDelta: false, // boolean - force minimum delta in ratings; good for first round
  maxIterations: 4000, // optional - defaults to 4000; can be used to set a limit on processing overhead
  // participantIds, // optional array of [participantId] to restrict enteredParticipantIds which appear in generated round
  // structureId, // optional; if no structureId is specified find the AD_HOC structure of the latest stage
  // matchUpIds, // optional array of uuids to be used when generating matchUps
  // eventType, // optional - override eventType of event within which draw appears; e.g. to force use of SINGLES ratings in DOUBLES events

  dynamicRatings: false, // optional boolean - generate dynamic ratings from previous round results
  refreshDynamic: false, // optional boolean - ignore previously generated dynamic values
  // scaleAccessor: 'wtnRating', // optional - string to access value within scaleValue
  // scaleName: 'WTN', // optional - custom rating name to seed dynamic ratings

  roundsCount: 1, // optional - defaults to 1; number of rounds to generate; limited to (drawSize - 1) unless { enableDoubleRobin: true }
  drawId: 'docs-adhoc-draw', // REQUIRED - the AD_HOC draw for which matchUps will be generated
});
for (const { ratingChanges } of roundResults ?? []) {
  if (ratingChanges) engine.addDynamicRatings({ modifiedScaleValues: ratingChanges, removePriorValues: true });
}
```

---

## generateAdHocMatchUps

Draws with `{ drawType: AD_HOC }` allow `matchUps` to be dynamically added. In this type of draw there is no automatic participant progression between rounds. Participant assignment to `matchUps` is done manually, or via **[drawMatic](/docs/concepts/draw-types/drawmatic)**. A playable round should use each individual at most once. `drawMatic` enforces this when choosing pairings. For compatibility, `generateAdHocMatchUps` treats caller-supplied `participantIdPairings` as explicit output: it uses their actual count, bypasses entry-count capacity estimates, and does not enforce cross-match participant uniqueness. Callers supplying ordinary AD_HOC pairings must enforce that themselves. Rotating-partner round application validates individual uniqueness before inserting matchUps. The default output cap remains 32; a conflicting explicit `matchUpsCount` is refused.

```ts
const { matchUps } = engine.generateAdHocMatchUps({
  restrictMatchUpsCount: true, // optional boolean defaults to true; set to false for unlimited matchUpsCount
  // participantIdPairings, // optional - array of array of pairings [['id1', 'id2'], ['id3', 'id4']]
  matchUpsCount: 8, // optional - number of matchUps to generate; defaults to calc from entries
  roundNumber: 1, // optional - specify round for which matchUps will be generated
  // structureId, // required only if there is more than one structure
  // matchUpIds, // optional - if matchUpIds are not specified UUIDs are generated
  newRound: false, // optional - boolean defaults to false - whether to auto-increment to next roundNumber
  drawId: 'docs-adhoc-draw', // required - drawId of drawDefinition in which target structure is found
});
```

---

## generateAdHocRounds

```ts
const { matchUps } = engine.generateAdHocRounds({
  restrictMatchUpsCount: true, // optional boolean defaults to true; set to false for unlimited matchUpsCount
  restrictRoundsCount: true, // optional boolean defaults to true; set to false for unlimited roundsCount
  enableDoubleRobin: false, // optional - allows roundsCount <= (drawSize - 1) * 2
  matchUpsCount: 8, // optional - number of matchUps to generate per round; defaults to calc from entries
  roundNumber: 1, // optional - specify round for which matchUps will be generated
  // structureId, // required only if there is more than one structure
  roundsCount: 2, // defaults to 1
  // matchUpIds, // optional - if matchUpIds are not specified UUIDs are generated
  newRound: false, // optional - boolean defaults to false - whether to auto-increment to next roundNumber
  drawId: 'docs-adhoc-draw', // required - drawId of drawDefinition in which target structure is found
});
```

---

## generateAndPopulatePlayoffStructures

Generates values but does not attach them to the `drawDefinition`. Used in conjunction with `attachPlayoffStructures`.

```ts
const { structures, links, matchUpModifications } = engine.generateAndPopulatePlayoffStructures({
  requireSequential: true, // boolean defaults to true; only applies to Round Robin; require finishingPositions to be sequential
  roundNumbers: [3], // optional if playoffPositions not provided; roundNumbers of structure to be played off.
  // roundProfiles, // optional - source roundNumbers as Object.keys with depth as Object.values, e.g. [{ 1: 2}, {2: 1}]
  // playoffPositions: [3, 4], // optional if roundNumbers not provided; finishing positions to be played off.
  playoffStructureNameBase: 'Playoff', // optional - Root word for default playoff naming, e.g. 'Playoff' for 'Playoff 3-4'
  // exitProfileLimit, // limit playoff rounds generated by the attributes present in playoffAttributes
  // playoffAttributes, // optional - mapping of either exitProfile or finishingPositionRange to structure names (see Finishing Positions concept)
  // playoffGroups, // optional - only applies to Playoffs from ROUND_ROBIN: { structureNameMap: {}, finishingPositions: [], drawType }; a drawType a playoff group cannot be built as is refused (UNRECOGNIZED_DRAW_TYPE)
  roundLimit: 2, // optional - cap the rounds of each generated structure; recorded as structure.roundLimit
  roundLimits: { 1: 1 }, // optional - per SOURCE roundNumber cap; overrides roundLimit for that structure
  structureId, // the structure whose rounds are played off
  drawId,
});
```

---

## generateDrawDefinition

This is a convenience method which handles most use cases for draw generation. See examples in [Basic Usage](../concepts/draws-overview.mdx#basic-usage), [Avoidance Policies](../concepts/accessors.mdx#avoidance-policies), [Nationality-Based Draws](../concepts/accessors.mdx#nationality-based-draws), [Pre-Defined Draw Types](../concepts/draw-types.md#pre-defined-draw-types), [Manual Entry Selection](../concepts/events/entries.mdx#manual-entry-selection), and 4 more.

The `automated` parameter is "truthy" and supports placing only seeded participants and any byes which are adjacent to seeded positions.
Support for this scenario is provided to enable some unique positioning strategies where unseeded participants have some agency in the selection process.

A draw is generated from its MAIN stage. A `stage` other than `MAIN` is refused with
`INVALID_STAGE`. Generate a qualifying-only draw with `qualifyingOnly: true` and `qualifyingProfiles`:
see [Qualifying first](../concepts/draws-overview.mdx#qualifying-first).

The parameters:

```ts
{
  eventId?: string; // used to find the event, and any avoidance policies to be applied
  drawId?: string; // an existing draw, to which qualifying is added
  drawSize?: number; // number of drawPositions in the first draw structure
  drawType?: DrawTypeUnion; // defaults to SINGLE_ELIMINATION
  drawName?: string; // custom name for the generated draw; name the main structure with structureName
  structureName?: string;
  drawEntries?: Entry[]; // array of entries, equal to or a subset of event.entries
  automated?: boolean | { seedsOnly: boolean }; // whether or not to automatically place participants in structures
  matchUpType?: EventTypeUnion; // SINGLES, DOUBLES, or TEAM
  matchUpFormat?: string; // default matchUpFormatCode for all contained matchUps; absent, the event's, else the scoring policy's defaultMatchUpFormat, else SET3-S:6/TB7
  playoffMatchUpFormat?: string; // relevant for ROUND_ROBIN_WITH_PLAYOFF
  hydrateCollections?: boolean; // propagate { category, gender } for event to collectionDefinitions in tieFormats
  tieFormat?: TieFormat; // { collectionDefinitions, winCriteria } for 'dual' or 'tie' matchUps
  seedsCount?: number; // number of seeds to generate if no seededParticipants provided
  seededParticipants?: { participantId: string; seedNumber: number; seedValue?: string }[];
  seedingScaleName?: string; // custom scale for determining seeded participants

  // { positioning: WATERFALL } seeding for ROUND_ROBIN structures
  // { positioning: CLUSTER } or { positioning: SEPARATE } seeding for elimination structures
  // { groupSeedingThreshold: 5 } will set seedValue to lowest value within all groups where seedNumber is > 5
  seedingProfile?: { positioning?: string; groupSeedingThreshold?: number } | string;

  qualifyingPlaceholder?: boolean; // generate a placeholder qualifying structure if qualifiersCount and no qualifyingProfiles
  qualifiersCount?: number; // how many positionsAssignments will have { qualifier: true }; with qualifying or a placeholder, a MAIN with no entries places them when it is positioned
  qualifyingOnly?: boolean; // generate only qualifying structures with MAIN placeholder; drawEntries with entryStage: QUALIFYING are included
  // [{ roundTarget, structureProfiles: [{ drawSize, seedsCount, seedingScaleName, qualifyingPositions }]}]; roundTarget optional, defaults to 1, unique per profile
  qualifyingProfiles?: QualifyingProfile[];

  // for AD_HOC - applies a pairing SHAPE to round generation:
  // { shape: ROUND_ROBIN, encounters: 2, mirrored: true } - every entrant meets every other entrant; encounters
  // 2 = double round robin, 3 = triple (defaults to 1); mirrored: alternating encounters swap side order (home-and-home), defaults to true
  pairingProfile?: PairingProfile;
  enableDoubleRobin?: boolean; // for AD_HOC/DrawMatic - allow roundsCount up to (entrants - 1) * 2

  structureOptions?: {
    // for ROUND_ROBIN
    groupSize?: number; // e.g. 4 participants per group; an explicit groupSize raises groupSizeLimit to match
    groupSizeLimit?: number; // e.g. 8; an explicit limit wins over the groupSize-implied one

    // for ROUND_ROBIN_WITH_PLAYOFF, e.g. [{ finishingPositions: [1], structureName: 'Gold Flight', drawType }]; drawType
    // defaults to SINGLE_ELIMINATION and can also be COMPASS or FIRST_MATCH_LOSER_CONSOLATION. A playoff group's
    // drawType must be one the factory can build as a playoff; any other value refuses the whole draw with
    // UNRECOGNIZED_DRAW_TYPE, naming the group in context.playoffGroupIndex. The accepted drawTypes are listed in
    // /docs/concepts/draw-types/round-robin-with-playoff#playoff-group-draw-types
    playoffGroups?: { finishingPositions: number[]; structureName?: string; drawType?: DrawTypeUnion }[];

    // for FEED_IN - the size of each fed round, when not the default. A FEED_IN draw is a base draw (the largest
    // power of 2 within drawSize) plus fed positions; by default they enter as early as their count allows (a 48
    // enters 16 at R2). [8, 8] enters 8 at R3 and 8 at R4: seeds take the latest round, so qualifiers routed to R3
    // (roundTarget: 3) keep the round before it. Each size must be one of the base draw's round sizes and they must
    // add up to drawSize minus the base, or the draw is refused with INVALID_VALUES.
    feedRoundsProfile?: number[];
  };

  withPlayoffs?: WithPlayoffsArgs; // add playoff structures from the MAIN structure; supports recursive nesting (see below)

  staggeredEntry?: boolean; // accepts non-base-2 drawSizes and generates feed arms for "extra" drawPositions
  policyDefinitions?: PolicyDefinitions; // seeding or avoidance policies to be used when placing participants; a scoring policy's defaultMatchUpFormat outranks attached ones
  playoffAttributes?: PlayoffAttributes; // map of { [finishingPositionRange || exitProfile]: { name: 'customName', abbreviation: 'A' } }
  enforcePolicyLimits?: boolean; // defaults to true - constrains seedsCount to policyDefinition limits
  voluntaryConsolation?: { structureName?: string; structureAbbreviation?: string }; // causes voluntary consolation structure to be added
  enforceMinimumDrawSize?: boolean; // defaults to true - false will allow generation of multi-structure drawTypes with only 2 participants
  drawTypeCoercion?: boolean | number; // overrides the draws policy; true generates drawSize 2, and multi-structure drawTypes below drawSize 4, as SINGLE_ELIMINATION (drawSize rounded up to a power of 2)
  roundOffsetLimit?: number; // ADAPTIVE only: how many levels of child structures are generated; defaults to 3
  ignoreStageSpace?: boolean; // ignore wildcards count & etc.
}
```

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  eventId,
  drawSize: 16,
  drawType: SINGLE_ELIMINATION,
  seedsCount: 4,
  automated: true,
});
```

**Sanctioning limits.** When the tournament's sanctioned event constraints (`sanction.constraints`, else the legacy
`sanctioningConstraints` extension) match the event, generation
refuses, before anything is built, entries that would take a draw stage past its `maxWildcards` (`WILDCARD`
entries) or `maxAlternates` (`ALTERNATE` entries), counting the entries an existing draw (`drawId`) already holds.
The refusal names the excess:

```ts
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

```ts
// 12 participants entered for the event's QUALIFYING stage
const { participants: qualifiers } = mocksEngine.generateParticipants({ participantsCount: 12, idPrefix: 'Q' });
engine.addParticipants({ participants: qualifiers });
const qualifierIds = qualifiers.map(({ participantId }) => participantId);
engine.addEventEntries({ eventId, participantIds: qualifierIds, entryStage: QUALIFYING });
const drawEntries = qualifierIds.map((participantId) => ({
  entryStatus: DIRECT_ACCEPTANCE,
  entryStage: QUALIFYING,
  participantId,
}));

const result = engine.generateDrawDefinition({
  qualifyingProfiles: [{ structureProfiles: [{ drawSize: 8, qualifyingPositions: 4 }] }], // 8 positions
  ignoreStageSpace: true,
  drawEntries, // 12 QUALIFYING entries
  eventId,
  drawId, // an existing draw, to which qualifying is added
});
// result.error -> INSUFFICIENT_DRAW_POSITIONS
expect(result.context).toEqual({ stage: 'QUALIFYING', entriesCount: 12, drawPositionsCount: 8 });
```

```ts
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

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 16,
  withPlayoffs: {
    roundProfiles: [{ 3: 1 }], // the semifinal is round 3 of a 16 draw
    playoffAttributes: {
      '0-3': { name: 'Bronze Medal Match', abbreviation: 'BM' },
    },
  },
});
```

**Recursive example** — full COMPASS topology (8 structures, 7 LOSER links) in one call:

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 32,
  drawType: 'SINGLE_ELIMINATION',
  structureName: 'East', // the MAIN structure's name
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
expect(drawDefinition.structures.length).toEqual(8);
expect(drawDefinition.links.length).toEqual(7);
expect(drawDefinition.structures.flatMap(({ matchUps }) => matchUps).length).toEqual(72);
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

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 32,
  structureName: 'East', // the MAIN structure's name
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
  },
});
```

See also: [Custom Playoff Topologies](../concepts/draw-links.mdx#custom-playoff-topologies), [addPlayoffStructures](/docs/governors/draws-governor#addplayoffstructures)

With the `drawId` of a draw already in the event (adding qualifying to a generated main), the draw is built on a
**copy** and the record is left as it was: commit the result with
`addDrawDefinition({ drawDefinition, allowReplacement: true })`, which announces it.

---

## generateDrawMaticRound

Typically not called directly. [`engine.drawMatic`](/docs/concepts/draw-types/drawmatic) is a higher level wrapper which automates derivation of `adHocRatings`.

```ts
const { drawDefinition: adHocDraw, event: adHocEvent } = engine.getEvent({ drawId: 'docs-adhoc-draw' });

const { participantIdPairings, candidatesCount, iterations, matchUps, success } = engine.generateDrawMaticRound({
  maxIterations: 4000, // optional - defaults to 4000
  generateMatchUps: true, // optional - defaults to true; when false only returns { participantIdPairings }
  participantIds: adHocEvent.entries.map(({ participantId }) => participantId), // required
  // adHocRatings, // optional { ['participantId']: numericRating }
  structureId: adHocDraw.structures[0].structureId, // required
  // matchUpIds, // optional array of uuids to be used when generating matchUps
  // eventType, // optional - override eventType of event within which draw appears; e.g. to force use of SINGLES ratings in DOUBLES events
  drawId: adHocDraw.drawId, // required
});
```

---

## generateDrawStructuresAndLinks

**Removed in 8.0.0.** A call through an engine returns `METHOD_REMOVED`. The full reference has moved to [`generateDrawStructuresAndLinks`](/docs/implementation/draws/generateDrawStructuresAndLinks).

## generateDrawTypeAndModifyDrawDefinition

Generates structures and links on a copy of the draw, including tie match-ups for TEAM events. Use the returned draw for follow-up queries or store its topology explicitly.

```ts
// a qualifying-only draw: its MAIN is generated later
const { drawDefinition } = engine.generateDrawDefinition({
  qualifyingProfiles: [{ structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }],
  qualifyingOnly: true,
  eventId,
});
engine.addDrawDefinition({ eventId, drawDefinition });
const { drawId } = drawDefinition;

const preview = engine.generateDrawTypeAndModifyDrawDefinition({
  structureOptions: { groupSize: 4 },
  drawType: ROUND_ROBIN,
  drawSize: 16,
  drawId,
});
if (!preview.error) {
  const { structures, links, baseTopology } = preview;
  const applied = engine.applyGeneratedDrawTopology({ drawId, structures, links, baseTopology });
}
```

The result includes `drawDefinition`, `matchUpsMap` and contextual match-ups. Apply uses `baseTopology` to detect an intervening topology change. Regenerate a stale preview before applying it. Draw metadata and entries are preserved. Subscribers receive notices for the draw and the actual match-up changes.

---

## generateFlightProfile

Splits event entries into `flightsCount` (# of draws). The `flightProfile` lives on the event (`event.flightProfile`) and holds the attributes `generateDrawDefinition` uses for each flight's draw.

By default every entry with a direct-acceptance status is split. `entriesScope: ENTRIES_SCOPE_UNFLIGHTED` splits only participants who are in no flight and no draw; every draw counts as a flight, including a draw stored without one. `participantIds` and `excludeParticipantIds` narrow the split further. `scaleRange: { min, max }` splits only entries rated within the band (inclusive, on `scaleAttributes`); unrated entries are left out when a band is given. With `appendFlights` it builds flights by rating band: a top flight of everyone rated 4 or better, then the remaining participants. `scaledEntries` orders the split; it does not narrow it.

`appendFlights` prepares new flights after the existing flights. Commit that batch with `appendGeneratedFlights({ eventId, flights: newFlights })`, including when existing flights already have draws. New flights are numbered after the highest existing flight number, and default names follow those numbers. A draw stored without a flight is given a `manuallyAdded` flight in the same write. Appending is refused with `EXISTING_FLIGHT` (its `context.participantIds` lists them) if a split participant is already in a flight or a draw. See examples: [Generating Flight Profiles](../concepts/events/flights.mdx#generating-flight-profiles), [Update Existing Profile](../concepts/events/flights.mdx#update-existing-profile), [Complete Example](../concepts/events/flights.mdx#complete-example).

The preview returns `flightProfile`, and `newFlights` when appending. In dev context, `splitEntries` shows the entries selected for each flight.

For an explanation of `scaleAttributes` see [Scale Items](../concepts/scaleItems.md).

```ts
const scaleAttributes = {
  scaleType: RATING,
  eventType: SINGLES,
  scaleName: 'WTN',
  // accessor: 'wtnRating', // optional - string determining how to access attribute if scaleValue is an object
};

const { flightProfile, splitEntries, newFlights } = engine.generateFlightProfile({
  eventId, // event for which entries will be split
  // scaledEntries, // optional - overrides the use of scaleAttributes, scaleSortMethod, and sortDescending
  scaleAttributes, // defines participant sort method prior to split
  // scaleSortMethod, // optional - function(a, b) {} sort method, useful when scaleValue is an object or further proessing is required
  sortDescending: false, // optional - default sorting is ASCENDING; only applies to default sorting method.
  flightsCount: 3, // number of draws to be created
  splitMethod: SPLIT_WATERFALL, // optional - defaults to SPLIT_LEVEL_BASED
  drawNames: ['Green Flight', 'Blue Flight'], // optional
  drawNameRoot: 'Flight', // optional - used to generate drawNames, e.g. 'Flight 1', 'Flight 2'
  entriesScope: ENTRIES_SCOPE_ALL, // optional - ENTRIES_SCOPE_ALL (default) or ENTRIES_SCOPE_UNFLIGHTED (flightConstants)
  // participantIds, // optional - split only these participants' entries
  // excludeParticipantIds, // optional
  appendFlights: false, // optional - also return the new flights as a batch
  // scaleRange: { min, max }, // optional - split only entries rated within the band; unrated entries are left out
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

const { drawDefinition } = engine.generateDrawDefinition({
  drawId: flight.drawId,
  drawName: flight.drawName,
  drawEntries: flight.drawEntries,
  eventId,
});
```

---

## generateLineUps

Generates lineUps for TEAM events which have selected teams with ranked or rated individualParticipants. Individual TEAM participants are assigned line positions based on the scale specified.

```ts
// a TEAM event in the U18 category, with a draw of 4 teams
mocksEngine.modifyTournamentRecord({
  eventProfiles: [
    { eventType: TEAM, category: { categoryName: 'U18' }, drawProfiles: [{ drawId: 'team-draw', drawSize: 4 }] },
  ],
  tournamentRecord,
});
engine.setState(tournamentRecord);

const scaleAccessor = {
  scaleName: 'U18', // the event's categoryName
  scaleType: RANKING,
  sortOrder: ASCENDING, // optional - ASCENDING or DESCENDING - defaults to ASCENDING
};
const { lineUps, participantsToAdd } = engine.generateLineUps({
  useDefaultEventRanking: false, // optional boolean; when true scaleAccessor is not required
  scaleAccessor, // see above
  singlesOnly: false, // optional boolean - when true SINGLES rankings will be used for DOUBLES position assignment
  exclusiveSingles: false, // optional boolean - a player fills at most one SINGLES position: two SINGLES collections get two players
  drawId: 'team-draw',
});
engine.attachGeneratedLineUps({ drawId: 'team-draw', lineUps, participantsToAdd });
```

Players are chosen from each team's own roster, by the collection's gender where it has one. A player who also belongs to another team of the event (on its roster, or in its lineUp in any of the event's draws) is placed in neither: one player, one team, per event. Without `exclusiveSingles` a player may fill a position in each of two SINGLES collections; across DOUBLES collections (men's and mixed, say) a player may always play in each.

---

## generateQualifyingStructure

```ts
let { structure, link } = engine.generateQualifyingStructure({
  targetStructureId: structureId, // required: structure for which participants will qualify
  qualifyingPositions: 4, // optional: specify the # of qualifyingPositions
  // qualifyingRoundNumber, // optional: determine qualifyingPositions by # of matchUps in specified round; does not apply to ROUND_ROBIN
  // structureOptions, // optional: specific to ROUND_ROBIN generation
  structureName: 'Qualifying', // optional
  roundTarget: 1, // optional: round of the target structure the qualifiers enter; defaults to 1; carried on link.target.roundNumber
  drawSize: 16,
  drawType: SINGLE_ELIMINATION, // optional: SINGLE_ELIMINATION (default), ROUND_ROBIN or FEED_IN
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

```ts
const scaleAttributes = { scaleType: RATING, eventType: SINGLES, scaleName: 'WTN' };
const { scaledEntries } = engine.getScaledEntries({ eventId, scaleAttributes });

const { scaleItemsWithParticipantIds } = engine.generateSeedingScaleItems({
  stageEntries: event.entries, // the entries that receive a SEEDING scale item
  scaledEntries, // ordered; the first seedsCount are seeded
  scaleAttributes,
  seedsCount: 4,
  scaleName: 'WTN', // optional - defaults to scaleAttributes.scaleName
});
```

**Returns:**

```ts
{
  scaleItemsWithParticipantIds: Array<{
    participantId: string;
    // one SEEDING scale item; scaleValue is the seed number, absent for an unseeded entry
    scaleItems: {
      scaleType: 'SEEDING';
      scaleName: string;
      scaleValue?: number;
      scaleDate: string;
      eventType?: string;
    }[];
  }>;
}
```

**Use Cases:**

- Custom seeding logic that requires manual scale generation
- Converting external rating systems to CODES scale format
- Testing seeding scenarios with specific scale values

---

## generateStatCrew

**Kept in 8.0.0.** This route stays on the governor and the engine. The full reference has moved to [`generateStatCrew`](/docs/implementation/records/generateStatCrew).

## generateVoluntaryConsolation

Generates a voluntary consolation structure for a draw without modifying the draw; attach the result with
`attachConsolationStructures`. Voluntary consolations allow first-round losers to opt into a secondary draw. The
structure is sized from the draw's VOLUNTARY_CONSOLATION stage entries.

```ts
const { structures, links } = engine.generateVoluntaryConsolation({
  drawId, // required - draw for which the consolation is generated
  drawType: SINGLE_ELIMINATION, // optional - defaults to SINGLE_ELIMINATION
  structureName: 'Voluntary Consolation', // optional - custom name (default: 'Voluntary Consolation')
  automated: false, // optional boolean - auto-position participants
  applyPositioning: false, // optional boolean - apply positioning policies
  placeByes: false, // optional boolean - place byes automatically
  matchUpType: SINGLES, // optional - SINGLES, DOUBLES, TEAM
  matchUpFormat: 'SET3-S:6/TB7', // optional
  // tieFormat, // optional - for TEAM matchUps
  // seedingProfile, // optional - seeding strategy for consolation
  // playoffAttributes, // optional - playoff structure naming
  staggeredEntry: false, // optional boolean - allow non-power-of-2 sizes
  // isMock, // optional boolean - for testing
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

```ts
const { structures, links } = engine.generateVoluntaryConsolation({ drawId });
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

Namespace of round robin group utilities: `getRoundRobinGroupMatchUps`, `drawPositionsHash`, `groupRounds` and
`determineRoundNumber`. `getRoundRobinGroupMatchUps` generates the matchUp pairings within a group.
`determineRoundNumber({ rounds, hash })` returns `{ roundNumber }` for the round (counted from 1) whose pairings hold
`hash`, `{}` when no round does, and `{ error: MISSING_VALUE }` without `rounds`.

```ts
const { roundRobinGroups } = generationGovernor;
const { groupMatchUps, uniqueMatchUpGroupings } = roundRobinGroups.getRoundRobinGroupMatchUps({
  drawPositions: [1, 2, 3, 4], // array of draw positions in group
});

// a 4-person group: 12 ordered pairs, [[1,2], [1,3], [1,4], [2,1], [2,3], ...]
expect(groupMatchUps.length).toEqual(12);
expect(uniqueMatchUpGroupings).toEqual([
  [1, 2],
  [1, 3],
  [2, 3],
  [1, 4],
  [2, 4],
  [3, 4],
]);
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
