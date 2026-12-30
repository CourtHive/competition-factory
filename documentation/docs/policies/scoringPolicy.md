---
title: Scoring Policy
---

The **Scoring Policy** (`POLICY_TYPE_SCORING`) controls scoring requirements, format restrictions, deletion permissions, and change propagation behaviors. This policy ensures data integrity and enforces tournament-specific scoring rules.

**Policy Type:** `scoring`

**When to Use:**

- Enforcing participant presence requirements for scoring
- Controlling when draws/structures can be deleted
- Restricting available matchUp formats
- Requiring all positions assigned before scoring
- Defining matchUpStatus code interpretations
- Managing score change propagation
- Setting default matchUp formats

---

## Policy Structure

```ts
{
  scoring: {
    policyName?: string;                               // Optional policy identifier

    // Format a generated draw takes when neither the call nor the event names one
    defaultMatchUpFormat?: string;                     // e.g., 'SET3-S:6/TB7'

    // Deletion permissions when scores exist
    allowDeletionWithScoresPresent?: {
      drawDefinitions: boolean;                        // Allow draw deletion (default: false)
      structures: boolean;                             // Allow structure deletion (default: false)
    };

    // Scoring requirements
    requireParticipantsForScoring?: boolean;           // Both participants must be present (absent: required; only false lifts it)
    requireAllPositionsAssigned?: boolean;             // Qualifying and the first main structure fully positioned before scoring (default: not required)

    // The values a game or tiebreak score may take (default: { min: 0, integer: true })
    scoreDomain?: { min?: number; max?: number; integer?: boolean };

    // Change propagation: a value set here (true or false) overrides the setMatchUpStatus call;
    // left out, the call decides (see Exit-Status Propagation below)
    allowChangePropagation?: boolean;                  // Propagate winningSide changes downstream (absent policy and call: undefined, no propagation)
    propagateExitStatus?: boolean;                     // Propagate exit status (WALKOVER/DEFAULTED) into the consolation (absent policy and call: undefined, no propagation)
    propagateRetirementAsExit?: boolean;               // With propagateExitStatus, a RETIRED loser is carried on as an exit (absent policy and call: false)

    // Stage-specific requirements
    stage?: {
      [stageName: string]: {
        stageSequence?: {
          [sequence: number]: {
            requireAllPositionsAssigned?: boolean;     // For QUALIFYING, or MAIN stage sequence 1
          };
        };
      };
    };

    // Available matchUp formats
    matchUpFormats?: Array<{
      matchUpFormat: string;                           // Format code
      description?: string;                            // Human-readable description
      categoryNames?: string[];                        // Applicable categories
      categoryTypes?: string[];                        // Applicable category types
    }>;

    // Status code refinements
    matchUpStatusCodes?: {
      [status: string]: Array<{
        matchUpStatusCode: string;                     // Code identifier
        matchUpStatusCodeDisplay: string;              // Display text
        label: string;                                 // User-facing label
        description?: string;                          // Detailed explanation
      }>;
    };

    // Process codes for specific scenarios
    processCodes?: {
      incompleteAssignmentsOnDefault?: string[];       // Codes applied on default (e.g., ['RANKING.IGNORE'])
    };
  }
}
```

---

## Default Scoring Policy

```ts
import { fixtures } from 'competition-factory';
const { POLICY_SCORING_DEFAULT } = fixtures.policies;

// Defaults:
// {
//   scoring: {
//     defaultMatchUpFormat: 'SET3-S:6/TB7',          // Standard format
//     allowDeletionWithScoresPresent: {
//       drawDefinitions: false,                       // Cannot delete draws with scores
//       structures: false                             // Cannot delete structures with scores
//     },
//     requireParticipantsForScoring: false,           // Participants not required
//     requireAllPositionsAssigned: undefined,         // Not required
//     allowChangePropagation: undefined,              // Silent: the setMatchUpStatus call decides
//     propagateExitStatus: undefined,                 // Silent: the setMatchUpStatus call decides
//     propagateRetirementAsExit: undefined,           // Silent: the call decides; absent both, false
//     stage: {
//       MAIN: {
//         stageSequence: {
//           1: { requireAllPositionsAssigned: false } // MAIN may be scored while still being positioned
//         }
//       }
//     },
//     matchUpFormats: [],                             // No format restrictions
//     matchUpStatusCodes: {                           // Empty status codes
//       ABANDONED: [],
//       CANCELLED: [],
//       DEFAULTED: [],
//       INCOMPLETE: [],
//       RETIRED: [],
//       WALKOVER: []
//     },
//     processCodes: {
//       incompleteAssignmentsOnDefault: ['RANKING.IGNORE']
//     }
//   }
// }
```

