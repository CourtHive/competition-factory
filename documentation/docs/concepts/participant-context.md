---
title: Participant Context & Hydration
---

## Overview

**Participants** can be returned with contextual information that is not part of the core [CODES](/docs/data-standards#codes) document node. The process of adding this contextual information is called **"hydration"** or adding **"context"**.

By default, a participant in the tournament record contains only essential data. Through hydration, the Competition Factory can enrich participant objects with:

- Events and draws they're entered in
- MatchUps they've played or will play
- Statistics (wins, losses, sets won)
- Opponent information
- Ratings and rankings from timeItems
- Individual participant details (for PAIR/TEAM/GROUP)
- Custom extensions as accessible attributes

## Core vs. Hydrated Participants

### Core Participant (In Tournament Record)

```ts
{
  participantId: 'player-123',
  participantType: 'INDIVIDUAL',
  participantRole: 'COMPETITOR',
  person: {
    personId: 'person-456',
    standardFamilyName: 'Nadal',
    standardGivenName: 'Rafael'
  }
}
```

### Fully Hydrated Participant

```ts
const hydratedParticipant = {
  // Core attributes
  participantId: 'player-123',
  participantType: 'INDIVIDUAL',
  participantRole: 'COMPETITOR',
  person: {
    personId: 'person-456',
    standardFamilyName: 'Nadal',
    standardGivenName: 'Rafael',
    nationalityCode: 'ESP',
  },

  // Added by hydration
  events: [
    // Added by withEvents: the participant's entry in each event
    { eventId: 'event-singles', entryStatus: 'DIRECT_ACCEPTANCE', entryStage: 'MAIN', entryPosition: 1 },
  ],
  draws: [
    // Added by withDraws: the participant's entry in each draw (with withOpponents, its opponents there)
    { eventId: 'event-singles', drawId: 'draw-123', entryStatus: 'DIRECT_ACCEPTANCE', entryStage: 'MAIN' },
  ],
  matchUps: [
    // Added by withMatchUps: references; status and score are read from the matchUp itself
    { matchUpId: 'match-1', eventId: 'event-singles', drawId: 'draw-123', sideNumber: 1, participantWon: true },
  ],
  statistics: [
    // Added by withStatistics
    { statCode: 'winRatio', numerator: 4, denominator: 5, statValue: 0.8 },
    { statCode: 'winRatio.SINGLES', numerator: 4, denominator: 5, statValue: 0.8 },
    { statCode: 'winRatio.DOUBLES', numerator: 0, denominator: 0, statValue: 0 },
  ],
  opponents: [
    // Added by withOpponents: an opponent's participantId and the matchUp where they met
    { participantId: 'player-456', matchUpId: 'match-1', eventId: 'event-singles', drawId: 'draw-123' },
  ],
  rankings: {
    // Added by withScaleValues
    SINGLES: [{ scaleName: 'ATP', scaleValue: 2, scaleDate: '2024-01-15' }],
  },
};
```

## Hydration Options

### withMatchUps

Add a reference to every matchUp the participant is placed in:

```ts
mocksEngine.generateTournamentRecord({
  drawProfiles: [{ drawSize: 4 }],
  completeAllMatchUps: true,
  setState: true,
});

const { participants } = tournamentEngine.getParticipants({
  withMatchUps: true,
});

// a participant's entries are references: the matchUp itself is looked up by its matchUpId
const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
const matchUpsById = Object.fromEntries(matchUps.map((matchUp) => [matchUp.matchUpId, matchUp]));

participants.forEach((p) => {
  console.log(`${p.person.standardFamilyName}: ${p.matchUps.length} matches`);
  p.matchUps.forEach(({ matchUpId, participantWon }) => {
    const { matchUpStatus, roundName } = matchUpsById[matchUpId];
    console.log(`  - ${roundName}: ${matchUpStatus}, ${participantWon ? 'won' : 'lost'}`);
  });
});

expect(participants.every((p) => p.matchUps.every(({ matchUpId }) => matchUpsById[matchUpId]))).toBe(true);
```

**Each entry carries:**

- `matchUpId`, `eventId`, `drawId`, `structureId`, `stage` and `matchUpType`
- `sideNumber`, and `participantWon`: whether the participant won it
- `collectionId` for a TEAM line; with `withOpponents`, `opponentParticipantInfo`: the opponent and, for a PAIR, its
  individuals. It is empty while the opponent is undecided

An entry carries no score, status, round or schedule: read those from the matchUp, by its `matchUpId`, or the
schedule from the participant's `scheduleItems` (`withScheduleItems: true`).

### withStatistics

Add calculated win/loss statistics:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  withStatistics: true,
});

