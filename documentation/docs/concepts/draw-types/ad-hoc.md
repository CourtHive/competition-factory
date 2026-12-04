---
title: Ad Hoc (Flex Rounds)
---

## Overview

An **Ad Hoc** draw (also known as **Flex Rounds**) allows an arbitrary number of matchUps to be added to an arbitrary number of rounds. Unlike elimination or round robin draws, there is no predetermined bracket structure -- matchUps are created as needed.

In the factory, this draw type is represented by the constant `AD_HOC`. The alias `FLEX_ROUNDS` resolves to the same value.

## Structure

- No fixed draw size or bracket shape.
- Rounds can contain any number of matchUps.
- Participants can appear in multiple rounds without being eliminated.
- There are no links between rounds -- each round is independent.
- No automatic advancement between rounds.

```text
Round 1: P1 vs P2, P3 vs P4, P5 vs P6
Round 2: P1 vs P3, P2 vs P5
Round 3: P3 vs P5, P1 vs P6, P2 vs P4
```

## The Roster

An Ad Hoc structure's `positionAssignments` (Swiss and league draws included) is its **roster**: one entry per
participant, without `drawPosition`, in the order they joined, each carrying that participant's `tally`. Every
entrant is listed and tallied, at 0–0 until they have a decided matchUp.

Only roster writers add or remove an entry:

- generating the draw, which lists the stage's entrants (and, for Swiss, [reserves qualifier seats](./swiss.md#the-generated-roster-and-qualifier-seats));
- attaching an ad hoc qualifying structure (`attachQualifyingStructure`), which lists the qualifying stage's entrants;
- adding draw entries (`addDrawEntries`, `addEventEntries` with a `drawId`) and removing them (`removeDrawEntries`, `removeEventEntries`); a participant in one of the draw's matchUps cannot be removed;
- placing a qualifier in a reserved seat;
- assigning a participant who is not on the roster to a matchUp side (`assignMatchUpSideParticipant`, adding a round). Removing a participant from a side does not remove them from the roster.

A score, a change or a clear updates each entry's `tally` and nothing else: no entry is added, removed or reordered,
and clearing a result restores the list exactly. `LADDER` is the exception: its `positionAssignments` are the
[standing](./ladder.md), never tallied.

A record stored before 8.0.0 is read as it is. Its list may be empty (no score had reached it), rebuilt by a score
from its matchUps, or, for Swiss, `drawSize` numbered seats. It is brought into this shape once, by the first score or
clear on the structure (a roster write before the tally) or by any other roster write, whichever comes first. The
entries it held keep their order and every missing entrant is appended, so its standings list every entrant without
anyone editing entries. A refused score writes nothing, so the list stays as stored.

## Use Cases

- Informal or social tournaments without a fixed bracket.
- Practice sessions or training events.
- Formats where a tournament director manually assigns matchUps each round based on availability or other criteria.
- Events where the number of rounds and matchUps per round are not known in advance.

## Generation

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawSize: 12,
  drawType: 'AD_HOC',
});
```

MatchUps can be added to the draw after generation using the appropriate engine methods.

## Automated Pairing with DrawMatic

For events where participants should be paired by skill level with dynamic ratings, Ad Hoc draws support automated pairing via **[DrawMatic](./drawmatic.md)** — a probabilistic algorithm that generates fair, balanced matchups each round while avoiding repeat opponents and same-team pairings.

## Pairing Shapes

Where the full schedule is known before play begins — a league in which everyone plays everyone, possibly
home-and-home — a **[round robin pairing shape](./round-robin-pairing.md)** generates it in one call:

```js
const { drawDefinition } = engine.generateDrawDefinition({
  drawType: 'AD_HOC',
  drawSize: 8,
  eventId,
  pairingProfile: { shape: 'ROUND_ROBIN', encounters: 2 },
});
```

Unlike DrawMatic, a shape guarantees that every entrant meets every other entrant, and supports partial
schedules via `roundsCount`.

## Rotating Partners (Americano and Mexicano)

In an **Americano** or **Mexicano** draw, individuals change partner every round. A draw-level
**[competition profile](./competition-profile.md)** stores the format, scoring contract and pairing seed, and the
factory generates each round deterministically. Americano rotates partners so that each player partners every other player exactly once; Mexicano
pairs each round from the individual standings of the rounds before it. See
**[Rotating Partner Pairing](./rotating-partner-pairing.md)** for previews, applying rounds, individual standings and
audited settlements.

## Related

- [Round Robin Pairing](./round-robin-pairing.md) -- Deterministic pairing shapes for Ad Hoc draws
- [DrawMatic](./drawmatic.md) -- Automated pairing algorithm for Ad Hoc draws
- [Rotating Partner Pairing](./rotating-partner-pairing.md) -- Americano and Mexicano rounds, standings and settlements
- [Competition Profile](./competition-profile.md) -- The draw-level configuration for rotating-partner draws
- [Draw Types Overview](../draw-types.md) -- List of all pre-defined draw types
- [Generation Governor](/docs/governors/generation-governor) -- API reference for draw generation
