---
title: Position Actions Policy
---

The **Position Actions Policy** (`POLICY_TYPE_POSITION_ACTIONS`) controls which actions are available for draw positions within tournament structures. This policy determines whether participants can be added, removed, swapped, seeded, or otherwise modified at specific draw positions based on structure stage, sequence, and current state.

**Policy Type:** `positionActions`

**When to Use:**

- Controlling which positions can be modified in qualifying vs main draws
- Restricting participant movement after matches have started
- Enabling/disabling seeding operations
- Allowing or preventing swap operations between positions
- Managing alternate and qualifier placement
- Controlling consolation draw participant management

---

## Policy Structure

```ts
{
  positionActions: {
    policyName?: string;                    // Optional policy identifier

    // Selective enablement for structures
    enabledStructures?: false | Array<{
      stages?: string[];                    // ['QUALIFYING', 'MAIN', 'CONSOLATION']
      stageSequences?: number[];            // [1, 2, 3] - which sequence numbers
      structureTypes?: string[];            // Structure type filters
      enabledActions?: string[];            // Specific actions to enable (empty = all)
      disabledActions?: string[];           // Specific actions to disable
      feedProfiles?: any[];                 // Feed-in structure filters
    }>;

    // Complete disablement for structures
    disabledStructures?: Array<{
      stages?: string[];                    // Stages to disable
      stageSequences?: number[];            // Sequences to disable
      structureTypes?: string[];            // Structure types to disable
    }>;

    // Additional capabilities
    otherFlightEntries?: boolean;           // Allow alternates from other flights
    disableRoundRestrictions?: boolean;     // Allow qualifiers in any round
    activePositionOverrides?: string[];     // Actions allowed even when positions are active
  }
}
```

---

## Available Position Actions

The following actions can be controlled by this policy:

### Participant Assignment Actions

| Action               | Constant                 | Method                                   | Description                                       |
| -------------------- | ------------------------ | ---------------------------------------- | ------------------------------------------------- |
| **ASSIGN**           | `ASSIGN_PARTICIPANT`     | `assignDrawPosition`                     | Assign a participant to an empty position         |
| **REMOVE**           | `REMOVE_ASSIGNMENT`      | `removeDrawPositionAssignment`           | Remove a participant from a position              |
| **WITHDRAW**         | `WITHDRAW_PARTICIPANT`   | `withdrawParticipantAtDrawPosition`      | Withdraw a participant (preserves history)        |
| **SWAP**             | `SWAP_PARTICIPANTS`      | `swapDrawPositionAssignments`            | Swap two participants' positions                  |
| **BYE**              | `ASSIGN_BYE`             | `assignDrawPositionBye`                  | Assign a BYE to a position                        |
| **ALTERNATE**        | `ALTERNATE_PARTICIPANT`  | `alternateDrawPositionAssignment`        | Assign an alternate to a position                 |
| **LUCKY**            | `LUCKY_PARTICIPANT`      | `luckyLoserDrawPositionAssignment`       | Assign a lucky loser to a position                |
| **QUALIFIER**        | `QUALIFYING_PARTICIPANT` | `qualifierDrawPositionAssignment`        | Assign a qualifier to a position                  |
| **ASSIGN_QUALIFIER** | `ASSIGN_QUALIFIER`       | `assignDrawPosition` (`qualifier: true`) | Mark an empty position as a QUALIFIER placeholder |

