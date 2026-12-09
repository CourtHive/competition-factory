---
title: drawEngine API
---

:::warning Not part of 8.0
There is no `drawEngine` in 8.0, and the methods on this page are not on `tournamentEngine`, a governor or `tools`,
except `getMatchUpParticipantIds` (a `tournamentEngine` method) and `addFinishingRounds` (the `finishing-rounds`
subpath). The page is kept as a reference for 7.x code being migrated; see the
[migration guide](/docs/migration-8.0.0#by-governor).
:::

## addFinishingRounds

See [`addFinishingRounds` from `competition-factory/finishing-rounds`](/docs/implementation/draws/addFinishingRounds) for the supported 8.0 draw tool.

---

// NOTEXPORTED: should it be?

## allStructureMatchUps

Returns all matchUps from a single structure within a draw.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { matchUps } = drawEngine.allStructureMatchUps({
  structureId,
  context, // optional context to be added into matchUps
  inContext, // boolean - add context { drawId, structureId, participant, individualParticipants ... }
  nextMatchUps, // optioanl - boolean - to include winnerTo and loserTo
  matchUpFilters, // attribute filters
  contextFilters, // filters based on context attributes
  tournamentParticipants, // optional - provide an array of tournamentParticipants to add into matchUps
  requireParticipants, // optional - require that participants be loaded into drawEngine or passed into method
  tournamentAppliedPolicies, // any policies, such as privacy, to be applied to matchUps
});
```

---

// NOTEXPORTED: should it be?

## assignSeed

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
result = drawEngine.assignSeed({
  structureId,
  seedNumber,
  seedValue, // optional - display value, e.g. '5-8'
  participantId,
});
```

---

// NOTEXPORTED: should it be?

## clearDrawPosition

Removes a `participantId` or `bye` from a specified `drawPosition` within a `structure` or, optionally, removes a specified `participantId` from a `structure`.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.clearDrawPosition({
  structureId,
  drawPosition, // optional if participantId is provided
  participantId, // optional if drawPosition is provided
});
```

---

// NOTEXPORTED: should it be?

## generateQualifyingLink

Generates and adds a `link` to `drawDefinition.links`.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.generateQualifyingLink({
  qualifyingStructureId,
  mainStructureId,
});
```

---

## getDrawStructures

The engine route retired in 8.0.0. See the [migration guide](/docs/migration-8.0.0#by-governor).

---

// NOTEXPORTED: should it be?

## getEliminationDrawSize

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { drawSize } = drawEngine.getEliminationDrawSize({ participantsCount });
```

---

## getMatchUpParticipantIds

Convenience function; requires inContext matchUp. In 8.0 it is a `tournamentEngine` method (also on `matchUpGovernor`).

```ts
const {
  sideParticipantIds, // the participantId of each side
  individualParticipantIds, // individual sides, and the members of pair or team sides
  nestedIndividualParticipantIds, // the members of each pair or team side, one list per side
  allRelevantParticipantIds, // side and individual participantIds together, de-duplicated
} = tournamentEngine.getMatchUpParticipantIds({ matchUp });
```

---

// NOTEXPORTED: should it be?

## getNextSeedBlock

Returns the next block of drawPositions which are to be assigned seeded participants.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { nextSeedBlock, unplacedSeedParticipantIds, unplacedSeedNumbers, unfilledPositions, unplacedSeedAssignments } =
  drawEngine.getNextSeedBlock({
    structureId,
  });
```

---

// NOTEXPORTED: should it be?

## getNextUnfilledDrawPositions

Returns the next valid block of unfilled drawPositions. Useful for UI to give visual indication of drawPostions valid to assign.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { nextUnfilledDrawPositions } = drawEngine.getNextUnfilledDrawPositions({
  structureId,
});
```

---

// NOTEXPORTED: should it be?

## getSourceRounds

Returns the round numbers for desired playoff positions.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const {
  sourceRounds, // all source rounds for playedOff positions and specified playoffPositions
  playoffSourceRounds,
  playedOffSourceRounds,
  playoffPositionsReturned,
} = drawEngine.getSourceRounds({
  structureId,
  playoffPositions: [3, 4],
});
```

---

// NOTEXPORTED: should it be?

## initializeStructureSeedAssignments

Creates the `seedAssignments` attribute for the specified structure.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.initializeStructureSeedAssignments({
  structureId,
  seedsCount,
});
```

---

// NOTEXPORTED: should it be?

## matchUpDuration

Calculates matchUp duration from START, STOP, RESUME, END timeItems.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const {
  milliseconds,
  time, // string representation of elapsed time, e.g. "01:10:00" for an hour and 10 seconds
  relevantTimeItems,
} = drawEngine.matchUpDuration({
  matchUp,
});
```

---

// NOTEXPORTED: should it be?

## newDrawDefinition

Creates a new drawDefinition within drawEngine state.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { drawId } = drawEngine.newDrawDefinition();
const { drawDefinition } = drawEngine.getState();
```

---

// NOTEXPORTED: should it be?

## resetMatchUpTimeItems

Removes all timeItems from a specified matchUp.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.resetMatchUpTimeItems({ matchUpId });
```

---

// NOTEXPORTED: should it be?

## setDrawDescription

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const drawDescription = 'Draw Description';
drawEngine.setDrawDescription({ description: drawDescription });
```

---

// NOTEXPORTED: should it be?

## setStageAlternatesCount

Sets an (optional) limit to the number of accepted alternates.

Modifies the 'entryProfile' of a drawDefinition before the structures have been generated.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.setStageAlternatesCount({ alternatesCount: 8 });
```

---

// NOTEXPORTED: should it be?

## setStageDrawSize

Modifies the 'entryProfile' of a drawDefinition before the structures have been generated.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.setStageDrawSize({ stage: QUALIFYING, stageSequence, drawSize: 8 });
drawEngine.setStageDrawSize({ stage: MAIN, drawSize: 16 });
```

---

// NOTEXPORTED: should it be?

## setStageQualifiersCount

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.setStageQualifiersCount({
  qualifiersCount: 4,
  stageSequence,
  stage,
});
```

---

// NOTEXPORTED: should it be?

## setStageWildcardsCount

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.setStageWildcardsCount({ stage, stageSequence, wildcardsCount: 2 });
```

---

// NOTEXPORTED: should it be?

## getStructureMatchUps

Returns categorized matchUps from a single structure.

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
const { upcomingMatchUps, pendingMatchUps, completedMatchUps, abandonedMatchUps, byeMatchUps } =
  drawEngine.getStructureMatchUps({
    tournamentAppliedPolicies, // any policies, such as privacy, to be applied to matchUps
    scheduleVisibilityFilters, // { visibilityThreshold: Date, eventIds, drawIds }
    tournamentParticipants, // optional - provide an array of tournamentParticipants to add into matchUps
    requireParticipants, // optional - require that participants be loaded into drawEngine or passed into method
    contextFilters, // filters based on context attributes
    matchUpFilters, // attribute filters
    structureId,
    nextMatchUps, // optioanl - boolean - to include winnerTo and loserTo
    inContext, // boolean - add context { drawId, structureId, participant, individualParticipants ... }
    context, // optional context to be added into matchUps
  });
```

---

// NOTEXPORTED: should it be?

## validDrawPositions

Returns boolean indicating whether all matchUps have valid draw positions

<!-- docs-fences:partial — drawEngine was removed in 8.0; a 7.x reference for migration -->

```ts
drawEngine.validDrawPositions({ matchUps });
```

---
