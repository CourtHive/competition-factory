---
title: Workflows and Best Practices
---

## Common Workflows

### Progressive Draw Publication

Gradually release draw information as tournament progresses. `roundLimit` withholds later bracket rounds only in an
AD_HOC structure; elsewhere it limits the published schedule (see
[roundLimit Behavior](./publishing-embargo.md#roundlimit-behavior)):

```ts
// Day 1: Publish first round only
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: { roundLimit: 1, published: true },
      },
    },
  },
});

// Day 2: Expand to show rounds 1-2
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: { roundLimit: 2, published: true },
      },
    },
  },
});

// Day 3: Publish entire draw — restate structureDetails without the roundLimit: omitted structureDetails would keep
// the previous entry, and its roundLimit with it
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: { published: true },
      structureDetails: {
        [structureId]: { published: true },
      },
    },
  },
});

const { drawDetail } = engine.getPublishState({ drawId }).publishState.status;
expect(drawDetail.structureDetails[structureId].roundLimit).toBeUndefined();
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

### Multi-Stage Publication

Publish qualifying first, main draw later:

```ts
import { drawDefinitionConstants } from 'competition-factory';

// Publish qualifying only
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      stagesToAdd: [drawDefinitionConstants.QUALIFYING],
    },
  },
});

// Later: add main draw
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      stagesToAdd: [drawDefinitionConstants.MAIN],
    },
  },
});
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

### Daily Order of Play

Publish each day's schedule as it is ready. Each call replaces the published `scheduledDates`, so to keep the previous
days published, restate them with the new day (`removePriorValues` affects only the stored history, not which dates
are published):

```ts
// Each morning, publish that day's schedule along with the days already published
const today = startDate; // the day being released

const { publishState } = engine.getPublishState();
const publishedDates = publishState.tournament.orderOfPlay?.scheduledDates ?? [];

engine.publishOrderOfPlay({
  scheduledDates: [...publishedDates, today],
});
```

**API Reference:** [publishOrderOfPlay](/docs/governors/publishing-governor#publishorderofplay)

### Coordinated Event and Seeding Release

Separate seeding announcement from draw publication:

```ts
// Step 1: Announce seeded players
engine.publishEventSeeding({ eventId });
// Subscription notification sent
// Public site shows seeded players without draw

// Step 2: Later, publish draw
engine.publishEvent({ eventId });
// Subscription notification sent
// Public site shows complete draw with seeding
```

**API Reference:** [publishEventSeeding](/docs/governors/publishing-governor#publisheventseeding), [publishEvent](/docs/governors/publishing-governor#publishevent)

## Querying with Publish State

Methods that respect publish state when `usePublishState: true`:

### Event Data

```ts
const { eventData } = engine.getEventData({
  eventId,
  usePublishState: true, // Filter to published draws/structures only
});
```

**API Reference:** [getEventData](/docs/governors/query-governor#geteventdata)

### Competition Schedule

```ts
const { dateMatchUps } = engine.competitionScheduleMatchUps({
  usePublishState: true, // Only published dates and events
});
```

**API Reference:** [competitionScheduleMatchUps](/docs/governors/query-governor#competitionschedulematchups)

### Participants

```ts
const { participants } = engine.getParticipants({
  // a privacy policy is applied from policyDefinitions.participant.participant, whatever usePublishState is
  policyDefinitions: POLICY_PRIVACY_DEFAULT,
  // event entries, draws, matchUps, opponents, schedule items and statistics from what is published only
  usePublishState: true,
  withEvents: true,
  withDraws: true,
});
```

Every participant is returned; one who is only in events that are not published has no event or draw entries.

**API Reference:** [getParticipants](/docs/governors/query-governor#getparticipants)

## Best Practices

### Clear Separation

Maintain clear separation between internal and public-facing queries:

```ts
// Internal operations - full data access
const { matchUps } = engine.allTournamentMatchUps();

// Public displays - filtered data, from the queries that filter by publish state
const { eventData: publicEventData } = engine.getEventData({ eventId, usePublishState: true });
const { dateMatchUps: publicSchedule } = engine.competitionScheduleMatchUps({ usePublishState: true });
```

`allTournamentMatchUps` does not filter by publish state: with `usePublishState: true` it still returns every matchUp
(the flag shapes only schedule and seeding context), so a public display reads `getEventData` and
`competitionScheduleMatchUps`.

**API Reference:** [allTournamentMatchUps](/docs/governors/query-governor#alltournamentmatchups), [getEventData](/docs/governors/query-governor#geteventdata), [competitionScheduleMatchUps](/docs/governors/query-governor#competitionschedulematchups)

### Test Publish State

Verify filtering works before going live:

```ts
// Publish event
engine.publishEvent({ eventId });

// Query what public will see
const { eventData } = engine.getEventData({
  eventId,
  usePublishState: true,
});

// Verify expected structures/rounds visible
const expectedCount = event.drawDefinitions.length; // every draw of the event was published
expect(eventData.drawsData.length).toBe(expectedCount);
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent), [getEventData](/docs/governors/query-governor#geteventdata)

### Atomic Publications

Use `removePriorValues: true` for clean state transitions:

```ts
const newDates = [startDate, endDate];

// Replace previous publication completely
engine.publishOrderOfPlay({
  scheduledDates: newDates,
  removePriorValues: true, // Clean slate
});
```

**API Reference:** [publishOrderOfPlay](/docs/governors/publishing-governor#publishorderofplay)
