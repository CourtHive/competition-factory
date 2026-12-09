---
title: Voluntary Consolation Policy
---

The **Voluntary Consolation Policy** (`POLICY_TYPE_VOLUNTARY_CONSOLATION`) controls eligibility for voluntary consolation draws based on participant performance in the main draw. This allows tournament directors to set criteria for which players can opt into consolation events.

**Policy Type:** `voluntaryConsolation`

**When to Use:**

- Limiting consolation entry to early-round losers
- Preventing strong players from dominating consolation
- Setting maximum wins before consolation ineligibility
- Limiting how many matchUps a participant has played
- Ensuring competitive balance in consolation draws

---

## Policy Structure

```ts
{
  voluntaryConsolation: {
    policyName?: string;               // Optional policy identifier
    winsLimit?: number;                // Most main-draw wins an eligible participant may have (0 = no wins)
    matchUpsLimit?: number;            // Most main-draw matchUps an eligible participant may have played
    requireLoss?: boolean;             // Default true: only participants who have lost
    requirePlay?: boolean;             // Default true: only participants who have played
    excludedMatchUpStatuses?: string[]; // matchUps with these statuses are not counted
    includeEventParticipants?: boolean; // consider event entries rather than draw entries
    allEntries?: boolean;              // consider every entry, placed in the draw or not
    finishingRoundLimit?: number;      // Consider only matchUps this many rounds from the final, and earlier
    roundNumberLimit?: number;         // Consider only rounds 1 to this round
  }
}
```

**Attributes:**

- **winsLimit**: the most main-draw wins an eligible participant may have; `0` admits only participants with no wins.
  Unset is no limit.
- **matchUpsLimit**: the most matchUps an eligible participant may have in the MAIN and PLAY_OFF stages. A walkover
  counts; a matchUp whose status is in `excludedMatchUpStatuses` does not. `0` is a limit (no participant is
  eligible); unset is no limit.
- **requireLoss** / **requirePlay**: both default to `true`, so a participant still in the draw, or one who has not
  played, is not eligible. Under `requirePlay` a participant must have played at least one considered matchUp: a
  `WALKOVER` or `DOUBLE_WALKOVER` is not play, nor is a matchUp whose status is in `excludedMatchUpStatuses`. A
  first-round loser by walkover is eligible only with `requirePlay: false`. With `requirePlay: false`, both
  participants of a `DOUBLE_WALKOVER` count as losers, and with `requireLoss: false` and `allEntries: true` as well,
  every entry is considered.

- **finishingRoundLimit** and **roundNumberLimit**: bound the matchUps considered to the early part of the draw, from
  opposite ends. `finishingRound` counts back from the final (final = 1, semifinal = 2, quarterfinal = 3), so
  `finishingRoundLimit: 3` considers the quarterfinals and earlier: a semifinal or final loser has no considered loss
  and is not eligible. `roundNumberLimit: 2` considers rounds 1 and 2 only. In a completed 32 draw,
  `finishingRoundLimit: 3` admits 28 (16 + 8 + 4) and `roundNumberLimit: 2` admits 24. Like `matchUpsLimit`, a limit
  of `0` is read as a limit, not as no limit: omit it for no limit.

---

## Basic Examples

### Limit to First-Round Losers

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_VOLUNTARY_CONSOLATION } = policyConstants;

// Only first-round losers: played one matchUp, and lost it
const firstRoundOnlyPolicy = {
  [POLICY_TYPE_VOLUNTARY_CONSOLATION]: {
    policyName: 'First Round Losers Only',
    matchUpsLimit: 1,
  },
};

// attach to the MAIN draw: eligibility is read from the draw being lost in
tournamentEngine.attachPolicies({
  policyDefinitions: firstRoundOnlyPolicy,
  drawId,
});
```

### Limit to Early-Round Losers

```ts
// Losers with at most one win: lost in round 1 or round 2
const earlyLosersPolicy = {
  [POLICY_TYPE_VOLUNTARY_CONSOLATION]: {
    policyName: 'Early Round Losers',
    winsLimit: 1,
  },
};
```

---

## Retrieving Eligible Participants

```ts
// Get list of participants eligible for voluntary consolation
const { eligibleParticipants } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
});

eligibleParticipants.forEach((participant) => {
  console.log(participant.participantName);
});

// A parameter passed directly overrides the attached policy's value for that attribute;
// the attached policy's other limits still apply
const { eligibleParticipants: earlyLosers } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
  winsLimit: 1,
});
```

---

## Real-World Examples

### 32-Draw With 16-Player Consolation

```ts
// Attach the policy to the main draw
tournamentEngine.attachPolicies({
  policyDefinitions: {
    [POLICY_TYPE_VOLUNTARY_CONSOLATION]: {
      matchUpsLimit: 1, // first-round losers only
    },
  },
  drawId,
});

// After the first round completes
const { eligibleParticipants } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
});

console.log(eligibleParticipants.length); // 16: the first-round losers
```

### Different Pools From One Main Draw

The policy is read from the main draw, so two pools from the same draw are two calls with different parameters. A
passed limit is added to the attached policy's other limits rather than replacing the policy, so the counts below
hold on a draw whose attached policy sets neither limit (with `matchUpsLimit: 1` attached, the second call also
returns 16):

```ts
// First-round losers (16 in a completed 32 draw)
const { eligibleParticipants: firstRound } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
  matchUpsLimit: 1,
});

// Losers with at most one win: rounds 1 and 2 (24 once round 2 is complete)
const { eligibleParticipants: firstTwoRounds } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
  winsLimit: 1,
});
```

---

## Policy Application

### Drawing From Eligible Pool

```ts
// Get eligible participants
const { eligibleParticipants } = tournamentEngine.getEligibleVoluntaryConsolationParticipants({
  drawId,
});

// Enter them in the draw's VOLUNTARY_CONSOLATION stage
const participantIds = eligibleParticipants.map((p) => p.participantId);
tournamentEngine.addDrawEntries({
  entryStage: VOLUNTARY_CONSOLATION,
  entryStatus: DIRECT_ACCEPTANCE,
  participantIds,
  drawId,
});

// Generate the consolation structure from those entries and attach it to the draw
const { structures, links } = tournamentEngine.generateVoluntaryConsolation({ automated: true, drawId });
tournamentEngine.attachConsolationStructures({ structures, links, drawId });
```

`generateDrawDefinition` takes no list of participants: a draw is generated from its event's entries.

---

## Notes

- Policy is checked when calling `getEligibleVoluntaryConsolationParticipants`
- **winsLimit**: Counts only completed wins in main draw; `0` means no wins
- **matchUpsLimit**: Counts MAIN and PLAY_OFF matchUps, walkovers included
- Participants not yet eliminated are excluded (still active in main draw)
- Participants already in consolation draw are excluded
- Walkover matches count as wins for the winner
- Retired matches count as wins for the winner
- Every limit is optional - omit for no restriction
- A parameter passed directly to the eligibility method overrides the policy's value for that attribute only
- Typically attached at draw level (main draw)

---

## Related Methods

- `getEligibleVoluntaryConsolationParticipants` - Query eligible participants
- `addDrawEntries` (`entryStage: VOLUNTARY_CONSOLATION`), `generateVoluntaryConsolation` and
  `attachConsolationStructures` - Build the consolation structure from the eligible pool
- See [Draw Types](/docs/concepts/draw-types#pre-defined-draw-types) for consolation draw generation
