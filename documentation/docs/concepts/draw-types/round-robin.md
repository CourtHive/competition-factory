---
title: Round Robin
---

## Overview

A **Round Robin** draw divides participants into groups where every participant plays every other participant within their group. Results are determined by tallying wins, losses, and other tie-breaking criteria rather than by single-match elimination.

In the factory, this draw type is represented by the constant `ROUND_ROBIN`. `DOUBLE_ROUND_ROBIN` is not a draw type (`drawType: 'DOUBLE_ROUND_ROBIN'` is refused with `UNRECOGNIZED_DRAW_TYPE`): for a round robin where each participant plays every other participant twice, use an [AD_HOC](./ad-hoc.md) draw with `pairingProfile: { shape: 'ROUND_ROBIN', encounters: 2 }` (see [Round Robin Pairing](./round-robin-pairing.md)).

## Structure

- The draw uses a `CONTAINER` structure type that holds multiple `ITEM` structures (groups).
- Each group is an independent round robin where every participant plays every other participant once.
- Group sizes are configurable (commonly 3 or 4 participants per group).
- Results within each group are determined by a tally policy.

```text
Group A (4 participants):
  Round 1: P1 vs P2, P3 vs P4
  Round 2: P1 vs P3, P2 vs P4
  Round 3: P1 vs P4, P2 vs P3

Group B (4 participants):
  Round 1: P5 vs P6, P7 vs P8
  ...
```

## Tally and Finishing Positions

Finishing positions within each group are determined by the `roundRobinTallyPolicy`. The default tally considers:

1. Match wins/losses ratio
2. Head-to-head results (when two participants are tied)
3. Sets won/lost ratio
4. Games won/lost ratio
5. Points won/lost ratio (if applicable)

The tally policy is configurable. See the [Round Robin Tally Policy](/docs/policies/roundRobinTallyPolicy) documentation.

Each group's tally is stored on its `positionAssignments`. A complete group's tallies carry `groupOrder` (and
`rankOrder`); a group with matchUps still to play carries `provisionalOrder` instead. Tallies are written when a score
is saved or cleared, and again after any placement in a group whose tallies have been written: assigning, removing or
swapping a participant or a BYE, or seating an alternate, qualifier or lucky loser. A placement can complete a group (a
BYE in place of a participant turns that participant's unplayed matchUps into BYEs) or reopen one (a participant in
place of a BYE has matchUps to play), and the stored order follows. A placement that is refused writes nothing.

A group's seat can be named by the group's own `structureId` or by its container's: placing, swapping and removing
(`removeDrawPositionAssignment`) all go through the container, so both end the same. Before, a removal given the
group's `structureId` also stripped drawPositions from the group's round 2 and 3 matchUps (found by randomized testing).

A combined-point format that permits a tie (for example `SET1-S:P32`) can complete without a winner. Such a match
counts as **drawn**, with configurable draw credit and optional standings points; see
[Drawn Matches and Standings Points](/docs/policies/tallyPolicy#drawn-matches-and-standings-points).

## Use Cases

- Group stages of larger tournaments that feed into playoff brackets.
- Leagues and dual-format events.
- Small tournaments where every participant should play multiple matchUps.
- Qualifying rounds where group winners advance.

## Generation

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 16,
  drawType: 'ROUND_ROBIN',
  structureOptions: {
    groupSize: 4, // 4 participants per group (default)
  },
});
```

### Group size and its limit

`structureOptions.groupSizeLimit` bounds the group sizes considered valid for a draw size, and defaults to 8. An explicitly requested `groupSize` **raises that default to accommodate it**, so a single full round
robin over every entrant is expressed by asking for it:

```ts
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 12,
  drawType: 'ROUND_ROBIN',
  structureOptions: {
    groupSize: 12, // ONE group of 12 — no groupSizeLimit needed
  },
});
```

An explicitly supplied `groupSizeLimit` still wins over the one implied by `groupSize`. A `groupSize` that
is _structurally_ impossible for the draw size (5 into a draw of 12, which cannot divide evenly) is coerced
to the nearest workable size.

For a league — one division, no groups, optionally playing each opponent more than once — apply a
[round robin pairing shape](./round-robin-pairing.md) to an `AD_HOC` draw instead.

## Related

- [Round Robin with Playoff](./round-robin-with-playoff.mdx) -- Round robin groups followed by knockout playoffs
- [Round Robin Tally Policy](/docs/policies/roundRobinTallyPolicy) -- Configuring tally and tie-breaking rules
- [Finishing Positions](../finishing-positions.md) -- How finishing positions are determined
- [Draw Types Overview](../draw-types.md) -- List of all pre-defined draw types