participants.forEach((p) => {
  const winRatio = p.statistics?.find(({ statCode }) => statCode === 'winRatio');
  if (!winRatio) return;
  const { numerator: won, denominator: played, statValue } = winRatio;
  const winPct = (statValue * 100).toFixed(1);
  console.log(`${p.participantName}: ${winPct}% (${won}-${played - won})`);
});
```

**Statistics included:** an array of `{ statCode, numerator, denominator, statValue }`, where `numerator` is
matchUps won, `denominator` is matchUps won plus lost, and `statValue` is their ratio (`0` when none were played):

- `winRatio` — all matchUps
- `winRatio.SINGLES` — SINGLES matchUps
- `winRatio.DOUBLES` — DOUBLES matchUps

### withOpponents

Include information about all opponents faced:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  withOpponents: true,
  withMatchUps: true, // Often used together
});

// an opponent entry names the opponent by participantId: the name is read from that participant
const nameOf = Object.fromEntries(participants.map((p) => [p.participantId, p.participantName]));

participants.forEach((p) => {
  console.log(`${p.participantName} opponents:`);
  p.opponents.forEach(({ participantId, matchUpId }) => {
    console.log(`  - ${nameOf[participantId]} (matchUp ${matchUpId})`);
  });
});
```

Each opponent entry is `{ participantId, matchUpId, eventId, drawId }`: one per matchUp in which the two met. With
`withDraws`, each draw entry also carries the opponents met in that draw.

### withIndividualParticipants

For PAIR, TEAM, or GROUP participants, expand to include full individual participant details:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  participantFilters: { participantTypes: ['PAIR'] },
  withIndividualParticipants: true,
});

// A PAIR in the record carries only its individualParticipantIds:
//   { participantId: 'pair-123', participantType: 'PAIR', individualParticipantIds: ['player-1', 'player-2'] }
// Hydration adds each individual participant in full:
//   individualParticipants: [{ participantId: 'player-1', person: { ... } }, { participantId: 'player-2', person: { ... } }]
participants.forEach((pair) => {
  const names = pair.individualParticipants.map(({ person }) => person.standardFamilyName);
  console.log(`${pair.participantName}: ${names.join(' & ')}`);
});

expect(participants.every((pair) => pair.individualParticipants.length === 2)).toBe(true);
```

**Critical for:**

- Displaying doubles pair names
- Team roster information
- Understanding group composition

### withScaleValues

Convert timeItems (rankings/ratings) into accessible scale values:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  withScaleValues: true,
});

participants.forEach((p) => {
  // `rankings.SINGLES` and `ratings.SINGLES` are ARRAYS, with one entry per
  // distinct scaleName — a participant may hold WTN and UTR and NTRP at once.
  // Address entries by `scaleName`, never by position: the set of scales is
  // open, so the array has no canonical order and index [0] is only the scale
  // you want for as long as it is the only one present.
  const ranking = p.rankings?.SINGLES?.find(({ scaleName }) => scaleName === 'U18');
  if (ranking) {
    console.log(`${p.person.standardFamilyName}: Rank ${ranking.scaleValue}`);
  }

  // Each entry is `{ scaleName, scaleDate, scaleValue }`. For a multi-property
  // scale, `scaleValue` is an object — WTN carries `wtnRating` and `confidence`.
  // `scaleDate` reflects the timeItem's `itemDate` and may be undefined.
  const rating = p.ratings?.SINGLES?.find(({ scaleName }) => scaleName === 'WTN');
  if (rating) {
    console.log(`  Rating: ${rating.scaleValue.wtnRating}, confidence ${rating.scaleValue.confidence}`);
  }
});
```