---

## Basic Examples

### Default Matchup Format

`defaultMatchUpFormat` is the format `generateDrawDefinition` gives a draw that is not TEAM when the call passes no
`matchUpFormat` and the event has none of its own. The scoring policy is looked up as other policies are: one passed
with the call in `policyDefinitions`, else the one attached to the event, else the one attached to the tournament. With
no scoring policy, or one without `defaultMatchUpFormat`, the draw takes `SET3-S:6/TB7`.

The precedence, highest first:

1. a `matchUpFormat` passed to `generateDrawDefinition`
2. the event's `matchUpFormat`: the draw stores none and its matchUps inherit the event's
3. `defaultMatchUpFormat` of the scoring policy, resolved as above
4. `SET3-S:6/TB7`

The format is stored on the draw, so every structure in it (playoff, consolation and qualifying structures included)
and every matchUp added later inherits it unless it holds its own. A draw already generated keeps its format when a
policy is attached later. A malformed `defaultMatchUpFormat` is refused at draw generation, as a malformed
`matchUpFormat` argument is. A TEAM draw takes its formats from its tieFormat's collections, so
`defaultMatchUpFormat` does not apply to it. Mock draws generated from `drawProfiles` or `eventProfiles` follow the same
precedence.

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_SCORING } = policyConstants;

// Set tournament-wide default format
const defaultFormatPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Standard Scoring',
    defaultMatchUpFormat: 'SET3-S:6/TB7', // draws generated without a matchUpFormat use this
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: defaultFormatPolicy,
});

// Override for specific event (e.g., short format for juniors)
const shortFormatPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Junior Scoring',
    defaultMatchUpFormat: 'SET3-S:4/TB7', // Short sets
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: shortFormatPolicy,
  eventId, // the junior event
});
```

### Require Participants for Scoring

```ts
// Both participants must be present before scoring
const participantRequirementPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Participant Required',
    requireParticipantsForScoring: true, // Cannot score without both participants
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: participantRequirementPolicy,
});

// Attempting to score a matchUp whose participants are not both known will fail
const secondRound = tournamentEngine
  .allTournamentMatchUps({ matchUpFilters: { drawIds: [drawId], roundNumbers: [2] } })
  .matchUps.find(({ sides }) => !sides?.every((side) => side.participantId));

const result = tournamentEngine.setMatchUpStatus({
  matchUpId: secondRound.matchUpId,
  outcome: { winningSide: 1 },
  drawId,
});

// result.error -> INVALID_MATCHUP_STATUS
if (result.error?.code === 'ERR_INVALID_MATCHUP_STATUS') {
  console.error('Both participants must be assigned before scoring');
}
```

### Allow Early Scoring

```ts
// Allow scoring before all positions are filled
const flexibleScoringPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Flexible Scoring',
    requireAllPositionsAssigned: false, // Can score as positions fill
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: flexibleScoringPolicy,
  eventId,
});

