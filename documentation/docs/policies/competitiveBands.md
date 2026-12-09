---
title: Competitive Bands Policy
---

The **Competitive Bands Policy** (`POLICY_TYPE_COMPETITIVE_BANDS`) defines thresholds for categorizing match competitiveness based on score spreads. This enables statistical analysis of match competitiveness and helps identify close vs. one-sided matches.

**Policy Type:** `competitiveBands`

The policy carries **two independent axes**. Keeping them straight is the difference between reading these numbers correctly and misreading them:

| Axis                         | Policy block   | Scalar       | Domain            | Bands                    | Answers                                          |
| ---------------------------- | -------------- | ------------ | ----------------- | ------------------------ | ------------------------------------------------ |
| **Realized** competitiveness | `profileBands` | score spread | unsigned, 0–100   | exactly 3, named in code | "how close was the match that was played?"       |
| **Signed exposure**          | `deltaBands`   | rating delta | signed, unbounded | N, named in policy       | "did this player play up, or down, and how far?" |

They are orthogonal. `deltaBands` is **not** a widening of the three realized bands: adding it moves no Competitive Ratio and changes no existing output. See [Signed Exposure](#signed-exposure--deltabands) below.

**When to Use:**

- Analyzing match competitiveness patterns
- Generating competitive profile reports
- Identifying dominant vs. competitive performances
- Statistical analysis of tournament quality
- Evaluating player performance under pressure

---

## Policy Structure

```ts
{
  competitiveBands: {
    policyName?: string;           // Optional policy identifier
    profileBands: {
      DECISIVE: number;            // Threshold for decisive matches (%)
      ROUTINE: number;             // Threshold for routine matches (%)
      // Matches above ROUTINE threshold are considered COMPETITIVE
    };
    deltaBands?: Array<{           // Optional — the SIGNED EXPOSURE axis
      key: string;                 // Band name; policy-defined, not a factory enum
      max?: number;                // Upper bound in rating units, XOR maxPct
      maxPct?: number;             // Upper bound as a percent of the scale's range
    }>;                            // Ordered; the FINAL entry omits its bound
    predictionModel?: {            // Optional model for projected matchUps
      competitiveAnchors: Array<{ delta: number; probability: number }>;
      decisiveAnchors: Array<{ delta: number; probability: number }>;
    };
  }
}
```

**Score Spread Categories:**

- **DECISIVE**: One-sided matches with score spreads ≤ DECISIVE threshold
- **ROUTINE**: Normal competitive matches with spreads ≤ ROUTINE threshold
- **COMPETITIVE**: Very close matches with spreads > ROUTINE threshold

---

## Default Policy

The factory provides `POLICY_COMPETITIVE_BANDS_DEFAULT` on the `fixtures.policies` catalog:

```ts
import { fixtures } from 'competition-factory';

const { POLICY_COMPETITIVE_BANDS_DEFAULT } = fixtures.policies;

// {
//   competitiveBands: {
//     policyName: 'Competitive Bands Default',
//     profileBands: {
//       DECISIVE: 20,     // Score spread ≤ 20% = decisive win
//       ROUTINE: 50       // Score spread ≤ 50% = routine match
//     },
//     deltaBands: [       // the signed exposure axis — see below
//       { key: 'ANCHOR',  maxPct: -10.3 },
//       { key: 'DOWN',    maxPct: -1.3 },
//       { key: 'EVEN',    maxPct: 1.3 },
//       { key: 'UP',      maxPct: 10.3 },
//       { key: 'STRETCH' },
//     ],
//   }
// }
```

**Example Score Classifications:**

The spread is the games of the side that won fewer as a percentage of the games of the side that won more, over the
whole match: `round(fewerGames / moreGames × 100)`. This is usually the loser's games over the winner's. A tiebreak inside a games set is already counted in its 7-6. A set decided by
a tiebreak alone (a match tiebreak such as `[10-8]`) has no games, so it counts as one game to the side that won it.

```ts
// 6-0 6-0: 0 of 12 → spread 0 → DECISIVE
// 6-1 6-1: 2 of 12 → spread 17 → DECISIVE
// 6-2 6-2: 4 of 12 → spread 33 → ROUTINE
// 6-3 6-3: 6 of 12 → spread 50 → ROUTINE
// 6-4 6-4: 8 of 12 → spread 67 → COMPETITIVE
// 7-6(5) 6-1: 7 of 13 → spread 54 → COMPETITIVE (the tiebreak game is the 7th game of the first set)
// 6-3 3-6 [10-8]: the winner's 9 games + 1 for the match tiebreak, the loser's 9 → 9 of 10 → spread 90 → COMPETITIVE
```

### Where the bands come from

Every path resolves the bands the same way, for each matchUp where it sits:

1. `profileBands` passed to the call (`getMatchUpCompetitiveProfile`, `getMatchUpsStats`)
2. a competitive bands policy passed in `policyDefinitions`
3. the policy attached to the matchUp's structure, then its draw, its event and the tournament (nearest first)
4. `POLICY_COMPETITIVE_BANDS_DEFAULT`

A policy without `profileBands`, such as one with only `deltaBands`, supplies no bands, so resolution goes on to the next
source.

The inContext and `inContext: false` matchUp queries with `contextProfile: { withCompetitiveness: true }`,
`getMatchUpCompetitiveProfile`, `getMatchUpsStats`, `getParticipantStats` and the competitiveness report all follow this
order. An inContext matchUp carries its `eventId`, `drawId` and `structureId`, which is how the engine methods find the
policy attached where it was played. `getMatchUpsStats` takes no `policyDefinitions`, and `getParticipantStats` and the
competitiveness report take neither `profileBands` nor `policyDefinitions`, so they start from the attached policy.
`getCompetitiveProfile` reads no tournament: it takes `profileBands` or `policyDefinitions`, else the default.

---

## Basic Examples

### Attach Default Policy

```ts
import { tournamentEngine, fixtures } from 'competition-factory';

const { POLICY_COMPETITIVE_BANDS_DEFAULT } = fixtures.policies;

tournamentEngine.setState(tournamentRecord);

// Attach default competitive bands
const result = tournamentEngine.attachPolicies({
  policyDefinitions: POLICY_COMPETITIVE_BANDS_DEFAULT,
});
```

### Custom Competitive Bands

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_COMPETITIVE_BANDS } = policyConstants;

