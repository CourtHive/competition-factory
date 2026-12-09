---
title: Competition Governor
---

```ts
import { competitionGovernor } from 'competition-factory';
```

The **competitionGovernor** provides functions for managing multi-tournament competitions where several `tournamentRecords` are held in shared state. These methods enable linking tournaments together, sharing venues and schedules across tournaments, and managing competition-wide extensions.

**Use Cases:**

- Multi-site tournament management (e.g., US Open across multiple locations)
- Tournament series with shared participants and venues
- Linked qualifying and main draw tournaments
- Federation-level competition management

---

## linkTournaments

Links all tournaments currently loaded in competitionEngine state (or a given subset of them) by setting the first-class `linkedTournamentIds` attribute on each linked tournament record. Linked tournaments can share venues, schedule cross-tournament matchUps, and be managed as a unified competition. See examples: [Linked Tournaments & Shared Venues](../concepts/venues-courts.md#linked-tournaments-shared-venues).

**Purpose:** Establish relationships between multiple tournaments to enable competition-wide operations like shared venue management, cross-tournament scheduling, and unified participant tracking.

**When to Use:**

- Managing multi-site tournaments (same event across venues)
- Linking qualifying and main draw tournaments
- Creating tournament series with shared resources
- Enabling cross-tournament scheduling and venue management
- Federating multiple tournaments under single administration

**Parameters:**

```ts
{
  tournamentRecords?: TournamentRecords;  // Optional - from engine state if not provided
  tournamentIds?: string[];               // Optional - link exactly this subset of loaded tournaments
}
```

**Returns:**

```ts
{
  success: boolean;
  error?: ErrorType;                      // MISSING_TOURNAMENT_RECORDS if no tournaments in state; MISSING_TOURNAMENT_ID if a given tournamentId is not loaded
}
```

**Link Mechanism:**

- Sets `linkedTournamentIds` on each linked tournament record; any legacy `linkedTournamentsIds` extension is removed on write
- `linkedTournamentIds` contains all linked tournament IDs (including the record's own)
- Each tournament knows about all other linked tournaments
- With `tournamentIds`, only the selected records are linked (to precisely the selected group); records outside the subset are left untouched
- Minimum of 2 tournaments required for linking

**Examples:**

The examples on this page load these tournament records:

<!-- docs-fences:setup -->

```ts
import { tournamentGovernor } from 'competition-factory';

const [qualifyingTournament, mainDrawTournament, doublesOnlyTournament, teamEventTournament, singleTournament] = [
  'qualifying-id',
  'main-draw-id',
  'doubles-only-id',
  'team-event-id',
  'single-id',
].map((tournamentId) => tournamentGovernor.createTournamentRecord({ tournamentId, tournamentName: tournamentId }));
```

```ts
import { competitionEngine } from 'competition-factory';

// Load multiple tournaments into competition state
await competitionEngine.setState([qualifyingTournament, mainDrawTournament, doublesOnlyTournament]);

// Link all tournaments in state
const result = await competitionEngine.linkTournaments();
console.log(result.success); // true

// Verify links were created
const { linkedTournamentIds } = await competitionEngine.getLinkedTournamentIds();
console.log(linkedTournamentIds);
// {
//   'qualifying-id': ['main-draw-id', 'doubles-only-id'],
//   'main-draw-id': ['qualifying-id', 'doubles-only-id'],
//   'doubles-only-id': ['qualifying-id', 'main-draw-id']
// }

// Check the attribute on an individual tournament
const { tournamentRecord } = competitionEngine.getTournament({
  tournamentId: 'qualifying-id',
});
console.log(tournamentRecord.linkedTournamentIds);
// ['qualifying-id', 'main-draw-id', 'doubles-only-id']

// Link only a subset of the loaded tournaments
await competitionEngine.linkTournaments({ tournamentIds: ['qualifying-id', 'main-draw-id'] });

// Add another tournament and re-link
competitionEngine.setTournamentRecord(teamEventTournament);
await competitionEngine.linkTournaments();

// All four tournaments now linked together
const { linkedTournamentIds: allLinked } = await competitionEngine.getLinkedTournamentIds();
console.log(Object.keys(allLinked).length); // 4

// Single tournament in state - success but no links created
competitionEngine.reset();
competitionEngine.setState(singleTournament);
const single = await competitionEngine.linkTournaments();
console.log(single.success); // true (but no links written)
```

**Notes:**

- Requires at least 2 tournaments loaded in state
- Overwrites any existing `linkedTournamentIds` of the linked records
- Links are bidirectional - each tournament links to all others
- Safe to call multiple times (idempotent with current state)
- New tournament added after initial linking requires relinking
- Enables cross-tournament venue sharing and scheduling
- Required for `allCompetitionMatchUps()` to work across tournaments
- Does not copy venues between tournaments automatically
- Tournament must have at least tournamentId property
- Returns success with single tournament (no-op)

---

## unlinkTournament

Unlinks a specific tournament from other tournaments loaded in state by removing it from the `linkedTournamentIds` of all linked tournaments.

**Purpose:** Remove a tournament from a linked competition while preserving links between remaining tournaments. Useful for removing qualifying tournaments after completion or isolating a tournament for independent management.

**When to Use:**

- Removing completed qualifying tournament from active competition
- Isolating a tournament for independent scheduling
- Handling tournament withdrawal from series
- Breaking up competition into separate managements
- Removing test tournaments from production data

**Parameters:**

```ts
{
  tournamentId: string;                   // Required - ID of tournament to unlink
  tournamentRecords?: TournamentRecords;  // Optional - from engine state if not provided
}
```

**Returns:**

```ts
{
  success: boolean;
  error?: ErrorType;                      // MISSING_TOURNAMENT_ID, INVALID_VALUES, etc.
}
```

**Unlinking Logic:**

- Removes tournamentId from `linkedTournamentIds` in other tournaments
- Removes `linkedTournamentIds` from the unlinked tournament (and any legacy extension)
- If only 1 linked tournament remains, it is no longer linked to any other: its `linkedTournamentIds` is removed from its record too, and `getLinkedTournamentIds` reports `[]` for it
- Preserves links between remaining tournaments (if 2+)

**Examples:**

```ts
import { competitionEngine } from 'competition-factory';

// Setup: Link three tournaments
await competitionEngine.setState([qualifyingTournament, mainDrawTournament, doublesOnlyTournament]);
await competitionEngine.linkTournaments();

// Unlink the qualifying tournament (now complete)
let result = await competitionEngine.unlinkTournament({
  tournamentId: 'qualifying-id',
});
console.log(result.success); // true

// Check remaining links
const { linkedTournamentIds } = await competitionEngine.getLinkedTournamentIds();
console.log(linkedTournamentIds);
// {
//   'qualifying-id': [],
//   'main-draw-id': ['doubles-only-id'],
//   'doubles-only-id': ['main-draw-id']
// }
// Note: qualifying-id is no longer linked to anything

// Verify qualifying tournament has no links
const { tournamentRecord } = competitionEngine.getTournament({
  tournamentId: 'qualifying-id',
});
console.log(tournamentRecord.linkedTournamentIds); // undefined

// Unlink down to single tournament - no links to other tournaments remain
await competitionEngine.unlinkTournament({
  tournamentId: 'doubles-only-id',
});

const { linkedTournamentIds: remaining } = await competitionEngine.getLinkedTournamentIds();
console.log(remaining['main-draw-id']); // [] (can't be linked to only yourself)
console.log(competitionEngine.getTournament({ tournamentId: 'main-draw-id' }).tournamentRecord.linkedTournamentIds); // undefined

// Error handling
result = await competitionEngine.unlinkTournament({
  tournamentId: 'nonexistent-id',
});
console.log(result.error); // MISSING_TOURNAMENT (the engine rejects an unknown tournamentId)

// Unlinking already unlinked tournament succeeds
result = await competitionEngine.unlinkTournament({
  tournamentId: 'qualifying-id',
});
console.log(result.success); // true (idempotent)

// Multi-tournament workflow example
// Day 1-3: Qualifying
await competitionEngine.setState([qualifyingTournament]);
// ... run qualifying ...

// Day 4-10: Main draw starts, link with qualifying
await competitionEngine.setState([qualifyingTournament, mainDrawTournament]);
await competitionEngine.linkTournaments();
// ... access combined data ...

// Day 11+: Qualifying done, unlink it
await competitionEngine.unlinkTournament({
  tournamentId: qualifyingTournament.tournamentId,
});
// ... continue with just main draw ...
```

**Notes:**

- Tournament must exist in state
- Modifies `linkedTournamentIds` across all affected tournaments
- When 2 tournaments remain after unlinking, they stay linked to each other
- When 1 tournament remains after unlinking, it is no longer linked to any other (can't self-link): its `linkedTournamentIds` is cleared
- Unlinked tournament's `linkedTournamentIds` is always removed
- Does not remove tournament from state - only removes links
- Safe to call on already unlinked tournaments (idempotent)
- Does not affect venues, participants, or schedule
- Useful for phased competition management (qualifying → main → finals)
- Does not automatically update `allCompetitionMatchUps()` results

---

## unlinkTournaments

Removes `linkedTournamentIds` (and any legacy linked-tournaments extension) from all tournaments currently loaded in state. Effectively dissolves the competition into independent tournaments.

**Purpose:** Break all links between tournaments in a competition, returning each tournament to independent management. Useful for competition teardown or converting linked competitions back to standalone tournaments.

**When to Use:**

- Ending a competition series
- Resetting tournament relationships for fresh linking
- Converting linked competition back to independent tournaments
- Cleaning up test data
- Preparing tournaments for export as standalone records

**Parameters:**

```ts
{
  tournamentRecords?: TournamentRecords;  // Optional - from engine state if not provided
}
```

**Returns:**

```ts
{
  success: boolean;
  error?: ErrorType;                      // MISSING_TOURNAMENT_RECORDS if no tournaments
}
```

**Examples:**

```ts
import { competitionEngine } from 'competition-factory';

// Setup: Linked competition
await competitionEngine.setState([
  qualifyingTournament,
  mainDrawTournament,
  doublesOnlyTournament,
  teamEventTournament,
]);
await competitionEngine.linkTournaments();

// Verify links exist
let { linkedTournamentIds } = await competitionEngine.getLinkedTournamentIds();
console.log(Object.keys(linkedTournamentIds).length); // 4 tournaments linked

// Unlink all tournaments
const result = await competitionEngine.unlinkTournaments();
console.log(result.success); // true

// Verify all links removed
({ linkedTournamentIds } = await competitionEngine.getLinkedTournamentIds());
console.log(linkedTournamentIds);
// { 'qualifying-id': [], 'main-draw-id': [], 'doubles-only-id': [], 'team-event-id': [] }

// Check individual tournament
const { tournamentRecord } = competitionEngine.getTournament({
  tournamentId: 'main-draw-id',
});
console.log(tournamentRecord.linkedTournamentIds); // undefined

// Competition teardown workflow
// 1. Competition complete
// 2. Unlink all tournaments
await competitionEngine.unlinkTournaments();

// 3. Export individual tournaments
declare function exportTournament(tournamentRecord: any): Promise<void>;
const { tournamentRecords } = await competitionEngine.getState();
for (const tournamentRecord of Object.values(tournamentRecords)) {
  await exportTournament(tournamentRecord); // Independent exports
}

// Fresh start workflow
// Reset links before establishing new relationships
await competitionEngine.unlinkTournaments();
// ... modify tournament composition ...
await competitionEngine.linkTournaments(); // Create fresh links

// Idempotent - safe to call multiple times
await competitionEngine.unlinkTournaments();
const result2 = await competitionEngine.unlinkTournaments();
console.log(result2.success); // true
```

**Notes:**

- Removes `linkedTournamentIds` from all tournaments in state
- Does not remove tournaments from state - only removes links
- Equivalent to calling `unlinkTournament()` for each tournament
- More efficient than unlinking individually
- Idempotent - safe to call when no links exist
- Does not affect venues, participants, schedules, or other extensions
- Required before creating new link structure with different tournaments

---

## getTournamentIds

Returns an array of all tournament IDs currently loaded in the competition engine state.

```ts
const { tournamentIds } = competitionEngine.getTournamentIds();
console.log(tournamentIds); // ['tournament-1-id', 'tournament-2-id']
```

**Returns:**

```ts
{
  tournamentIds: string[];
  success: boolean;
}
```

**Use Cases:**

- Iterate over all tournaments in competition
- Verify tournaments are loaded
- Check competition size

---

## getLinkedTournamentIds

Returns a mapping object where each loaded tournament ID maps to an array of other tournament IDs it is linked to via its `linkedTournamentIds` attribute.

```ts
const { linkedTournamentIds } = competitionEngine.getLinkedTournamentIds();
console.log(linkedTournamentIds);
// {
//   'qualifying-id': ['main-draw-id', 'doubles-id'],
//   'main-draw-id': ['qualifying-id', 'doubles-id'],
//   'doubles-id': ['qualifying-id', 'main-draw-id']
// }

// Check if specific tournament is linked
const qualifyingLinks = linkedTournamentIds['qualifying-id'];
if (qualifyingLinks?.includes('main-draw-id')) {
  console.log('Qualifying is linked to main draw');
}
```

**Returns:**

```ts
{
  linkedTournamentIds: {
    [tournamentId: string]: string[];  // Array of linked tournament IDs
  };
  error?: ErrorType;  // MISSING_TOURNAMENT_RECORDS if no tournaments in state
}
```

**Notes:**

- Each tournament ID maps to an array of OTHER tournament IDs (excludes itself)
- Empty array means tournament has no links
- Every loaded tournament appears in the mapping (`[]` when it has no links)
- Use after `linkTournaments()` to verify links were created

---

## Competition Policy Methods

The following methods manage per-draw competition state for policy-driven rating systems (dynamic form ratings, pressure ratings, leaderboards). Competition state is stored as the first-class `competitionState` attribute of a `drawDefinition` (any legacy extension is removed on write) and is governed by a `POLICY_TYPE_COMPETITION` applied policy.

---

### initializeCompetitionState

Initializes competition state for a draw by computing baseline ratings for all participants and storing the initial state as the `competitionState` attribute of the draw definition.

**Parameters:**

```ts
{
  tournamentRecord: Tournament;   // Required - tournament containing participants
  drawDefinition: DrawDefinition; // Required - draw to attach state to
  participantIds: string[];       // Required - participants to include in competition state
  event?: Event;                  // Optional - used for eventType-aware rating resolution
}
```

**Returns:**

```ts
{
  success?: boolean;
  competitionState?: CompetitionState; // The initialized state (participantStates + roundStates)
  error?: ErrorType;                   // MISSING_DRAW_DEFINITION, MISSING_VALUE; INVALID_VALUES if the form rating names an unknown ratingsPolicy
}
```

**Example:**

```ts
// without an applied POLICY_TYPE_COMPETITION policy, nothing is stored and only `success` is returned
engine.attachPolicies({ policyDefinitions: POLICY_COMPETITION_STANDARD });

const result = engine.initializeCompetitionState({
  tournamentRecord,
  drawDefinition,
  participantIds,
  event,
});

const { competitionState } = result;
console.log(competitionState.participantStates[participantId]);
// {
//   participantId,
//   baselineRating: 0, // the participant's rating on the policy's scale; 0 when it has none
//   dynamicFormRating: 0,
//   pressureRating: 0,
//   roundsPlayed: 0,
//   wins: 0, losses: 0, draws: 0,
//   totalPointsWon: 0, totalPointsLost: 0,
//   ratingHistory: []
// }
```

**Notes:**

- Requires a `POLICY_TYPE_COMPETITION` policy to be applied; returns success with no state if policy is absent
- Baseline ratings are resolved via the policy's `ratingPolicy.baselineRating.scaleName` using the same infrastructure as DrawMatic
- For DOUBLES events, individual participant ratings are aggregated using the policy's `ratingAggregation` method (AVERAGE, MIN, MAX, SUM)
- State is persisted as the `competitionState` attribute of the drawDefinition

---

### processCompetitionMatchUp

Brings the stored competition state up to date after a result: dynamic form ratings, pressure ratings, win/loss records, and rating histories are re-derived from every result of the draw, based on the competition policy.

**Parameters:**

```ts
{
  tournamentRecord?: Tournament;   // Optional - for policy resolution
  drawDefinition: DrawDefinition;  // Required - draw containing competition state
  matchUp: MatchUp;               // Required - the completed matchUp to process
  event?: Event;                   // Optional - for policy resolution
}
```

**Returns:**

```ts
{
  success?: boolean;
  error?: ErrorType;  // MISSING_DRAW_DEFINITION, MISSING_MATCHUP
}
```

**Example:**

```ts
const completedMatchUp = matchUps.find((m) => m.drawId === drawId && m.winningSide);
const result = engine.processCompetitionMatchUp({
  tournamentRecord,
  drawDefinition,
  matchUp: completedMatchUp,
  event,
});
```

**Notes:**

- Re-derives from all of the draw's results, so entering, re-entering or correcting a result is idempotent; the `matchUp` param must be present but does not select what is counted
- Silently succeeds if no competition policy or no stored state is present; a result whose sides lack participantIds or participant states is not counted
- Uses Elo-style expected score calculations with the policy's `logisticScale` and `kFactor`
- Dynamic form rating updates use dynamic-vs-dynamic expectations
- Pressure rating deltas use actual-vs-baseline expectations
- Point counts are derived from the matchUp score via `deriveCountables`
- Updated state is persisted back to the `competitionState` attribute

---

### processCompetitionRound

Marks a round as processed and re-derives the stored competition state from the draw's results; a round already processed is left as it is.

**Parameters:**

```ts
{
  tournamentRecord?: Tournament;   // Optional - for policy resolution
  drawDefinition: DrawDefinition;  // Required - draw containing competition state
  roundNumber: number;             // Required - the round to process
  matchUps: MatchUp[];            // Accepted but ignored - results are read from the drawDefinition
  event?: Event;                   // Optional - for policy resolution
}
```

**Returns:**

```ts
{
  success?: boolean;
  error?: ErrorType;  // MISSING_DRAW_DEFINITION
}
```

**Example:**

```ts
const result = engine.processCompetitionRound({
  tournamentRecord,
  drawDefinition,
  roundNumber: 1,
  matchUps: [], // accepted but ignored - results are read from the drawDefinition
  event,
});
```

**Notes:**

- Results are read from the drawDefinition's structures, not from the `matchUps` param
- Marks the round as `processed: true` in `competitionState.roundStates`; with `PER_ROUND` processing, a processed round counts every result with a `winningSide` or a completed matchUpStatus
- The whole state is re-derived from the draw's results (as `processCompetitionMatchUp` does), not just the given round
- Idempotent: silently succeeds if the round was already processed

---

### resetCompetitionState

Removes the `competitionState` attribute (and any legacy extension) from a draw definition, clearing all accumulated competition data.

**Parameters:**

```ts
{
  drawDefinition: DrawDefinition; // Required - draw to reset
}
```

**Returns:**

```ts
{
  success?: boolean;
  error?: ErrorType;  // MISSING_DRAW_DEFINITION
}
```

**Example:**

```ts
const result = engine.resetCompetitionState({ drawDefinition });
// Competition state is now cleared; call initializeCompetitionState to start fresh
```

**Notes:**

- Deletes the `competitionState` attribute
- Does not remove the competition policy; only clears accumulated state
- Useful before re-initializing state after draw modifications

---

### getCompetitionState

Retrieves the draw's `CompetitionState`, including all participant states and round processing records. When a competition policy resolves, the state is derived from the draw's results (the stored copy supplies only baselines and processed rounds); otherwise the stored copy is returned as it is.

**Parameters:**

```ts
{
  drawDefinition: DrawDefinition;          // Required - draw to read state from
  tournamentRecord?: Tournament;           // Optional - for policy resolution
  event?: Event;                           // Optional - for policy resolution
  competitionPolicy?: CompetitionPolicy;   // Optional - looked up when not provided
}
```

**Returns:**

```ts
{
  competitionState?: CompetitionState;
  // CompetitionState contains:
  //   participantStates: Record<string, CompetitionParticipantState>
  //   roundStates: Record<number, { roundNumber: number; processed: boolean }>
}
```

**Example:**

```ts
const { competitionState } = engine.getCompetitionState({ drawDefinition });

if (competitionState) {
  const participantIds = Object.keys(competitionState.participantStates);
  console.log(`Tracking ${participantIds.length} participants`);

  const processedRounds = Object.values(competitionState.roundStates)
    .filter((r) => r.processed)
    .map((r) => r.roundNumber);
  console.log(`Processed rounds: ${processedRounds}`);
}
```

**Notes:**

- Returns `undefined` for `competitionState` if no state has been initialized
- Read-only; does not modify the draw definition

---

### getCompetitionPolicy

Retrieves the `POLICY_TYPE_COMPETITION` policy applied to a draw, event, or tournament. The competition policy governs rating calculations, victory conditions, and leaderboard sorting.

**Parameters:**

```ts
{
  tournamentRecord?: Tournament;   // Optional - checked for applied policies
  drawDefinition?: DrawDefinition; // Optional - checked for applied policies
  event?: Event;                   // Optional - checked for applied policies
}
```

**Returns:**

```ts
{
  competitionPolicy?: CompetitionPolicy;
  // CompetitionPolicy contains ratingPolicy, victoryPolicy, etc.
}
```

**Example:**

```ts
const { competitionPolicy } = engine.getCompetitionPolicy({
  tournamentRecord,
  drawDefinition,
  event,
});

if (competitionPolicy) {
  console.log(competitionPolicy.ratingPolicy.dynamicFormRating.kFactor);
  console.log(competitionPolicy.victoryPolicy.primaryRanking);
}
```

**Notes:**

- Uses the standard applied policies resolution chain (draw -> event -> tournament)
- Returns `undefined` for `competitionPolicy` if no competition policy is applied

---

### getCompetitionLeaderboard

Returns a sorted leaderboard of all participants in the competition, ranked according to the policy's `primaryRanking` criterion and tiebreak rules.

**Parameters:**

```ts
{
  tournamentRecord?: Tournament;   // Optional - for policy resolution
  drawDefinition: DrawDefinition;  // Required - draw containing competition state
  event?: Event;                   // Optional - for policy resolution
}
```

**Returns:**

```ts
{
  leaderboard?: CompetitionLeaderboardRow[];
  // Each row contains:
  //   participantId: string
  //   rank: number          // tied participants share a rank
  //   ties?: number         // how many share this rank, when more than one
  //   baselineRating: number
  //   dynamicFormRating: number
  //   pressureRating: number
  //   wins: number
  //   losses: number
  //   draws: number
  //   pointsWon: number
  //   pointsLost: number
}
```

**Example:**

```ts
const { leaderboard } = engine.getCompetitionLeaderboard({
  tournamentRecord,
  drawDefinition,
  event,
});

for (const row of leaderboard) {
  console.log(`#${row.rank} ${row.participantId}: ${row.wins}W-${row.losses}L (form: ${row.dynamicFormRating})`);
}
```

**Notes:**

- Primary ranking options: `PRESSURE_RATING`, `DYNAMIC_FORM_RATING`, `WINS`, `POINTS`
- Tiebreak methods (applied in policy-defined order): `POINT_DIFFERENTIAL`, `DYNAMIC_FORM_RATING`, `PRESSURE_RATING`, `HEAD_TO_HEAD`, `HEAD_TO_HEAD_PRESSURE`, `STRENGTH_OF_OPPOSITION`, `BUCHHOLZ`, `SONNEBORN_BERGER`
- Participants level on the primary ranking and every tiebreak share a rank
- Returns an empty array if competition state or policy is not present

---

### getCompetitionParticipantState

Retrieves the competition state for a single participant, including ratings, win/loss record, and rating history.

**Parameters:**

```ts
{
  drawDefinition: DrawDefinition; // Required - draw containing competition state
  participantId: string; // Required - participant to look up
}
```

**Returns:**

```ts
{
  participantState?: CompetitionParticipantState;
  // CompetitionParticipantState contains:
  //   participantId: string
  //   baselineRating: number
  //   dynamicFormRating: number
  //   pressureRating: number
  //   roundsPlayed: number
  //   wins: number
  //   losses: number
  //   draws: number
  //   totalPointsWon: number
  //   totalPointsLost: number
  //   ratingHistory: RatingHistoryEntry[]
}
```

**Example:**

```ts
const { participantState } = engine.getCompetitionParticipantState({
  drawDefinition,
  participantId: 'p1',
});

if (participantState) {
  console.log(`Rating: ${participantState.dynamicFormRating}`);
  console.log(`Record: ${participantState.wins}-${participantState.losses}`);
  console.log(`Pressure: ${participantState.pressureRating}`);
  console.log(`Matches: ${participantState.ratingHistory.length}`);
}
```

**Notes:**

- Returns `undefined` for `participantState` if competition state is not initialized or participant is not found
- Rating history entries include per-matchUp details: opponent, rating before/after, pressure delta, actual vs expected output

---