// A consolation, a playoff or a voluntary consolation never waits for all positions, whatever the policy.
// No structure in the event requires all positions now: the policy has no stage-specific rule, and
// POLICY_SCORING_DEFAULT does not require it for MAIN either (TEMPLATE_SCORING_USTA does, for MAIN stage sequence 1)
```

---

## Score Domain

`scoreDomain` sets the values a game or tiebreak score may take. The default is whole numbers from 0,
`{ min: 0, integer: true }`, which is what tennis and most racket sports record. A sport that scores otherwise declares
its own domain, and a draw's `competitionProfile.scoreDomain` takes precedence over the policy's for that draw.

`setMatchUpStatus` refuses an outcome with any score outside the domain with `INVALID_SCORE`, before it writes
anything, and its `context` names the set, the field and the value. Set analysis (`analyzeMatchUp`) reports a completed
set whose game scores are outside the domain as an invalid outcome.

```ts
engine.attachPolicies({
  policyDefinitions: { [POLICY_TYPE_SCORING]: { scoreDomain: { min: 0, integer: false } } }, // allow fractional scores
});
```

## Deletion Protection

### Prevent Draw Deletion with Scores

```ts
const deletionProtectionPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Deletion Protection',
    allowDeletionWithScoresPresent: {
      drawDefinitions: false, // Cannot delete draws with any scores
      structures: false, // Cannot delete structures with any scores
    },
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: deletionProtectionPolicy,
});

// Attempt to delete draw with scores
const result = tournamentEngine.deleteDrawDefinitions({
  drawIds: [drawId],
  eventId,
});

// result.error -> SCORES_PRESENT
if (result.error?.code === 'ERR_SCORES_PRESENT') {
  console.error('Cannot delete draw - scores have been entered');
}

// Force deletion (override policy)
const forceResult = tournamentEngine.deleteDrawDefinitions({
  drawIds: [drawId],
  eventId,
  force: true, // Bypasses policy check
});
```

### Allow Deletion (Testing/Development)

```ts
// Allow deletion even with scores (for development/testing)
const flexibleDeletionPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Flexible Deletion',
    allowDeletionWithScoresPresent: {
      drawDefinitions: true, // Can delete draws with scores
      structures: true, // Can delete structures with scores
    },
  },
};

// Use cautiously - can lead to data loss!
```

---

## Format Restrictions

### Limit Available Formats (USTA Example)

```ts
import { TEMPLATE_SCORING_USTA } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';

// USTA policy includes approved formats only
const ustaPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'USTA Scoring',
    defaultMatchUpFormat: 'SET3-S:6/TB7',
    matchUpFormats: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        description: 'Best of 3 tiebreak sets',
      },
      {
        matchUpFormat: 'SET3-S:6/TB7-F:TB10',
        description: 'Two tiebreak sets, 10-point match tiebreak at one set all',
      },
      {
        matchUpFormat: 'SET1-S:6/TB7',
        description: 'One standard tiebreak set',
      },
      {
        matchUpFormat: 'SET3-S:4/TB7',
        description: 'Best of 3 sets to 4',
      },
      {
        matchUpFormat: 'SET1-S:4/TB5@3',
        description: 'One short set to 4, 5-point tiebreak at 3',
      },
      {
        matchUpFormat: 'SET1-S:8/TB7',
        description: '8 game pro-set',
      },
      {
        matchUpFormat: 'SET1-S:TB10',
        description: 'One 10-point tiebreak game',
      },
      {
        matchUpFormat: 'SET1-S:T20',
        description: 'Timed 20 minute game',
      },
      // ... 19 total approved formats
    ],
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: ustaPolicy,
});

// UI can retrieve allowed formats
const { policy } = tournamentEngine.findPolicy({
  policyType: POLICY_TYPE_SCORING,
});

console.log(policy.matchUpFormats);
// Display in format selector dropdown
```

### Category-Specific Formats

```ts
const categoryFormatsPolicy = {
  [POLICY_TYPE_SCORING]: {
    matchUpFormats: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        description: 'Standard format',
        categoryTypes: ['ADULT'],
        categoryNames: [],
      },
      {
        matchUpFormat: 'SET3-S:4/TB7',
        description: 'Short sets',
        categoryTypes: ['JUNIOR'],
        categoryNames: ['U10', 'U12', 'U14'],
      },
      {
        matchUpFormat: 'SET1-S:TB10',
        description: 'Super tiebreak',
        categoryTypes: ['JUNIOR'],
        categoryNames: ['U8', 'U10'],
      },
    ],
  },
};