// Stricter definition of "decisive"
const strictBands = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    policyName: 'Strict Competitive Bands',
    profileBands: {
      DECISIVE: 10, // Only bagels/breadsticks are decisive
      ROUTINE: 40, // Tighter definition of routine
    },
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: strictBands,
});
```

### Looser Competitive Bands

```ts
// More lenient definition (fewer "competitive" matches)
const looseBands = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    policyName: 'Loose Competitive Bands',
    profileBands: {
      DECISIVE: 30, // More matches classified as decisive
      ROUTINE: 60, // Fewer matches classified as competitive
    },
  },
};
```

---

## Using Competitive Bands

### Get Match Competitive Profile

```ts
// Get competitive profile for a single completed matchUp (pass the matchUp object)
const { matchUps } = tournamentEngine.allTournamentMatchUps({ matchUpFilters: { matchUpStatuses: ['COMPLETED'] } });
const { competitiveness, pctSpread } = tournamentEngine.getMatchUpCompetitiveProfile({
  matchUp: matchUps[0],
});

console.log(competitiveness);
// 'DECISIVE' | 'ROUTINE' | 'COMPETITIVE'
```

### Get Tournament Statistics

```ts
// Analyze a set of matchUps (required)
const { matchUps } = tournamentEngine.allTournamentMatchUps();
const { competitiveBands } = tournamentEngine.getMatchUpsStats({ matchUps });