:::note
`scaleName` may carry a modifier suffix (`WTN.<modifier>`), so match with
`startsWith` where modifiers are in play.
:::

**Converts timeItems like:**

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
// From:
timeItems: [
  {
    itemType: 'SCALE.RANKING.SINGLES.U18',
    itemValue: 45,
    itemDate: '2024-01-15',
  },
];

// To:
rankings: {
  SINGLES: [{ scaleName: 'U18', scaleValue: 45, scaleDate: '2024-01-15' }];
}
```

### convertExtensions

Convert extensions to underscore-prefixed attributes for easy access:

```ts
// an extension in the tournament record: { name: 'membershipLevel', value: 'GOLD' }
tournamentEngine.addParticipantExtension({ participantId, extension: { name: 'membershipLevel', value: 'GOLD' } });

const { participants } = tournamentEngine.getParticipants({
  convertExtensions: true,
});

// after conversion the participant keeps its extensions and gains `_membershipLevel: 'GOLD'`
const goldMembers = participants.filter((participant) => participant._membershipLevel === 'GOLD');

expect(goldMembers.map((participant) => participant.participantId)).toEqual([participantId]);
```

### withEvents and withDraws

Add event and draw information:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  withEvents: true,
  withDraws: true,
});

participants.forEach((p) => {
  console.log(`${p.participantName}:`);
  p.events?.forEach(({ eventId, entryStatus }) => {
    console.log(`  Event: ${eventId} (${entryStatus})`);
  });
  p.draws?.forEach(({ drawId, entryStatus }) => {
    console.log(`  Draw: ${drawId} (${entryStatus})`);
  });
});
```

Each entry is the participant's entry, not the event or draw: `{ eventId, entryStatus, entryStage, entryPosition }`, and
for a draw also its `drawId`. The event's and the draw's names are read from the event and the draw.

## Schedule Analysis

Detect participants with scheduling conflicts:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants, participantIdsWithConflicts } = tournamentEngine.getParticipants({
  withMatchUps: true,
  scheduleAnalysis: {
    scheduledMinutesDifference: 60, // Flag matches within 60 minutes
  },
});

if (participantIdsWithConflicts.length > 0) {
  console.log('Participants with scheduling conflicts:');
  participantIdsWithConflicts.forEach((participantId) => {
    const participant = participants.find((p) => p.participantId === participantId);
    console.log(`  - ${participant.person.standardFamilyName}`);

    // Conflicts available in participant.scheduleConflicts
    participant.scheduleConflicts.forEach((conflict) => {
      console.log(`    Conflict: ${conflict.priorScheduledMatchUpId} vs ${conflict.matchUpIdWithConflict}`);
    });
  });
}
```

**See:** [Scheduling Conflicts](./scheduling-conflicts.mdx) for detailed conflict management.

## Combined Hydration Example

Retrieve fully enriched participant data for display:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
declare function renderPlayerCard(card: object): void;

const { participants } = tournamentEngine.getParticipants({
  participantFilters: {
    participantTypes: ['INDIVIDUAL'],
    participantRoles: ['COMPETITOR'],
    eventIds: [eventId],
  },
  // Hydration options
  withMatchUps: true,
  withStatistics: true,
  withOpponents: true,
  withScaleValues: true,
  withEvents: true,
  withDraws: true,
  convertExtensions: true,
  // Schedule analysis
  scheduleAnalysis: {
    scheduledMinutesDifference: 90,
  },
});

// Result: Fully hydrated participants ready for display
// a participant's matchUps are references: their status is read from the matchUps themselves
const { matchUps } = tournamentEngine.allTournamentMatchUps({ inContext: true });
const statusOf = Object.fromEntries(matchUps.map((m) => [m.matchUpId, m.matchUpStatus]));

participants.forEach((participant) => {
  renderPlayerCard({
    name: `${participant.person.standardGivenName} ${participant.person.standardFamilyName}`,
    nationality: participant.person.nationalityCode,
    ranking: participant.rankings?.SINGLES?.find(({ scaleName }) => scaleName === 'U18')?.scaleValue,
    rating: participant.ratings?.SINGLES?.find(({ scaleName }) => scaleName === 'WTN')?.scaleValue,
    stats: participant.statistics,
    upcomingMatches: participant.matchUps.filter((m) => statusOf[m.matchUpId] === 'TO_BE_PLAYED'),
    completedMatches: participant.matchUps.filter((m) => statusOf[m.matchUpId] === 'COMPLETED'),
    membershipLevel: participant._membershipLevel,
    hasConflicts: participant.scheduleConflicts?.length > 0,
  });
});
```

