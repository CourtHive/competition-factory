---
title: Introduction to Policies
---

Policies determine how the various Competition Factory engines function and can shape the way that results are returned. Policies can be attached to the `tournamentRecord`, `events`, or to `drawDefinitions` within an `event`. They can also be passed directly into some factory methods; e.g. a **Participant Policy** can be passed into a method which returns particpipants and filter out attributes which are not to be displayed.

The structure of a **_policyDefinitions_** object is as follows:

```json
{
  [policyType]: {      // e.g. 'seeding' or 'avoidance'
    policyName: 'name'  // for 'seeding' can be the provider of the policy, e.g. 'ITF' or 'USTA'
    ...attributes       // attributes relevant to the policyType
  },
  [anotherPolicyType]: {
    policyName: 'name'
    ...attributes
  },
}
```

## Policy Types

- [Avoidance Policy](../policies/avoidance.md): Can be attached to drawDefinitions to specify the attriubutes by which participants should be separated
- [Participant Policy](../policies/participantPolicy.md) Enables participant details to be filtered to respect privacy concerns
- [Position Actions Policy](../policies/positionActions.md): Determines valid actions for positions in a draw structure
- [MatchUp Actions Policy](../policies/matchUpActions.md): Determines valid actions for matchUps (substitutions, penalties, referree, scheduling)
- [Seeding Policy](../policies/seedingPolicy.md): Sets seeding pattern and thresholds for number of seeds allowed for draw sizes
- [Scheduling Policy](../policies/scheduling.md): Defines average and rest/recovery times for matchUpFormats, categoryNames, and categoryTypes
- [Round Robin Tally Policy](../policies/tallyPolicy.md): Configures calculations which determine participant finishing positions
- [Feed-In Policy](../policies/feedInPolicy.md): Determining the the patterns which direct participants into consolation feed rounds
- [Progression Policy](../policies/progressionPolicy.md): Configuration related to participant progression, e.g. automatic qualifier placement, double-exit effects
- [Round Naming Policy](../policies/roundNaming.mdx): Specifies how rounds of draw structures should be named
- [Scoring Policy](../policies/scoringPolicy.md): Restricts available matchUpFormats, defines a default and conditions for "ready to score"
- [Voluntary Consolation Policy](../policies/consolationPolicy.md): Specifies `{ winsLimit, finishingRoundLimit }` for voluntary consolation eligibility
- [Competitive Bands](../policies/competitiveBands.md): Determines thresholds for ROUTINE and COMPETITIVE matches in `getCompetitiveProfile`
- [Draws Policy](/docs/policies/draws): Configures either global or draw-type-specific `drawTypeCoercion`
- [Ranking Policy](../policies/rankingPolicy.md): Defines how points are awarded for tournament performance
- [Print Policy](../policies/printPolicy.md): Opaque extension slot for per-tournament print artifact composition (interpreted by consumers)

## When does a policy travel with the record?

Policies divide into two delivery models depending on what they affect:

### Attached-to-record (mutation-time)

Any policy whose values shape the **output of a mutation** must be attached to the `tournamentRecord` (or `event` / `drawDefinition` / `structure`), where it is stored as the element's first-class `appliedPolicies` (an older record's `appliedPolicies` extension is still read, and is removed when the policies are next written). The standard mutation flow runs each method twice — once on the server, once on the client after server ack — and both runs must consult the same policy bytes. Reading from any other source (process registry, environment, etc.) risks split-brain state.

Mutation-time policies: `MATCHUP_ACTIONS`, `POSITION_ACTIONS`, `AVOIDANCE`, `SEEDING`, `DRAWS`, `FEED_IN`, `COMPETITION`, `PROGRESSION`, `SCHEDULING`, `ROUND_ROBIN_TALLY`, `SANCTIONING`, `SCORING`, `AUDIT`, `VOLUNTARY_CONSOLATION`, `COMPETITIVE_BANDS`.

### Registry-served (query-time)

`RANKING_POINTS` and other display-only policies (`ROUND_NAMING`, `PARTICIPANT`, `PRINT`) are read at query time and don't drive mutations. (`POLICY_TYPE_PRIVACY` is another name for `POLICY_TYPE_PARTICIPANT`: both are `'participant'`, the privacy template applied when participants are returned.) They can be served via the in-process `policyRegistry`:

```ts
import { fixtures, policyRegistry, scaleEngine } from 'competition-factory';

// the policy body, as a consumer would fetch it from CFS
const fetchedDefinition = fixtures.policies.POLICY_RANKING_POINTS_BASIC.rankingPoints;

// Consumer registers — usually at boot from a GET /policies/catalog response
policyRegistry.register({
  policyType: 'rankingPoints',
  name: 'USTA_JUNIOR_2026',
  version: '2026.01',
  definition: fetchedDefinition,
});

// Engines resolve by name when policyDefinitions isn't passed:
scaleEngine.getTournamentPoints({
  tournamentRecord,
  policyName: 'USTA_JUNIOR_2026',
  level: 1,
});
```

The registry is a per-process singleton. Each consumer (TMX, CFS, courthive-rankings) hydrates its own. Federations adopt a policy by POSTing their version to CFS; consumers re-hydrate at next boot.