// Format selector shows only applicable formats per category
```

---

## Stage-Specific Requirements

### Main Draw vs. Consolation

```ts
const stageSpecificPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Stage-Specific Scoring',
    requireAllPositionsAssigned: false, // Default: flexible
    stage: {
      MAIN: {
        stageSequence: {
          1: {
            requireAllPositionsAssigned: true, // Main draw: all positions required
          },
        },
      },
      // CONSOLATION, PLAY_OFF and later MAIN structures are never required to be full
    },
  },
};

// Main draw: Cannot score until draw is complete
// Consolation: Can score as positions are filled, whatever the policy says
// Compass/Playoff: Can score as positions are filled, whatever the policy says
```

---

## MatchUp Status Codes

### USTA Status Codes (Comprehensive)

```ts
import { TEMPLATE_SCORING_USTA } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';

// USTA policy includes detailed status codes:
const ustaStatusCodes = {
  [POLICY_TYPE_SCORING]: {
    matchUpStatusCodes: {
      WALKOVER: [
        {
          matchUpStatusCode: 'W1',
          matchUpStatusCodeDisplay: 'Wo [inj]',
          label: 'Injury',
        },
        {
          matchUpStatusCode: 'W2',
          matchUpStatusCodeDisplay: 'Wo [ill]',
          label: 'Illness',
        },
        {
          matchUpStatusCode: 'W3',
          matchUpStatusCodeDisplay: 'Wo [pc]',
          label: 'Personal circumstance',
        },
        {
          matchUpStatusCode: 'W4',
          matchUpStatusCodeDisplay: 'Wo [Tae]',
          label: 'Tournament Administrative Error',
        },
        {
          matchUpStatusCode: 'WOWO',
          matchUpStatusCodeDisplay: 'Wo/Wo',
          label: 'Double walkover',
        },
      ],
      RETIRED: [
        {
          matchUpStatusCode: 'RJ',
          matchUpStatusCodeDisplay: 'Ret [inj]',
          label: 'Injury',
        },
        {
          matchUpStatusCode: 'RI',
          matchUpStatusCodeDisplay: 'Ret [ill]',
          label: 'Illness',
        },
        {
          matchUpStatusCode: 'RC',
          matchUpStatusCodeDisplay: 'Ret [pc]',
          label: 'Personal circumstance',
        },
        {
          matchUpStatusCode: 'RU',
          matchUpStatusCodeDisplay: 'Ret [elg]',
          label: 'Ret. (eligible)',
          description: 'Player remains eligible for consolations, playoffs, doubles',
        },
      ],
      DEFAULTED: [
        {
          matchUpStatusCode: 'DQ',
          matchUpStatusCodeDisplay: 'Def [dq]',
          label: 'Disqualification (ineligibility)',
          description: 'Disqualification for cause or ineligibility',
        },
        {
          matchUpStatusCode: 'DM',
          matchUpStatusCodeDisplay: 'Def [cond]',
          label: 'Misconduct',
          description: 'Misconduct before or between matches',
        },
        {
          matchUpStatusCode: 'D4',
          matchUpStatusCodeDisplay: 'Def [refsl]',
          label: 'Refusal to start match',
        },
        {
          matchUpStatusCode: 'D6',
          matchUpStatusCodeDisplay: 'Def [ns]',
          label: 'Not showing up',
        },
        {
          matchUpStatusCode: 'D7',
          matchUpStatusCodeDisplay: 'Score + Def [late]',
          label: 'Lateness for match',
        },
        {
          matchUpStatusCode: 'DD',
          matchUpStatusCodeDisplay: 'Def/Def',
          label: 'Double default',
        },
        {
          matchUpStatusCode: 'DP',
          matchUpStatusCodeDisplay: 'Def [pps]',
          label: 'Default (Point Penalty System)',
        },
      ],
      ABANDONED: [
        {
          matchUpStatusCode: 'OA',
          matchUpStatusCodeDisplay: 'Abandoned',
          label: 'Abandoned match',
        },
      ],
      CANCELLED: [
        {
          matchUpStatusCode: 'OC',
          matchUpStatusCodeDisplay: 'Unplayed or Cancelled',
          label: 'Cancelled match',
        },
      ],
      INCOMPLETE: [
        {
          matchUpStatusCode: 'OI',
          matchUpStatusCodeDisplay: 'Incomplete',
          label: 'Incomplete match',
        },
      ],
    },
  },
};

