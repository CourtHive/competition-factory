<!-- part: progression -->

### Progression edges: addGoesTo

- Replace `addGoesTo` with the [supported route for storage, ingest, draw creation or read projection](/docs/implementation/records/addGoesTo#supported-migration-routes). [#6768](https://github.com/CourtHive/competition-factory/pull/6768)

<!-- part: drawsGovernor -->

<!-- end generated governor table -->

#### drawsGovernor

- Expect `generateConsolationStructure` and `addLinkedConsolationStructure` to write a given `matchUpFormat` on the consolation structure (7.x ignored it), and to refuse one that is not valid with `UNRECOGNIZED_MATCHUP_FORMAT`. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`bdd081175`)
- Call `tools.draws.isAdHocType` and `tools.draws.isLadder` with the draw type or `{ drawType }`. [#6781](https://github.com/CourtHive/competition-factory/pull/6781)
- Move `getDrawTypeCoercion` and `validatePlayoffGroups` to `tools.draws`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Remove calls to `getDrawCompleteness`, `getDrawDefinitionTimeItem`, `getDrawStructures`, `getPositionsPlayedOff`, `hasLuckyRounds`, `predictDrawCompetitiveBands` and `updateTeamLineUp`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Import `addFinishingRounds` from `competition-factory/finishing-rounds` and pass `{ matchUps, finishingPositionOffset }` to update the supplied matchUps in place. [#6752](https://github.com/CourtHive/competition-factory/pull/6752)
- Replace `remapDrawDefinitionMatchUpIds` with `generateDrawDefinition({ targetMatchUpIds, ...params })` to preserve external matchUp IDs. [#6741](https://github.com/CourtHive/competition-factory/pull/6741)
- Pass `swapDrawPositionAssignments` two different drawPositions of the structure: a repeated drawPosition is refused with `INVALID_VALUES` and one the structure does not have with `INVALID_DRAW_POSITION`, where 7.x reported success and emptied the other seat. [#6842](https://github.com/CourtHive/competition-factory/pull/6842)
- Call `withdrawParticipantAtDrawPosition`, or `removeDrawPositionAssignment` with an `entryStatus`, only at a drawPosition holding a participant or a qualifier placeholder: at a BYE or an emptied drawPosition it is refused with `NO_PARTICIPANT_REMOVED`, writing nothing and sending no notices, where 7.x reported success and rewrote the draw. [#6852](https://github.com/CourtHive/competition-factory/pull/6852)
- Expect `removeDrawPositionAssignment` by `participantId` to apply the same refusals as by `drawPosition`: the participant's seat is found first and asked what the seat is asked, so a participant a standing result sent to a consolation or play-off seat is refused with `CONTRADICTORY_POSITION_ACTION`, where 7.x removed them. `replaceWithBye` now works by `participantId` (7.x refused it with `MISSING_DRAW_POSITION`), and a participant not positioned in the structure is refused with `MISSING_DRAW_POSITION` before anything is written. [#6982](https://github.com/CourtHive/competition-factory/pull/6982) (`fd945054b`)
- Handle the entry-status refusal from `removeDrawPositionAssignment` with an `entryStatus` (and `withdrawParticipantAtDrawPosition`): a status the entry cannot take is the call's answer, and nothing is written. `destroyPair` with `ALTERNATE` is refused with `INVALID_ENTRY_STATUS` (an individual of a DOUBLES pair cannot be an alternate), and withdrawing a participant who declines a consolation (`replaceWithBye`) while holding a MAIN seat is refused with `EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT`. 7.x emptied the seat (or gave it a BYE), left the entry unchanged, and reported success. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`2da3cb9c9`)
- Handle `INVALID_DRAW_POSITION` from `assignDrawPosition`, `alternateDrawPositionAssignment`, `luckyLoserDrawPositionAssignment` and `qualifierDrawPositionAssignment` on a `LADDER` or `AD_HOC` structure, where 7.x returned `INVALID_MATCHUP`. These structures have no seats, so every drawPosition is one they do not have. [#6856](https://github.com/CourtHive/competition-factory/pull/6856)
- Expect positional actions on a draw with a cross-structure `WINNER` link (a `PAGE_PLAYOFF`) to update the linked structure: a participant left beside a BYE crosses the link, and one replaced there, or by a corrected result, comes back out of the undecided target. A BYE sent into a round two links feed takes the seat left open, where 7.x overwrote the other link's participant or refused `ERR_EXISTING_POSITION_ASSIGNMENT`. [#6850](https://github.com/CourtHive/competition-factory/pull/6850)
- Expect `swapDrawPositionAssignments` to send on what the new seating owes, as placing the same participants would: a participant left beside a BYE crosses a cross-structure `WINNER` link (a `PAGE_PLAYOFF` Final), and a participant moved onto a seat whose matchUp is decided for it advances to the next round. A round robin group's `structureId` swaps through the group's container, where 7.x swapped the group as an elimination structure and could strip drawPositions from its matchUps. [#6861](https://github.com/CourtHive/competition-factory/pull/6861)
- Expect `removeDrawPositionAssignment` with `replaceWithBye`, `assignDrawPositionBye`, `assignDrawPosition` and `alternateDrawPositionAssignment` to send on the loser of a `WALKOVER` or `DEFAULTED` they award: a placement that advances somebody through BYEs into an exit recorded before they arrived awards it to them, and the participant who exited goes over that matchUp's loser link, as when the placement is made before the exit. 7.x left that loser seat empty (the consolation or play-off opponent waited forever) or gave it a BYE. [#6865](https://github.com/CourtHive/competition-factory/pull/6865)
- Handle `QUALIFYING_CAPACITY_EXCEEDED` from `addQualifyingStructure` and `attachQualifyingStructure` into a round already fed while participants are placed in the target structure: a new qualifying structure takes only the round's open positions (qualifier positions not yet filled, and positions vacated since, holding neither participant nor BYE) less the qualifiers the structures already feeding the round have yet to send, and none once that is zero, where 7.x attached it and its qualifiers found no position. Read `getAvailableQualifyingTargets`' `availableQualifiersCount` for what is accepted. `qualifierProgression` fills the round's qualifier positions first and places the qualifiers beyond them in its vacated positions. A structure attached to a round already fed shares the round's qualifying pool (its candidates exclude participants positioned in the other structures) and is renamed when its name is taken. [#6973](https://github.com/CourtHive/competition-factory/pull/6973) (`9e18aae74`)
- Expect `tools.draws.getDrawTypeCoercion` to return `true`, `false` or a number for every input: with an empty `drawType` it returns what it returns with none (a policy's `true` or `false`, else the applied policy's, else `true`), where 7.x returned the empty string, which reads as coercion switched off. [#6982](https://github.com/CourtHive/competition-factory/pull/6982) (`42b6e26e7`)

<!-- part: generationGovernor -->

<!-- end generated governor table -->

#### generationGovernor

- Remove `generateDrawStructuresAndLinks` calls from both `generationGovernor` and `drawsGovernor`. [#6768](https://github.com/CourtHive/competition-factory/pull/6768)
- Expect `generateDrawDefinition` without a `matchUpFormat`, for an event without one, to use the scoring policy's `defaultMatchUpFormat` before `SET3-S:6/TB7`; pass `matchUpFormat` to keep the standard. [#6890](https://github.com/CourtHive/competition-factory/pull/6890)
- An omitted `qualifyingProfiles[].roundTarget` now means round 1, not one more than the previous profile's. Give `roundTarget` on each profile that feeds a later round: profiles that resolve to the same `roundTarget` are parallel qualifying structures into that round. [#6943](https://github.com/CourtHive/competition-factory/pull/6943)
- Expect qualifying profiles that share a `roundTarget` to generate parallel qualifying structures with distinct names (`Qualifying 1A-1`, `Qualifying 1B-1`) that share the round's qualifying pool, each positioned with its own share (`qualifyingGroupMethod`: `SEEDED`, `RANDOM` or `OPERATOR`; a profile's `participantIds`), where 7.x built same-named structures holding the same participants. A participant positioned in one is refused in the others with `PARTICIPANT_IN_OTHER_QUALIFYING_STRUCTURE`. [#6973](https://github.com/CourtHive/competition-factory/pull/6973) (`3d28e6855`)
- Expect `removeStructure` to leave the `stageSequence` of the qualifying structures that remain as it was, and `addQualifyingStructure` / `attachQualifyingStructure` to change only the chain attached to, where 7.x renumbered every qualifying structure of the draw from the deepest chain. A structure whose feeding structure is removed stays sequence 2 (7.x made it sequence 1, and its candidates the removed structure's entries); a one-stage structure beside a two-stage chain stays sequence 1 (7.x made it sequence 2 when another structure was attached or removed). When an attachment raises a structure's `stageSequence`, expect the `entryStageSequence` of the entries of the participants positioned in it to be raised with it, in the draw's entries and its flight's `drawEntries` (7.x left them, so the structure's own participants became the candidates of the structure attached in front); unplaced entries and the event's entries are unchanged. Use `setEntryQualifyingPath` to move an unplaced entry to the raised structure. [#6978](https://github.com/CourtHive/competition-factory/pull/6978) (`5be04bac3`, `cdffdf5ea`)
- Expect `generateStatCrew` to report a dual for the two teams on it: a record TEAM participant that did not play the dual is no longer reported with a loss for every line; a team that enumerates no individuals is reported with no players instead of throwing. [#6983](https://github.com/CourtHive/competition-factory/pull/6983) (`80e0d2d48`)

##### Generated topology and line-ups

- Read `generateDrawTypeAndModifyDrawDefinition`’s returned `drawDefinition` and omit `modifyOriginal` even when false. [#6804](https://github.com/CourtHive/competition-factory/pull/6804)
- To apply only the topology, pass `{ drawId, structures, links, baseTopology }` to `applyGeneratedDrawTopology` and regenerate a stale preview. [#6804](https://github.com/CourtHive/competition-factory/pull/6804)
- Omit `attach` from `generateLineUps` even when false. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- Pass `{ drawId, lineUps, participantsToAdd }` to `attachGeneratedLineUps` to store whole-draw defaults and missing pairs. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- Use `applyLineUps` to target one team matchUp. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)
- To store just the pairs, call `attachGeneratedLineUps` with `eventId`, `lineUps` and `participantsToAdd`, omitting `drawId`. [#6805](https://github.com/CourtHive/competition-factory/pull/6805)

<!-- part: swaps -->

### Contradictory position swaps

- On `CONTRADICTORY_POSITION_ACTION`, confirm the results and placements in `context.mustClear` with the operator, clear them in the listed order, then retry the swap. The refusal comes before anything is written; 7.x accepted such a swap and then refused a later result on either seat, for example with `ERR_EXISTING_PARTICIPANT_DRAW_POSITION_ASSIGNMENT`. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)

<!-- part: pending -->

### Seats a pending result still owes

- Delay hand placement on a reserved seat until the feeders in `context.reservedFor` are decided or their links are disabled. A BYE on a `FIRST_MATCH_LOSER_CONSOLATION` round-two seat is unchanged: the arriving loser replaces it. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)
- Expect `setPositionAssignments` to refuse, as the direct path does, a BYE or a participant on a seat that a matchUp not yet decided still owes its loser or winner (such as a `DOUBLE_ELIMINATION` Backdraw final's seat for the Main final's loser), and a participant still playing in a linked structure, with `CONTRADICTORY_POSITION_ACTION`, writing nothing and sending no notices; `context.reservedFor` names the matchUps that owe the seat (`LOSER_DUE`, `WINNER_DUE`) or that the participant is still due in (`PARTICIPANT_DUE`). 7.x accepted them, and the result owed to the seat, or the participant's next result, could then not be entered. A fresh draw's positioning computed apart places nothing on such a seat and is accepted. With `provisionalPositioning`, `setPositionAssignments` and `assignDrawPosition` alike skip only the participant-still-due question, so a provisional playoff positioning of round robin finishers whose group is still playing is accepted; pass `provisionalPositioning: true` to `assignDrawPosition` for such a placement. [#6899](https://github.com/CourtHive/competition-factory/pull/6899)
- Clear the feeding result before moving an arrived participant, or record a declined consolation with `removeDrawPositionAssignment({ replaceWithBye: true, ...params })`. 7.x accepted the move and later refused the reversal with `ERR_OCCUPIED_DRAW_POSITION`. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)
- Recheck the declined seat after a reversal, clear or reset because undoing its source result reopens the seat. The decline's BYE carries `declinedParticipantId` and `declinedMatchUpId`; clearing or reversing that result (`setMatchUpStatus`, bulk or queued), `resetDrawDefinition`, or `resetStructure` of the structure holding the result removes it and re-enables the seat's links in the same call, so the new or replayed loser arrives, and a refusal anywhere in the call writes nothing. A pre-8.0.0 record's decline is inferred from the draw where unambiguous; any other hand-placed BYE stays closed through a reset. [#6678](https://github.com/CourtHive/competition-factory/pull/6678)

<!-- part: bye-seats -->

### BYEs on a drawPosition the structure does not have

- Handle `INVALID_DRAW_POSITION` from `assignDrawPositionBye`, and from `assignDrawPosition` with `bye: true`, for a drawPosition the structure does not have (including `0`); 8.0.0 writes nothing where 7.x added a stray assignment. A drawPosition one of the structure's matchUps lists still takes a BYE. [#6811](https://github.com/CourtHive/competition-factory/pull/6811)

### Placing a participant who is not in the tournament or not entered

- Handle refusals from `assignDrawPosition` that 7.x did not make. It returns `PARTICIPANT_ENTRY_NOT_FOUND` for a participant entered in neither the event nor the draw, and `PARTICIPANT_NOT_FOUND` for a participantId the tournament does not have, including a deleted one. `alternateDrawPositionAssignment`, `luckyLoserDrawPositionAssignment`, `qualifierDrawPositionAssignment` and `setPositionAssignments` refuse the same way. 8.0.0 writes nothing where 7.x seated the participant. Add the participant to the tournament and enter it before placing it. A storage layer that loads `getMutationFootprint` for `assignDrawPosition` with a `participantId` now also loads the participants. [#6841](https://github.com/CourtHive/competition-factory/pull/6841)

### The ad hoc roster

- Read an `AD_HOC` structure's `positionAssignments` (SWISS and league draws included) as its [roster](/docs/concepts/draw-types/ad-hoc#the-roster). A score, change or clear no longer rebuilds it from the matchUps; it only updates each entry's `tally`. Only generation, draw entries, qualifier placement and side assignment add or remove entries. Every entrant is listed and tallied, at 0–0 until they play. Expect `generateDrawDefinition` with `drawType: SWISS` to list one entry per entered participant, with no `drawPosition` and no `drawSize` numbered seats. A seat reserved for a qualifier is `{ qualifier: true }` until the qualifier is placed. An ad hoc qualifying structure attached with `attachQualifyingStructure` lists the qualifying stage's entrants. Records stored before 8.0.0 (an empty list, a list rebuilt by a score, or SWISS numbered seats) are read as they are. The first score or clear on the structure, or any other roster write, brings the list into this shape once, listing and tallying every entrant. [#6885](https://github.com/CourtHive/competition-factory/pull/6885)

### TEAM duals decided by walkover

- Expect a TEAM dual decided by `WALKOVER` in a round robin or ad hoc (league) draw to be tallied as a [walkover](/docs/policies/roundRobinTallyPolicy): a win, a loss and a walkover, with none of its lines' sets, games or `tieMatchUpsWon`/`tieMatchUpsLost`, even where lines were scored before the walkover. `excludeMatchUpStatuses` containing `WALKOVER` excludes it. A line scored, changed or cleared under a dual that keeps its own decision now tallies the group or roster again. A stored tally that counted a walkover dual's lines changes on the next re-tally of its structure. [#6905](https://github.com/CourtHive/competition-factory/pull/6905)

<!-- part: records -->

### Records written before 8.0.0

- Migrate positional `sideExitProvenance` before scoring or assigning a BYE, or explicitly discard affected receipts with `force: true` on the write or individual bulk outcome. [#6737](https://github.com/CourtHive/competition-factory/pull/6737)
- Correct competing incoming feeder links before retrying a refused write, even when forcing it. [#6737](https://github.com/CourtHive/competition-factory/pull/6737)
