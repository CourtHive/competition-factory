<!-- part: progression -->

### Progression edges: addGoesTo

- Replace `addGoesTo` with the [supported route for storage, ingest, draw creation or read projection](/docs/implementation/records/addGoesTo#supported-migration-routes). [#6768](https://github.com/CourtHive/competition-factory/pull/6768)

<!-- part: drawsGovernor -->

<!-- end generated governor table -->

#### drawsGovernor

- Call `tools.draws.isAdHocType` and `tools.draws.isLadder` with the draw type or `{ drawType }`. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Move `getDrawTypeCoercion` and `validatePlayoffGroups` to `tools.draws`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Remove calls to `getDrawCompleteness`, `getDrawDefinitionTimeItem`, `getDrawStructures`, `getPositionsPlayedOff`, `hasLuckyRounds`, `predictDrawCompetitiveBands` and `updateTeamLineUp`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Import `addFinishingRounds` from `competition-factory/finishing-rounds` and pass `{ matchUps, finishingPositionOffset }` to update the supplied matchUps in place. [#6752](https://github.com/CourtHive/competition-factory/pull/6752)
- Replace `remapDrawDefinitionMatchUpIds` with `generateDrawDefinition({ targetMatchUpIds, ...params })` to preserve external matchUp IDs. [#6741](https://github.com/CourtHive/competition-factory/pull/6741)

<!-- part: generationGovernor -->

<!-- end generated governor table -->

#### generationGovernor

- Remove `generateDrawStructuresAndLinks` calls from both `generationGovernor` and `drawsGovernor`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)

##### Generated topology and line-ups

- Read `generateDrawTypeAndModifyDrawDefinition`’s returned `drawDefinition` and omit `modifyOriginal` even when false. [#6804](https://github.com/CourtHive/competition-factory/pull/6804)
- To apply only the topology, pass `{ drawId, structures, links, baseTopology }` to `applyGeneratedDrawTopology` and regenerate a stale preview. [#6804](https://github.com/CourtHive/competition-factory/pull/6804)
- Omit `attach` from `generateLineUps` even when false. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- Pass `{ drawId, lineUps, participantsToAdd }` to `attachGeneratedLineUps` to store whole-draw defaults and missing pairs. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- Use `applyLineUps` to target one team matchUp. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- To store just the pairs, call `attachGeneratedLineUps` with `eventId`, `lineUps` and `participantsToAdd`, omitting `drawId`. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)

<!-- part: swaps -->

### Contradictory position swaps

- On `CONTRADICTORY_POSITION_ACTION`, confirm the results and placements in `context.mustClear` with the operator, clear them in the listed order, then retry the swap. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)

<!-- part: pending -->

### Seats a pending result still owes

- Delay hand placement on a reserved seat until the feeders in `context.reservedFor` are decided or their links are disabled. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)
- Clear the feeding result before moving an arrived participant, or record a declined consolation with `removeDrawPositionAssignment({ replaceWithBye: true, ...params })`. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)
- Recheck the declined seat after a reversal, clear or reset because undoing its source result reopens the seat. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)

<!-- part: bye-seats -->

### BYEs on a drawPosition the structure does not have

Before 8.0.0, `assignDrawPositionBye`, and `assignDrawPosition` with `bye: true`, accepted any drawPosition. Given one
the structure does not have, they added a position assignment for it and returned success. For example, a COMPASS
draw's Southwest structure of two positions accepted a BYE on drawPosition 4, and was left with three assignments.
`assignDrawPositionBye` also accepted drawPosition `0`. A participant, qualifier, alternate or lucky loser placed on
such a drawPosition was already refused.

8.0.0 refuses the BYE with `INVALID_DRAW_POSITION` (`ERR_INVALID_DRAW_POSITION`) and writes nothing. A drawPosition
belongs to a structure when the structure holds a position assignment for it, or one of its matchUps lists it. A
drawPosition listed by a matchUp whose assignment is missing still takes a BYE, and the assignment is added, as before.

_Shipped in #6811._

<!-- part: records -->

### Records written before 8.0.0

- Migrate positional `sideExitProvenance` before scoring or assigning a BYE, or explicitly discard affected receipts with `force: true` on the write or individual bulk outcome. [#6737](https://github.com/CourtHive/competition-factory/pull/6737)
- Correct competing incoming feeder links before retrying a refused write, even when forcing it. [#6737](https://github.com/CourtHive/competition-factory/pull/6737)
