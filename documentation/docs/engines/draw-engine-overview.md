---
title: Draw Engine
---

There is no separate `drawEngine` in 8.0.0: draws are generated and scored through `tournamentEngine` (the draws, generation and matchUp governors). This page describes how that draw logic generates drawDefinitions and matchUp results, managing participant movement within and between structures. Participants, however, are not necessary for the draw logic, and reference to `participantIds` only occurs in two places:

1. `drawDefinition.entries`
2. `drawDefinition.structures[#].positionAssignments`

## Participant "agnostic"

The draw logic is "participant agnostic", and doesn't know or care whether the participants moving through the `structures` of a draw are `participantType` INDIVIDUAL, PAIR or TEAM.

The logic governing participant movements between `matchUps` within `structures` requires only `drawPositions`; `positionAssignments` are used when requesting `matchUps` with "context" to add `sides` which include `participants`.

## Changing matchUpStatus

Changing the `matchUpStatus` of a `matchUp` may affect other `matchUps` across the structures that make up a draw.

Any attempt to change from a **_directing_** to a **_non-directing_** `matchUpStatus`, or vice-versa, causes the engine to check the validity of the change and, if valid, to modify all affected `matchUps`.

## matchUpStatus effects

The columns are the exported groupings `completedMatchUpStatuses`, `directingMatchUpStatuses`,
`activeMatchUpStatuses` and `upcomingMatchUpStatuses` (see [Constants](../constants.mdx)).

| `matchUpStatus` | Completed | Directing | Active | Upcoming |
| --------------- | :-------: | :-------: | :----: | :------: |
| BYE             |           |     x     |        |          |
| RETIRED         |     x     |     x     |   x    |          |
| DEFAULTED       |     x     |     x     |   x    |          |
| COMPLETED       |     x     |     x     |   x    |          |
| WALKOVER        |     x     |     x     |   x    |          |
| DOUBLE_DEFAULT  |     x     |     x     |   x    |          |
| DOUBLE_WALKOVER |     x     |     x     |   x    |          |
| IN_PROGRESS     |           |           |   x    |    x     |
| INCOMPLETE      |           |           |        |    x     |
| SUSPENDED       |           |           |        |    x     |
| CHALLENGED      |           |           |        |    x     |
| TO_BE_PLAYED    |           |           |        |    x     |
| NOT_PLAYED      |           |           |        |          |
| AWAITING_RESULT |           |           |        |          |
| ABANDONED       |     x     |           |   x    |          |
| CANCELLED       |     x     |           |        |          |
| DEAD_RUBBER     |     x     |           |        |          |

`DOUBLE_WALKOVER` and `DOUBLE_DEFAULT` are directing because of the `WALKOVER` they produce in the next round.

## Single structure effects

If the effects of a change to a `matchUpStatus` are limited to a single structure, the only changes necessary are that `drawPositions` of relevant `matchUps` be modified to reflect participant movements across rounds.

## Multi-structure effects

When there are multiple structures in a draw, such as COMPASS or DOUBLE ELIMINATION draws, then losers (and sometimes winners) can move across structures. For instance a first round loser in an East structure will move into the first round of the West structure. When this happens the `positionAssignments` for the target structure must be updated to map the `participantId` to the `drawPosition` where they have been assigned.

Multi-structure draws can be generated as pre-defined draw types (e.g., `COMPASS`, `CURTIS`) or built as custom topologies using `withPlayoffs` on `generateDrawDefinition`. The `withPlayoffs.roundPlayoffs` field supports recursive nesting, enabling arbitrary COMPASS-like trees where PLAY_OFF structures themselves feed losers into sub-PLAY_OFF structures. See [Custom Playoff Topologies](/docs/concepts/draw-links#custom-playoff-topologies) and the [withPlayoffs API reference](/docs/governors/generation-governor#withplayoffs).
