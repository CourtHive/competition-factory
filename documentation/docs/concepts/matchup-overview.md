---
title: MatchUps Overview
---

## Overview

**MatchUps** are the fundamental competitive units in [CODES](/docs/data-standards#codes), representing individual contests between participants. A matchUp can be a singles match, doubles match, or team match, and contains all information about the competition: participants, scores, schedule, officials, and outcome.

### Key Concepts

**Match Types**: SINGLES, DOUBLES, TEAM  
**Match Status**: TO_BE_PLAYED, IN_PROGRESS, COMPLETED, WALKOVER, DEFAULTED, etc.  
**Sides**: The two competing participants (side1 and side2)  
**Position Assignments**: How participants are placed in matchUps  
**Hydration**: Adding contextual information from draw/event/tournament  
**Collection MatchUps**: Individual matches within TEAM matchUps

## MatchUp Types

### SINGLES

A matchUp between two INDIVIDUAL participants:

```ts
type SinglesMatchUp = {
  matchUpId: string;
  matchUpType: 'SINGLES';
  matchUpFormat: string; // e.g., 'SET3-S:6/TB7'
  matchUpStatus: MatchUpStatus;
  sides: [
    {
      sideNumber: 1;
      participantId: string; // INDIVIDUAL participant
      participant?: Participant;
    },
    {
      sideNumber: 2;
      participantId: string;
      participant?: Participant;
    },
  ];
  score?: Score;
  winningSide?: 1 | 2;
  // ... additional attributes
};
```

### DOUBLES

A matchUp between two PAIR participants:

```ts
type DoublesMatchUp = {
  matchUpId: string;
  matchUpType: 'DOUBLES';
  matchUpFormat: string;
  matchUpStatus: MatchUpStatus;
  sides: [
    {
      sideNumber: 1;
      participantId: string; // PAIR participant
      participant?: PairParticipant;
    },
    {
      sideNumber: 2;
      participantId: string;
      participant?: PairParticipant;
    },
  ];
  score?: Score;
  winningSide?: 1 | 2;
};
```

### TEAM

A matchUp between two TEAM participants, containing multiple collection matchUps:

```ts
type TeamMatchUp = {
  matchUpId: string;
  matchUpType: 'TEAM';
  matchUpStatus: MatchUpStatus;
  tieFormat: TieFormat; // Defines structure of team match
  sides: [
    {
      sideNumber: 1;
      participantId: string; // TEAM participant
      lineUp?: TeamCompetitor[]; // { participantId, collectionAssignments }
    },
    {
      sideNumber: 2;
      participantId: string;
      lineUp?: TeamCompetitor[]; // { participantId, collectionAssignments }
    },
  ];
  tieMatchUps?: CollectionMatchUp[]; // Individual matches within team match
  score?: TeamScore;
  winningSide?: 1 | 2;
};
```

**See:** [Tie Format](./tieFormat.mdx) and [Tie MatchUp](./tieMatchUp.mdx) for team match details.

## MatchUp Status

MatchUps progress through various states:

### Pre-Match Statuses

- **TO_BE_PLAYED** - Match is scheduled but not started
- **BYE** - One participant received a bye
- **WALKOVER** - Opponent did not appear
- **DEFAULTED** - Participant disqualified before starting

### During Match

- **IN_PROGRESS** - Match currently being played
- **SUSPENDED** - Match temporarily halted (rain delay, etc.)

### Post-Match

- **COMPLETED** - Match finished with score
- **RETIRED** - Participant withdrew during match
- **ABANDONED** - Match canceled/voided
- **CANCELLED** - Match will not be played
- **DEAD_RUBBER** - Match outcome irrelevant to progression

### Example Usage

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: {
    matchUpStatuses: ['COMPLETED', 'RETIRED', 'DEFAULTED'],
  },
});

console.log(`${matchUps.length} finished matches`);
```

## Retrieving MatchUps

### Tournament-Wide

Get all matchUps across entire tournament:

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  inContext: true, // Add tournament/event/draw context (default)
  nextMatchUps: true, // Include winnerTo/loserTo information
});

// MatchUps are automatically returned with context
matchUps.forEach((matchUp) => {
  console.log(`${matchUp.eventName} (${matchUp.eventType})`);
  console.log(`  ${matchUp.drawName} - Round ${matchUp.roundNumber}`);
});
```

### Event-Specific

Get matchUps for a specific event:

**API Reference:** [allEventMatchUps](/docs/governors/query-governor#alleventmatchups)

```ts
const { matchUps } = tournamentEngine.allEventMatchUps({
  eventId,
  inContext: true,
});
```

### Draw-Specific

Get matchUps from a specific draw:

**API Reference:** [allDrawMatchUps](/docs/governors/query-governor#alldrawmatchups)

```ts
const { matchUps } = tournamentEngine.allDrawMatchUps({
  drawId,
  inContext: true,
});
```

### With Filters

Filter matchUps by various criteria:

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: {
    matchUpStatuses: ['COMPLETED'],
    matchUpTypes: ['SINGLES', 'DOUBLES'],
    roundNumbers: [1, 2],
    hasWinningSide: true,
  },
  contextFilters: {
    scheduledDate: '2024-06-15',
    venueIds: ['venue-123'],
    courtIds: ['court-1', 'court-2'],
  },
});
```

**See:** [MatchUp Filtering](./matchup-filtering.mdx) for comprehensive filtering options.

## MatchUp Sides

Each matchUp has two sides representing the competing participants:

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
{
  matchUpId: 'match-123',
  sides: [
    {
      sideNumber: 1,
      participantId: 'player-1',
      participant: {  // Added when inContext: true
        participantType: 'INDIVIDUAL',
        person: { standardFamilyName: 'Federer' }
      }
    },
    {
      sideNumber: 2,
      participantId: 'player-2',
      participant: {
        participantType: 'INDIVIDUAL',
        person: { standardFamilyName: 'Nadal' }
      }
    }
  ]
}
```

### Sides and drawPositions

`sides` is **always length 2**, whether or not the matchUp holds any `drawPosition`. A side's
`drawPosition` is resolved from `matchUp.drawPositions`, and that resolution has rules worth knowing
before reading the field — notably that an **absent `drawPositions` key is the ordinary shape of an
unplayed matchUp**, and that on a feed round the side a lone position lands on depends on whether it
was fed or advanced. See [drawPositions](./draw-positions.md).

### Winning Side

After completion, winningSide indicates the victor:

```ts
if (matchUp.matchUpStatus === 'COMPLETED') {
  const winner = matchUp.sides.find((s) => s.sideNumber === matchUp.winningSide);
  const loser = matchUp.sides.find((s) => s.sideNumber !== matchUp.winningSide);
  console.log(`Winner: ${winner.participant.person.standardFamilyName}`);
}
```

## Scores

MatchUp scores follow CODES score structure:

```ts
{
  matchUpId: 'match-123',
  score: {
    sets: [
      {
        setNumber: 1,
        side1Score: 6,
        side2Score: 4,
        winningSide: 1
      },
      {
        setNumber: 2,
        side1Score: 7,
        side2Score: 6,
        side1TiebreakScore: 7,
        side2TiebreakScore: 5,
        winningSide: 1
      }
    ],
    scoreStringSide1: '6-4 7-6(5)', // a tiebreak shows the loser's tiebreak points
    scoreStringSide2: '4-6 6-7(5)'
  },
  winningSide: 1
}
```

### Setting Scores

