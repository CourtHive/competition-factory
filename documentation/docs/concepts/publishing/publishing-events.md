---
title: Events and Draws
---

Event publishing controls visibility of draw structures, matchUps, and results.

## Publishing All Draws

Publish all draws within an event:

```ts
const { eventData } = engine.publishEvent({ eventId, returnEventData: true });

// eventData contains formatted payload for public display (only when returnEventData is true,
//   or when a PUBLISH_EVENT subscriber receives it)
// publishState updated with timeItem
// Subscribers notified via PUBLISH_EVENT topic
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

## Publishing Specific Draws

Publish only selected draws (useful for flights):

```ts
// Shorthand for publishing specific drawIds (draws of this event)
engine.publishEvent({
  eventId,
  drawIdsToAdd: [drawId],
});

// Remove draws from published set
engine.publishEvent({
  eventId,
  drawIdsToRemove: [drawId],
});
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

## Publishing by Stage

Publish only specific stages within a draw:

```ts
import { drawDefinitionConstants } from 'competition-factory';
const { QUALIFYING, MAIN } = drawDefinitionConstants;

// Publish only qualifying stage
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      stagesToAdd: [QUALIFYING],
    },
  },
});

// Publish MAIN and QUALIFYING
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      stagesToAdd: [MAIN, QUALIFYING],
      publishingDetail: { published: true },
    },
  },
});
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

## Round-by-Round Publishing

Control visibility round-by-round for progressive disclosure. `roundLimit` withholds the later rounds of the bracket
only in an AD_HOC structure; in an elimination or round robin structure the bracket shows every round and `roundLimit`
limits the published schedule only (see [roundLimit Behavior](./publishing-embargo.md#roundlimit-behavior)):

```ts
// Publish only first round of a structure (the schedule's, and an AD_HOC bracket's)
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: {
          roundLimit: 1,
          published: true,
        },
      },
    },
  },
});

// Expand to include more rounds as they complete
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      structureDetails: {
        [structureId]: {
          roundLimit: 2, // Now show rounds 1 and 2
          published: true,
        },
      },
    },
  },
});
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

## Publishing with Embargo

Schedule future publication with embargo timestamps. The data is stored as `published: true` immediately but remains **hidden from public queries** until the embargo time passes. See [Embargo and Scheduled Rounds](./publishing-embargo.md) for full details.

```ts
const embargoTime = new Date('2024-06-15T10:00:00Z').toISOString();

// Draw-level embargo
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: {
        published: true,
        embargo: embargoTime,
      },
    },
  },
});

// Stage-level embargo (e.g. embargo qualifying, show main immediately)
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: { published: true },
      stageDetails: {
        QUALIFYING: { published: true, embargo: embargoTime },
        MAIN: { published: true },
      },
    },
  },
});

// Structure-level embargo
engine.publishEvent({
  eventId,
  drawDetails: {
    [drawId]: {
      publishingDetail: { published: true },
      structureDetails: {
        [structureId]: { published: true, embargo: embargoTime },
      },
    },
  },
});
```

**API Reference:** [publishEvent](/docs/governors/publishing-governor#publishevent)

## Unpublishing Events

Remove events from public visibility:

```ts
engine.unPublishEvent({
  eventId,
  removePriorValues: true, // Remove timeItems (default)
});
```

**API Reference:** [unPublishEvent](/docs/governors/publishing-governor#unpublishevent)