console.log(competitiveBands);
// percentages of matchUps with a winningSide:
// { COMPETITIVE: 40, ROUTINE: 60, DECISIVE: 0, WALKOVER: 0, RETIRED: 0 }
```

### Get Team Participant Statistics

`getParticipantStats` reports on TEAM participants. Pass `teamParticipantId` (and optionally
`opponentParticipantId`) to receive `teamStats` (and `opponentStats`); omit both to receive `allParticipantStats`
for every team.

```ts
// a tournament with a TEAM event, every matchUp completed
const { tournamentRecord: teamTournament } = mocksEngine.generateTournamentRecord({
  drawProfiles: [{ eventType: 'TEAM', drawSize: 4 }],
  completeAllMatchUps: true,
});
tournamentEngine.setState(teamTournament);
const { participants: teams } = tournamentEngine.getParticipants({
  participantFilters: { participantTypes: ['TEAM'] },
});
const teamParticipantId = teams[0].participantId;

// Get competitive profile for a specific team participant
const { teamStats } = tournamentEngine.getParticipantStats({
  teamParticipantId,
  withCompetitiveProfiles: true,
});

console.log(teamStats.competitiveness);
// [won, lost] per band, e.g.
// {
//   decisive: [3, 1],
//   routine: [5, 4],
//   competitive: [2, 2]
// }

// For each band that was played: won / played in that band
console.log(teamStats.decisiveRatio); // 0.75
console.log(teamStats.routineRatio); // 0.56
console.log(teamStats.competitiveRatio); // 0.5
```

---

## Bulk Enrichment Without Full Context Hydration

For analytics that only need competitiveness bucketing (donut charts, summary stats, downloadable reports), `allTournamentMatchUps`, `allEventMatchUps`, and `allDrawMatchUps` accept `contextProfile: { withCompetitiveness: true }` together with `inContext: false`. This attaches `competitiveProfile` to each completed matchUp without paying the per-matchUp cost of `addMatchUpContext` hydration (participant resolution, exit profiles, round naming, schedule joins, etc.).

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  contextProfile: { withCompetitiveness: true },
  inContext: false,
});

// Each completed matchUp now has matchUp.competitiveProfile attached:
//   { competitiveness: 'DECISIVE' | 'ROUTINE' | 'COMPETITIVE', pctSpread: number, ... }
```

The same flag works on `allEventMatchUps({ eventId, ... })` and `allDrawMatchUps({ drawId, ... })`.

### Behavior

