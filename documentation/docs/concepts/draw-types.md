---
title: Draw Types
---

## Overview

[CODES](/docs/data-standards#codes) provides a powerful framework for describing tournament draws of arbitrary complexity using **linked structures**. A draw can consist of multiple structures connected by links that define how participants flow between them based on match outcomes, finishing positions, or qualifying results.

### Key Concepts

**Structures**: Independent draw components (e.g., main draw, consolation, qualifying)
**Links**: Define participant propagation between structures
**Stages**: Logical groupings of structures (QUALIFYING, MAIN, CONSOLATION, PLAY_OFF)
**Draw Types**: Pre-configured combinations of linked structures

All draw types work uniformly regardless of participant type — the same structure and link configurations apply to INDIVIDUAL (singles), PAIR (doubles), and TEAM events. See [Participant-Agnostic Logic](./participants.md#participant-agnostic-logic).

## Understanding Linked Structures

Traditional tournament software often treats draws as monolithic entities. CODES takes a different approach: **any draw is a collection of linked structures** that can be configured in unlimited ways.

### Basic Example: Feed-In Championship

```text
Main Draw (Structure 1)
  ├─ Round 1 losers → Consolation Round 1 (Structure 2)
  ├─ Round 2 losers → Consolation Round 2 (Structure 2)
  └─ Round 3 losers → Consolation Round 4 (Structure 2)
```

### Complex Example: Multi-Stage Qualifying

```text
Qualifying Stage:
  ├─ Qualifying Structure A (16 players → 4 qualifiers)
  │   └─ Feeds into Main Draw Round 1
  ├─ Qualifying Structure B (16 players → 4 qualifiers)
  │   └─ Feeds into Main Draw Round 1
  └─ Qualifying Structure C (8 players → 2 qualifiers)
      └─ Feeds into Main Draw Round 2

Main Stage:
  └─ Main Draw (32 positions)
      ├─ Receives qualifiers at Round 1 (8 positions)
      ├─ Receives qualifiers at Round 2 (2 positions)
      └─ Feeds losers into Consolation

Consolation Stage:
  └─ Consolation Draw
```

## Pre-Defined Draw Types

The convenience method `engine.generateDrawDefinition()` generates the following draw types:

- **[AD_HOC](./draw-types/ad-hoc.md)** - An arbitrary number of matchUps may be added to an arbitrary number of rounds. Supports automated pairing via [DrawMatic](./draw-types/drawmatic.md) and rotating-partner rounds ([Americano and Mexicano](./draw-types/rotating-partner-pairing.md)).
- **[ADAPTIVE](./draw-types/adaptive.mdx)** - A Compass-style direction cascade for any participant count (not just power-of-2).
- **[COMPASS](./draw-types/compass.mdx)** - Includes up to 8 structures; ensures participants a minimum of 3 matchUps.
- **[CURTIS_CONSOLATION](./draw-types/consolation-draws.mdx)** (constant `CURTIS`) - Includes 2 consolation structures, each fed by 2 main structure rounds, and a 3-4 playoff (except at drawSize 32, where every round feeds the two consolation structures).
- **[DOUBLE_ELIMINATION](./draw-types/double-elimination.mdx)** - Main structure losers feed into consolation; consolation winner plays main structure winner.
- **[FEED_IN_CHAMPIONSHIP_TO_QF](./draw-types/consolation-draws.mdx)** - Main structure losers feed into consolation through the Quarterfinals.
- **[FEED_IN_CHAMPIONSHIP_TO_R16](./draw-types/consolation-draws.mdx)** - Main structure losers feed into consolation through the Round of 16.
- **[FEED_IN_CHAMPIONSHIP_TO_SF](./draw-types/consolation-draws.mdx)** - Main structure losers feed into consolation through the Semifinals.
- **[FEED_IN_CHAMPIONSHIP](./draw-types/consolation-draws.mdx)** - Main structure losers in every round feed into consolation.
- **[FEED_IN](./draw-types/feed-in.md)** - Also known as "staggered entry", participants feed into the main structure at specified rounds.
- **[FIRST_MATCH_LOSER_CONSOLATION](./draw-types/consolation-draws.mdx)** - Losers feed into consolation whenever their first loss occurs.
- **[FIRST_ROUND_LOSER_CONSOLATION](./draw-types/consolation-draws.mdx)** - Only first round losers feed into consolation structure.
- **[LADDER](./draw-types/ladder.md)** - A continuous, challenge-driven standing. Participants challenge those above them; there are no rounds and no bracket. Ordered by rank or by rating.
- **[LUCKY_DRAW](./draw-types/lucky-draw.mdx)** - Supports any participant count (not just power-of-2). Rounds with an odd number of matchUps produce a "lucky loser" who advances to balance the next round.
- **[MODIFIED_FEED_IN_CHAMPIONSHIP](./draw-types/consolation-draws.mdx)** - First and Second round losers are fed into consolation structure.
- **[OLYMPIC](./draw-types/olympic.mdx)** - Includes up to 4 structures; ensures participants a minimum of 2 matchUps.
- **[PAGE_PLAYOFF](./draw-types/page-playoff.mdx)** - A 4-participant hybrid knockout format (used in IPL, NBA, curling) that gives the top two seeds double-elimination protection. Resolves all four finishing positions definitively. Can be used standalone or as a playoff structure type in `ROUND_ROBIN_WITH_PLAYOFF`.
- **[PLAYOFF](./draw-types/playoff.mdx)** - All positions are played off; structures are added to ensure unique finishing positions. Note: `PLAY_OFF` (with underscore) is a stage type applied to structures. `PLAYOFF` (no underscore) is a draw type that generates structures to play off all positions.
- **[ROUND_ROBIN](./draw-types/round-robin.md)** - Participants divided into specified group sizes.
- **[ROUND_ROBIN_WITH_PLAYOFF](./draw-types/round-robin-with-playoff.mdx)** - Includes automated generation of specified playoff structures.
- **[SINGLE_ELIMINATION](./draw-types/single-elimination.md)** - Standard knockout draw structure.
- **[SWISS](./draw-types/swiss.md)** - Rounds paired on demand by current standings (score groups), with repeat-avoidance and tiebreaks.

## Stages: Organizing Structures

In CODES, **qualifying is conceptualized as a STAGE of a draw**, not a separate draw. This is a fundamental difference from traditional systems.

### Stage Types

**QUALIFYING Stage:**

- Contains one or more qualifying structures
- Each structure can produce qualifiers
- Different qualifying structures can feed into different rounds of the main draw
- Qualifiers from one structure can enter at Round 1 while qualifiers from another structure enter at Round 2

**MAIN Stage:**

- The primary competition structure
- Can receive qualifiers at multiple entry points
- Can feed participants into consolation or playoff structures

**CONSOLATION Stage:**

- Receives participants who lose in the main draw
- Can receive participants from multiple rounds
- Provides additional competition opportunities

**PLAY_OFF Stage:**

- Playoff structures for determining specific finishing positions
- Common after round robin group play

### Multi-Structure Qualifying

A draw can have multiple qualifying structures in the QUALIFYING stage, each feeding into different parts of the main draw. Each qualifying profile names the main-draw round its qualifiers enter (`roundTarget`); two profiles with the same `roundTarget` give two parallel structures feeding that round:

```ts
const { drawDefinition } = tournamentEngine.generateDrawDefinition({
  eventId,
  drawSize: 32,
  drawType: 'SINGLE_ELIMINATION',
  qualifyingProfiles: [
    { roundTarget: 1, structureProfiles: [{ drawSize: 16, qualifyingPositions: 4 }] }, // Qualifying A → 4 qualifiers
    { roundTarget: 1, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }, // Qualifying B → 2 qualifiers
    { roundTarget: 2, structureProfiles: [{ drawSize: 8, qualifyingPositions: 2 }] }, // Qualifying C → 2 qualifiers
  ],
});

// Result:
// - Qualifying A: 16 players compete, 4 qualify for Main Round 1
// - Qualifying B: 8 players compete, 2 qualify for Main Round 1
// - Qualifying C: 8 players compete, 2 qualify for Main Round 2
// - Main Draw: 32 positions with 6 qualifier spots entering in Round 1 and 2 in Round 2
```

Several `structureProfiles` within one qualifying profile are not parallel: they are successive qualifying stages
(`stageSequence` 1, 2, …), the qualifiers of each feeding the next, and only the last feeds the main draw.

A round-2 qualifier in an elimination main draw takes a round-1 position with a BYE beside it, so it uses two round-1
positions. When direct acceptances and round-1 qualifiers leave too few, generation is refused with
`UNCHANGED_NO_DRAW_POSITIONS_FOR_QUALIFIERS`.

### Mixed Entry Points

The same main draw structure can receive qualifiers at different rounds, with each round's qualifiers coming from different qualifying structures:

**API Reference:** [generateDrawDefinition](/docs/governors/generation-governor#generatedrawdefinition)

```text
Main Draw Structure (32 positions):
  Round 1 (32 positions, 16 matchUps):
    ├─ 4 positions: Qualifiers from Qualifying A
    ├─ 2 positions: Qualifiers from Qualifying B
    └─ Remaining positions: Direct acceptances (and byes)

  Round 2:
    ├─ Winners from Round 1
    └─ 2 Qualifiers from Qualifying C (late entry)
```

## Anonymous qualifier placement

Qualifier placeholders represent unseeded entries whose identities are not yet known. They are not seeds,
and random placement can put multiple qualifiers in adjacent positions or opposite each other.

During automated positioning, seeds and byes are placed first. When outstanding qualifiers enter round one
and every available position belongs to that round, the factory places direct entrants before filling the
remaining positions with anonymous qualifier placeholders. This lets participant avoidance use the full
available pool. There is no qualifier balancing policy or guarantee of one qualifier per match or section.

Later-round qualifying links and structures with open feed-in positions retain qualifier-first placement,
because direct entrants could otherwise occupy the only positions eligible for those qualifiers. Existing
assignments are preserved, and requests with insufficient space retain the original refusal path.

Placement of placeholders is separate from drawing qualified participants into them. `getRandomQualifierList`
uses the factory's injectable random source through `shuffleArray`; callers replay the resulting concrete list
rather than drawing independently on client and server. School or other identity-based avoidance cannot be
applied to an anonymous placeholder; it applies to identified participants under the applicable event rules.

The changed first-round positioning order and identity shuffle can change outputs for the same deterministic
seed. Existing stored draws are not repositioned by upgrading the factory. Calls without outstanding qualifier
placeholders retain their positioning order and random consumption.

## Related Documentation

- **[Draw Links](./draw-links.mdx)** - How links connect structures and define participant flow
- **[Draw Generation](./draws-overview.mdx)** - Creating and configuring draws
- **[Actions](./actions.mdx)** - Managing draw structures and participants
- **[Generation Governor](/docs/governors/generation-governor)** - Complete API reference