// UI displays status code selector
tournamentEngine.attachPolicies({
  policyDefinitions: TEMPLATE_SCORING_USTA,
});

const { policy } = tournamentEngine.findPolicy({
  policyType: POLICY_TYPE_SCORING,
});

// Build dropdown for walkover reasons
policy.matchUpStatusCodes.WALKOVER.forEach((code) => {
  console.log(`${code.matchUpStatusCode}: ${code.label}`);
});
// W1: Injury
// W2: Illness
// W3: Personal circumstance
// etc.
```

---

## Change Propagation

### Automatic Propagation (Use Cautiously)

```ts
const propagationPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Auto Propagation',
    allowChangePropagation: true, // Changes propagate downstream
  },
};

// Scenario:
// 1. Score match: Player A wins
// 2. Player A placed in next round
// 3. Change winningSide to Player B
// 4. With propagation: Player B automatically moved to next round
// 5. Without propagation: Manual repositioning required

// WARNING: Can cause unexpected changes in large structures
// Recommended: Keep false for manual control. A `false` in the policy also overrides
// a per-call `allowChangePropagation: true`; leave the key out to let each call decide.
```

### Exit-Status Propagation

`propagateExitStatus` controls whether an exit (`WALKOVER` / `DEFAULTED`) applied to a
matchUp is propagated into the consolation — placing the exiting participant into their
consolation matchUp with the carried exit status rather than as an ordinary loser.

```ts
const propagationPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Propagate Exits',
    propagateExitStatus: true, // exits flow into the consolation by default
  },
};

// Resolution precedence, the same for allowChangePropagation, propagateExitStatus and
// propagateRetirementAsExit (the policy governs, both ways):
//   a policy that SPEAKS (true or false) wins over anything on the call
//   a policy that is SILENT leaves it to setMatchUpStatus({ ..., propagateExitStatus })
//   absent both: undefined (no propagation); propagateRetirementAsExit: false
//   POLICY_SCORING_DEFAULT: silent on all three   TEMPLATE_SCORING_USTA: both exit flags true
// So a director cannot pass `false` under a policy that says `true`, nor `true` under one that
// says `false`; a provider that wants the call to decide leaves the key out of its policy.
```

---

## Real-World Examples

### USTA Tournament

```ts
import { TEMPLATE_SCORING_USTA } from '@courthive/competition-catalogue';
import { fixtures } from 'competition-factory';

// Use complete USTA policy
tournamentEngine.attachPolicies({
  policyDefinitions: TEMPLATE_SCORING_USTA,
});