- The competitive-bands policy is resolved as in [Where the bands come from](#where-the-bands-come-from): explicit `policyDefinitions` argument → the policy attached to the structure, draw, event or tournament (nearest first) → `POLICY_COMPETITIVE_BANDS_DEFAULT` fixture.
- Each matchUp is **shallow-copied** before `competitiveProfile` is attached, so the underlying `drawDefinition.matchUps` is never mutated.
- MatchUps with no `winningSide` (incomplete, BYEs, walkovers without a recorded winner) are returned untouched.
- MatchUps that already carry `competitiveProfile` (from an earlier `inContext: true` pass) are passed through as-is.

### When to use this vs. `inContext: true`

| Need                                                                          | Recommended call                                                                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Competitive-band counts only (e.g., overview donut, league-wide histogram)    | `inContext: false` + `contextProfile: { withCompetitiveness: true }`                                           |
| Per-participant competitive stats (`getParticipantStats`, `getMatchUpsStats`) | `inContext: false` + `contextProfile: { withCompetitiveness: true }` is enough                                 |
| Anything that joins on participants, schedule, exit profiles, or rounds       | `inContext: true` (full hydration; add `contextProfile: { withCompetitiveness: true }` for competitiveProfile) |

---

## Real-World Use Cases

### Tournament Quality Analysis

```ts
// Analyze competitiveness of tournament
const { matchUps } = tournamentEngine.allTournamentMatchUps();
const { competitiveBands } = tournamentEngine.getMatchUpsStats({ matchUps });

const { DECISIVE, ROUTINE, COMPETITIVE } = competitiveBands; // percentages

console.log(`Tournament Competitiveness:`);
console.log(`  Decisive matches: ${DECISIVE}%`);
console.log(`  Routine matches: ${ROUTINE}%`);
console.log(`  Competitive matches: ${COMPETITIVE}%`);

if (COMPETITIVE > 30) {
  console.log('High-quality, competitive tournament!');
} else if (DECISIVE > 40) {
  console.log('Many one-sided matches - consider better seeding');
}
```

### Seeding Effectiveness

```ts
// Analyze which teams are dominating (getParticipantStats reports on TEAM participants)
const { allParticipantStats } = tournamentEngine.getParticipantStats({
  withCompetitiveProfiles: true,
});

for (const stats of allParticipantStats) {
  const decisive = stats.competitiveness.decisive ?? [0, 0];
  const decisivePct = (decisive[0] / (stats.matchUps[0] + stats.matchUps[1] || 1)) * 100;

  console.log(`${stats.participantName}: ${decisivePct.toFixed(1)}% decisive wins`);

  if (decisivePct < 30) {
    console.warn(`${stats.participantName} not dominating - possible upset risk`);
  }
}
```

---

## Event-Specific Competitive Bands

Different event types may warrant different thresholds:

```ts
// two of the tournament's events
const [proEventId, juniorEventId] = tournamentRecord.events.map((event) => event.eventId);

// Professional event (expect more competitive matches)
const proBands = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    policyName: 'Professional Competitive Bands',
    profileBands: {
      DECISIVE: 15, // Fewer decisive matches expected
      ROUTINE: 45, // Lower threshold for "competitive"
    },
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: proBands,
  eventId: proEventId,
});

// Junior event (expect more lopsided matches)
const juniorBands = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    policyName: 'Junior Competitive Bands',
    profileBands: {
      DECISIVE: 25, // More decisive matches expected
      ROUTINE: 55, // Higher threshold
    },
  },
};

tournamentEngine.attachPolicies({
  policyDefinitions: juniorBands,
  eventId: juniorEventId,
});
```

---

## Predictive Use — `predictionModel`

The `profileBands` block describes **retrospective** competitiveness — how completed matches are classified by score spread. The optional `predictionModel` block describes **predictive** competitiveness — how likely a _projected_ matchUp is to land in each band, given the rating delta of the two sides.

The default model is anchored on Dave Fish's 2011 _"Need For a Rating System"_ observations:

- ~70% competitive at delta ≈ 0 (well-matched / ATP-Slam-equivalent depth)
- ~55% competitive at delta ≈ 0.5 (WTA-Slam / ITA-Women's depth)
- ~25% competitive at delta ≈ 1.5 (USTA sectional age-group baseline)

A two-anchor logistic curve is fit through `competitiveAnchors` for the COMPETITIVE band, and through `decisiveAnchors` for the DECISIVE band. ROUTINE is the residual.

```ts
// Default prediction model
{
  competitiveAnchors: [
    { delta: 0,   probability: 0.70 },
    { delta: 1.5, probability: 0.25 },
  ],
  decisiveAnchors: [
    { delta: 0,   probability: 0.10 },
    { delta: 1.5, probability: 0.55 },
  ],
}
```

### Example prediction for one matchUp

For one projected matchUp with ratings of 4.5 and 5.0, `POLICY_COMPETITIVE_BANDS_DEFAULT` calculates probabilities directly from the absolute rating difference of 0.5. Rounded to the nearest percent, the probabilities are 55% COMPETITIVE, 20% DECISIVE and 25% ROUTINE. Factory computes this prediction internally in 8.0.0.

### Draw-level prediction

Draw-level prediction is internal to Factory in 8.0.0. The `predictDrawCompetitiveBands` engine route has retired.

### Projection modes

Factory's internal draw-level predictor projects the matchUps that will play. It uses one of three modes, auto-resolved from `drawType`:

| Mode               | Auto-mapped from                                                                                                                                                                                              | Pairing                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `BALANCED_BRACKET` | `SINGLE_ELIMINATION`, `DOUBLE_ELIMINATION`, `COMPASS`, `LUCKY_DRAW`, `ADAPTIVE`, `FIRST_MATCH_LOSER_CONSOLATION`, `FIRST_ROUND_LOSER_CONSOLATION`, `FEED_IN_CHAMPIONSHIP_TO_QF`, `FEED_IN_CHAMPIONSHIP_TO_SF` | i-th highest rating vs i-th lowest — mirrors R1 of standard seed placement                          |
| `ROUND_ROBIN`      | `ROUND_ROBIN`, `DOUBLE_ROUND_ROBIN`, `ROUND_ROBIN_WITH_PLAYOFF`                                                                                                                                               | All pairs within each group; uses `groupSize` when supplied                                         |
| `MIN_DELTA`        | `SWISS`                                                                                                                                                                                                       | Adjacent ratings — minimum delta. Suitable for Swiss R1 and DrawMatic-style rating-balanced pairing |

Internally a mode can also be named explicitly, overriding the auto-mapping (the format wizard does this). No engine method exposes this choice in 8.0.0.

### Custom anchors per audience

```ts
// Junior tournament — wider rating spreads tolerated
const juniorPolicy = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    policyName: 'Junior Competitive Bands',
    profileBands: { DECISIVE: 25, ROUTINE: 55 },
    predictionModel: {
      competitiveAnchors: [
        { delta: 0, probability: 0.65 },
        { delta: 2.0, probability: 0.3 },
      ],
      decisiveAnchors: [
        { delta: 0, probability: 0.15 },
        { delta: 2.0, probability: 0.5 },
      ],
    },
  },
};
```

### Scope and limits

- **Singles only.** Doubles ratings (paired/team aggregation) are not currently modeled.
- **Bracket projection is R1-only** for elimination draws and full pairwise for round-robin. Later rounds depend on results that have not happened; full-tournament Monte Carlo simulation is out of scope.
- **The model is statistical, not deterministic.** Output is a probability distribution suitable for ranking candidate plans against one another, not for predicting a specific matchUp's outcome.

---

## Signed Exposure — `deltaBands`

`profileBands` answers "how close was the match?". `deltaBands` answers a different question: **"did this player play up, or down, and how far?"** That question needs a _signed_ scalar — a rating delta oriented against a perspective — where realized competitiveness is deliberately unsigned (a four-point gap is equally uncompetitive whichever side it favours).

Adding `deltaBands` to a policy changes nothing about the three realized bands. No existing caller's output moves.

### An ordered boundary list

`deltaBands` is a list, not a fixed shape. **N entries produce N bands**, and the final entry omits its bound to catch the remainder:

```ts
import { policyConstants } from 'competition-factory';
const { POLICY_TYPE_COMPETITIVE_BANDS } = policyConstants;

const policy = {
  [POLICY_TYPE_COMPETITIVE_BANDS]: {
    profileBands: { DECISIVE: 20, ROUTINE: 50 },
    deltaBands: [
      { key: 'ANCHOR', max: -4 },
      { key: 'DOWN', max: -0.5 },
      { key: 'EVEN', max: 0.5 },
      { key: 'UP', max: 4 },
      { key: 'STRETCH' }, // open upper bound — catches the remainder
    ],
  },
};
```

Resolution walks the list in order and returns the first band whose `max` the signed delta **does not exceed** (the upper edge is inclusive, matching `profileBands`). A federation wanting three signed bands, or nine, or an asymmetric split, expresses that entirely in policy — no factory change.

Band **keys are policy-defined strings**. The default set (`ANCHOR` / `DOWN` / `EVEN` / `UP` / `STRETCH`) is exported as plain constants for convenience, but nothing in the resolver knows those names, and a custom vocabulary is a first-class case.

### Boundary units — `max` XOR `maxPct`

A boundary is expressed one of two ways, never both:

| Form     | Meaning                                | Use when                                                            |
| -------- | -------------------------------------- | ------------------------------------------------------------------- |
| `max`    | absolute rating units                  | the federation means a specific number of rating points             |
| `maxPct` | percent of the scale's range magnitude | the policy should behave sensibly across scales (the portable form) |

`maxPct` resolves to `(maxPct / 100) * Math.abs(range[1] - range[0])` using the scale's `range` from `ratingsParameters`. The same policy therefore adapts:

| Scale | `range`     | Magnitude | `maxPct: 10` resolves to |
| ----- | ----------- | --------- | ------------------------ |
| WTN   | `[40, 1]`   | 39        | 3.9                      |
| UTR   | `[1, 16]`   | 15        | 1.5                      |
| ELO   | `[0, 3000]` | 3000      | 300                      |

Three things are **validation errors**, not tolerated shapes — each would otherwise produce plausible-looking but wrong bands:

- declaring both `max` and `maxPct` on one entry (`INVALID_POLICY_DEFINITION`)
- a `maxPct` boundary against a scale with no `range`, or with no `scaleName` supplied — there is no silent fallback to absolute units
- boundaries that do not ascend, or a final entry that carries a bound (which would leave deltas past it with no band)

### Orientation lives in the factory

Sign orientation is derived from `ratingsParameters[scaleName].ascending`, so callers never hand-roll it:

```text
signedDelta = ascending ? (ownRating - oppRating) : (oppRating - ownRating)
```

`ascending: true` means a **lower** value is stronger (WTN, BWF ranking). The result is always oriented so that **positive means the tougher opponent**:

```ts
import { tools } from 'competition-factory';

tools.signedRatingDelta({ ownRating: 10, oppRating: 12, scaleName: 'WTN' }); // → { signedDelta: -2 }  playing down
tools.signedRatingDelta({ ownRating: 10, oppRating: 12, scaleName: 'UTR' }); // → { signedDelta: 2 }   playing up
```

A scale absent from `ratingsParameters` **errors** unless an explicit `ascending` is passed. Guessing the direction would invert the meaning of every band, so it is refused rather than assumed.

### Reading it per matchUp

The signed axis engages on `getMatchUpCompetitiveProfile` only when a `scaleName` is supplied — which is exactly why existing callers see no change:

```ts
// a completed matchUp: the realized band reads its score
const matchUp = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: { matchUpStatuses: ['COMPLETED'] },
}).matchUps[0];

const result = tournamentEngine.getMatchUpCompetitiveProfile({
  policyDefinitions: POLICY_COMPETITIVE_BANDS_DEFAULT,
  participantId, // perspective; defaults to side 1
  scaleName: 'WTN',
  matchUp,
});
// → {
//     success: true,
//     competitiveness: 'COMPETITIVE',  // realized — unchanged
//     pctSpread: 58,                   // realized — unchanged
//     perspectiveSideNumber: 1,
//     signedDelta: -5,
//     deltaBand: 'ANCHOR',
//   }
```

Factory's internal matchUp prediction uses the same signed delta and delta band alongside the absolute delta. With the default policy, a player rated 4.5 UTR facing a player rated 5.0 UTR has an absolute delta of 0.5, a signed delta of +0.5 and a delta band of `UP`.

### Reading it per participant — `getCompetitiveProfile`

`getCompetitiveProfile` aggregates **both axes** over a matchUp array. It is **pure**: no storage access, no tournamentRecord, no engine state. TMX runs it offline against IndexedDB state to draw an in-card fingerprint bar; a server runs the identical function over a whole corpus. One implementation, so the two cannot drift.

```ts
const profile = tournamentEngine.getCompetitiveProfile({
  policyDefinitions: POLICY_COMPETITIVE_BANDS_DEFAULT,
  scaleName: 'WTN',
  participantId,
  matchUps, // the caller decides what is in scope
});
// → {
//     success: true,
//     participantId,
//     matchUpsCount: 6,
//     realized: {
//       counts: { DECISIVE: 2, ROUTINE: 2, COMPETITIVE: 1 },
//       ratios: { DECISIVE: 40, ROUTINE: 40, COMPETITIVE: 20 },
//       completed: 5,
//     },
//     exposure: {
//       counts: { ANCHOR: 1, DOWN: 1, EVEN: 1, UP: 1, STRETCH: 1 },
//       ratios: { ANCHOR: 20, DOWN: 20, EVEN: 20, UP: 20, STRETCH: 20 },
//       meanSignedDelta: 0,
//       deltaBandsApplied: true,
//       unrated: 1,
//       rated: 5,
//     },
//   }
```

Behaviour worth knowing:

- **Realized counts only completed matchUps** — a score spread needs a result. `realized.completed` reports how many that was.
- **Exposure counts every matchUp with ratings on both sides**, result or not: who you were drawn against is known before the match is played.
- **`rated` / `unrated` are reported** so a bar rendered from `ratios` can never quietly imply coverage it does not have. A missing rating is missing data, not an error.
- **`exposure.counts` is zero-filled** for every band the policy declares, so a five-segment bar has five segments even for a participant who has never played up.
- **A pair is the MEAN of its individual ratings**, not the sum — the boundaries are in single-player units, so a summed pair delta would be systematically ~2× and land in the wrong band.
- Pass `singlesForDoubles: true` to read individuals' SINGLES ratings in a doubles matchUp.

### No `deltaBands` means no bands

If the resolved policy declares no `deltaBands`, the signed APIs return the **delta with no band** — never a guessed default. This is deliberately asymmetric with `profileBands`, which does fall back to the shipped 20/50 thresholds:

- the realized thresholds are long-standing and load-bearing for existing consumers;
- the default delta boundaries are an **explicitly arbitrary** cut (see below), so stamping band labels derived from them onto everyone's data would assert something that has not been established.

Opting in is one import: `fixtures.policies.POLICY_COMPETITIVE_BANDS_DEFAULT`.

### About the shipped default

The default is **symmetric as a convenience, not as a claim.** Playing up two levels and playing down two levels are unlikely to be developmentally equivalent, and the ordered list expresses asymmetry freely (`+2` / `-4`) — but there is no evidence for any particular asymmetry, and shipping an invented one would put an unevidenced judgement into everyone's numbers. Asymmetry is a federation policy choice.

`10.3%` of WTN's 39-point range is ≈ ±4 WTN, the cut used in the ITA college-tennis corpus analysis, where it sat near the 90th percentile of observed `|delta|`. That is an arbitrary cut, restated here so it is not mistaken for a finding.

### Using the resolver directly

For code that already holds a signed delta (an ingest pipeline, a projection job), the resolver is exported on `tools`:

```ts
import { policyConstants, fixtures, tools } from 'competition-factory';

const { POLICY_TYPE_COMPETITIVE_BANDS } = policyConstants;
const { deltaBands } = fixtures.policies.POLICY_COMPETITIVE_BANDS_DEFAULT[POLICY_TYPE_COMPETITIVE_BANDS];

tools.resolveDeltaBand(-5, deltaBands, 'WTN'); // → { band: 'ANCHOR' }
tools.resolveDeltaBoundaries(deltaBands, 'WTN'); // → { boundaries: [{ key: 'ANCHOR', max: -4.017 }, …] }
```

`resolveDeltaBoundaries` validates and converts **once**; prefer it when walking many matchUps rather than re-resolving per row.

---

## Notes

- **Default thresholds** (20%, 50%) are based on typical tennis match distributions
- **Walkover matches** are excluded from competitive analysis
- **Retired matches** are classified based on completed score
- **Tiebreaks**: a tiebreak inside a games set is already in its 7-6; a set decided by a tiebreak alone counts as one game to its winner
- Thresholds are percentages (0-100 scale)
- Policy affects analytics only - does not impact match progression
- Used by `getMatchUpCompetitiveProfile`, `getMatchUpsStats`, `getParticipantStats`, `getCompetitiveProfile`
- Can be attached at tournament, event, draw or structure level; the nearest attached policy applies (see [Where the bands come from](#where-the-bands-come-from))
- More decisive matches (lower spread) suggest better seeding or skill gaps
- `deltaBands` is a **second axis**, not a widening of the three realized bands; enabling it moves no Competitive Ratio
