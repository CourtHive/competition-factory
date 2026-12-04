<!-- part: pipeline -->

### Read keyed notices independently of delivery order

- Index final payloads by entity key within each topic regardless of batch order. [#6809](https://github.com/CourtHive/competition-factory/pull/6809)
- Handle a repeated outcome that changes nothing without waiting for a notice or a newer stamp. [#6809](https://github.com/CourtHive/competition-factory/pull/6809)

### Scores after a BYE advance

- Treat a blank score and an absent score as equivalent when a position advances through a BYE. [#6835](https://github.com/CourtHive/competition-factory/pull/6835)
- Expect `removeDrawPositionAssignment` with `replaceWithBye`, `assignDrawPositionBye` and `assignDrawPosition` with `bye` to carry on a `WALKOVER` or `DEFAULTED` waiting for an opponent the BYE now stands in for: the participant who exited advances past the BYE and the exit is written where they land, as when the BYE is placed before the exit. 7.x left that matchUp `TO_BE_PLAYED` until a later result settled the draw. [#6901](https://github.com/CourtHive/competition-factory/pull/6901)

### The outcome pipeline selector is removed

- Remove `outcomePipeline`, `getOutcomePipeline` and `setOutcomePipeline` selectors from engine calls, queues, global state and mutation-footprint requests. [#6719](https://github.com/CourtHive/competition-factory/pull/6719)
- Load the participants referenced by the draw when `tools.getMutationFootprint` returns `drawParticipants` for score entry. [#6719](https://github.com/CourtHive/competition-factory/pull/6719)

### Route outcome notices by entity identity

- Route outcome notices by `tournamentId`, `eventId`, `drawId` and `structureId`, using `context` only for diagnostics. [#6810](https://github.com/CourtHive/competition-factory/pull/6810)
- Subscribe to `UPDATE_INCONTEXT_MATCHUP` for one final hydrated matchUp per changed result, including downstream awards and withdrawals. [#6810](https://github.com/CourtHive/competition-factory/pull/6810)
- Refresh the named structure’s assignments on `MODIFY_POSITION_ASSIGNMENTS`, including winner swaps, BYE withdrawals and group tallies. [#6838](https://github.com/CourtHive/competition-factory/pull/6838)
- Track factory stamps per tournament when several tournaments are loaded together. [#6810](https://github.com/CourtHive/competition-factory/pull/6810)
- Read both draw and tournament `factory` stamps for the last write, or restore the tournament-wide stamp with `engine.stampScope('tournament')`. [#6779](https://github.com/CourtHive/competition-factory/pull/6779)
- Implement `cycleModifiedTopics` in custom state providers to support draw-only stamps. [#6779](https://github.com/CourtHive/competition-factory/pull/6779)

### Scored times on automatic results

- Expect `schedule.scoredTime` on automatically awarded walkovers and defaults. Rest and scheduling queries still skip them, because they were not played. A carried walkover or default still waiting for its opponent carries one too. [#6839](https://github.com/CourtHive/competition-factory/pull/6839)
- Expect a TEAM dual decided by its lines to carry the time of its last scored line, moving when a later line is scored or a line's score is removed. A dual not yet decided keeps the time of its first score. `getParticipantRest` counts a dual toward no individual's daily load and never measures an individual's rest from it, whether it was decided by its lines or entered directly: a player's load and rest come only from the lines they played, and a squad member who played no line gets neither from the dual. [#6839](https://github.com/CourtHive/competition-factory/pull/6839)
- Expect a TEAM dual stored without a `scoredTime` (as every dual before 8.0 is) to take its first score's time, its earliest scored line's, while undecided; a line that leaves its result unchanged gives it none. Expect a result entered on the dual itself (a double walkover or double default, or COMPLETED with no winner) to carry the time it was entered, not its latest line's, unless it corrects a result the dual already holds (COMPLETED with a winner, whether its lines decided it or not): a correction keeps the dual's time. Expect a round robin dual its lines leave level (COMPLETED with no winner once every line is finished) to be complete and carry its last line's time, like a dual its lines decide, where 7.x gave it none. [#6845](https://github.com/CourtHive/competition-factory/pull/6845)