**API Reference:** [setMatchUpStatus](/docs/governors/matchup-governor#setmatchupstatus)

The factory derives `scoreStringSide1` / `scoreStringSide2` from the sets; score strings a caller passes are not
stored.

```ts
tournamentEngine.setMatchUpStatus({
  matchUpId,
  drawId,
  outcome: {
    score: {
      sets: [
        { side1Score: 6, side2Score: 4, winningSide: 1 },
        { side1Score: 6, side2Score: 3, winningSide: 1 },
      ],
    },
    winningSide: 1,
  },
});
```

## Scheduling Information

MatchUps include comprehensive scheduling details. When `inContext: true`, all of them are inside `schedule`; there
are no top-level `venueName`, `courtName` or `courtOrder` attributes:

```ts
{
  matchUpId: 'match-123',
  schedule: {
    scheduledDate: '2024-06-15',
    scheduledTime: '14:00',
    isoDateString: '2024-06-15T14:00',
    venueId: 'venue-123',
    venueName: 'Stadium',
    courtId: 'court-5',
    courtName: 'Court 5',
    courtOrder: 2,  // Order of play on this court
    startTime: '14:05',  // once recorded (addMatchUpStartTime)
    endTime: '15:45'  // once recorded (addMatchUpEndTime)
  }
}
```

### Scheduling MatchUps

**API Reference:** [addMatchUpScheduleItems](/docs/governors/schedule-governor#addmatchupscheduleitems)

```ts
tournamentEngine.addMatchUpScheduleItems({
  matchUpId,
  drawId,
  schedule: {
    scheduledDate: '2026-06-02', // within the tournament's dates
    scheduledTime: '14:00',
    venueId,
    courtId,
  },
});
```

**See:** [Scheduling Overview](./scheduling-overview.mdx) for detailed scheduling workflows.

## Officials and Check-In

### Assigning Officials

The official is a tournament participant with `participantRole: 'OFFICIAL'`:

```ts
const { participant: official } = tournamentEngine.addParticipant({
  participant: {
    participantType: 'INDIVIDUAL',
    participantRole: 'OFFICIAL',
    person: { standardGivenName: 'Pat', standardFamilyName: 'Umpire' },
  },
  returnParticipant: true,
});

// Assign referee
tournamentEngine.addMatchUpOfficial({
  participantId: official.participantId,
  officialType: 'REFEREE',
  matchUpId,
  drawId,
});
```

### Participant Check-In

A check-in is recorded as a matchUp **timeItem**, not as a field on a side. Hydrated matchUps carry
the resolved state as `checkedInParticipantIds` and `allParticipantsCheckedIn`.

**API Reference:** [checkInParticipant](/docs/governors/matchup-governor#checkinparticipant)

```ts
const sideParticipantId = matchUp.sides[0].participantId; // a participant in the matchUp

// Check in a participant. `drawId` is required — the method resolves the drawDefinition from it.
tournamentEngine.checkInParticipant({
  participantId: sideParticipantId,
  matchUpId,
  drawId,
});

// Both participants checked in?
const { matchUps } = tournamentEngine.allDrawMatchUps({ drawId, inContext: true });
const checkedMatchUp = matchUps.find((candidate) => candidate.matchUpId === matchUpId);

if (checkedMatchUp.allParticipantsCheckedIn) {
  console.log('Match ready to start');
}

// ...or ask about one participant
const checkedIn = checkedMatchUp.checkedInParticipantIds.includes(sideParticipantId);
expect(checkedIn).toBe(true);
```

Both attributes are added by `addMatchUpContext`, so they are present only on matchUps retrieved
`inContext`, and only when the matchUp has participants.

## Next MatchUps (Winner/Loser Progression)

When `nextMatchUps: true`, each matchUp includes progression information:

**API Reference:** [allDrawMatchUps](/docs/governors/query-governor#alldrawmatchups)

```ts
const { matchUps } = tournamentEngine.allDrawMatchUps({
  drawId,
  nextMatchUps: true,
});

matchUps.forEach((matchUp) => {
  if (matchUp.winnerTo) {
    console.log(`Winner advances to matchUp ${matchUp.winnerTo.matchUpId}`);
    console.log(`  Round ${matchUp.winnerTo.roundNumber}`);
  }
  if (matchUp.loserTo) {
    console.log(`Loser feeds to matchUp ${matchUp.loserTo.matchUpId}`);
    console.log(`  Consolation Round ${matchUp.loserTo.roundNumber}`);
  }
});
```

## Collection MatchUps (TEAM Matches)

TEAM matchUps contain collection matchUps (individual matches):

```ts
const teamMatchUp = {
  matchUpId: 'team-match-123',
  matchUpType: 'TEAM',
  tieMatchUps: [
    {
      matchUpId: 'singles-1',
      matchUpType: 'SINGLES',
      collectionId: 'singles-collection',
      collectionPosition: 1,
    },
    {
      matchUpId: 'singles-2',
      matchUpType: 'SINGLES',
      collectionId: 'singles-collection',
      collectionPosition: 2,
    },
    {
      matchUpId: 'doubles-1',
      matchUpType: 'DOUBLES',
      collectionId: 'doubles-collection',
      collectionPosition: 1,
    },
  ],
};

// Access individual matches
teamMatchUp.tieMatchUps.forEach((tieMatchUp) => {
  console.log(`${tieMatchUp.matchUpType} Match ${tieMatchUp.collectionPosition}`);
});
```

## MatchUp Actions

Get available actions for a matchUp:

**API Reference:** [matchUpActions](/docs/governors/query-governor#matchupactions)

```ts
const { validActions } = tournamentEngine.matchUpActions({
  matchUpId,
  drawId,
});

validActions.forEach((action) => {
  console.log(`Available: ${action.type}`);
  // - SCORE: Can enter score
  // - SCHEDULE: Can set schedule
  // - REFEREE: Can assign a referee
  // - etc.
});
```

**See:** [Actions](./actions.mdx#matchupactions) for complete action documentation.

## Mutation Timestamps

Every matchUp carries an `updatedAt` field stamped with an ISO UTC timestamp at the end of every mutation that flows through the factory's notification hooks — score changes, status changes, schedule updates, lineup operations, structure attachment, and so on. Consumers use this for audit trails, "team was active" indicators, scheduler dashboards, and freshness checks without having to walk the drawDefinition.

```ts
{
  matchUpId: 'match-123',
  updatedAt: '2026-04-16T17:25:31.142Z',
  // ...
}
```

The stamp is **monotonic**. When the record clock reads the same millisecond as the previous stamp, or an earlier one, the new stamp is the previous stamp plus 1ms, so consumers always see strictly increasing values. That covers a clock that is frozen or moved backward (see [`setClock`](/docs/engines/engine-methods#setclock)). The same rule applies to the drawDefinition's and structures' `updatedAt`. Both string and `Date` previous values are tolerated.

Under a frozen or rewound clock, `updatedAt` therefore runs ahead of the clock. It is an ordering value, not the instant a change happened. See [Clocks and Competition Time](/docs/concepts/competition-clock#ordering-stamps-when-time-stands-still-or-runs-backward).

`updatedAt` flows through hydrated views (`tournamentMatchUps`, `allTournamentMatchUps`, `getAllDrawMatchUps`) automatically. Deletion does not stamp the deleted matchUp; the `inContextMatchUp` derived view also skips stamping since it's not canonical state.

## Common Use Cases

### Display Order of Play

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  contextFilters: {
    scheduledDate: '2024-06-15',
    venueIds: ['main-stadium'],
  },
  matchUpFilters: {
    matchUpStatuses: ['TO_BE_PLAYED', 'IN_PROGRESS'],
  },
});

// Group by court
const byCourt = matchUps.reduce((acc, matchUp) => {
  const courtId = matchUp.schedule?.courtId || 'unscheduled';
  if (!acc[courtId]) acc[courtId] = [];
  acc[courtId].push(matchUp);
  return acc;
}, {});

// Display
Object.entries(byCourt).forEach(([courtId, matches]) => {
  console.log(`\n${matches[0]?.schedule?.courtName || 'Unscheduled'}:`);
  matches.forEach((m) => {
    console.log(`  ${m.schedule.scheduledTime} - ${m.roundName}`);
  });
});
```

### Results Feed

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: {
    matchUpStatuses: ['COMPLETED'],
  },
});

// Sort by completion time
matchUps
  .sort((a, b) => new Date(b.schedule?.endTime || 0) - new Date(a.schedule?.endTime || 0))
  .slice(0, 10) // Latest 10 results
  .forEach((matchUp) => {
    const winner = matchUp.sides.find((s) => s.sideNumber === matchUp.winningSide);
    const loser = matchUp.sides.find((s) => s.sideNumber !== matchUp.winningSide);
    console.log(`${winner.participant.person.standardFamilyName} d. ${loser.participant.person.standardFamilyName}`);
    console.log(`  ${matchUp.score.scoreStringSide1}`);
  });
```

### Live Matches

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups)

```ts
const { matchUps } = tournamentEngine.allTournamentMatchUps({
  matchUpFilters: {
    matchUpStatuses: ['IN_PROGRESS'],
  },
});

console.log(`${matchUps.length} matches in progress`);
matchUps.forEach((matchUp) => {
  console.log(`${matchUp.schedule?.courtName}: ${matchUp.roundName}`);
  matchUp.sides.forEach((side) => {
    console.log(`  ${side.participant.person.standardFamilyName}`);
  });
});
```

## Related Documentation

- **[MatchUp Context](./matchup-context.mdx)** - Understanding hydration and contextual data
- **[MatchUp Filtering](./matchup-filtering.mdx)** - Comprehensive filtering options
- **[Actions](./actions.mdx#matchupactions)** - Available matchUp actions
- **[Tie Format](./tieFormat.mdx)** - Team match structure
- **[Scheduling Overview](./scheduling-overview.mdx)** - Match scheduling workflows
- **[Query Governor](/docs/governors/query-governor#alltournamentmatchups)** - Complete API reference