A privacy policy (`policyDefinitions: POLICY_PRIVACY_DEFAULT`) keeps only the attributes its template names, hydrated
ones included: the default privacy template names none of `matchUps`, `statistics`, `opponents`, `events` or `draws`,
so with it those come back removed. See [Participant Policy](/docs/policies/participantPolicy).

## Performance Considerations

### What to Hydrate

**Always hydrate:**

- Data needed for immediate display
- Required for business logic

**Avoid hydrating:**

- Unnecessary data that slows retrieval
- Data available through other means

### Selective Hydration

```ts
// Bad: Hydrate everything
const { participants: everything } = tournamentEngine.getParticipants({
  withMatchUps: true,
  withStatistics: true,
  withOpponents: true,
  withIndividualParticipants: true,
  withScaleValues: true,
  // ... participant list takes 2 seconds to load
});

// Good: Only what's needed
const { participants: leaderboard } = tournamentEngine.getParticipants({
  withStatistics: true, // Only need stats for leaderboard
  withScaleValues: true, // And rankings
  // ... participant list loads in 200ms
});
```

### Participant Map

For fast lookups without full hydration:

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const {
  participantMap, // Object: { [participantId]: participant }
} = tournamentEngine.getParticipants({
  // participantMap is NOT fully hydrated (performance optimization)
});

// Fast lookup
const participant = participantMap[participantId];
```

**Note:** `participantMap` participants are NOT fully hydrated. Use for quick ID→participant lookups only.

## Hydration for Different Participant Types

### INDIVIDUAL Hydration

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  participantFilters: { participantTypes: ['INDIVIDUAL'] },
  withMatchUps: true,
  withStatistics: true,
});

// Individuals get their direct match history and stats
```

### PAIR Hydration

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  participantFilters: { participantTypes: ['PAIR'] },
  withIndividualParticipants: true, // Critical for pairs
  withMatchUps: true,
  withStatistics: true,
});

// Each pair now shows:
// - Combined pair statistics
// - Full details of both individual partners
// - Pair's match history
```

### TEAM Hydration

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

```ts
const { participants } = tournamentEngine.getParticipants({
  participantFilters: { participantTypes: ['TEAM'] },
  withIndividualParticipants: true, // Shows full roster
  withMatchUps: true,
  withStatistics: true,
});

// Each team now shows:
// - Complete roster with individual details
// - Team match history
// - Team statistics
```

## Related Documentation

- **[Participants Overview](./participants.md)** - Participant types and management
- **[Scheduling Conflicts](./scheduling-conflicts.mdx)** - Understanding schedule analysis
- **[Participant Policy](/docs/policies/participantPolicy)** - Privacy and data filtering
- **[Query Governor](/docs/governors/query-governor#getparticipants)** - Complete API reference
- **[Extensions](./extensions.md)** - Understanding CODES extensions system