**ASSIGN_QUALIFIER** is offered on an empty position (no participant, BYE or placeholder) only while the round it enters is fed by qualifying that still owes more qualifiers than it has positions marked for them (`owedQualifiers` from [getAvailableQualifyingTargets](/docs/governors/draws-governor#getavailablequalifyingtargets)). Its payload carries `qualifier: true`; call `engine[action.method](action.payload)`.

#### The qualifier flag

`qualifier: true` on a position assignment marks a qualifier, both before and after one arrives:

- **Placing** a qualifier on a seat marked for one (**QUALIFIER**, `qualifierDrawPositionAssignment`) keeps the flag. A consumer reads it to show a 'Q' beside the participant.
- **Clearing** the position (**REMOVE**, `removeDrawPositionAssignment`) removes the flag along with the participant.
- **Swapping** positions (**SWAP**, `swapDrawPositionAssignments`) moves the flag with the qualifier it belongs to, including when the other position is a BYE. Two seats that are both still waiting for a qualifier are not swapped.

#### Swaps that contradict results

**SWAP** lists in `availableAssignments` only the positions that `swapDrawPositionAssignments` accepts without `CONTRADICTORY_POSITION_ACTION`. For example, a BYE whose opponent has played on through it is not offered, and that includes an opponent with a `WALKOVER` or `DEFAULTED` recorded in the next round. Positions the BYE could swap with before that result are offered again once the result is cleared. When no position qualifies, **SWAP** is not offered. In a structure that links feed (a consolation or a playoff), a participant who arrived from a result that still stands is not offered, and neither is a seat that a matchUp not yet decided still owes a participant: the swap would disable those seats' links.

The same holds in a round robin group: a BYE is not offered for a swap once the participant who meets it in the group's first round has a result in a later round of the group. A direct `swapDrawPositionAssignments` call is refused with `CONTRADICTORY_POSITION_ACTION`, and nothing is written.

#### Removals and alternates in a structure that links feed

In a consolation or a playoff, **REMOVE** and **WITHDRAW** are not offered for a participant who arrived from a result that still stands. `removeDrawPositionAssignment` and `withdrawParticipantAtDrawPosition` refuse both with `CONTRADICTORY_POSITION_ACTION`, and `context.mustClear` names the result to clear first. **BYE** is still offered at that position. Its payload carries `replaceWithBye: true`, and the writer accepts it, recording that the participant declined the consolation. A participant placed there by hand, such as an alternate, is still offered for **REMOVE** and **WITHDRAW**.

**REMOVE** is not offered for a BYE on a seat whose feeding matchUp will never send anyone across the link: it holds a BYE, is a double exit, was won against nobody, or feeds a `FIRST_MATCHUP` link and everyone who could lose it has already won a match. In a `FIRST_MATCH_LOSER_CONSOLATION` draw with no main-draw BYEs, for example, the consolation BYEs that second-round losers would have replaced stand once every first-round result is in. `removeDrawPositionAssignment` refuses that removal with `CONTRADICTORY_POSITION_ACTION`, and `context.standingBye` names the seat.

**ALTERNATE** does not list a participant who is still playing in a structure linked with this one, such as a main-draw participant whose next result could send them into the consolation. `alternateDrawPositionAssignment` refuses that placement with `CONTRADICTORY_POSITION_ACTION`, and `context.reservedFor` carries the reason `PARTICIPANT_DUE`. This also applies when `positionActions` is called with `provisionalPositioning`. Only `assignDrawPosition` and `setPositionAssignments` skip that check for a provisional positioning. A participant whose matchUps in the linked structures are all decided is still listed.

### Seeding Actions

| Action           | Constant       | Method                                                                              | Description                                                 |
| ---------------- | -------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| **SEED_VALUE**   | `SEED_VALUE`   | `modifySeedAssignment`                                                              | Add or modify seed value/number                             |
| **REMOVE_SEED**  | `REMOVE_SEED`  | [`removeSeededParticipant`](../governors/draws-governor.md#removeseededparticipant) | Remove only the seeding; keep the participant in position   |
| **SEED_CASCADE** | `SEED_CASCADE` | [`seedWithdrawalCascade`](../governors/draws-governor.md#seedwithdrawalcascade)     | Withdraw a seeded participant and cascade replacement seeds |

**REMOVE_SEED** is offered only at a seat whose participant holds a seed assignment in that structure, which is what `removeSeededParticipant` looks up. An unseeded participant, an empty seat or a qualifier placeholder has no seed to remove, and a direct call there is refused with `NOT_FOUND`. `activePositionOverrides` can make **REMOVE_SEED** available at an active seat, but only a seeded one.

`removeSeededParticipant` retains its legacy method name, but `REMOVE_SEED` does not withdraw the participant or rotate other seeds. `SEED_CASCADE` is the separate withdrawal operation. It is offered for a seeded participant in a MAIN stage sequence 1, non-round-robin structure in which no matchUp has been played and a lower block has assigned seeds. It is not offered when the cascade would change a seat whose participant has a recorded exit. Like every other action, it obeys the policy: it is offered only where the structure's `enabledActions` is empty or names `SEED_CASCADE`, and never where its `disabledActions` names it. See [Seed Withdrawal Cascade](../concepts/seed-withdrawal-cascade.md) for examples and eligibility details.

### Participant Metadata Actions

| Action       | Constant       | Method                       | Description                     |
| ------------ | -------------- | ---------------------------- | ------------------------------- |
| **NICKNAME** | `ADD_NICKNAME` | `modifyParticipantOtherName` | Add/modify participant nickname |
| **PENALTY**  | `ADD_PENALTY`  | `addPenalty`                 | Add penalty to a participant    |

The **NICKNAME** action sets `participantOtherName` on the participant. When present, this value is used as the display name in draw structures. Clearing the value (passing `undefined` or empty string) removes the nickname and reverts to the standard `participantName`. See [modifyParticipantOtherName](/docs/governors/participant-governor#modifyparticipantothername) for the API.

### Doubles/Pairs Actions

| Action          | Constant                 | Method                 | Description                      |
| --------------- | ------------------------ | ---------------------- | -------------------------------- |
| **MODIFY_PAIR** | `MODIFY_PAIR_ASSIGNMENT` | `modifyPairAssignment` | Modify individual in a pair/team |

---

## Default Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_DEFAULT } = fixtures.policies;

// Default policy:
// - All actions enabled for QUALIFYING and MAIN stage 1
// - Limited actions (NICKNAME, PENALTY, QUALIFIER, ASSIGN_QUALIFIER, SEED_VALUE) for other stages
expect(POLICY_POSITION_ACTIONS_DEFAULT).toEqual({
  positionActions: {
    policyName: 'positionActionsDefault',

    enabledStructures: [
      {
        stages: ['QUALIFYING', 'MAIN'], // First stage of QUALIFYING and MAIN
        stageSequences: [1],
        enabledActions: [], // All actions enabled
        disabledActions: [],
      },
      {
        stages: [], // All other stages
        stageSequences: [], // All sequences
        enabledActions: ['NICKNAME', 'PENALTY', 'QUALIFIER', 'ASSIGN_QUALIFIER', 'SEED_VALUE'],
        disabledActions: [],
      },
    ],

    disabledStructures: [],
    otherFlightEntries: false,
    activePositionOverrides: [],
  },
});
```

---

## Built-in Policy Variations

### 1. Default Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_DEFAULT } = fixtures.policies;

// Standard behavior - actions enabled for main structures, limited for consolations
tournamentEngine.attachPolicies({
  policyDefinitions: POLICY_POSITION_ACTIONS_DEFAULT,
});
```

### 2. No Movement Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_NO_MOVEMENT } = fixtures.policies;

// Only allow seeding and metadata changes - no participant movement
// Useful for: Locked draws, seeding-only phases
expect(POLICY_POSITION_ACTIONS_NO_MOVEMENT).toEqual({
  positionActions: {
    policyName: 'positionActionsNoMovement',
    enabledStructures: [
      {
        stages: [],
        stageSequences: [],
        enabledActions: ['SEED_VALUE', 'NICKNAME', 'PENALTY'],
        disabledActions: [],
      },
    ],
  },
});
```

### 3. Disabled Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_DISABLED } = fixtures.policies;

// Completely disable all position actions
// Useful for: Published draws, live tournaments
expect(POLICY_POSITION_ACTIONS_DISABLED).toEqual({
  positionActions: {
    policyName: 'positionActionsDisabled',
    enabledStructures: false, // Disables all actions
  },
});
```

### 4. Unrestricted Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_UNRESTRICTED } = fixtures.policies;

// Allow all actions everywhere, even when positions are active
// Useful for: Testing, emergency modifications, flexible club tournaments
expect(POLICY_POSITION_ACTIONS_UNRESTRICTED).toEqual({
  positionActions: {
    policyName: 'positionActionsUnrestricted',
    enabledStructures: [], // Empty = all structures
    otherFlightEntries: true, // Allow cross-flight alternates
    disableRoundRestrictions: true, // Qualifiers can go anywhere
    activePositionOverrides: ['SEED_VALUE', 'REMOVE_SEED'],
  },
});
```

---

## Basic Examples

### Disable All Position Actions

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_POSITION_ACTIONS } = policyConstants;

// Completely lock down draw - no position changes allowed
const lockedDrawPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Locked Draw',
    enabledStructures: false,
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: lockedDrawPolicy,
});

// All positionActions queries will return empty validActions
const { validActions } = tournamentEngine.positionActions({
  drawPosition: 1,
  structureId,
  drawId,
});
// validActions = []
```

### Enable Only Seeding Operations

```ts
// Allow only seeding - useful when finalizing seeds before publishing
const seedingOnlyPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Seeding Only',
    enabledStructures: [
      {
        stages: ['MAIN'],
        stageSequences: [1],
        enabledActions: ['SEED_VALUE', 'REMOVE_SEED'],
      },
    ],
  },
};
```

### Enable Actions for Specific Stage

```ts
// Enable all actions only in consolation structures
const consolationPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Consolation Only',
    enabledStructures: [
      {
        stages: ['CONSOLATION'],
        stageSequences: [], // All sequences
        enabledActions: [], // All actions
      },
    ],
  },
};
```

---

## Advanced Examples

### Stage-Specific Action Control

```ts
// Different action sets for different stages
const stageSpecificPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Stage Specific',
    enabledStructures: [
      {
        // QUALIFYING: Full control
        stages: ['QUALIFYING'],
        stageSequences: [1],
        enabledActions: [], // All actions enabled
      },
      {
        // MAIN: Limited to non-movement actions
        stages: ['MAIN'],
        stageSequences: [1],
        enabledActions: ['SEED_VALUE', 'REMOVE_SEED', 'NICKNAME', 'PENALTY'],
      },
      {
        // CONSOLATION: Only metadata
        stages: ['CONSOLATION'],
        stageSequences: [],
        enabledActions: ['NICKNAME', 'PENALTY'],
      },
    ],
  },
};
```

### Disable Specific Actions

```ts
// Enable most actions but specifically disable swapping
const noSwapPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'No Swapping',
    enabledStructures: [
      {
        stages: ['MAIN'],
        stageSequences: [1],
        enabledActions: [], // All actions initially
        disabledActions: [
          'SWAP', // Specifically disable swapping
          'MODIFY_PAIR', // And pair modifications
        ],
      },
    ],
  },
};
```

### Active Position Overrides

```ts
// Allow seeding even after matches have been played
const liveSeedingPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Live Seeding',
    enabledStructures: [
      {
        stages: ['MAIN'],
        stageSequences: [1],
        enabledActions: ['SEED_VALUE', 'REMOVE_SEED'],
      },
    ],
    // These actions work even when drawPositions are active (have completed matches)
    activePositionOverrides: ['SEED_VALUE', 'REMOVE_SEED'],
  },
};

// Now seeding can be modified after first round completes
```

### Multiple Stage Sequences

```ts
// Different policies for qualification rounds vs main qualifying
const multiQualifyingPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Multi-Stage Qualifying',
    enabledStructures: [
      {
        stages: ['QUALIFYING'],
        stageSequences: [1], // First qualifying round
        enabledActions: [], // All actions
      },
      {
        stages: ['QUALIFYING'],
        stageSequences: [2, 3], // Later qualifying rounds
        enabledActions: [
          'NICKNAME',
          'PENALTY',
          'QUALIFIER', // Can still place qualifiers
        ],
      },
    ],
  },
};
```

---

## Real-World Examples

### Professional Tournament (Strict Control)

```ts
// Professional tournament with published draws - very restrictive
const proTournamentPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Professional Tournament',
    enabledStructures: [
      {
        // Main draw: Only metadata and penalties
        stages: ['MAIN'],
        stageSequences: [1],
        enabledActions: [
          'NICKNAME',
          'PENALTY',
          'ALTERNATE', // Can add alternates for withdrawals
          'WITHDRAW', // Can process withdrawals
        ],
      },
      {
        // Qualifying: Full control before main draw
        stages: ['QUALIFYING'],
        stageSequences: [1],
        enabledActions: [], // All actions before main draw starts
      },
    ],
    otherFlightEntries: false,
    disableRoundRestrictions: false,
  },
};
```

### Club Tournament (Flexible)

```ts
// Flexible club tournament - allow modifications as needed
const clubPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Club Flexibility',
    enabledStructures: [], // All structures enabled
    otherFlightEntries: true, // Can pull from any flight
    disableRoundRestrictions: true, // Flexible qualifier placement
    activePositionOverrides: [
      SWAP_PARTICIPANTS, // 'SWAP': can fix a misplaced player after play starts
      SEED_VALUE,
      REMOVE_SEED,
    ],
  },
};
```

### Draw Construction Phase

```ts
// Maximum flexibility during draw construction
const constructionPolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Draw Construction',
    enabledStructures: [
      {
        stages: [],
        stageSequences: [],
        enabledActions: ['ASSIGN', 'REMOVE', 'SWAP', 'BYE', 'SEED_VALUE', 'REMOVE_SEED'],
      },
    ],
    otherFlightEntries: false,
    disableRoundRestrictions: false,
  },
};
```

### Live Tournament (Locked)

```ts
// Tournament in progress - lock down all positions
const livePolicy = {
  [POLICY_TYPE_POSITION_ACTIONS]: {
    policyName: 'Live Tournament',
    enabledStructures: [
      {
        stages: [],
        stageSequences: [],
        enabledActions: [
          'NICKNAME', // Commentary team can add nicknames
          'PENALTY', // Referees can add penalties
        ],
      },
    ],
  },
};
```

---

## Understanding Position States

Position actions are automatically restricted based on position state:

### Active Draw Positions

**Definition:** Positions where the participant has completed at least one match.

A `WALKOVER` or `DEFAULTED` recorded against the participant counts as a result for them. This holds even when their opponent has not arrived yet, for example when that opponent is an unfilled qualifier seat or the exit is still waiting for them. So that seat loses what any active seat loses: BYE, REMOVE, WITHDRAW and SWAP are not offered there, an alternate, lucky loser or qualifier cannot replace the participant, and a seed withdrawal cascade that would change the seat is not offered. To do any of these, clear the exit first. An exit carried into a matchUp from an earlier one does not make that seat active.

A recorded exit that is still waiting for its opponent makes only that seat active. It does not count as play in the structure: seeding actions (`SEED_VALUE`, `REMOVE_SEED`) and `SEED_CASCADE` stay available at the other seats until a matchUp is played.

**Default Restrictions:**

- Cannot remove participant
- Cannot swap participant
- Cannot withdraw participant
- Cannot assign BYE

**Allowed Actions (by default):**

- `ADD_NICKNAME`
- `ADD_PENALTY`

**Override:** Use `activePositionOverrides` to enable specific actions even when position is active. It lists action
types as `positionActionConstants` defines them, and three are read:

- `SEED_VALUE` and `REMOVE_SEED` stay available after play has begun in the structure.
- `SWAP_PARTICIPANTS` (`'SWAP'`) offers **SWAP** at an active seat, to correct a misplaced player after play has started.
  It is offered only between two seats that each hold a participant and that `swapDrawPositionAssignments` accepts.
  The swap exchanges who stands at the two seats and the results stay with the seats, so each moved participant takes
  over the results recorded at their new seat, including a `WALKOVER` or `DEFAULTED` recorded there. An active seat
  is not offered for a swap with a BYE, an empty seat or a seat waiting for a qualifier.

```ts
// Enable seeding after play has begun in the structure, and swaps at active seats
activePositionOverrides: [SEED_VALUE, REMOVE_SEED, SWAP_PARTICIPANTS];
```

`swapDrawPositionAssignments` does not read the policy: called directly, it swaps two seats that each hold a participant
whether or not they are active, with the same effect on their results, unless the swap would contradict the draw's
results (`CONTRADICTORY_POSITION_ACTION`).

### Inactive Draw Positions

**Definition:** Positions where participant has not yet played, or empty positions.

**Behavior:** All policy-enabled actions are available.

### BYE Positions

**Definition:** Positions assigned to BYE.

**Restrictions:**

- Cannot withdraw (BYE can't withdraw)
- Can remove BYE assignment
- Can replace with participant

### A BYE at a Scheduled Seat

`assignDrawPositionBye` refuses an operator's BYE with `MATCHUP_HAS_SCHEDULING` when a matchUp the BYE would decide
already holds a court, a venue, a date, a time or an order of play, and `preserveScheduling` is not given. Keeping the
placement or giving it back is the operator's decision, so the engine does not guess.

The **BYE** offered at such an empty seat says so: its payload carries `preserveScheduling` with no value.

```ts
{
  type: 'BYE',
  method: 'assignDrawPositionBye',
  payload: { drawId, structureId, drawPosition, isPositionAction: true, preserveScheduling: undefined },
}
```

Test for the key with `'preserveScheduling' in action.payload`, since its value is `undefined`. `JSON.stringify` drops
a key whose value is `undefined`, so read the marker from the result itself, not from a serialized copy. When the key is
present, ask the operator and send the payload with a value:

- `preserveScheduling: true` places the BYE and keeps the placement. A BYE that holds a court is shown on the schedule
  and flagged `CONFLICT_BYE_SCHEDULED`.
- `preserveScheduling: false` places the BYE and releases the placement (`allocatedCourts`, `courtId`, `venueId`,
  `courtAnnotation`, `courtOrder`, `scheduledDate`, `scheduledTime`, `timeModifiers`). Start, stop, resume and end
  times are never touched. The decision also covers every matchUp the BYE advances into.

Sent unchanged, the payload is refused with `MATCHUP_HAS_SCHEDULING`, and the record is left as it was. At a seat whose
matchUps hold no scheduling, the payload has no `preserveScheduling` key and succeeds as offered. The **BYE** offered at
an occupied seat (`removeDrawPositionAssignment` with `replaceWithBye: true`) keeps the placement without asking, and
carries no marker. See [Assigning a BYE preserves scheduling](../governors/schedule-governor.md#assigning-a-bye-preserves-scheduling).

### Lucky Draws

A `LUCKY_DRAW` (or `ADAPTIVE`) draw holds at most one BYE; a second is refused with `LUCKY_DRAW_BYE_LIMIT`. Once the
draw holds its BYE, **BYE** is not offered at any other position, empty or occupied. While it holds none, **BYE** is
offered as in any other draw.

### A BYE Beside a BYE Across a WINNER Link

**BYE** is not offered at a seat whose opponent is already a BYE when that matchUp sends its winner across a `WINNER`
link to another structure, such as Qualifier 1 and the Eliminator of a [Page Playoff](../concepts/draw-types/page-playoff.mdx).
A matchUp of two BYEs has nobody to send across the link, so the seat it owes in the target structure would never be
filled. A direct `assignDrawPositionBye` call there is refused with `CONTRADICTORY_POSITION_ACTION`.

### A BYE at a Reserved Seat

**BYE** is not offered at a seat that a matchUp not yet decided still owes: a seat reserved for a winner or a loser
still to arrive across a `WINNER` or `LOSER` link from another structure, where placing the BYE would leave the
receiving matchUp fewer open seats than the arrivals owed to it. For example, under a policy that enables every
structure, the seats of a fresh [Page Playoff](../concepts/draw-types/page-playoff.mdx) that wait for arrivals into the
Qualifier 2 and Final matchUps are not offered a BYE. This holds for both BYE offers: at an empty seat
(`assignDrawPositionBye`) and at an occupied seat (`removeDrawPositionAssignment` with `replaceWithBye: true`). The
writers refuse such a BYE with `CONTRADICTORY_POSITION_ACTION`, so the offer is withheld rather than sent to be refused.
Links from a `QUALIFYING` structure are not counted: this rule does not withhold a BYE from a seat waiting for a
qualifier.

---

## Using positionActions

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_DEFAULT } = fixtures.policies;

// Get available actions for a specific draw position
const {
  validActions, // Array of available actions
  isActiveDrawPosition, // Boolean - has participant played?
  hasPositionAssigned, // Boolean - is position filled?
  isDrawPosition, // Boolean - is valid draw position?
  isByePosition, // Boolean - is position a BYE?
} = tournamentEngine.positionActions({
  policyDefinitions: POLICY_POSITION_ACTIONS_DEFAULT, // Optional - override attached policy
  drawPosition: 3, // Required - position to query
  structureId, // Required - structure identifier
  drawId, // Required - draw identifier
});

// Each validAction contains:
const {
  type, // Action type constant (e.g., 'SWAP')
  method, // Engine method name to execute action
  payload, // Parameters for method
  participant, // Current participant (if any)
  willDisableLinks, // Boolean - will this affect linked structures?
} = validActions[0];
// plus, by action type, what it can be completed with: availableAssignments (SWAP), availableAlternates (ALTERNATE),
// availableLuckyLosers (LUCKY_LOSER), qualifyingParticipants (QUALIFIER), participantsAvailable (ASSIGN), ...
```

---

## Executing Position Actions

```ts
// 1. Get available actions
const { validActions } = tournamentEngine.positionActions({
  drawPosition: 5,
  structureId,
  drawId,
});

// 2. Find desired action
const swapAction = validActions.find((action) => action.type === 'SWAP');

// 3. Execute using method and payload
if (swapAction) {
  const { method, payload, availableAssignments } = swapAction;

  // Add the second drawPosition: payload.drawPositions holds the selected one ([5]);
  // the other must be one of availableAssignments
  const target = availableAssignments.find((assignment) => assignment.drawPosition === 9);
  payload.drawPositions = [...payload.drawPositions, target.drawPosition];

  // Execute
  const result = tournamentEngine[method](payload);
  expect(result.success).toEqual(true);
}
```

---

## Policy Evaluation Logic

Position actions policy evaluation follows this precedence:

1. **enabledStructures = false** → No actions available (highest priority)
2. **disabledStructures match** → No actions available for matching structures
3. **enabledStructures match** → Actions determined by enabledActions/disabledActions
4. **No match** → No actions available (default deny)
5. **Active position check** → Further restrict unless in activePositionOverrides
6. **BYE position check** → Remove withdraw action
7. **Structure completion check** → May disable placement actions

---

## Common Scenarios

### Scenario 1: Tournament Not Started

```ts
// The participant at this position has not played - all policy actions available
const { validActions } = tournamentEngine.positionActions({ drawPosition: 5, structureId, drawId });
expect(validActions.map((action) => action.type)).toEqual(
  expect.arrayContaining(['REMOVE', 'WITHDRAW', 'BYE', 'SWAP']),
);
// → Returns all enabled actions that apply (remove, withdraw, BYE, swap, etc.)
```

### Scenario 2: First Round Complete

```ts
// A first-round matchUp finished - its positions are active and restricted
const active = tournamentEngine.positionActions({ drawPosition: 1, structureId, drawId });
expect(active.validActions.map((action) => action.type)).toEqual(['PENALTY', 'NICKNAME']);
// (position 1 participant has played - is active)

const inactive = tournamentEngine.positionActions({ drawPosition: 9, structureId, drawId });
expect(inactive.validActions.map((action) => action.type)).toContain('SWAP');
// → Returns all enabled actions
// (position 9 hasn't played yet - is inactive)
```

### Scenario 3: Consolation Structure

```ts
import { mocksEngine, tournamentEngine } from 'competition-factory';

// Consolation structures have limited actions (default policy)
const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({
  drawProfiles: [
    {
      drawSize: 8,
      drawType: 'FIRST_MATCH_LOSER_CONSOLATION',
      outcomes: [{ roundNumber: 1, roundPosition: 1, scoreString: '6-1 6-1', winningSide: 1 }],
    },
  ],
  setState: true,
});
const { drawDefinition } = tournamentEngine.getEvent({ drawId });
const consolation = drawDefinition.structures.find((structure) => structure.stage === 'CONSOLATION');
// the seat the first-round loser was fed into
const { drawPosition } = consolation.positionAssignments.find((assignment) => assignment.participantId);

const { validActions } = tournamentEngine.positionActions({
  structureId: consolation.structureId,
  drawPosition,
  drawId,
});
expect(validActions.map((action) => action.type)).toEqual(['PENALTY', 'NICKNAME']);
// QUALIFIER, ASSIGN_QUALIFIER and SEED_VALUE are also enabled, but offered only where they apply
```

### Scenario 4: BYE Position

```ts
import { mocksEngine, tournamentEngine } from 'competition-factory';

// 30 participants in a 32 draw: the top two seats' opponents are BYEs
const {
  drawIds: [drawId],
} = mocksEngine.generateTournamentRecord({ drawProfiles: [{ drawSize: 32, participantsCount: 30 }], setState: true });
const { structureId } = tournamentEngine.getEvent({ drawId }).drawDefinition.structures[0];

// BYE positions can't be withdrawn, but can be replaced
const { isByePosition, validActions } = tournamentEngine.positionActions({ drawPosition: 2, structureId, drawId });
expect(isByePosition).toEqual(true);
expect(validActions.map((action) => action.type)).toEqual(['REMOVE', 'SWAP', 'ALTERNATE']);
// excludes 'WITHDRAW'; 'ASSIGN' is offered only while unplaced entries remain
```

---

## Testing Position Actions

### Test 1: Verify Default Policy Behavior

```ts
import { expect, it } from 'vitest';
import { mocksEngine, tournamentEngine } from 'competition-factory';

it('default policy allows all actions in main draw stage 1', () => {
  const { drawIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, participantsCount: 16 }],
  });

  tournamentEngine.setState(tournamentRecord);
  const [drawId] = drawIds;

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = drawDefinition.structures[0].structureId;

  const { validActions } = tournamentEngine.positionActions({
    drawPosition: 1,
    structureId,
    drawId,
  });

  const actionTypes = validActions.map((a) => a.type);

  // Main draw stage 1 should have extensive actions
  expect(actionTypes).toContain('SWAP');
  expect(actionTypes).toContain('SEED_VALUE');
  expect(actionTypes).toContain('REMOVE');
  expect(actionTypes).toContain('WITHDRAW');
  expect(actionTypes).toContain('BYE');
});
```

### Test 2: Verify Active Position Restrictions

```ts
it('restricts actions for active draw positions', () => {
  const { drawIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [
      {
        drawSize: 16,
        participantsCount: 16,
        outcomes: [
          {
            roundNumber: 1,
            roundPosition: 1,
            winningSide: 1,
            scoreString: '6-0 6-0',
          },
        ],
      },
    ],
  });

  tournamentEngine.setState(tournamentRecord);
  const [drawId] = drawIds;

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = drawDefinition.structures[0].structureId;

  // Position 1 participant has completed a match
  const { validActions, isActiveDrawPosition } = tournamentEngine.positionActions({
    drawPosition: 1,
    structureId,
    drawId,
  });

  expect(isActiveDrawPosition).toEqual(true);

  const actionTypes = validActions.map((a) => a.type);

  // Active positions only allow metadata actions
  expect(actionTypes).toContain('NICKNAME');
  expect(actionTypes).toContain('PENALTY');
  expect(actionTypes).not.toContain('SWAP');
  expect(actionTypes).not.toContain('REMOVE');
});
```

### Test 3: Verify Custom Policy

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_POSITION_ACTIONS } = policyConstants;

it('respects custom policy definitions', () => {
  // seeded, so that drawPosition 1 holds seed 1: REMOVE_SEED is offered only at a seeded seat
  const { drawIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, participantsCount: 16, seedsCount: 4 }],
  });

  tournamentEngine.setState(tournamentRecord);
  const [drawId] = drawIds;

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = drawDefinition.structures[0].structureId;

  // Custom policy: only seeding allowed
  const seedingOnlyPolicy = {
    [POLICY_TYPE_POSITION_ACTIONS]: {
      enabledStructures: [
        {
          stages: [],
          stageSequences: [],
          enabledActions: ['SEED_VALUE', 'REMOVE_SEED'],
        },
      ],
    },
  };

  const { validActions } = tournamentEngine.positionActions({
    policyDefinitions: seedingOnlyPolicy,
    drawPosition: 1,
    structureId,
    drawId,
  });

  const actionTypes = validActions.map((a) => a.type);

  expect(actionTypes).toEqual(expect.arrayContaining(['SEED_VALUE', 'REMOVE_SEED']));
  expect(actionTypes).not.toContain('SWAP');
  expect(actionTypes).not.toContain('REMOVE');
});
```

### Test 4: Verify Disabled Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_POSITION_ACTIONS_DISABLED } = fixtures.policies;

it('disabled policy returns no actions', () => {
  const { drawIds, tournamentRecord } = mocksEngine.generateTournamentRecord({
    drawProfiles: [{ drawSize: 16, participantsCount: 16 }],
  });

  tournamentEngine.setState(tournamentRecord);
  const [drawId] = drawIds;

  const { drawDefinition } = tournamentEngine.getEvent({ drawId });
  const structureId = drawDefinition.structures[0].structureId;

  const { validActions } = tournamentEngine.positionActions({
    policyDefinitions: POLICY_POSITION_ACTIONS_DISABLED,
    drawPosition: 1,
    structureId,
    drawId,
  });

  expect(validActions).toEqual([]);
});
```

---

## Notes

- **Default Behavior**: Permissive for MAIN/QUALIFYING stage 1, restrictive for consolations
- **Empty Arrays**: `stages: []` or `stageSequences: []` means "applies to all"
- **Empty enabledActions**: `enabledActions: []` means "all actions enabled"
- **Active Positions**: Automatically restricted to metadata actions only (unless overridden)
- **BYE Positions**: Cannot withdraw, but can remove or replace
- **Structure Completion**: Source structures must be complete before fed positions can be filled
- **Policy Precedence**: Specified policyDefinitions override attached policies
- **Event/Draw Policies**: Can attach policies at tournament, event, or draw level
- **Linked Structures**: Some actions may disable links to consolation/playoff structures

---

## Related Methods

- `tournamentEngine.positionActions()` - Query available actions
- `tournamentEngine.assignDrawPosition()` - Execute ASSIGN action
- `tournamentEngine.removeDrawPositionAssignment()` - Execute REMOVE action
- `tournamentEngine.swapDrawPositionAssignments()` - Execute SWAP action
- `tournamentEngine.withdrawParticipantAtDrawPosition()` - Execute WITHDRAW action
- `tournamentEngine.modifySeedAssignment()` - Execute SEED_VALUE action
- `tournamentEngine.addPenalty()` - Execute PENALTY action

---

## Related Concepts

- [Actions](/docs/concepts/actions) - Understanding the actions system
- [Draw Types](/docs/concepts/draw-types) - Understanding draw structures
- [Policies](/docs/concepts/policies) - Policy system overview