// Includes:
// - 19 approved matchUp formats
// - Comprehensive status codes (W1-W5, RJ-RU, DQ-DP, etc.)
// - Flexible consolation scoring
// - Standard format default
// - Main draw position requirement
```

A USTA tournament also attaches `TEMPLATE_PROGRESSION_USTA`, so that a double walkover produces a
walkover rather than a BYE in the connected structure. See
[Progression Policy](./progressionPolicy.md#usta-template_progression_usta).

### ITF Junior Event

```ts
const itfJuniorPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'ITF Junior Scoring',
    defaultMatchUpFormat: 'SET3-S:6/TB7',
    requireAllPositionsAssigned: false,
    stage: {
      MAIN: {
        stageSequence: {
          1: { requireAllPositionsAssigned: true },
        },
      },
    },
    matchUpFormats: [
      {
        matchUpFormat: 'SET3-S:6/TB7',
        description: 'Best of 3 sets',
      },
      {
        matchUpFormat: 'SET3-S:6/TB7-F:TB10',
        description: 'Match tiebreak final set',
      },
      {
        matchUpFormat: 'SET1-S:6/TB7',
        description: 'One set (qualifying)',
      },
    ],
    allowDeletionWithScoresPresent: {
      drawDefinitions: false,
      structures: false,
    },
  },
};
```

### Club Tournament (Flexible)

```ts
const clubPolicy = {
  [POLICY_TYPE_SCORING]: {
    policyName: 'Club Scoring',
    defaultMatchUpFormat: 'SET1-S:8/TB7', // Pro set default
    requireParticipantsForScoring: false,
    requireAllPositionsAssigned: false, // Very flexible
    allowDeletionWithScoresPresent: {
      drawDefinitions: true, // Allow corrections
      structures: true,
    },
    matchUpFormats: [
      { matchUpFormat: 'SET1-S:8/TB7', description: '8-game pro set' },
      { matchUpFormat: 'SET1-S:6/TB7', description: 'One set' },
      { matchUpFormat: 'SET1-S:TB10', description: 'Super tiebreak' },
      { matchUpFormat: 'SET3-S:6/TB7', description: 'Best of 3' },
    ],
  },
};
```

---

## Process Codes

### Incomplete Assignments on Default

```ts
const processCodePolicy = {
  [POLICY_TYPE_SCORING]: {
    processCodes: {
      incompleteAssignmentsOnDefault: ['RANKING.IGNORE'],
    },
  },
};

// When a player defaults before completing all assignments:
// - Apply RANKING.IGNORE code
// - Affects ranking point calculation
// - Used by federations for ranking integrity
```

---

## Notes

- **requireAllPositionsAssigned**: not required unless a policy sets it `true`, at the top of the policy or under `stage[stage].stageSequence[n]` (that stage sequence). It covers only every QUALIFYING structure and the MAIN structure of stage sequence 1 (for a round robin, the container with all its groups). No other structure is covered, whether it is filled by the results of another (a consolation, a playoff, a later MAIN structure) or entered directly (a voluntary consolation): it takes a result as soon as a matchUp has its participants, whatever the policy says. A structure is fully positioned when every drawPosition holds a participant, a BYE or a qualifier. Either setting `true` requires it; a stage-level `false` does not lift a top-level `true`. The default does not require it; `TEMPLATE_SCORING_USTA` (from `@courthive/competition-catalogue`) requires it for MAIN stage sequence 1
- **Format restrictions**: Empty array = no restrictions (all formats allowed)
- **Status codes**: Used for detailed match outcome tracking
- **Deletion protection**: Prevents accidental data loss
- **Change propagation**: Disabled by default for safety
- **USTA policy**: Most comprehensive example (19 formats, 29 status codes)
- Format restrictions enforced in UI, not in engine (validation only)
- Status codes stored with matchUp for reporting
- Process codes affect ranking calculations
- Tournament-level policy applies unless overridden by event
- Draw-level policy overrides event policy

---

## Related Methods

- `findPolicy({ policyType: POLICY_TYPE_SCORING })` - Retrieve active policy
- `setMatchUpStatus` - Respects requireParticipantsForScoring
- `deleteDrawDefinitions` - Respects allowDeletionWithScoresPresent
- `removeStructure` - Respects allowDeletionWithScoresPresent

---

## Federation Policies

**Available Presets:**

- `POLICY_SCORING_DEFAULT` - Basic policy (`fixtures.policies`)
- `TEMPLATE_SCORING_USTA` - Complete USTA policy with 19 formats and comprehensive status codes (the catalogue package,
  `@courthive/competition-catalogue`)

**Custom Federations:**
Create federation-specific policies following USTA pattern:

- Define approved formats
- Define status codes
- Set stage requirements
- Configure deletion rules
